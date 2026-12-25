package com.abhinavxt.loopwise

import android.content.Context
import android.util.Log
import com.anthropic.client.AnthropicClient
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
import com.anthropic.models.beta.messages.BetaOutputConfig
import com.anthropic.models.beta.messages.BetaStopReason
import com.anthropic.models.beta.messages.BetaTextBlockParam
import com.anthropic.models.beta.messages.MessageCreateParams
import org.json.JSONObject
import java.time.Duration
import java.util.concurrent.Executors

/**
 * The AI interviewer: asks Claude for a follow-up question during a mock round, and for
 * feedback afterwards. Uses the API key the user enters on the mock interview page; the
 * key stays in this app's private preferences, which are left out of backups, and is
 * never handed back to the pages.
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
     * [payload]: {system, user, image? (base64 PNG), effort: "low"|"medium", maxTokens?}.
     * Calls [done] on a background thread with the reply text, or ok = false and a
     * message to show.
     */
    fun ask(ctx: Context, payload: String, done: (ok: Boolean, text: String) -> Unit) {
        val key = prefs(ctx).getString("key", null)
        if (key.isNullOrBlank()) return done(false, "Add your Claude API key first.")
        io.execute {
            val result = runCatching {
                val p = JSONObject(payload)
                val effort = if (p.optString("effort") == "low") BetaOutputConfig.Effort.LOW else BetaOutputConfig.Effort.MEDIUM
                val blocks = mutableListOf<BetaContentBlockParam>()
                p.optString("image").takeIf { it.isNotEmpty() }?.let { img ->
                    blocks += BetaContentBlockParam.ofImage(
                        BetaImageBlockParam.builder()
                            .source(BetaBase64ImageSource.builder().data(img).mediaType(BetaBase64ImageSource.MediaType.IMAGE_PNG).build())
                            .build()
                    )
                }
                blocks += BetaContentBlockParam.ofText(BetaTextBlockParam.builder().text(p.getString("user")).build())
                val params = MessageCreateParams.builder()
                    .model(MODEL)
                    .maxTokens(p.optLong("maxTokens", 16000L))
                    .system(p.getString("system"))
                    .outputConfig(BetaOutputConfig.builder().effort(effort).build())
                    // If a safety classifier declines, the server retries on a fallback model.
                    .fallbacksDefault()
                    .addBeta(AnthropicBeta.SERVER_SIDE_FALLBACK_2026_07_01)
                    .addUserMessageOfContentBlockParams(blocks)
                    .build()
                val r = client(key).beta().messages().create(params)
                if (r.stopReason().orElse(null) == BetaStopReason.REFUSAL) {
                    return@runCatching false to "Claude declined to answer this one. Try again, or carry on without it."
                }
                val text = r.content().mapNotNull { b -> b.text().map { it.text() }.orElse(null) }.joinToString("\n").trim()
                if (text.isEmpty()) false to "Claude sent an empty reply. Try again." else true to text
            }
            result.fold({ (ok, text) -> done(ok, text) }, { Log.w("Loopwise", "AI request failed", it); done(false, message(it)) })
        }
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
