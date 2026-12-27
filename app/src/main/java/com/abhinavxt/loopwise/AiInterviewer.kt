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
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Duration
import java.util.concurrent.Executors

/**
 * The AI for the pages (the website's LW.AI, through LW_PLATFORM.ai): the AI interviewer's
 * follow-ups and feedback, explanations of cards and Library passages, new practice, and the
 * Library's recall checks, blurt checks and quiz cards.
 *
 * Providers: Claude (official Java SDK), Gemini (Google AI Studio, free keys), Groq (free keys)
 * or any OpenAI-compatible API. Keys are entered on a page and kept in this app's private
 * preferences, one per provider, which are left out of backups and never handed back to the
 * pages; only which providers have a key is.
 */
object AiInterviewer {
    private const val PREFS = "ai"
    private val io = Executors.newSingleThreadExecutor()
    @Volatile private var client: AnthropicClient? = null
    @Volatile private var clientKey: String? = null

    /** Default model and base URL per provider; the same as PROVIDERS in common/ai.js. */
    internal val MODELS = mapOf(
        "claude" to "claude-opus-5-6",
        "gemini" to "gemini-flash-latest",
        "groq" to "llama-3.3-70b-versatile",
        "openai" to "",
    )
    private const val GROQ = "https://api.groq.com/openai/v1"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun provider(ctx: Context) = prefs(ctx).getString("provider", null)?.takeIf { it in MODELS } ?: "claude"
    // Claude's key keeps its old name, so a key saved by an older version still works.
    private fun keyName(p: String) = if (p == "claude") "key" else "key_$p"
    private fun key(ctx: Context, p: String) = prefs(ctx).getString(keyName(p), null)?.takeIf { it.isNotBlank() }
    private fun model(ctx: Context, p: String) = prefs(ctx).getString("model_$p", null)?.takeIf { it.isNotBlank() } ?: MODELS.getValue(p)
    private fun base(ctx: Context, p: String) = when (p) {
        "groq" -> GROQ
        "openai" -> prefs(ctx).getString("base", "").orEmpty().trimEnd('/')
        else -> ""
    }

    private fun ready(ctx: Context, p: String) =
        key(ctx, p) != null && model(ctx, p).isNotEmpty() && (p != "openai" || base(ctx, p).matches(Regex("^https?://.+")))

    fun configured(ctx: Context) = ready(ctx, provider(ctx))

    /** {provider, model (empty: the default), base, has: {provider: key saved}} for the pages. */
    fun config(ctx: Context): String {
        val p = prefs(ctx)
        val has = JSONObject()
        MODELS.keys.forEach { has.put(it, key(ctx, it) != null) }
        val prov = provider(ctx)
        return JSONObject()
            .put("provider", prov)
            .put("model", p.getString("model_$prov", "").orEmpty())
            .put("base", p.getString("base", "").orEmpty())
            .put("has", has)
            .toString()
    }

    /** [json]: {provider?, model?, base?}; model and base are for the (new) provider. */
    fun setConfig(ctx: Context, json: String) {
        val j = runCatching { JSONObject(json) }.getOrNull() ?: return
        val e = prefs(ctx).edit()
        val prov = j.optString("provider").takeIf { it in MODELS } ?: provider(ctx)
        e.putString("provider", prov)
        if (j.has("model")) j.optString("model").trim().let { if (it.isEmpty()) e.remove("model_$prov") else e.putString("model_$prov", it) }
        if (j.has("base")) e.putString("base", j.optString("base").trim())
        e.apply()
    }

    /** Saves (or, blank, removes) the key of the current provider. */
    fun setKey(ctx: Context, key: String?) {
        val name = keyName(provider(ctx))
        prefs(ctx).edit().apply { if (key.isNullOrBlank()) remove(name) else putString(name, key.trim()) }.apply()
        client?.close()
        client = null
        clientKey = null
    }

    fun providerName(ctx: Context): String = when (val p = provider(ctx)) {
        "claude" -> "Claude"
        "gemini" -> "Gemini"
        "groq" -> "Groq"
        else -> runCatching { URL(base(ctx, p)).host.removePrefix("api.").removePrefix("www.") }.getOrNull()
            ?.let { if (it == "openrouter.ai") "OpenRouter" else if (it == "openai.com") "OpenAI" else it } ?: "the AI"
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
        val p = provider(ctx)
        val who = providerName(ctx)
        val key = key(ctx, p)
        if (key == null || !ready(ctx, p)) return done(false, "Add your $who API key first.")
        val model = model(ctx, p)
        val base = base(ctx, p)
        io.execute {
            val result = runCatching {
                val j = JSONObject(payload)
                when (p) {
                    "claude" -> askClaude(key, model, j)
                    "gemini" -> askGemini(key, model, j)
                    else -> askOpenAi(key, base, model, who, j)
                }
            }
            result.fold({ (ok, text) -> done(ok, text) }, {
                Log.w("Loopwise", "AI request failed", it)
                done(false, if (p == "claude") claudeMessage(it, model) else if (it is IOException) "Could not reach $who. Check your connection." else "Something went wrong asking $who.")
            })
        }
    }

