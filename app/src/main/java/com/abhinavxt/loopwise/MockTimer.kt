package com.abhinavxt.loopwise

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

/**
 * While a mock interview round runs, an ongoing notification shows the round, the
 * current phase and a running clock, so the timer is visible from other apps (an
 * editor, a whiteboard). The page reports its state through LoopwiseApp.mockState.
 */
object MockTimer {
    private const val CHANNEL = "mock"
    private const val ID = 2

    fun update(ctx: Context, json: String) {
        val s = runCatching { JSONObject(json) }.getOrNull() ?: return
        if (!s.optBoolean("running")) return stop(ctx)
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        ctx.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Mock interview timer", NotificationManager.IMPORTANCE_LOW),
        )
        val paused = s.optBoolean("paused")
        val elapsed = s.optLong("elapsed").coerceAtLeast(0)
        val phase = s.optString("phase")
        val next = s.optString("next")
        val text = buildString {
            append(phase.ifEmpty { "Round running" })
            if (paused) append(" · paused at %d:%02d".format(elapsed / 60, elapsed % 60))
            if (next.isNotEmpty()) append(" · next: ").append(next)
        }
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_loop)
            .setContentTitle(s.optString("title").ifEmpty { "Mock interview" })
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setContentIntent(Reminders.openPage(ctx, "practice/mock/", 30))
            .apply {
                if (!paused) {
                    setUsesChronometer(true)
                    setShowWhen(true)
                    setWhen(System.currentTimeMillis() - elapsed * 1000)
                } else {
                    setShowWhen(false)
                }
            }
            .build()
        NotificationManagerCompat.from(ctx).notify(ID, n)
    }

    fun stop(ctx: Context) = NotificationManagerCompat.from(ctx).cancel(ID)
}
