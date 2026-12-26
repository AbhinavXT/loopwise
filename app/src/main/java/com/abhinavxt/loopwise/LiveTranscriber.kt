package com.abhinavxt.loopwise

import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.annotation.RequiresApi
import org.json.JSONObject
import java.io.OutputStream
import java.util.Locale
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * A live transcript while the user speaks, on the phone.
 *
 * The page records from the microphone as before and also sends this 16 kHz mono PCM, a
 * piece at a time ([feed]); the on-device recogniser reads it from a pipe, so the
 * microphone is never opened twice and no audio leaves the phone. Results go to [emit]
 * as {final} and {partial} text, or {error}. Needs Android 13+ with on-device recognition.
 */
object LiveTranscriber {
    private const val RATE = 16000
    private val main = Handler(Looper.getMainLooper())
    private val END = ByteArray(0)
    private var session: Session? = null

    fun available(ctx: Context) = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx)

    private class Session(val id: String, val rec: SpeechRecognizer, val read: ParcelFileDescriptor, val queue: LinkedBlockingQueue<ByteArray>) {
        @Volatile var open = true      // still taking audio
        var closed = false             // recogniser released (main thread)
    }

    /** Main thread. Starts a session (ending any other); false if this phone can't. */
    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    fun start(ctx: Context, id: String, emit: (String) -> Unit): Boolean {
        if (!available(ctx)) return false
        session?.let { stop(it.id) }
        val app = ctx.applicationContext
        val (read, write) = ParcelFileDescriptor.createPipe()
        val rec = SpeechRecognizer.createOnDeviceSpeechRecognizer(app)
        val s = Session(id, rec, read, LinkedBlockingQueue())
        session = s
        // After stop(), only the last finished words still go to the page.
        fun send(o: JSONObject) { if (!s.closed && (session === s || o.optString("final").isNotEmpty())) emit(o.toString()) }
        rec.setRecognitionListener(object : RecognitionListener {
            override fun onPartialResults(r: Bundle) { first(r)?.let { send(JSONObject().put("final", "").put("partial", it)) } }
            override fun onSegmentResults(r: Bundle) { first(r)?.let { send(JSONObject().put("final", it).put("partial", "")) } }
            override fun onResults(r: Bundle) { onSegmentResults(r); close(s) }
            override fun onEndOfSegmentedSession() = close(s)
            override fun onError(error: Int) {
                val msg = when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> null   // a quiet stretch: carry on
                    SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> {
                        runCatching { SpeechRecognizer.createOnDeviceSpeechRecognizer(app).also { it.triggerModelDownload(intent(read)); it.destroy() } }
                        "The on-device speech model for English isn't on this phone yet. Android is downloading it: try again in a few minutes."
                    }
                    else -> "The live transcript stopped (error $error). The recording carries on."
                }
                if (msg != null) { send(JSONObject().put("error", msg)); close(s) }
            }
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        // Writes what the page sends into the pipe, in order, until stop().
        Thread({
            ParcelFileDescriptor.AutoCloseOutputStream(write).use { os: OutputStream ->
                while (true) {
                    val b = s.queue.poll(30, TimeUnit.SECONDS) ?: if (s.open) continue else break
                    if (b === END) break
                    runCatching { os.write(b) }.onFailure { s.open = false; return@use }
                }
            }
        }, "loopwise-live").start()
        rec.startListening(intent(read))
        return true
    }

    /** Any thread: little-endian 16-bit samples at 16 kHz. */
    fun feed(id: String, pcm: ByteArray): Boolean {
        val s = session?.takeIf { it.id == id && it.open } ?: return false
        return s.queue.offer(pcm)
    }

    /** Main thread. Ends the audio; the last words still arrive, then the session closes. */
    fun stop(id: String) {
        val s = session?.takeIf { it.id == id } ?: return
        session = null
        s.open = false
        s.queue.offer(END)
        main.postDelayed({ close(s) }, 4000)
    }

    /** Main thread: releases the recogniser and the pipe, once. */
    private fun close(s: Session) {
        if (s.closed) return
        s.closed = true
        s.open = false
        if (session === s) session = null
        s.queue.offer(END)
        runCatching { s.rec.cancel() }
        runCatching { s.rec.destroy() }
        runCatching { s.read.close() }
    }

    private fun first(r: Bundle) = r.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()?.takeIf { it.isNotEmpty() }

    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private fun intent(fd: ParcelFileDescriptor) = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag().takeIf { it.startsWith("en") } ?: "en-US")
        .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, fd)
        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, RATE)
        .putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE)
}
