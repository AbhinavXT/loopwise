package com.abhinavxt.loopwise

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService

/**
 * Quick Settings tiles, also reachable from the lock screen: one tap opens today's
 * flashcards, or a 3-minute behavioural question with the timer running.
 * (Phones have no lock screen widgets; a tile is the lock screen shortcut Android offers.)
 */
abstract class PageTile(private val page: String, private val request: Int) : TileService() {
    abstract fun subtitle(): String

    override fun onStartListening() {
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            subtitle = subtitle()
            updateTile()
        }
    }

    @SuppressLint("StartActivityAndCollapseDeprecated")
    override fun onClick() {
        val intent = Intent(this, MainActivity::class.java)
            .setData(Uri.parse(MainActivity.HOME + page))
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val open = {
            if (Build.VERSION.SDK_INT >= 34) {
                startActivityAndCollapse(PendingIntent.getActivity(this, request, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            } else {
                @Suppress("DEPRECATION")
                startActivityAndCollapse(intent)
            }
        }
        // From the lock screen, unlock first.
        if (isLocked) unlockAndRun(open) else open()
    }
}

class CardsTile : PageTile("practice/?start", 40) {
    override fun subtitle(): String {
        val d = Reminders.dueToday(this)
        return when {
            !d.known -> "Open to see what's due"
            d.cards == 0 -> "All done today"
            else -> "${d.cards} due"
        }
    }
}

class QuestionTile : PageTile("behavioural/?practice", 41) {
    override fun subtitle() = "Answer one aloud"
}
