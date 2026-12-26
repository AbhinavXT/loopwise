package com.abhinavxt.loopwise

import android.app.NotificationManager
import android.content.Context

/**
 * Do Not Disturb while a mock round runs, when the user turns it on (Android asks them to
 * allow Loopwise to change Do Not Disturb first). The setting the phone had before the
 * round comes back when the round ends or pauses, or the next time the app starts if it
 * was closed mid-round. If the user changed Do Not Disturb themselves during the round,
 * theirs is kept.
 */
object QuietRounds {
    private const val PREFS = "quiet"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun nm(ctx: Context) = ctx.getSystemService(NotificationManager::class.java)

    fun wanted(ctx: Context) = prefs(ctx).getBoolean("on", false)
    fun allowed(ctx: Context) = nm(ctx).isNotificationPolicyAccessGranted

    fun setWanted(ctx: Context, on: Boolean) {
        prefs(ctx).edit().putBoolean("on", on).apply()
        if (!on) end(ctx)
    }

    /** A round started or resumed. */
    fun begin(ctx: Context) {
        if (!wanted(ctx) || !allowed(ctx) || prefs(ctx).contains("before")) return
        val nm = nm(ctx)
        val before = nm.currentInterruptionFilter
        if (before != NotificationManager.INTERRUPTION_FILTER_ALL) return   // already quiet: leave it alone
        runCatching { nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY) }.onSuccess {
            prefs(ctx).edit().putInt("before", before).apply()
        }
    }

    /** The round ended or paused, or the app closed. */
    fun end(ctx: Context) {
        val p = prefs(ctx)
        if (!p.contains("before")) return
        val before = p.getInt("before", NotificationManager.INTERRUPTION_FILTER_ALL)
        p.edit().remove("before").apply()
        val nm = nm(ctx)
        if (allowed(ctx) && nm.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_PRIORITY) {
            runCatching { nm.setInterruptionFilter(before) }
        }
    }
}
