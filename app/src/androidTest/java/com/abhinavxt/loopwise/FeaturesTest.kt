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
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalDate
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Reminders, the card widget, LeetCode import parsing and the Claude request, on a device.
 * Like AppTest, it puts back what it changes.
 */
@RunWith(AndroidJUnit4::class)
class FeaturesTest {
    private val ctx: Context = InstrumentationRegistry.getInstrumentation().targetContext
    private val reminders get() = ctx.getSharedPreferences("reminders", Context.MODE_PRIVATE)
    private val widget get() = ctx.getSharedPreferences("card_widget", Context.MODE_PRIVATE)
    private var saved: Map<String, String?> = emptyMap()
    private val today = LocalDate.now()

    @Before fun keep() {
        // A page closed by an earlier test sends its numbers once more as it goes; let that
        // land first, or it can overwrite the numbers a test sets (seen on CI).
        var last = reminders.getString("stats", null)
        var stableSince = System.currentTimeMillis()
        val until = stableSince + 10_000
        while (System.currentTimeMillis() < until && System.currentTimeMillis() - stableSince < 1500) {
            Thread.sleep(100)
            val now = reminders.getString("stats", null)
            if (now != last) { last = now; stableSince = System.currentTimeMillis() }
        }
        saved = mapOf("stats" to reminders.getString("stats", null), "time" to reminders.getString("time", null), "grades" to widget.getString("grades", null))
    }

    @After fun putBack() {
        reminders.edit().apply {
            saved["stats"]?.let { putString("stats", it) } ?: remove("stats")
            saved["time"]?.let { putString("time", it) } ?: remove("time")
        }.commit()
        widget.edit().apply { saved["grades"]?.let { putString("grades", it) } ?: remove("grades") }.commit()
    }

    private fun stats(o: JSONObject) = reminders.edit().putString("stats", o.toString()).commit()
    private fun day(cards: Int, resolves: Int) = JSONArray().put(JSONObject().put("d", today.toString()).put("cards", cards).put("resolves", resolves))

    @Test fun dailyReminderCountsDownAndNamesTheMockRound() {
        stats(JSONObject().put("days", day(5, 2)).put("streak", 3).put("lastActive", today.minusDays(1).toString())
            .put("lastMock", today.minusDays(3).toString()).put("next", JSONObject().put("name", "Google").put("date", today.plusDays(5).toString())))
        val (title, text, target) = Reminders.daily(ctx)
        assertEquals("5 days to Google", title)
        assertEquals("Today: a mock round, 2 re-solves and 5 flashcards.", text)
        assertEquals("practice/mock/", target)
    }

    @Test fun mockRoundsAreEveryOtherDayInTheFinalStretch() {
        val base = JSONObject().put("days", day(0, 0)).put("next", JSONObject().put("name", "Meta").put("date", today.plusDays(10).toString()))
        stats(JSONObject(base.toString()).put("lastMock", today.minusDays(1).toString()))
        assertFalse(Reminders.mockDue(ctx))
        stats(JSONObject(base.toString()).put("lastMock", today.minusDays(2).toString()))
        assertTrue(Reminders.mockDue(ctx))
        // Further out than two weeks: no mock schedule.
        stats(JSONObject().put("days", day(0, 0)).put("next", JSONObject().put("name", "Meta").put("date", today.plusDays(30).toString())))
        assertFalse(Reminders.mockDue(ctx))
    }

    @Test fun nothingDueSuggestsTheWeakestPattern() {
        stats(JSONObject().put("days", day(0, 0)).put("week", JSONObject().put("weakest", "Sliding window")))
        assertEquals("Nothing due. Try a new Sliding window problem: it's your weakest pattern.", Reminders.daily(ctx).second)
    }

    @Test fun eveningNudgeOnlyWhenTheStreakIsAtRisk() {
        stats(JSONObject().put("days", day(4, 0)).put("streak", 6).put("lastActive", today.minusDays(1).toString()))
        assertEquals("Your 6-day streak ends at midnight" to "Five flashcards are enough to keep it.", Reminders.eveningText(ctx))
        stats(JSONObject().put("days", day(4, 0)).put("streak", 7).put("lastActive", today.toString()))
        assertNull(Reminders.eveningText(ctx))       // studied today
        stats(JSONObject().put("days", day(4, 0)).put("streak", 6).put("lastActive", today.minusDays(3).toString()))
        assertNull(Reminders.eveningText(ctx))       // the streak is already gone
    }

