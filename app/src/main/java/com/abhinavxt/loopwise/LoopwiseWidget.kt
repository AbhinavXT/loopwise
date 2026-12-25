package com.abhinavxt.loopwise

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.widget.RemoteViews

/**
 * Home screen widget: flashcards and re-solves due today, the study streak, and the days
 * to the next interview when one is set.
 * The numbers come from [Reminders.dueToday]; the pages refresh them whenever they
 * are opened, and the system redraws the widget every few hours so a new day's
 * forecast shows without opening the app.
 */
class LoopwiseWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, manager: AppWidgetManager, ids: IntArray) {
        ids.forEach { manager.updateAppWidget(it, views(ctx)) }
    }

    companion object {
        fun refresh(ctx: Context) {
            val manager = AppWidgetManager.getInstance(ctx)
            val ids = manager.getAppWidgetIds(ComponentName(ctx, LoopwiseWidget::class.java))
            if (ids.isNotEmpty()) ids.forEach { manager.updateAppWidget(it, views(ctx)) }
        }

        private fun views(ctx: Context): RemoteViews {
            val (cards, resolves, streak, known) = Reminders.dueToday(ctx)
            return RemoteViews(ctx.packageName, R.layout.widget).apply {
                setTextViewText(R.id.w_cards, if (known) "$cards" else "–")
                setTextViewText(R.id.w_cards_label, if (cards == 1) "card due" else "cards due")
                setTextViewText(R.id.w_resolves, if (known) "$resolves" else "–")
                setTextViewText(R.id.w_resolves_label, if (resolves == 1) "re-solve" else "re-solves")
                setTextViewText(R.id.w_streak, "$streak")
                val next = Reminders.nextInterview(ctx)
                setViewVisibility(R.id.w_interview_box, if (next != null) android.view.View.VISIBLE else android.view.View.GONE)
                if (next != null) {
                    setTextViewText(R.id.w_interview, if (next.days == 0L) "Today" else "${next.days}")
                    setTextViewText(R.id.w_interview_label, if (next.days == 0L) next.name else "${if (next.days == 1L) "day" else "days"} to ${next.name}")
                    setOnClickPendingIntent(R.id.w_interview_box, Reminders.openPage(ctx, "", 23))
                }
                setOnClickPendingIntent(R.id.w_cards_box, Reminders.openPage(ctx, "practice/", 20))
                setOnClickPendingIntent(R.id.w_resolves_box, Reminders.openPage(ctx, "practice/log/", 21))
                setOnClickPendingIntent(R.id.w_streak_box, Reminders.openPage(ctx, "", 22))
            }
        }
    }
}
