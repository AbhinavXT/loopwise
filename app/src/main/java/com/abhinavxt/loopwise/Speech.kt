package com.abhinavxt.loopwise

import android.content.Context
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener

/**
 * Read aloud for the Library and flashcards. Android WebView has no speechSynthesis, so
 * the pages hand text to Android's text-to-speech engine (offline with the default
 * Google voices). The page sends one paragraph at a time and is told when each starts
 * and ends, so it can highlight it and send the next.
 *
 * [onEvent] gets ("start" | "done" | "error", utterance id) on a background thread.
 */
class Speech(ctx: Context, private val onEvent: (String, String) -> Unit) {
    private var ready = false
    private var pending: Triple<String, String, Float>? = null
    private val tts: TextToSpeech = TextToSpeech(ctx.applicationContext) { status ->
        ready = status == TextToSpeech.SUCCESS
        if (!ready) pending?.let { onEvent("error", it.second) }
        pending?.let { (text, id, rate) -> pending = null; if (ready) speak(text, id, rate) }
    }.apply {
        setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String) = onEvent("start", id)
            override fun onDone(id: String) = onEvent("done", id)
            @Deprecated("Deprecated in Java")
            override fun onError(id: String) = onEvent("error", id)
            override fun onError(id: String, errorCode: Int) = onEvent("error", id)
        })
    }

    /** Replaces whatever is being read with [text]. */
    fun speak(text: String, id: String, rate: Float) {
        if (!ready) { pending = Triple(text, id, rate); return }
        tts.setSpeechRate(rate.coerceIn(0.5f, 2.5f))
        tts.speak(text.take(TextToSpeech.getMaxSpeechInputLength() - 1), TextToSpeech.QUEUE_FLUSH, Bundle(), id)
    }

    fun stop() {
        pending = null
        if (ready) tts.stop()
    }

    fun shutdown() = tts.shutdown()
}
