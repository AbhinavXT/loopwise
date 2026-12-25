package com.abhinavxt.loopwise

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.Calendar

/**
 * Daily study reminder. The time and the latest "due today" numbers live in
 * SharedPreferences; the home page sends fresh numbers whenever it is opened.
 * Uses an inexact daily alarm, so no exact-alarm permission is needed.
 */
object Reminders {
    private const val PREFS = "reminders"
    private const val CHANNEL = "daily"
    private const val REQUEST = 7

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** "HH:MM", or "" when off. */
    fun time(ctx: Context): String = prefs(ctx).getString("time", "") ?: ""

    fun set(ctx: Context, hour: Int, minute: Int) {
        prefs(ctx).edit().putString("time", "%02d:%02d".format(hour, minute)).apply()
        schedule(ctx)
    }

    fun clear(ctx: Context) {
        prefs(ctx).edit().remove("time").apply()
        ctx.getSystemService(AlarmManager::class.java).cancel(alarmIntent(ctx))
    }

    fun saveStats(ctx: Context, json: String) {
        prefs(ctx).edit().putString("stats", json).apply()
    }

    /** (Re)arm the alarm from the saved time. Called after setting it and after a reboot. */
    fun schedule(ctx: Context) {
        val t = time(ctx).split(":").mapNotNull { it.toIntOrNull() }
        if (t.size != 2) return
        val next = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, t[0]); set(Calendar.MINUTE, t[1]); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
        }
        ctx.getSystemService(AlarmManager::class.java).setInexactRepeating(
            AlarmManager.RTC_WAKEUP, next.timeInMillis, AlarmManager.INTERVAL_DAY, alarmIntent(ctx),
        )
    }

    private fun alarmIntent(ctx: Context): PendingIntent = PendingIntent.getBroadcast(
        ctx, REQUEST, Intent(ctx, ReminderReceiver::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    fun show(ctx: Context) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Daily study reminder", NotificationManager.IMPORTANCE_DEFAULT))

        val s = runCatching { JSONObject(prefs(ctx).getString("stats", "{}") ?: "{}") }.getOrDefault(JSONObject())
        val cards = s.optInt("cards"); val resolves = s.optInt("resolves"); val streak = s.optInt("streak")
        val parts = buildList {
            if (cards > 0) add("$cards flashcard${if (cards == 1) "" else "s"}")
            if (resolves > 0) add("$resolves re-solve${if (resolves == 1) "" else "s"}")
        }
        val title = if (streak > 0) "Keep your $streak-day streak going" else "Time for today's interview prep"
        val text = if (parts.isEmpty()) "Open Loopwise for this week's plan." else parts.joinToString(" and ") + " due today."

        val open = PendingIntent.getActivity(
            ctx, 0, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_loop)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(ctx).notify(1, n)
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> Reminders.schedule(ctx)
            else -> Reminders.show(ctx)
        }
    }
}
