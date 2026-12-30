package com.abhinavxt.loopwise

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.time.LocalDate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Runs on a device against the installed debug app: `./gradlew connectedDebugAndroidTest`.
 * The tests share the app's data with normal use, so whatever they change is put back.
 */
@RunWith(AndroidJUnit4::class)
class AppTest {
    private val ctx: Context = InstrumentationRegistry.getInstrumentation().targetContext
    private val reminders get() = ctx.getSharedPreferences("reminders", Context.MODE_PRIVATE)
    private var savedStats: String? = null
    private var savedProgress: String? = null

    @Before fun keep() {
        savedStats = reminders.getString("stats", null)
        savedProgress = File(ctx.filesDir, "progress.json").takeIf { it.exists() }?.readText()
    }

    @After fun putBack() {
        reminders.edit().apply { if (savedStats == null) remove("stats") else putString("stats", savedStats) }.commit()
        val f = File(ctx.filesDir, "progress.json")
        if (savedProgress == null) f.delete() else f.writeText(savedProgress!!)
    }

    private fun launch(intent: Intent): ActivityScenario<MainActivity> =
        ActivityScenario.launch(intent.setClass(ctx, MainActivity::class.java))

    /** Polls a JavaScript expression until it returns [expected] or 15 s pass; returns the last value. */
    private fun ActivityScenario<MainActivity>.waitFor(js: String, expected: String): String? {
        var last: String? = null
        repeat(60) {
            val latch = CountDownLatch(1)
            onActivity { it.evaluate("(() => { try { return $js } catch (e) { return null } })()") { r -> last = r; latch.countDown() } }
            latch.await(5, TimeUnit.SECONDS)
            if (last == expected) return last
            Thread.sleep(250)
        }
        return last
    }

    @Test fun deepLinkOpensThatPage() {
        launch(Intent(Intent.ACTION_VIEW, Uri.parse(MainActivity.HOME + "library/"))).use {
            assertEquals("\"/site/library/\"", it.waitFor("location.pathname", "\"/site/library/\""))
        }
    }

    @Test fun linksOutsideTheAppAreIgnored() {
        launch(Intent(Intent.ACTION_VIEW, Uri.parse("https://example.com/site/practice/"))).use {
            assertEquals("\"/site/\"", it.waitFor("location.pathname", "\"/site/\""))
        }
    }

    @Test fun sharedLeetCodeLinkFillsInTheProblemLog() {
        val share = Intent(Intent.ACTION_SEND).setType("text/plain")
            .putExtra(Intent.EXTRA_TEXT, "Two Sum - LeetCode https://leetcode.com/problems/two-sum/")
        launch(share).use {
            val url = "\"https://leetcode.com/problems/two-sum/\""
            assertEquals(url, it.waitFor("document.getElementById('p').value", url))
            // The course files Two Sum under a pattern: it is picked for you.
            val pattern = it.waitFor("LW_BANK.dsa.patterns.find(p => p.problems.some(x => x.slug === 'two-sum')).id === document.getElementById('pat').value", "true")
            assertEquals("true", pattern)
            // The query string is dropped, so a reload doesn't fill it in again.
            assertEquals("\"\"", it.waitFor("location.search", "\"\""))
        }
    }

    @Test fun pagesLoadTheAppScripts() {
        launch(Intent(Intent.ACTION_VIEW, Uri.parse(MainActivity.HOME))).use {
            assertEquals("true", it.waitFor("!!window.LWApp && !!document.getElementById('autob') && !!document.getElementById('plan')", "true"))
        }
    }

    @Test fun coursePageShowsOneSectionAndTheMenuListsTheLessons() {
        launch(Intent(Intent.ACTION_VIEW, Uri.parse(MainActivity.HOME + "system-design/#questions"))).use {
            val one = "[...document.querySelectorAll('main>section')].filter(s => s.offsetHeight).map(s => s.id).join()"
            assertEquals("\"questions\"", it.waitFor(one, "\"questions\""))
            assertEquals("true", it.waitFor("document.querySelectorAll('#side a[data-u]').length > 100", "true"))
            // The links app-links.js adds to the course's references stay out of the menu.
            assertEquals("true", it.waitFor("document.querySelectorAll('main a.app-lib').length > 0 && !document.querySelector('#side a.app-lib')", "true"))
            // Back closes the open menu and stays on the page.
            val open = "document.documentElement.classList.contains('drawer')"
            assertEquals("true", it.waitFor("($open || document.querySelector('.menu').click(), $open)", "true"))
            it.onActivity { a -> a.onBackPressedDispatcher.onBackPressed() }
            assertEquals("false", it.waitFor(open, "false"))
            assertEquals("\"#questions\"", it.waitFor("location.hash", "\"#questions\""))
        }
    }

    @Test fun mockPageLoadsItsDataAndTheAppTools() {
        launch(Intent(Intent.ACTION_VIEW, Uri.parse(MainActivity.HOME + "practice/mock/"))).use {
            val ready = "!!window.LWMock && !!window.LW?.rec && LW.P.name === 'android' && !!document.getElementById('wbTool') && !!document.getElementById('aiSet')" +
                " && !!document.getElementById('mquiet') && Object.keys(LW_MOCK_TESTS).length > LW_BANK.dsa.drills.length && LW_MOCK.debug.length > 0 && document.querySelectorAll('.mode').length === 10"
            assertEquals("true", it.waitFor(ready, "true"))
        }
    }

