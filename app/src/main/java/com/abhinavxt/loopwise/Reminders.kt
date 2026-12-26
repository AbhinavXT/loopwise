package com.abhinavxt.loopwise

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.Calendar

/** What is due today, from the numbers the pages last sent. */
data class DueToday(val cards: Int, val resolves: Int, val streak: Int, val known: Boolean)

/** The nearest interview the user entered, and the days until it (0 = today). */
data class NextInterview(val name: String, val days: Long)

/**
 * Daily study reminder. The time and the latest "due" numbers live in
 * SharedPreferences; the pages send fresh numbers whenever they are opened, with a
 * forecast for the next days so the reminder and the widget stay right when the app
 * has not been opened today. Uses inexact alarms, so no exact-alarm permission is needed.
 */
object Reminders {
    private const val PREFS = "reminders"
    private const val CHANNEL = "daily"
    private const val REQUEST = 7
    private const val REQUEST_SNOOZE = 8
    const val ACTION_SNOOZE = "com.abhinavxt.loopwise.SNOOZE"
    private const val ACTION_SHOW = "com.abhinavxt.loopwise.REMIND"
    const val ACTION_WEEKLY = "com.abhinavxt.loopwise.WEEKLY"
    private const val REQUEST_WEEKLY = 9
    private const val NOTIFICATION_ID = 1
    private const val WEEKLY_ID = 3
    const val ACTION_EVENING = "com.abhinavxt.loopwise.EVENING"
    private const val REQUEST_EVENING = 15
    private const val EVENING_ID = 4
    private const val EVENING_HOUR = 20
    private const val EVENING_MINUTE = 30

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    /** "HH:MM", or "" when off. */
    fun time(ctx: Context): String = prefs(ctx).getString("time", "") ?: ""

    fun set(ctx: Context, hour: Int, minute: Int) {
        prefs(ctx).edit().putString("time", "%02d:%02d".format(hour, minute)).apply()
        schedule(ctx)
    }

    fun clear(ctx: Context) {
        prefs(ctx).edit().remove("time").apply()
        cancelLegacy(ctx)
        val am = ctx.getSystemService(AlarmManager::class.java)
        am.cancel(alarmIntent(ctx, ACTION_SHOW, REQUEST))
        am.cancel(alarmIntent(ctx, ACTION_SHOW, REQUEST_SNOOZE))
        am.cancel(alarmIntent(ctx, ACTION_EVENING, REQUEST_EVENING))
    }

    fun saveStats(ctx: Context, json: String) {
        prefs(ctx).edit().putString("stats", json).apply()
        LoopwiseWidget.refresh(ctx)
        CardWidget.refresh(ctx)
    }

    /** The next due flashcards, as plain text, for the card widget: [{id, deck, f, b}]. */
    fun widgetCards(ctx: Context): JSONArray = stats(ctx).optJSONArray("cards") ?: JSONArray()

    /** In the last 14 days before an interview, a mock round every other day: is one due today? */
    internal fun mockDue(ctx: Context, today: LocalDate = LocalDate.now()): Boolean {
        val next = nextInterview(ctx) ?: return false
        if (next.days > 14) return false
        val last = stats(ctx).optString("lastMock").takeIf { it.isNotEmpty() }?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
        return last == null || last.isBefore(today.minusDays(1))
    }

    private fun stats(ctx: Context): JSONObject =
        runCatching { JSONObject(prefs(ctx).getString("stats", "{}") ?: "{}") }.getOrDefault(JSONObject())

    /** The nearest interview today or later, from the dates entered on the home page. */
    fun nextInterview(ctx: Context): NextInterview? {
        val n = stats(ctx).optJSONObject("next") ?: return null
        val date = runCatching { LocalDate.parse(n.optString("date")) }.getOrNull() ?: return null
        val days = ChronoUnit.DAYS.between(LocalDate.now(), date)
        return if (days < 0) null else NextInterview(n.optString("name").ifEmpty { "your interview" }, days)
    }

