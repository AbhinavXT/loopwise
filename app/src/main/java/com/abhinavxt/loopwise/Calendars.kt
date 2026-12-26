package com.abhinavxt.loopwise

import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.provider.CalendarContract
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * The phone's calendar: interviews already in it (read, with the user's permission), and
 * new events (handed to the calendar app, which shows them for the user to save).
 */
object Calendars {
    private val INTERVIEW = Regex("""(?i)\b(interview|interviews|onsite|on-site|phone screen|tech(nical)? screen|recruiter (call|screen)|hiring manager|final round|loop)\b""")

    /** Events in the next 180 days whose title looks like an interview: [{title, date, time}]. */
    fun interviews(ctx: Context): JSONArray {
        val now = System.currentTimeMillis()
        val uri = CalendarContract.Instances.CONTENT_URI.buildUpon().also {
            ContentUris.appendId(it, now - 864e5.toLong())
            ContentUris.appendId(it, now + 180 * 864e5.toLong())
        }.build()
        val cols = arrayOf(CalendarContract.Instances.TITLE, CalendarContract.Instances.BEGIN, CalendarContract.Instances.ALL_DAY)
        val out = JSONArray()
        val seen = HashSet<String>()
        ctx.contentResolver.query(uri, cols, null, null, "${CalendarContract.Instances.BEGIN} ASC")?.use { c ->
            while (c.moveToNext()) {
                val title = c.getString(0)?.trim().orEmpty()
                if (!INTERVIEW.containsMatchIn(title)) continue
                val begin = c.getLong(1)
                val allDay = c.getInt(2) == 1
                // All-day events are stored at UTC midnight; timed ones in local time.
                val at = Instant.ofEpochMilli(begin).atZone(if (allDay) ZoneOffset.UTC else ZoneId.systemDefault())
                val date = at.toLocalDate()
                if (date.isBefore(LocalDate.now())) continue
                if (!seen.add("$title|$date")) continue
                out.put(JSONObject().put("title", title).put("date", date.toString()).put("time", if (allDay) "" else "%02d:%02d".format(at.hour, at.minute)))
            }
        }
        return out
    }

    /** {title, start (epoch ms), mins, details, allDay}: the calendar app's new-event screen. */
    fun insertIntent(json: String): Intent {
        val e = JSONObject(json)
        val start = e.getLong("start")
        val allDay = e.optBoolean("allDay")
        val end = start + if (allDay) 864e5.toLong() else e.optLong("mins", 60) * 60_000
        return Intent(Intent.ACTION_INSERT, CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.Events.TITLE, e.optString("title"))
            .putExtra(CalendarContract.Events.DESCRIPTION, e.optString("details"))
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, start)
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, end)
            .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, allDay)
    }
}