    // ---- Claude ------------------------------------------------------------------------------

    private fun askClaude(key: String, model: String, j: JSONObject): Pair<Boolean, String> {
        val params = params(j, model)
        // A reply that broke the schema is discarded; a second try usually works.
        repeat(2) {
            val r = client(key).beta().messages().create(params)
            val stop = r.stopReason().orElse(null)
            if (stop == BetaStopReason.REFUSAL) return false to "Claude declined to answer this one. Try again, or carry on without it."
            if (stop == SCHEMA_FAILED) return@repeat
            val text = r.content().mapNotNull { b -> b.text().map { it.text() }.orElse(null) }.joinToString("\n").trim()
            return if (text.isEmpty()) false to "Claude sent an empty reply. Try again." else true to text
        }
        return false to "Claude could not produce that in the right format. Try again."
    }

    private val SCHEMA_FAILED = BetaStopReason.of("schema_enforcement_failed")

    internal fun params(p: JSONObject, model: String = MODELS.getValue("claude")): MessageCreateParams {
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
            .model(model)
            .maxTokens(p.optLong("maxTokens", 16000L))
            .system(p.getString("system"))
            .outputConfig(output.build())
            // If a safety classifier declines, the server retries on a fallback model.
            .fallbacksDefault()
            .addBeta(AnthropicBeta.SERVER_SIDE_FALLBACK_2026_07_01)
        val turns = turns(p)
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

    private fun turns(p: JSONObject): List<JSONObject> = p.optJSONArray("messages")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) } }
        ?: listOf(JSONObject().put("role", "user").put("text", p.getString("user")))

    /** org.json values as plain maps and lists, for JsonValue.from. */
    private fun plain(v: Any?): Any? = when (v) {
        is JSONObject -> v.keys().asSequence().associateWith { plain(v.get(it)) }
        is JSONArray -> (0 until v.length()).map { plain(v.get(it)) }
        JSONObject.NULL -> null
        else -> v
    }

    private fun claudeMessage(e: Throwable, model: String): String = when (e) {
        is UnauthorizedException -> "Claude did not accept this API key. Check it, or add a new one."
        is PermissionDeniedException -> "This API key is not allowed to use $model."
        is NotFoundException -> "The model $model is not available to this API key."
        is RateLimitException -> "Too many requests for this API key. Wait a minute and try again."
        is AnthropicServiceException -> {
            val type = e.type().map { it.toString() }.orElse("")
            if ("credit" in (e.message ?: "")) "This API key's organization has no credits left."
            else "Claude returned an error${if (type.isNotEmpty()) " ($type)" else ""}. Try again."
        }
        is AnthropicIoException -> "Could not reach Claude. Check your connection."
        else -> "Something went wrong asking Claude: ${e.javaClass.simpleName}"
    }

    // ---- Gemini and OpenAI-compatible APIs, over plain HTTPS -----------------------------------

    /** Providers without Claude's schema enforcement are also told the shape in the prompt. */
    internal fun schemaHint(schema: JSONObject?) = if (schema == null) "" else
        "\n\nReply with only a JSON object, with no other text and no code fences, matching this JSON Schema:\n$schema"

    internal fun geminiBody(p: JSONObject, withSchema: Boolean = true): JSONObject {
        val schema = p.optJSONObject("schema")
        val turns = turns(p)
        val image = p.optString("image").takeIf { it.isNotEmpty() }
        val contents = JSONArray()
        turns.forEachIndexed { i, t ->
            val assistant = t.optString("role") == "assistant"
            val parts = JSONArray()
            if (image != null && i == turns.lastIndex && !assistant) {
                parts.put(JSONObject().put("inlineData", JSONObject().put("mimeType", "image/png").put("data", image)))
            }
            parts.put(JSONObject().put("text", t.getString("text")))
            contents.put(JSONObject().put("role", if (assistant) "model" else "user").put("parts", parts))
        }
        val gen = JSONObject().put("maxOutputTokens", p.optInt("maxTokens", 16000))
        if (schema != null) {
            gen.put("responseMimeType", "application/json")
            if (withSchema) gen.put("responseJsonSchema", schema)
        }
        return JSONObject()
            .put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", p.getString("system") + schemaHint(schema)))))
            .put("contents", contents)
            .put("generationConfig", gen)
    }

    private fun askGemini(key: String, model: String, p: JSONObject): Pair<Boolean, String> {
        val url = "https://generativelanguage.googleapis.com/v1beta/models/${URLEncoder.encode(model, "UTF-8")}:generateContent"
        val h = mapOf("x-goog-api-key" to key)
        var r = post(url, h, geminiBody(p))
        // A schema the API can't take: plain JSON mode instead (the shape is in the prompt).
        if (r.first == 400 && p.has("schema") && "schema" in errorText(r.second).lowercase()) r = post(url, h, geminiBody(p, withSchema = false))
        if (r.first != 200) return false to httpError("Gemini", model, r.first, r.second)
        val j = r.second ?: return false to "Gemini sent an empty reply. Try again."
        val cand = j.optJSONArray("candidates")?.optJSONObject(0)
        val parts = cand?.optJSONObject("content")?.optJSONArray("parts")
        val text = (0 until (parts?.length() ?: 0)).map { parts!!.getJSONObject(it) }
            .filter { !it.optBoolean("thought") }.joinToString("") { it.optString("text") }.trim()
        val finish = cand?.optString("finishReason").orEmpty()
        if (text.isEmpty() && (cand == null || j.optJSONObject("promptFeedback")?.has("blockReason") == true || Regex("SAFETY|BLOCK|PROHIBITED|RECITATION").containsMatchIn(finish))) {
            return false to "Gemini declined to answer this one. Try again, or carry on without it."
        }
        if (text.isEmpty()) return false to if (finish == "MAX_TOKENS") "Gemini's reply was cut short. Try again." else "Gemini sent an empty reply. Try again."
        return true to text
    }

    internal fun openAiBody(p: JSONObject, model: String, withImage: Boolean, json: Boolean): JSONObject {
        val schema = p.optJSONObject("schema")
        val turns = turns(p)
        val image = p.optString("image").takeIf { it.isNotEmpty() && withImage }
        val messages = JSONArray().put(JSONObject().put("role", "system").put("content", p.getString("system") + schemaHint(schema)))
        turns.forEachIndexed { i, t ->
            val assistant = t.optString("role") == "assistant"
            val content: Any = if (image != null && i == turns.lastIndex && !assistant) JSONArray()
                .put(JSONObject().put("type", "text").put("text", t.getString("text")))
                .put(JSONObject().put("type", "image_url").put("image_url", JSONObject().put("url", "data:image/png;base64,$image")))
            else t.getString("text")
            messages.put(JSONObject().put("role", if (assistant) "assistant" else "user").put("content", content))
        }
        return JSONObject()
            .put("model", model)
            .put("max_tokens", minOf(p.optInt("maxTokens", 8000), 16000))
            .put("messages", messages)
            .apply { if (json && schema != null) put("response_format", JSONObject().put("type", "json_object")) }
    }

    private fun askOpenAi(key: String, base: String, model: String, who: String, p: JSONObject): Pair<Boolean, String> {
        val url = "$base/chat/completions"
        val h = mapOf("Authorization" to "Bearer $key")
        var r = post(url, h, openAiBody(p, model, withImage = true, json = true))
        // Many models take neither images nor JSON mode: try once more without them.
        if (r.first == 400 && (p.has("image") || p.has("schema"))) r = post(url, h, openAiBody(p, model, withImage = false, json = false))
        if (r.first != 200) return false to httpError(who, model, r.first, r.second)
        val ch = r.second?.optJSONArray("choices")?.optJSONObject(0)
        if (ch?.optString("finish_reason") == "content_filter") return false to "$who declined to answer this one. Try again, or carry on without it."
        val text = ch?.optJSONObject("message")?.optString("content").orEmpty().replace(Regex("<think>[\\s\\S]*?</think>"), "").trim()
        return if (text.isEmpty()) false to "$who sent an empty reply. Try again." else true to text
    }

    /** POSTs [body] as JSON: (status, parsed reply or null); status 0 when unreachable. */
    private fun post(url: String, headers: Map<String, String>, body: JSONObject): Pair<Int, JSONObject?> {
        val c = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 20_000
            readTimeout = 150_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            headers.forEach { (k, v) -> setRequestProperty(k, v) }
        }
        return try {
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            val status = c.responseCode
            val text = (if (status in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            status to runCatching { JSONObject(text) }.getOrNull()
        } catch (e: IOException) {
            Log.w("Loopwise", "AI request failed", e)
            0 to null
        } finally {
            c.disconnect()
        }
    }

    private fun errorText(j: JSONObject?): String =
        j?.optJSONObject("error")?.optString("message") ?: j?.optString("error").orEmpty()

    internal fun httpError(who: String, model: String, status: Int, j: JSONObject?): String {
        val m = errorText(j)
        return when {
            status == 0 -> "Could not reach $who. Check your connection."
            status == 401 || status == 403 || Regex("(?i)api key not valid|invalid api key|API_KEY_INVALID").containsMatchIn(m) ->
                "$who did not accept this API key. Check it, or add a new one."
            status == 404 -> "The model $model is not available from $who. Pick another model in the AI settings."
            status == 429 -> "$who's limit for this key is used up for now (free keys have per-minute and daily limits). Wait a minute, or try again tomorrow."
            status == 402 || Regex("(?i)credit|billing").containsMatchIn(m) -> "$who says this key has no credit left."
            status >= 500 -> "$who is busy or down ($status). Try again in a minute."
            else -> "$who returned an error ($status${if (m.isNotEmpty()) ": " + m.take(160) else ""})."
        }
    }
}
