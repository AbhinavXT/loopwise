package com.abhinavxt.loopwise

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate

/**
 * Home screen widget: one due flashcard at a time. Tap to see the answer, then grade it.
 *
 * The cards come from the pages ([Reminders.saveStats], `cards`: the next due ones as
 * plain text). Grades are kept here and handed to the page the next time the app opens
 * ([takeGrades]), which reschedules the cards exactly as grading them in the app would.
 */
class CardWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, manager: AppWidgetManager, ids: IntArray) = refresh(ctx)

    override fun onReceive(ctx: Context, intent: Intent) {
        when (intent.action) {
            ACTION_FLIP -> { prefs(ctx).edit().putBoolean("flipped", true).apply(); refresh(ctx) }
            ACTION_GRADE -> { grade(ctx, intent.getStringExtra("id") ?: return, intent.getIntExtra("g", 2)); refresh(ctx) }
            else -> super.onReceive(ctx, intent)
        }
    }

    companion object {
        private const val PREFS = "card_widget"
        internal const val ACTION_FLIP = "com.abhinavxt.loopwise.CARD_FLIP"
        internal const val ACTION_GRADE = "com.abhinavxt.loopwise.CARD_GRADE"

        private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

        private fun grades(ctx: Context): JSONArray =
            runCatching { JSONArray(prefs(ctx).getString("grades", "[]")) }.getOrDefault(JSONArray())

        private fun grade(ctx: Context, id: String, g: Int) {
            val list = grades(ctx).put(JSONObject().put("id", id).put("g", g.coerceIn(0, 3)).put("at", LocalDate.now().toString()))
            prefs(ctx).edit().putString("grades", list.toString()).putBoolean("flipped", false).apply()
        }

        /** The grades made on the widget since the app last took them; clears them. */
        fun takeGrades(ctx: Context): String {
            val p = prefs(ctx)
            val g = p.getString("grades", "[]") ?: "[]"
            p.edit().remove("grades").apply()
            return g
        }

        /** Cards still to show: the due ones the pages sent, less those graded here. */
        internal fun remaining(ctx: Context): List<JSONObject> {
            val graded = grades(ctx).let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it)?.optString("id") }.toSet() }
            val cards = Reminders.widgetCards(ctx)
            return (0 until cards.length()).mapNotNull { cards.optJSONObject(it) }.filter { it.optString("id") !in graded }
        }

        fun refresh(ctx: Context) {
            val manager = AppWidgetManager.getInstance(ctx)
            val ids = manager.getAppWidgetIds(ComponentName(ctx, CardWidget::class.java))
            if (ids.isEmpty()) return
            val v = views(ctx)
            ids.forEach { manager.updateAppWidget(it, v) }
        }

        private fun views(ctx: Context): RemoteViews = RemoteViews(ctx.packageName, R.layout.widget_card).apply {
            val left = remaining(ctx)
            val card = left.firstOrNull()
            val flipped = card != null && prefs(ctx).getBoolean("flipped", false)
            val open = Reminders.openPage(ctx, "practice/", 30)
            setOnClickPendingIntent(R.id.c_head, open)
            if (card == null) {
                val known = Reminders.dueToday(ctx).known
                setTextViewText(R.id.c_head, "Flashcards")
                setTextViewText(R.id.c_front, if (known) "All done for now. Open Loopwise for new cards." else "Open Loopwise once to load your cards.")
                setViewVisibility(R.id.c_back, View.GONE)
                setViewVisibility(R.id.c_grades, View.GONE)
                setViewVisibility(R.id.c_show, View.VISIBLE)
                setTextViewText(R.id.c_show, "Open flashcards")
                setOnClickPendingIntent(R.id.c_show, open)
                setOnClickPendingIntent(R.id.c_body, open)
                return@apply
            }
            setTextViewText(R.id.c_head, "${card.optString("deck").ifEmpty { "Flashcards" }} · ${left.size} due")
            setTextViewText(R.id.c_front, card.optString("f"))
            setTextViewText(R.id.c_back, card.optString("b"))
            setViewVisibility(R.id.c_back, if (flipped) View.VISIBLE else View.GONE)
            setViewVisibility(R.id.c_show, if (flipped) View.GONE else View.VISIBLE)
            setViewVisibility(R.id.c_grades, if (flipped) View.VISIBLE else View.GONE)
            setTextViewText(R.id.c_show, "Show answer")
            val flip = broadcast(ctx, Intent(ctx, CardWidget::class.java).setAction(ACTION_FLIP), 40)
            setOnClickPendingIntent(R.id.c_show, flip)
            setOnClickPendingIntent(R.id.c_body, if (flipped) open else flip)
            listOf(R.id.c_g0, R.id.c_g1, R.id.c_g2, R.id.c_g3).forEachIndexed { g, view ->
                val i = Intent(ctx, CardWidget::class.java).setAction(ACTION_GRADE).putExtra("id", card.optString("id")).putExtra("g", g)
                setOnClickPendingIntent(view, broadcast(ctx, i, 41 + g))
            }
        }

        private fun broadcast(ctx: Context, i: Intent, request: Int) =
            PendingIntent.getBroadcast(ctx, request, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
}