    @Test fun transcriberMeasuresTalkingAndSilences() {
        // 1 s of tone, 4 s of silence, 1 s of tone: a stand-in for speech with a long pause.
        val rate = 16000
        val pcm = ShortArray(rate * 6) { i -> if (i < rate || i >= rate * 5) (8000 * Math.sin(2 * Math.PI * 220 * i / rate)).toInt().toShort() else 0 }
        val f = File(ctx.cacheDir, "transcriber-test.wav")
        f.outputStream().use { o ->
            val b = java.nio.ByteBuffer.allocate(44 + pcm.size * 2).order(java.nio.ByteOrder.LITTLE_ENDIAN)
            b.put("RIFF".toByteArray()).putInt(36 + pcm.size * 2).put("WAVEfmt ".toByteArray()).putInt(16).putShort(1).putShort(1)
                .putInt(rate).putInt(rate * 2).putShort(2).putShort(16).put("data".toByteArray()).putInt(pcm.size * 2)
            pcm.forEach { b.putShort(it) }
            o.write(b.array())
        }
        val latch = CountDownLatch(1)
        var result: JSONObject? = null
        Transcriber.run(ctx, f) { result = it; latch.countDown() }
        assertTrue("transcriber finished", latch.await(150, TimeUnit.SECONDS))
        f.delete()
        val r = result!!
        assertEquals(6.0, r.getDouble("secs"), 0.1)
        assertEquals(2.0, r.getDouble("speechSecs"), 0.5)
        val silences = r.getJSONArray("silences")
        assertEquals(1, silences.length())
        assertEquals(1.0, silences.getJSONArray(0).getDouble(0), 0.4)   // starts after the first second
        assertEquals(4.0, silences.getJSONArray(0).getDouble(1), 0.5)   // and lasts about four
    }

    @Test fun autoBackupKeepsLatestAndDailyCopies() {
        val json = JSONObject().put("app", "loopwise-auto").put("v", 2).put("saved", "test")
            .put("data", JSONObject().put("lw-test", "1")).toString()
        val daily = File(ctx.filesDir, "backups/${LocalDate.now()}.json")
        // Pages opened by earlier tests can still save their own backup a moment later, so
        // save again if one lands on top, until ours stays.
        fun ours() = AutoBackup.latest(ctx) == json && daily.exists() && daily.readText() == json
        var stayed = false
        for (attempt in 0 until 5) {
            AutoBackup.save(ctx, json)
            repeat(40) { if (!ours()) Thread.sleep(100) }
            Thread.sleep(1500)
            if (ours()) { stayed = true; break }
        }
        assertTrue("backup and daily copy written", stayed)
        // Too big for a backup: refused rather than half-written.
        AutoBackup.save(ctx, "x".repeat(9 * 1024 * 1024))
        Thread.sleep(500)
        assertTrue("oversized backup refused", (AutoBackup.latest(ctx)?.length ?: 0) < 9 * 1024 * 1024)
        if (savedProgress != null) AutoBackup.save(ctx, savedProgress!!)
    }

    @Test fun weeklySummaryShowsTheWeek() {
        val today = LocalDate.now()
        val week = JSONObject().put("at", today.toString()).put("days", 4).put("reviews", 31).put("logged", 6).put("mocks", 1)
            .put("weakest", "Sliding window").put("next", "more Sliding window problems, and a mock round.")
        Reminders.saveStats(ctx, JSONObject().put("v", 2).put("week", week).toString())
        val nm = ctx.getSystemService(android.app.NotificationManager::class.java)
        if (!nm.areNotificationsEnabled()) return   // nothing to check without the permission
        Reminders.showWeekly(ctx)
        // The system posts it a moment later, longer when other tests have just posted some.
        var n: android.app.Notification? = null
        for (i in 0 until 20) { n = nm.activeNotifications.firstOrNull { it.id == 3 }?.notification; if (n != null) break; Thread.sleep(150) }
        assertTrue("weekly notification shown", n != null)
        assertEquals("Your week: 4 study days of 7", n!!.extras.getString(android.app.Notification.EXTRA_TITLE))
        val text = n.extras.getCharSequence(android.app.Notification.EXTRA_BIG_TEXT).toString()
        assertTrue(text, text.startsWith("31 cards reviewed, 6 problems logged, 1 mock round.") && text.contains("Weakest pattern: Sliding window."))
        nm.cancel(3)
    }

    @Test fun widgetNumbersComeFromTodaysEntry() {
        val today = LocalDate.now()
        val days = JSONArray()
        for (i in 0..7) days.put(JSONObject().put("d", today.plusDays(i.toLong()).toString()).put("cards", 10 + i).put("resolves", i))
        val stats = JSONObject().put("v", 2).put("streak", 5).put("lastActive", today.minusDays(1).toString()).put("days", days)
            .put("next", JSONObject().put("name", "Google").put("date", today.plusDays(12).toString()))
        Reminders.saveStats(ctx, stats.toString())
        assertEquals(DueToday(10, 0, 5, true), Reminders.dueToday(ctx))
        assertEquals(NextInterview("Google", 12), Reminders.nextInterview(ctx))

        // A streak whose last day was before yesterday has ended; a past interview is gone.
        stats.put("lastActive", today.minusDays(2).toString()).put("next", JSONObject().put("name", "Old").put("date", today.minusDays(1).toString()))
        Reminders.saveStats(ctx, stats.toString())
        assertEquals(0, Reminders.dueToday(ctx).streak)
        assertNull(Reminders.nextInterview(ctx))

        // Numbers sent a week ago don't cover today: unknown, not zero.
        val old = JSONArray().put(JSONObject().put("d", today.minusDays(9).toString()).put("cards", 3).put("resolves", 1))
        Reminders.saveStats(ctx, JSONObject().put("v", 2).put("days", old).toString())
        assertTrue(!Reminders.dueToday(ctx).known)
    }
}
