package com.abhinavxt.loopwise

import android.content.Context
import android.util.Log
import com.anthropic.client.AnthropicClient
import com.anthropic.core.JsonValue
import com.anthropic.client.okhttp.AnthropicOkHttpClient
import com.anthropic.errors.AnthropicIoException
import com.anthropic.errors.AnthropicServiceException
import com.anthropic.errors.NotFoundException
import com.anthropic.errors.PermissionDeniedException
import com.anthropic.errors.RateLimitException
import com.anthropic.errors.UnauthorizedException
import com.anthropic.models.beta.AnthropicBeta
import com.anthropic.models.beta.messages.BetaBase64ImageSource
import com.anthropic.models.beta.messages.BetaContentBlockParam
import com.anthropic.models.beta.messages.BetaImageBlockParam
import com.anthropic.models.beta.messages.BetaJsonOutputFormat
import com.anthropic.models.beta.messages.BetaOutputConfig
import com.anthropic.models.beta.messages.BetaStopReason
import com.anthropic.models.beta.messages.BetaTextBlockParam
import com.anthropic.models.beta.messages.MessageCreateParams
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.util.concurrent.Executors

/**
 * Claude for the pages (the website's LW.AI, through LW_PLATFORM.ai): the AI interviewer's
 * follow-ups and feedback, explanations of cards and Library passages, and new practice.
 * Uses the API key the user enters on a page; the key stays in this app's private
 * preferences, which are left out of backups, and is never handed back to the pages.
 */
object AiInterviewer {
    private const val PREFS = "ai"
    private const val MODEL = "claude-opus-5-6"
    private val io = Executors.newSingleThreadExecutor()
    @Volatile private var client: AnthropicClient? = null
    @Volatile private var clientKey: String? = null

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)


    fun configured(ctx: Context) = !prefs(ctx).getString("key", null).isNullOrBlank()

    fun setKey(ctx: Context, key: String?) {
        prefs(ctx).edit().apply { if (key.isNullOrBlank()) remove("key") else putString("key", key.trim()) }.apply()
        client?.close()
        client = null
        clientKey = null
    }

    private fun client(key: String): AnthropicClient =
        client?.takeIf { clientKey == key } ?: AnthropicOkHttpClient.builder()
            .apiKey(key)
            .timeout(Duration.ofSeconds(120))
            .maxRetries(2)
            .build()
            .also { client = it; clientKey = key }

    /**
     * [payload]: {system, user | messages: [{role, text}], image? (base64 PNG, added to the
     * last user turn), effort?: "low"|"medium"|"high", maxTokens?, schema? (JSON Schema)}.
     * Calls [done] on a background thread with the reply text (JSON text when a schema was
     * given), or ok = false and a message to show.
     */
    fun ask(ctx: Context, payload: String, done: (ok: Boolean, text: String) -> Unit) {
        val key = prefs(ctx).getString("key", null)
        if (key.isNullOrBlank()) return done(false, "Add your Claude API key first.")
        io.execute {
            val result = runCatching {
                val params = params(JSONObject(payload))
                // A reply that broke the schema is discarded; a second try usually works.
                repeat(2) {
                    val r = client(key).beta().messages().create(params)
                    val stop = r.stopReason().orElse(null)
                    if (stop == BetaStopReason.REFUSAL) {
                        return@runCatching false to "Claude declined to answer this one. Try again, or carry on without it."
                    }
                    if (stop == SCHEMA_FAILED) return@repeat
                    val text = r.content().mapNotNull { b -> b.text().map { it.text() }.orElse(null) }.joinToString("\n").trim()
                    return@runCatching if (text.isEmpty()) false to "Claude sent an empty reply. Try again." else true to text
                }
                false to "Claude could not produce that in the right format. Try again."
            }
            result.fold({ (ok, text) -> done(ok, text) }, { Log.w("Loopwise", "AI request failed", it); done(false, message(it)) })
        }
    }

    private val SCHEMA_FAILED = BetaStopReason.of("schema_enforcement_failed")

    internal fun params(p: JSONObject): MessageCreateParams {
        val effort = when (p.optString("effort")) {
            "low" -> BetaOutputConfig.Effort.LOW
            "high" -> BetaOutputConfig.Effort.HIGH
            else -> BetaOutputConfig.Effort.MEDIUM
        }
        val output = BetaOutputConfig.builder().effort(effort)
        p.optJSONObject("schema")?.let { schema ->
            val sb = BetaJsonOutputFormat.Schema.builder()
            schema.keys().forEach { k -> sb.putAdditionalProperty(k, JsonValue.from(plain(schema.get(k)))) }
            output.format(BetaJsonOutputFormat.builder().schema(sb.build()).build())
        }
        val b = MessageCreateParams.builder()
            .model(MODEL)
            .maxTokens(p.optLong("maxTokens", 16000L))
            .system(p.getString("system"))
            .outputConfig(output.build())
            // If a safety classifier declines, the server retries on a fallback model.
            .fallbacksDefault()
            .addBeta(AnthropicBeta.SERVER_SIDE_FALLBACK_2026_07_01)
        val turns = p.optJSONArray("messages")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
            ?: listOf(JSONObject().put("role", "user").put("text", p.getString("user")))
        val image = p.optString("image").takeIf { it.isNotEmpty() }
        turns.forEachIndexed { i, t ->
            val text = t.getString("text")
            when {
                t.optString("role") == "assistant" -> b.addAssistantMessage(text)
                i == turns.lastIndex && image != null -> b.addUserMessageOfContentBlockParams(listOf(
                    BetaContentBlockParam.ofImage(BetaImageBlockParam.builder()
                        .source(BetaBase64ImageSource.builder().data(image).mediaType(BetaBase64ImageSource.MediaType.IMAGE_PNG).build())
                        .build()),
                    BetaContentBlockParam.ofText(BetaTextBlockParam.builder().text(text).build()),
                ))
                else -> b.addUserMessage(text)
            }
        }
        return b.build()
    }

    /** org.json values as plain maps and lists, for JsonValue.from. */
    private fun plain(v: Any?): Any? = when (v) {
        is JSONObject -> v.keys().asSequence().associateWith { plain(v.get(it)) }
        is JSONArray -> (0 until v.length()).map { plain(v.get(it)) }
        JSONObject.NULL -> null
        else -> v
    }

    private fun message(e: Throwable): String = when (e) {
        is UnauthorizedException -> "Claude did not accept this API key. Check it, or add a new one."
        is PermissionDeniedException -> "This API key is not allowed to use $MODEL."
        is NotFoundException -> "The model $MODEL is not available to this API key."
        is RateLimitException -> "Too many requests for this API key. Wait a minute and try again."
        is AnthropicServiceException -> {
            val type = e.type().map { it.toString() }.orElse("")
            if ("credit" in (e.message ?: "")) "This API key's organization has no credits left."
            else "Claude returned an error${if (type.isNotEmpty()) " ($type)" else ""}. Try again."
        }
        is AnthropicIoException -> "Could not reach Claude. Check your connection."
        else -> "Something went wrong asking Claude: ${e.javaClass.simpleName}"
    }
}