    /**
     * Today's numbers. The pages send `days`: one entry per day for the coming week, so
     * the counts are right even if the app was last opened a few days ago.
     */
    fun dueToday(ctx: Context): DueToday {
        val s = stats(ctx)
        val today = LocalDate.now()
        val todayIso = today.toString()
        // Streak: still alive if the last study day was today or yesterday.
        val last = s.optString("lastActive").takeIf { it.isNotEmpty() }?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
        val streak = if (last != null && !last.isBefore(today.minusDays(1))) s.optInt("streak") else 0
        val days = s.optJSONArray("days")
        if (days != null) {
            for (i in 0 until days.length()) {
                val d = days.optJSONObject(i) ?: continue
                if (d.optString("d") == todayIso) return DueToday(d.optInt("cards"), d.optInt("resolves"), streak, true)
            }
            return DueToday(0, 0, streak, false)
        }
        // Numbers from version 1.1 pages: only valid on the day they were sent.
        return DueToday(s.optInt("cards"), s.optInt("resolves"), s.optInt("streak"), s.has("cards"))
    }

    /** (Re)arm the alarm from the saved time. Called after setting it and after a reboot. */
    fun schedule(ctx: Context) {
        cancelLegacy(ctx)
        scheduleWeekly(ctx)
        val t = time(ctx).split(":").mapNotNull { it.toIntOrNull() }
        if (t.size != 2) return
        val next = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, t[0]); set(Calendar.MINUTE, t[1]); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
        }
        ctx.getSystemService(AlarmManager::class.java).setInexactRepeating(
            AlarmManager.RTC_WAKEUP, next.timeInMillis, AlarmManager.INTERVAL_DAY, alarmIntent(ctx, ACTION_SHOW, REQUEST),
        )
        scheduleEvening(ctx, t[0] * 60 + t[1])
    }

    /**
     * The evening streak nudge, at 20:30, when the daily reminder is on and set earlier in
     * the day. It shows only if there is a streak and nothing was studied yet today.
     */
    private fun scheduleEvening(ctx: Context, reminderMinute: Int) {
        val am = ctx.getSystemService(AlarmManager::class.java)
        val pi = alarmIntent(ctx, ACTION_EVENING, REQUEST_EVENING)
        if (reminderMinute >= EVENING_HOUR * 60 + EVENING_MINUTE - 60) { am.cancel(pi); return }
        val next = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, EVENING_HOUR); set(Calendar.MINUTE, EVENING_MINUTE); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
            if (timeInMillis <= System.currentTimeMillis()) add(Calendar.DAY_OF_YEAR, 1)
        }
        am.setInexactRepeating(AlarmManager.RTC_WAKEUP, next.timeInMillis, AlarmManager.INTERVAL_DAY, pi)
    }

    /** Text for the evening nudge, or null when there is nothing to save. */
    internal fun eveningText(ctx: Context, today: LocalDate = LocalDate.now()): Pair<String, String>? {
        val s = stats(ctx)
        val last = s.optString("lastActive").takeIf { it.isNotEmpty() }?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: return null
        if (last != today.minusDays(1)) return null   // studied today already, or the streak is gone
        val streak = s.optInt("streak")
        if (streak < 2) return null
        val (cards, resolves, _, _) = dueToday(ctx)
        val quick = when {
            cards > 0 -> "Five flashcards are enough to keep it."
            resolves > 0 -> "One re-solve is enough to keep it."
            else -> "One flashcard or one problem is enough to keep it."
        }
        return "Your $streak-day streak ends at midnight" to quick
    }

    fun showEvening(ctx: Context) {
        if (time(ctx).isEmpty()) return
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val (title, text) = eveningText(ctx) ?: return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Daily study reminder", NotificationManager.IMPORTANCE_DEFAULT))
        val n = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_loop)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(openPage(ctx, "practice/", 16))
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(ctx).notify(EVENING_ID, n)
    }

    /** Version 1.1 armed the alarm with an intent without an action; drop it so it can't fire twice. */
    private fun cancelLegacy(ctx: Context) {
        val old = PendingIntent.getBroadcast(
            ctx, REQUEST, Intent(ctx, ReminderReceiver::class.java),
            PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE,
        ) ?: return
        ctx.getSystemService(AlarmManager::class.java).cancel(old)
        old.cancel()
    }

    // ---- weekly summary (Sundays at 18:00, or at the daily reminder's time) ----

    fun weeklyOn(ctx: Context) = prefs(ctx).getBoolean("weekly", false)

    fun setWeekly(ctx: Context, on: Boolean) {
        prefs(ctx).edit().putBoolean("weekly", on).apply()
        if (on) scheduleWeekly(ctx)
        else ctx.getSystemService(AlarmManager::class.java).cancel(alarmIntent(ctx, ACTION_WEEKLY, REQUEST_WEEKLY))
    }

    /**
     * One alarm at a time, each arming the next when it fires: a weekly repeating alarm
     * may come up to five days late, which would make a "Sunday" summary arrive any day.
     */
    fun scheduleWeekly(ctx: Context) {
        if (!weeklyOn(ctx)) return
        val t = time(ctx).split(":").mapNotNull { it.toIntOrNull() }.takeIf { it.size == 2 } ?: listOf(18, 0)
        val next = Calendar.getInstance().apply {
            set(Calendar.DAY_OF_WEEK, Calendar.SUNDAY)
            set(Calendar.HOUR_OF_DAY, t[0]); set(Calendar.MINUTE, t[1]); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
            while (timeInMillis <= System.currentTimeMillis()) add(Calendar.WEEK_OF_YEAR, 1)
        }
        ctx.getSystemService(AlarmManager::class.java).setWindow(
            AlarmManager.RTC_WAKEUP, next.timeInMillis, AlarmManager.INTERVAL_HOUR, alarmIntent(ctx, ACTION_WEEKLY, REQUEST_WEEKLY),
        )
    }

    fun showWeekly(ctx: Context) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        ctx.getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel("weekly", "Weekly summary", NotificationManager.IMPORTANCE_DEFAULT))
        val w = stats(ctx).optJSONObject("week")
        val at = w?.optString("at")?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
        val fresh = w != null && at != null && !at.isBefore(LocalDate.now().minusDays(7))
        val plural = { n: Int, one: String -> "$n $one${if (n == 1) "" else "s"}" }
        val title: String
        val text: String
        if (fresh && w != null) {
            val days = w.optInt("days")
            title = if (days > 0) "Your week: ${plural(days, "study day")} of 7" else "No study days this week"
            text = buildList {
                add("${plural(w.optInt("reviews"), "card")} reviewed, ${plural(w.optInt("logged"), "problem")} logged, ${plural(w.optInt("mocks"), "mock round")}.")
                w.optString("weakest").takeIf { it.isNotEmpty() }?.let { add("Weakest pattern: $it.") }
                nextInterview(ctx)?.let { add("${plural(it.days.toInt(), "day")} to ${it.name}.") }
                w.optString("next").takeIf { it.isNotEmpty() }?.let { add("Next week: $it") }
            }.joinToString(" ")
        } else {
            title = "Your week in Loopwise"
            text = "Open Loopwise to see this week's progress and plan the next one."
        }
        val n = NotificationCompat.Builder(ctx, "weekly")
            .setSmallIcon(R.drawable.ic_stat_loop)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(openPage(ctx, "practice/stats/", 14))
            .setAutoCancel(true)
            .build()
        NotificationManagerCompat.from(ctx).notify(WEEKLY_ID, n)
    }

    /** Remind again in an hour (from the notification's Snooze button). */
    fun snooze(ctx: Context) {
        NotificationManagerCompat.from(ctx).cancel(NOTIFICATION_ID)
        // A 10-minute window keeps "1 hour" close to an hour without the exact-alarm permission.
        ctx.getSystemService(AlarmManager::class.java).setWindow(
            AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 60 * 60 * 1000L, 10 * 60 * 1000L,
            alarmIntent(ctx, ACTION_SHOW, REQUEST_SNOOZE),
        )
    }

    private fun alarmIntent(ctx: Context, action: String, request: Int): PendingIntent = PendingIntent.getBroadcast(
        ctx, request, Intent(ctx, ReminderReceiver::class.java).setAction(action),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** Opens a page of the app, e.g. "practice/". */
    fun openPage(ctx: Context, page: String, request: Int): PendingIntent = PendingIntent.getActivity(
        ctx, request,
        Intent(ctx, MainActivity::class.java).setData(Uri.parse(MainActivity.HOME + page)).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /**
     * The daily reminder: title, text and the page a tap opens. It names what is due,
     * counts down in the last two weeks before an interview (with the mock round when one
     * is due), and suggests the weakest pattern when nothing is due.
     */
    internal fun daily(ctx: Context): Triple<String, String, String> {
        val (cards, resolves, streak, known) = dueToday(ctx)
        val next = nextInterview(ctx)
        val stretch = next != null && next.days <= 14
        val mock = mockDue(ctx)
        val parts = buildList {
            if (mock) add("a mock round")
            if (resolves > 0) add("$resolves re-solve${if (resolves == 1) "" else "s"}")
            if (cards > 0) add("$cards flashcard${if (cards == 1) "" else "s"}")
        }
        val title = when {
            next != null && stretch && next.days == 0L -> "Interview day: ${next.name}"
            next != null && stretch -> "${next.days} day${if (next.days == 1L) "" else "s"} to ${next.name}"
            streak > 0 -> "Keep your $streak-day streak going"
            else -> "Time for today's interview prep"
        }
        val weakest = stats(ctx).optJSONObject("week")?.optString("weakest").orEmpty()
        val list = when (parts.size) { 0 -> ""; 1 -> parts[0]; else -> parts.dropLast(1).joinToString(", ") + " and " + parts.last() }
        val text = when {
            next != null && stretch && next.days == 0L -> "Good luck. Skim your stories and numbers; no new problems today."
            parts.isNotEmpty() -> "Today: $list."
            stretch -> "Nothing due. Review your stories and run through your numbers."
            known && weakest.isNotEmpty() -> "Nothing due. Try a new $weakest problem: it's your weakest pattern."
            known -> "Nothing due. A new problem or a mock round is a good use of today."
            else -> "Open Loopwise for this week's plan."
        }
        // Tapping goes straight to the work that is due.
        val target = when {
            mock -> "practice/mock/"
            resolves > 0 -> "practice/log/"
            cards > 0 -> "practice/"
            else -> ""
        }
        return Triple(title, text, target)
    }

    fun show(ctx: Context) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Daily study reminder", NotificationManager.IMPORTANCE_DEFAULT))

        val (title, text, target) = daily(ctx)
        val (cards, resolves, _, _) = dueToday(ctx)

        val b = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_loop)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(openPage(ctx, target, 10))
            .setAutoCancel(true)
        b.setStyle(NotificationCompat.BigTextStyle().bigText(text))
        if (mockDue(ctx)) b.addAction(0, "Mock round", openPage(ctx, "practice/mock/", 17))
        if (cards > 0) b.addAction(0, "Review cards", openPage(ctx, "practice/", 11))
        if (resolves > 0) b.addAction(0, "Re-solve", openPage(ctx, "practice/log/", 12))
        b.addAction(
            0, "Snooze 1 hour",
            PendingIntent.getBroadcast(
                ctx, 13, Intent(ctx, ReminderReceiver::class.java).setAction(ACTION_SNOOZE),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            ),
        )
        NotificationManagerCompat.from(ctx).notify(NOTIFICATION_ID, b.build())
    }
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> Reminders.schedule(ctx)
            Reminders.ACTION_EVENING -> Reminders.showEvening(ctx)
            Reminders.ACTION_SNOOZE -> Reminders.snooze(ctx)
            Reminders.ACTION_WEEKLY -> { Reminders.showWeekly(ctx); Reminders.scheduleWeekly(ctx) }
            else -> Reminders.show(ctx)
        }
    }
}
