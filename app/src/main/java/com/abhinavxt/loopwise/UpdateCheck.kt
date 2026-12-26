package com.abhinavxt.loopwise

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/** A newer release on GitHub. */
data class Release(val version: String, val pageUrl: String, val apkUrl: String?, val notes: String)

/**
 * Checks the repository's latest GitHub release, at most once a day on app start (or
 * when asked from the home page). The request carries no user data: it is a plain
 * GET of the public releases API.
 */
object UpdateCheck {
    private const val API = "https://api.github.com/repos/AbhinavXT/loopwise/releases/latest"
    private const val PREFS = "updates"
    private const val DAY = 24 * 60 * 60 * 1000L
    private val io = Executors.newSingleThreadExecutor()

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /**
     * True when Google Play installed the app. Play's policy forbids updating a Play app
     * any other way, so the GitHub check and its "Download" button are off for those
     * installs, and Play updates the app instead.
     */
    fun fromPlay(ctx: Context): Boolean = runCatching {
        ctx.packageManager.getInstallSourceInfo(ctx.packageName).installingPackageName == "com.android.vending"
    }.getOrDefault(false)

    fun currentVersion(ctx: Context): String =
        runCatching { ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName }.getOrNull() ?: "0"

    /**
     * Calls [done] on a background thread with the newer release, or null when the app is
     * up to date (or the check failed: [failed] is then true). A daily check skips a
     * version the user chose to skip; [manual] checks always report.
     */
    fun check(ctx: Context, manual: Boolean, done: (release: Release?, failed: Boolean) -> Unit) {
        val app = ctx.applicationContext
        val p = prefs(app)
        if (fromPlay(app)) return
        if (!manual && System.currentTimeMillis() - p.getLong("checkedAt", 0) < DAY) return
        io.execute {
            val result = runCatching { fetch() }
            p.edit().putLong("checkedAt", System.currentTimeMillis()).apply()
            val r = result.getOrNull()
            if (r == null) return@execute done(null, true)
            val newer = isNewer(r.version, currentVersion(app))
            val skipped = !manual && p.getString("skipped", null) == r.version
            done(if (newer && !skipped) r else null, false)
        }
    }

    fun skip(ctx: Context, version: String) = prefs(ctx).edit().putString("skipped", version).apply()

    private fun fetch(): Release {
        val c = (URL(API).openConnection() as HttpURLConnection).apply {
            connectTimeout = 10_000
            readTimeout = 10_000
            setRequestProperty("Accept", "application/vnd.github+json")
            setRequestProperty("User-Agent", "Loopwise-Android")
        }
        try {
            check(c.responseCode == 200) { "HTTP ${c.responseCode}" }
            val j = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
            val assets = j.optJSONArray("assets")
            var apk: String? = null
            if (assets != null) for (i in 0 until assets.length()) {
                val a = assets.getJSONObject(i)
                if (a.optString("name").endsWith(".apk")) { apk = a.optString("browser_download_url"); break }
            }
            return Release(
                version = j.getString("tag_name").removePrefix("v"),
                pageUrl = j.optString("html_url"),
                apkUrl = apk,
                notes = j.optString("body").take(600),
            )
        } finally {
            c.disconnect()
        }
    }

    /** "1.10" > "1.9" > "1.2.1" > "1.2". Non-numeric parts count as 0. */
    fun isNewer(remote: String, local: String): Boolean {
        val r = remote.split('.').map { it.takeWhile(Char::isDigit).toIntOrNull() ?: 0 }
        val l = local.split('.').map { it.takeWhile(Char::isDigit).toIntOrNull() ?: 0 }
        for (i in 0 until maxOf(r.size, l.size)) {
            val a = r.getOrElse(i) { 0 }
            val b = l.getOrElse(i) { 0 }
            if (a != b) return a > b
        }
        return false
    }
}
