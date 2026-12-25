package com.abhinavxt.loopwise

import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.annotation.RequiresApi
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Locale
import java.util.concurrent.Executors
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.sqrt

/**
 * Turns a recorded round into a transcript and speaking stats, on the phone.
 *
 * The recording (WebM/Opus from the page's MediaRecorder) is decoded to 16 kHz mono PCM.
 * Talking time and long silences come from the audio itself, so they work on every phone.
 * The transcript needs on-device speech recognition that accepts an audio file
 * (Android 13+ with an on-device recogniser); without one, only the stats come back.
 * No audio leaves the phone.
 */
object Transcriber {
    private const val RATE = 16000
    private const val FRAME = RATE * 30 / 1000          // 30 ms
    private const val LONG_SILENCE = 3.0                  // seconds
    private const val SPEEDUP = 4                         // audio fed at 4x real time
    private const val FEED_MS = 4096L * 1000 / RATE / SPEEDUP  // per 8 KB piece (4096 samples)
    private val io = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())

    /** Calls [done] on the main thread with {secs, speechSecs, talkRatio, silences, text?, engine, note?}. */
    fun run(ctx: Context, file: File, done: (JSONObject) -> Unit) {
        val app = ctx.applicationContext
        io.execute {
            val pcm = runCatching { decode(file) }.getOrElse {
                main.post { done(JSONObject().put("error", "Could not read this recording.")) }
                return@execute
            }
            val result = stats(pcm)
            if (pcm.isEmpty()) {
                main.post { done(result.put("engine", "none").put("note", "The recording is empty.")) }
                return@execute
            }
            main.post { recognize(app, pcm, result, done) }
        }
    }

    // ---- decoding ----

    private fun decode(file: File): ShortArray {
        val ex = MediaExtractor()
        try {
            ex.setDataSource(file.path)
            val track = (0 until ex.trackCount).first { ex.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true }
            ex.selectTrack(track)
            val fmt = ex.getTrackFormat(track)
            var rate = fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            var channels = fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
            var float = false
            val codec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME)!!)
            val mono = ShortList()
            try {
                codec.configure(fmt, null, null, 0)
                codec.start()
                val info = MediaCodec.BufferInfo()
                var inDone = false
                while (true) {
                    if (!inDone) {
                        val i = codec.dequeueInputBuffer(10_000)
                        if (i >= 0) {
                            val n = ex.readSampleData(codec.getInputBuffer(i)!!, 0)
                            if (n < 0) { codec.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inDone = true }
                            else { codec.queueInputBuffer(i, 0, n, ex.sampleTime, 0); ex.advance() }
                        }
                    }
                    val o = codec.dequeueOutputBuffer(info, 10_000)
                    if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                        val f = codec.outputFormat
                        rate = f.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                        channels = f.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                        float = f.containsKey(MediaFormat.KEY_PCM_ENCODING) && f.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT
                    } else if (o >= 0) {
                        val buf = codec.getOutputBuffer(o)!!.order(ByteOrder.LITTLE_ENDIAN)
                        buf.position(info.offset); buf.limit(info.offset + info.size)
                        downmix(buf, channels, float, mono)
                        codec.releaseOutputBuffer(o, false)
                        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
                    }
                }
            } finally {
                runCatching { codec.stop() }
                codec.release()
            }
            return resample(mono.toArray(), rate)
        } finally {
            ex.release()
        }
    }

    private fun downmix(buf: ByteBuffer, channels: Int, float: Boolean, out: ShortList) {
        val ch = max(1, channels)
        if (float) {
            val f = buf.asFloatBuffer()
            while (f.remaining() >= ch) { var s = 0f; repeat(ch) { s += f.get() }; out.add((s / ch * 32767f).toInt().coerceIn(-32768, 32767).toShort()) }
        } else {
            val s = buf.asShortBuffer()
            while (s.remaining() >= ch) { var t = 0; repeat(ch) { t += s.get() }; out.add((t / ch).toShort()) }
        }
    }

    private fun resample(x: ShortArray, rate: Int): ShortArray {
        if (rate == RATE || x.isEmpty()) return x
        val n = (x.size.toLong() * RATE / rate).toInt()
        val step = rate.toDouble() / RATE
        return ShortArray(n) { i ->
            // Average over the source span: a cheap low-pass before dropping samples.
            val a = (i * step).toInt(); val b = minOf(x.size, max(a + 1, ((i + 1) * step).toInt()))
            var s = 0L; for (k in a until b) s += x[k]; (s / (b - a)).toShort()
        }
    }

    // ---- talking time and silences, from the audio level ----

    private fun stats(pcm: ShortArray): JSONObject {
        val frames = pcm.size / FRAME
        val db = DoubleArray(frames) { f ->
            var s = 0.0
            for (k in f * FRAME until (f + 1) * FRAME) { val v = pcm[k] / 32768.0; s += v * v }
            10 * log10(s / FRAME + 1e-10)
        }
        val secs = pcm.size.toDouble() / RATE
        val out = JSONObject().put("secs", round1(secs))
        if (frames == 0) return out.put("speechSecs", 0).put("talkRatio", 0).put("silences", JSONArray())
        // Speech is anything well above the room's noise floor (the quiet 15% of frames).
        val floor = db.sorted()[frames * 15 / 100]
        val thr = max(floor + 10, -55.0)
        val speech = BooleanArray(frames) { db[it] > thr }
        // Bridge gaps between words (300 ms), so a pause is a real pause.
        val hang = 10
        var last = -1
        for (f in 0 until frames) {
            if (!speech[f]) continue
            if (last >= 0 && f - last - 1 <= hang) for (k in last + 1 until f) speech[k] = true
            last = f
        }
        val talk = speech.count { it }
        val first = speech.indexOfFirst { it }; val end = speech.indexOfLast { it }
        val silences = JSONArray()
        if (first >= 0) {
            var f = first
            while (f <= end) {
                if (!speech[f]) {
                    var g = f; while (g <= end && !speech[g]) g++
                    val len = (g - f) * FRAME.toDouble() / RATE
                    if (len >= LONG_SILENCE) silences.put(JSONArray().put(round1(f * FRAME.toDouble() / RATE)).put(round1(len)))
                    f = g
                } else f++
            }
        }
        val speechSecs = talk * FRAME.toDouble() / RATE
        return out.put("speechSecs", round1(speechSecs)).put("talkRatio", round2(speechSecs / secs)).put("silences", silences)
    }

    // ---- transcript, from on-device speech recognition ----

    private fun recognize(ctx: Context, pcm: ShortArray, result: JSONObject, done: (JSONObject) -> Unit) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return done(result.put("engine", "none").put("note", "A transcript needs Android 13 or later. Speaking stats come from the audio."))
        }
        if (!SpeechRecognizer.isOnDeviceRecognitionAvailable(ctx)) {
            return done(result.put("engine", "none").put("note", "This phone has no on-device speech recognition, so there is no transcript. Speaking stats come from the audio."))
        }
        val rec = SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx)
        val (readFd, writeFd) = ParcelFileDescriptor.createPipe()
        val text = StringBuilder()
        var finished = false
        val timeout = Runnable { finish(rec, readFd, result, text, "Transcription took too long; this is the part that finished.", done).also { finished = true } }
        fun end(note: String?) { if (finished) return; finished = true; main.removeCallbacks(timeout); finish(rec, readFd, result, text, note, done) }
        rec.setRecognitionListener(object : RecognitionListener {
            override fun onSegmentResults(segment: Bundle) { segment.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.let { if (it.isNotBlank()) text.append(it.trim()).append(' ') } }
            override fun onEndOfSegmentedSession() = end(null)
            override fun onResults(results: Bundle) { onSegmentResults(results); end(null) }
            override fun onError(error: Int) = end(when (error) {
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> if (text.isEmpty()) "No words were recognised in this recording." else null
                SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE -> {
                    runCatching { SpeechRecognizer.createOnDeviceSpeechRecognizer(ctx).also { it.triggerModelDownload(intent(readFd)); it.destroy() } }
                    "The on-device speech model for English isn't on this phone yet. Android is downloading it: try again in a few minutes."
                }
                else -> "Speech recognition stopped (error $error)."
            })
            override fun onReadyForSpeech(params: Bundle?) {}
            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {}
            override fun onPartialResults(partialResults: Bundle?) {}
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        io.execute {
            runCatching {
                ParcelFileDescriptor.AutoCloseOutputStream(writeFd).use { os ->
                    val bytes = ByteBuffer.allocate(8192).order(ByteOrder.LITTLE_ENDIAN)
                    var i = 0
                    while (i < pcm.size) {
                        bytes.clear()
                        while (i < pcm.size && bytes.remaining() >= 2) bytes.putShort(pcm[i++])
                        os.write(bytes.array(), 0, bytes.position())
                        // Faster than this, recognisers skip audio they can't keep up with.
                        Thread.sleep(FEED_MS)
                    }
                }
            }
        }
        rec.startListening(intent(readFd))
        // The audio goes in at SPEEDUP times real time; allow the full length plus two minutes.
        main.postDelayed(timeout, (pcm.size * 1000L / RATE) + 120_000)
    }

    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private fun intent(fd: ParcelFileDescriptor) = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault().toLanguageTag().takeIf { it.startsWith("en") } ?: "en-US")
        .putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, fd)
        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
        .putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, RATE)
        .putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE)

    private fun finish(rec: SpeechRecognizer, fd: ParcelFileDescriptor, result: JSONObject, text: StringBuilder, note: String?, done: (JSONObject) -> Unit) {
        runCatching { rec.cancel() }
        rec.destroy()
        runCatching { fd.close() }
        result.put("engine", "on-device")
        if (text.isNotBlank()) result.put("text", text.toString().trim())
        if (note != null) result.put("note", note)
        done(result)
    }

    private fun round1(x: Double) = Math.round(x * 10) / 10.0
    private fun round2(x: Double) = Math.round(x * 100) / 100.0

    private class ShortList {
        private var a = ShortArray(1 shl 16); private var n = 0
        fun add(v: Short) { if (n == a.size) a = a.copyOf(a.size * 2); a[n++] = v }
        fun toArray() = a.copyOf(n)
    }
}
