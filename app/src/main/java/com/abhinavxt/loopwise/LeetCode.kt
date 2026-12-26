package com.abhinavxt.loopwise

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Recent accepted solutions from a public LeetCode profile, for the problem log's import.
 * Uses LeetCode's public GraphQL endpoint, the one its profile pages read; no sign-in, and
 * only the username is sent.
 */
object LeetCode {
    private const val URL_GRAPHQL = "https://leetcode.com/graphql"
    private val io = Executors.newSingleThreadExecutor()
    private val USERNAME = Regex("^[A-Za-z0-9_-]{1,40}$")

    /** Calls [done] on a background thread: ok and a JSON array of {title, slug, at (epoch s)}, or a message. */
    fun recent(username: String, done: (ok: Boolean, text: String) -> Unit) {
        val user = username.trim()
        if (!USERNAME.matches(user)) return done(false, "That doesn't look like a LeetCode username.")
        io.execute {
            val r = runCatching { fetch(user) }
            r.fold({ done(true, it.toString()) }, { done(false, message(it)) })
        }
    }

    private class Missing : Exception()

    private fun fetch(user: String): JSONArray {
        val body = JSONObject()
            .put("query", "query recent(\$username: String!, \$limit: Int!) { recentAcSubmissionList(username: \$username, limit: \$limit) { title titleSlug timestamp } }")
            .put("variables", JSONObject().put("username", user).put("limit", 20))
        val c = URL(URL_GRAPHQL).openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 15_000
            c.readTimeout = 20_000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("Referer", "https://leetcode.com/u/$user/")
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            if (c.responseCode !in 200..299) throw IllegalStateException("HTTP ${c.responseCode}")
            val json = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
            val list = json.optJSONObject("data")?.optJSONArray("recentAcSubmissionList")
            if (list == null) {
                if (json.has("errors")) throw Missing()
                throw IllegalStateException("unexpected reply")
            }
            return parse(list)
        } finally {
            c.disconnect()
        }
    }

    /** One entry per problem (the latest accepted solution), newest first. */
    internal fun parse(list: JSONArray): JSONArray {
        val seen = HashSet<String>()
        val out = JSONArray()
        for (i in 0 until list.length()) {
            val s = list.optJSONObject(i) ?: continue
            val slug = s.optString("titleSlug").takeIf { it.isNotEmpty() } ?: continue
            if (!seen.add(slug)) continue
            out.put(JSONObject().put("title", s.optString("title", slug)).put("slug", slug).put("at", s.optString("timestamp").toLongOrNull() ?: 0L))
        }
        return out
    }

    private fun message(e: Throwable) = when (e) {
        is Missing -> "LeetCode has no public profile with that username."
        is java.net.UnknownHostException, is java.net.SocketTimeoutException, is java.net.ConnectException -> "Could not reach LeetCode. Check your connection."
        else -> "LeetCode didn't answer as expected (${e.message}). Try again later."
    }
}