    @Test fun cardWidgetSkipsGradedCardsAndHandsOverTheGrades() {
        widget.edit().remove("grades").commit()
        val cards = JSONArray().put(JSONObject().put("id", "a:1").put("f", "Q1").put("b", "A1")).put(JSONObject().put("id", "a:2").put("f", "Q2").put("b", "A2"))
        stats(JSONObject().put("days", day(2, 0)).put("cards", cards))
        assertEquals(listOf("a:1", "a:2"), CardWidget.remaining(ctx).map { it.getString("id") })
        CardWidget().onReceive(ctx, Intent(ctx, CardWidget::class.java).setAction(CardWidget.ACTION_GRADE).putExtra("id", "a:1").putExtra("g", 3))
        assertEquals(listOf("a:2"), CardWidget.remaining(ctx).map { it.getString("id") })
        val g = JSONArray(CardWidget.takeGrades(ctx))
        assertEquals(1, g.length())
        assertEquals("a:1", g.getJSONObject(0).getString("id"))
        assertEquals(3, g.getJSONObject(0).getInt("g"))
        assertEquals("[]", CardWidget.takeGrades(ctx))
    }

    @Test fun leetCodeKeepsTheLatestSolutionOfEachProblem() {
        val list = JSONArray()
            .put(JSONObject().put("title", "Two Sum").put("titleSlug", "two-sum").put("timestamp", "1767000000"))
            .put(JSONObject().put("title", "Two Sum").put("titleSlug", "two-sum").put("timestamp", "1766000000"))
            .put(JSONObject().put("title", "LRU Cache").put("titleSlug", "lru-cache").put("timestamp", "1765000000"))
        val out = LeetCode.parse(list)
        assertEquals(2, out.length())
        assertEquals("two-sum", out.getJSONObject(0).getString("slug"))
        assertEquals(1767000000L, out.getJSONObject(0).getLong("at"))
    }

    @Test fun claudeRequestCarriesTurnsImageEffortAndSchema() {
        val schema = JSONObject().put("type", "object").put("additionalProperties", false)
            .put("properties", JSONObject().put("q", JSONObject().put("type", "string"))).put("required", JSONArray().put("q"))
        val p = AiInterviewer.params(JSONObject().put("system", "s").put("effort", "high").put("image", "iVBORw0KGgo=").put("schema", schema)
            .put("messages", JSONArray().put(JSONObject().put("role", "user").put("text", "q1"))
                .put(JSONObject().put("role", "assistant").put("text", "a1")).put(JSONObject().put("role", "user").put("text", "q2"))))
        assertEquals("claude-opus-5-6", p.model().asString())
        assertEquals(listOf("user", "assistant", "user"), p.messages().map { it.role().asString() })
        val out = p.outputConfig().get()
        assertEquals("high", out.effort().get().asString())
        assertTrue(out.format().isPresent)
        // The image goes on the last user turn only.
        assertTrue(p.messages().last().content().get().isContentBlockParams())
        assertFalse(p.messages().first().content().get().isContentBlockParams())
    }

    @Test fun geminiAndOpenAiRequestsCarryTurnsImageAndSchema() {
        val schema = JSONObject().put("type", "object").put("properties", JSONObject().put("q", JSONObject().put("type", "string")))
        val p = JSONObject().put("system", "s").put("image", "iVBORw0KGgo=").put("schema", schema).put("maxTokens", 3000)
            .put("messages", JSONArray().put(JSONObject().put("role", "user").put("text", "q1"))
                .put(JSONObject().put("role", "assistant").put("text", "a1")).put(JSONObject().put("role", "user").put("text", "q2")))
        val g = AiInterviewer.geminiBody(p)
        val contents = g.getJSONArray("contents")
        assertEquals(listOf("user", "model", "user"), (0 until contents.length()).map { contents.getJSONObject(it).getString("role") })
        // The image goes on the last user turn only, before its text.
        assertTrue(contents.getJSONObject(2).getJSONArray("parts").getJSONObject(0).has("inlineData"))
        assertEquals(1, contents.getJSONObject(0).getJSONArray("parts").length())
        val gen = g.getJSONObject("generationConfig")
        assertEquals("application/json", gen.getString("responseMimeType"))
        assertTrue(gen.has("responseJsonSchema"))
        assertFalse(AiInterviewer.geminiBody(p, withSchema = false).getJSONObject("generationConfig").has("responseJsonSchema"))
        assertTrue(g.getJSONObject("systemInstruction").toString().contains("JSON Schema"))

        val o = AiInterviewer.openAiBody(p, "m", withImage = true, json = true)
        val msgs = o.getJSONArray("messages")
        assertEquals(listOf("system", "user", "assistant", "user"), (0 until msgs.length()).map { msgs.getJSONObject(it).getString("role") })
        assertTrue(msgs.getJSONObject(3).get("content") is JSONArray)
        assertEquals("json_object", o.getJSONObject("response_format").getString("type"))
        assertEquals(3000, o.getInt("max_tokens"))
        val plainBody = AiInterviewer.openAiBody(p, "m", withImage = false, json = false)
        assertTrue(plainBody.getJSONArray("messages").getJSONObject(3).get("content") is String)
        assertFalse(plainBody.has("response_format"))
    }

    @Test fun aiProviderConfigKeepsKeysApart() {
        val prefs = ctx.getSharedPreferences("ai", android.content.Context.MODE_PRIVATE)
        val saved = prefs.all.toMap()
        try {
            prefs.edit().clear().commit()
            assertFalse(AiInterviewer.configured(ctx))
            AiInterviewer.setConfig(ctx, """{"provider":"gemini"}""")
            AiInterviewer.setKey(ctx, "AIza-test-key-0123456789")
            assertTrue(AiInterviewer.configured(ctx))
            assertEquals("Gemini", AiInterviewer.providerName(ctx))
            val c = JSONObject(AiInterviewer.config(ctx))
            assertEquals("gemini", c.getString("provider"))
            assertTrue(c.getJSONObject("has").getBoolean("gemini"))
            assertFalse(c.getJSONObject("has").getBoolean("claude"))
            assertFalse(c.toString().contains("AIza"))   // the page never sees a key
            // OpenAI-compatible needs a base URL and a model before it is ready.
            AiInterviewer.setConfig(ctx, """{"provider":"openai"}""")
            AiInterviewer.setKey(ctx, "sk-or-test")
            assertFalse(AiInterviewer.configured(ctx))
            AiInterviewer.setConfig(ctx, """{"provider":"openai","base":"https://openrouter.ai/api/v1","model":"some/model:free"}""")
            assertTrue(AiInterviewer.configured(ctx))
            assertEquals("OpenRouter", AiInterviewer.providerName(ctx))
        } finally {
            prefs.edit().clear().apply {
                saved.forEach { (k, v) -> if (v is String) putString(k, v) }
            }.commit()
        }
    }

    @Test fun widgetGradesAreAppliedByThePages() {
        ActivityScenario.launch<MainActivity>(Intent(Intent.ACTION_VIEW, Uri.parse(MainActivity.HOME + "practice/")).setClass(ctx, MainActivity::class.java)).use { s ->
            fun eval(js: String): String? {
                var r: String? = null
                val latch = CountDownLatch(1)
                s.onActivity { it.evaluate("(() => { try { return $js } catch (e) { return null } })()") { v -> r = v; latch.countDown() } }
                latch.await(5, TimeUnit.SECONDS)
                return r
            }
            fun waitFor(js: String, expected: String): String? {
                var last: String? = null
                for (i in 0 until 60) { last = eval(js); if (last == expected) break; Thread.sleep(250) }
                return last
            }
            assertEquals("true", waitFor("!!window.LW && LW.decks().length > 0 && !!window.LWApp", "true"))
            // A card nobody has studied yet, and the flashcard state to put back afterwards.
            val id = JSONArray("[" + eval("LW.decks().flatMap(d => d.cards).find(c => !LW.srsState().cards[c.id]).id") + "]").getString(0)
            // evaluate() answers in JSON, so this is the value as a JavaScript literal (or null).
            val before = eval("localStorage.getItem('lw-cards-v1')")
            try {
                widget.edit().putString("grades", JSONArray().put(JSONObject().put("id", id).put("g", 2).put("at", today.toString())).toString()).commit()
                eval("(window.onLoopwiseResume(), 1)")
                assertEquals("true", waitFor("!!LW.srsState().cards[${JSONObject.quote(id)}]", "true"))
                assertEquals("[]", CardWidget.takeGrades(ctx))
            } finally {
                eval("((v) => { if (v === null) localStorage.removeItem('lw-cards-v1'); else localStorage.setItem('lw-cards-v1', v); return 1 })($before)")
            }
        }
    }
}
