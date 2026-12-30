package com.abhinavxt.loopwise

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.util.Base64
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.annotation.VisibleForTesting
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

/**
 * Shows the bundled Loopwise site (app/src/main/assets/site) in a WebView.
 *
 * Pages are served from https://appassets.androidplatform.net/site/ so they get a
 * normal https origin: localStorage keeps progress, and relative links between the
 * courses work. Links to any other site open in an in-app browser tab.
 *
 * The activity is single-task: launcher shortcuts, notifications, the widget and
 * "Share to Loopwise" all arrive as an intent naming a page, which loads in the
 * existing WebView.
 */
class MainActivity : ComponentActivity() {

    private var webView: WebView? = null
    private var speech: Speech? = null

    // Restore: the page's <input type="file"> asks for a file through onShowFileChooser.
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private val openDocument =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            fileCallback?.onReceiveValue(uri?.let { arrayOf(it) })
            fileCallback = null
        }

    // Reminder: Android 13+ asks for notification permission the first time it is turned on.
    private var pendingReminder: Pair<Int, Int>? = null
    private val notifyPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val (h, m) = pendingReminder ?: return@registerForActivityResult
            pendingReminder = null
            if (granted) applyReminder(h, m) else {
                toast("Notifications are off for Loopwise. Turn them on in Settings to get reminders.")
                reminderChanged()
            }
        }

    // Mock interview timer notification: asked once, the first time a round starts.
    private var lastMockState: String? = null
    private val mockNotifyPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) lastMockState?.let { MockTimer.update(this, it) }
        }

    // Recording answers: the page's getUserMedia asks for the microphone.
    private var pendingMic: PermissionRequest? = null
    private val micPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val req = pendingMic ?: return@registerForActivityResult
            pendingMic = null
            if (granted) req.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else {
                req.deny()
                toast("Microphone access is off for Loopwise. Turn it on in Settings to record answers.")
            }
        }

    // Weekly summary: needs notifications, asked when it is turned on.
    private var pendingWeekly = false
    private val weeklyPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (!pendingWeekly) return@registerForActivityResult
            pendingWeekly = false
            Reminders.setWeekly(this, granted)
            toast(if (granted) "Weekly summary on: Sundays" else "Notifications are off for Loopwise. Turn them on in Settings to get the summary.")
            webView?.evaluateJavascript("window.onLoopwiseWeekly && window.onLoopwiseWeekly()", null)
        }

    // Automatic backup: an optional folder that keeps a copy outside the app.
    private val calendarPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) findInterviews()
            else js("onLoopwiseCalendar", JSONObject.quote("{\"error\":\"Loopwise needs access to your calendar to find interviews in it.\"}"))
        }

    /** Reads interviews from the calendar on a background thread; answers with window.onLoopwiseCalendar(json). */
    private fun findInterviews() {
        Thread {
            val out = runCatching { JSONObject().put("events", Calendars.interviews(this)) }
                .getOrElse { JSONObject().put("error", "Could not read your calendar.") }
            js("onLoopwiseCalendar", JSONObject.quote(out.toString()))
        }.start()
    }

    // Do Not Disturb during rounds: Android's settings screen grants the access; the switch
    // turns on when the user comes back having allowed it.
    private var pendingQuiet = false

    private val pickFolder =
        registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
            if (uri == null) return@registerForActivityResult
            runCatching { AutoBackup.setFolder(this, uri) }
                .onSuccess { toast("Backups will also be saved to ${AutoBackup.folderName(this)}") }
                .onFailure { toast("Could not use that folder") }
            backupChanged()
        }

    private fun applyReminder(h: Int, m: Int) {
        Reminders.set(this, h, m)
        toast("Daily reminder set for %02d:%02d".format(h, m))
        reminderChanged()
    }

    /** Tell the page the reminder changed, so its control shows the real state. */
    private fun reminderChanged() {
        val t = Reminders.time(this)
        webView?.evaluateJavascript("window.onLoopwiseReminder && window.onLoopwiseReminder('$t')", null)
    }

    private fun backupChanged() {
        webView?.evaluateJavascript("window.onLoopwiseBackup && window.onLoopwiseBackup()", null)
    }

    // Backup: the page hands the JSON to LoopwiseApp.saveFile, and the user picks where it goes.
    private var pendingSave: String? = null
    private val createDocument =
        registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
            val text = pendingSave
            pendingSave = null
            if (uri == null || text == null) return@registerForActivityResult
            runCatching {
                contentResolver.openOutputStream(uri)?.use { it.write(text.toByteArray()) }
            }.onSuccess { toast("Backup saved") }.onFailure { toast("Could not save the backup") }
        }

    // Whiteboard sketches: the page hands over a PNG, and the user picks where it goes.
    private var pendingImage: ByteArray? = null
    private val createImage =
        registerForActivityResult(ActivityResultContracts.CreateDocument("image/png")) { uri ->
            val bytes = pendingImage
            pendingImage = null
            if (uri == null || bytes == null) return@registerForActivityResult
            runCatching {
                contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
            }.onSuccess { toast("Sketch saved") }.onFailure { toast("Could not save the sketch") }
        }

    private fun js(fn: String, vararg args: String) = runOnUiThread {
        webView?.evaluateJavascript("window.$fn && window.$fn(${args.joinToString(",")})", null)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Reminders.schedule(this) // re-arm after a force stop, which clears alarms
        if (savedInstanceState == null) QuietRounds.end(this) // a round cut short last time: give back the phone's setting
        enableEdgeToEdge()
        val webState = savedInstanceState?.getBundle(KEY_WEB_STATE)
        // A shortcut, notification or share names a page; otherwise open the home page.
        val start = if (savedInstanceState == null) pageFor(intent) else null
        // Back closes the open menu, then walks the WebView's history, then leaves the app.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val wv = webView ?: return leave()
                wv.evaluateJavascript(CLOSE_MENU) { closed ->
                    if (closed == "true" || isFinishing) return@evaluateJavascript
                    if (wv.canGoBack()) wv.goBack() else leave()
                }
            }

            private fun leave() {
                isEnabled = false
                onBackPressedDispatcher.onBackPressed()
                isEnabled = true
            }
        })
        setContent {
            val bg = if (isSystemInDarkTheme()) Color(0xFF1A1A19) else Color.White
            Box(
                Modifier
                    .fillMaxSize()
                    .background(bg)
                    .windowInsetsPadding(WindowInsets.safeDrawing)
            ) {
                AndroidView(
                    modifier = Modifier.fillMaxSize(),
                    factory = { ctx ->
                        createWebView(ctx).also { wv ->
                            webView = wv
                            if (start != null) wv.loadUrl(start)
                            else if (webState == null || wv.restoreState(webState) == null) wv.loadUrl(HOME)
                        }
                    },
                )
            }
        }
        UpdateCheck.check(this, manual = false) { r, _ -> if (r != null) runOnUiThread { showUpdate(r) } }
    }

    /** For the instrumented tests: run JavaScript in the page and get its JSON result. */
    @VisibleForTesting
    internal fun evaluate(js: String, done: (String?) -> Unit) = runOnUiThread {
        val wv = webView
        if (wv == null) done(null) else wv.evaluateJavascript(js) { done(it) }
    }

    /** The pages check for other devices' progress (sync) whenever the app comes back. */
    override fun onResume() {
        super.onResume()
        if (pendingQuiet) {
            pendingQuiet = false
            if (QuietRounds.allowed(this)) QuietRounds.setWanted(this, true)
            js("onLoopwiseQuiet")
        }
        webView?.evaluateJavascript("window.onLoopwiseResume && window.onLoopwiseResume()", null)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        pageFor(intent)?.let { webView?.loadUrl(it) }
    }

    /** The bundled page an intent asks for, or null. Only this app's own pages are accepted. */
    private fun pageFor(intent: Intent?): String? {
        intent ?: return null
        if (intent.action == Intent.ACTION_SEND && intent.type?.startsWith("text/") == true) {
            val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim().orEmpty()
            if (text.isEmpty()) return null
            // Browsers share "Title https://…"; keep just the link when there is one.
            val shared = Regex("""https?://\S+""").find(text)?.value ?: text.lineSequence().first()
            return HOME + "practice/log/?add=" + Uri.encode(shared.take(300))
        }
        val data = intent.data ?: return null
        return if (data.scheme == "https" && data.host == ASSET_HOST && data.path?.startsWith("/site/") == true) {
            data.toString()
        } else null
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(ctx: Context): WebView {
        val assets = WebViewAssetLoader.AssetsPathHandler(ctx)
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/site/") { path ->
                // Links point at folders ("dsa/", "../"); serve their index.html.
                val file = if (path.isEmpty() || path.endsWith("/")) path + "index.html" else path
                assets.handle("site/$file")
            }
            .build()

        return WebView(ctx).apply {
            setBackgroundColor(android.graphics.Color.TRANSPARENT)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.textZoom = textZoom()
            // Recording starts from the Record button, which is a user gesture anyway.
            settings.mediaPlaybackRequiresUserGesture = false
            addJavascriptInterface(Bridge(), "LoopwiseApp")

            webViewClient = object : WebViewClient() {
                // Android stopped the page's renderer, usually to free memory. This WebView
                // can't be used again; rebuilding the activity makes a new one and restores
                // the page history (onSaveInstanceState). Returning true keeps the app alive.
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    if (view === webView && !isFinishing) recreate()
                    return true
                }

                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    loader.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    if (request.url.host == ASSET_HOST) return false
                    openExternally(request.url)
                    return true
                }
            }

            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    view: WebView,
                    callback: ValueCallback<Array<Uri>>,
                    params: FileChooserParams,
                ): Boolean {
                    fileCallback?.onReceiveValue(null)
                    fileCallback = callback
                    return try {
                        openDocument.launch(arrayOf("application/json", "text/plain", "application/octet-stream"))
                        true
                    } catch (e: ActivityNotFoundException) {
                        fileCallback = null
                        false
                    }
                }

                // Only the bundled pages may use the microphone, and only for audio.
                override fun onPermissionRequest(request: PermissionRequest) {
                    if (request.origin.host != ASSET_HOST ||
                        request.resources.toList() != listOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                    ) return request.deny()
                    if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO) ==
                        PackageManager.PERMISSION_GRANTED
                    ) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    } else {
                        pendingMic?.deny()
                        pendingMic = request
                        micPermission.launch(Manifest.permission.RECORD_AUDIO)
                    }
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest) {
                    if (pendingMic == request) pendingMic = null
                }
            }
        }
    }

    /** Videos and articles open in an in-app browser tab; Back returns to the course. */
    private fun openExternally(uri: Uri) {
        val dark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val tab = CustomTabsIntent.Builder()
            .setShowTitle(true)
            .setColorScheme(if (dark) CustomTabsIntent.COLOR_SCHEME_DARK else CustomTabsIntent.COLOR_SCHEME_LIGHT)
            .setDefaultColorSchemeParams(
                CustomTabColorSchemeParams.Builder().setToolbarColor(if (dark) 0xFF1A1A19.toInt() else 0xFF111111.toInt()).build()
            )
            .build()
        try {
            tab.launchUrl(this, uri)
        } catch (e: ActivityNotFoundException) {
            toast("No app can open this link")
        }
    }

    private fun showUpdate(r: Release) {
        if (isFinishing || isDestroyed) return
        val notes = r.notes.lineSequence()
            .map { it.replace(Regex("""^#+\s*|\*\*|`"""), "").trim() }
            .filter { it.isNotEmpty() }
            .take(8).joinToString("\n")
        AlertDialog.Builder(this)
            .setTitle("Loopwise ${r.version} is available")
            .setMessage("You have ${UpdateCheck.currentVersion(this)}." + if (notes.isNotEmpty()) "\n\n$notes" else "")
            .setPositiveButton("Download") { _, _ -> openExternally(Uri.parse(r.apkUrl ?: r.pageUrl)) }
            .setNegativeButton("Later", null)
            .setNeutralButton("Skip this version") { _, _ -> UpdateCheck.skip(this, r.version) }
            .show()
    }

    private fun settings() = getSharedPreferences(SETTINGS, MODE_PRIVATE)
    private fun textZoom() = settings().getInt("textZoom", 100)

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()

    private fun needsNotifyPermission() = Build.VERSION.SDK_INT >= 33 &&
        ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED

    private fun transcriptFile(id: String): java.io.File? {
        if (!Regex("[A-Za-z0-9_-]{1,40}").matches(id)) return null
        return java.io.File(cacheDir, "transcribe").apply { mkdirs() }.resolve("$id.webm")
    }

    /** Called from the pages as window.LoopwiseApp. Only bundled pages are ever loaded here. */
    private inner class Bridge {
        @JavascriptInterface
        fun saveFile(name: String, text: String) = runOnUiThread {
            pendingSave = text
            createDocument.launch(name)
        }

        @JavascriptInterface
        fun getReminder(): String = Reminders.time(this@MainActivity)

        @JavascriptInterface
        fun setReminder(hour: Int, minute: Int) = runOnUiThread {
            if (hour !in 0..23 || minute !in 0..59) return@runOnUiThread
            if (needsNotifyPermission()) {
                pendingReminder = hour to minute
                notifyPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            } else {
                applyReminder(hour, minute)
            }
        }

        @JavascriptInterface
        fun clearReminder() = runOnUiThread {
            Reminders.clear(this@MainActivity)
            toast("Daily reminder off")
            reminderChanged()
        }

        /** Due counts and the week's forecast, used by the reminder and the widget. */
        @JavascriptInterface
        fun updateStats(json: String) {
            if (json.length < 4000) Reminders.saveStats(this@MainActivity, json)
        }

        @JavascriptInterface
        fun copyText(text: String) = runOnUiThread {
            getSystemService(ClipboardManager::class.java)
                .setPrimaryClip(ClipData.newPlainText("Loopwise", text))
        }

        // ---- automatic backup ----

        @JavascriptInterface
        fun autoBackup(json: String) = AutoBackup.save(this@MainActivity, json)

        @JavascriptInterface
        fun getAutoBackup(): String = AutoBackup.latest(this@MainActivity)

        /** {savedAt: ms or 0, folder: name or "", sync: bool, device: id, deviceName} */
        @JavascriptInterface
        fun autoBackupInfo(): String = JSONObject()
            .put("savedAt", AutoBackup.savedAt(this@MainActivity))
            .put("folder", AutoBackup.folderName(this@MainActivity))
            .put("sync", AutoBackup.syncOn(this@MainActivity))
            .put("device", AutoBackup.deviceId(this@MainActivity))
            .put("deviceName", AutoBackup.deviceName())
            .toString()

        @JavascriptInterface
        fun setSync(on: Boolean) = runOnUiThread {
            AutoBackup.setSync(this@MainActivity, on)
            toast(if (on) "Syncing through ${AutoBackup.folderName(this@MainActivity)}" else "Sync off")
            backupChanged()
        }

        /** Other devices' snapshots from the sync folder, as a JSON array of strings. */
        @JavascriptInterface
        fun otherDevices(): String = AutoBackup.otherDevices(this@MainActivity)

        /** A recording, base64-encoded, copied into the backup folder if there is one. */
        @JavascriptInterface
        fun saveRecordingCopy(name: String, base64: String) {
            if (!name.startsWith(AutoBackup.RECORDING_PREFIX) || name.contains('/')) return
            val bytes = runCatching { Base64.decode(base64, Base64.DEFAULT) }.getOrNull() ?: return
            AutoBackup.saveRecording(this@MainActivity, name, bytes)
        }

        @JavascriptInterface
        fun deleteRecordingCopy(name: String) {
            if (name.startsWith(AutoBackup.RECORDING_PREFIX) && !name.contains('/')) AutoBackup.deleteRecording(this@MainActivity, name)
        }

        // ---- weekly summary ----

        @JavascriptInterface
        fun getWeeklySummary(): Boolean = Reminders.weeklyOn(this@MainActivity)

        @JavascriptInterface
        fun setWeeklySummary(on: Boolean) = runOnUiThread {
            if (on && needsNotifyPermission()) {
                pendingWeekly = true
                weeklyPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                return@runOnUiThread
            }
            Reminders.setWeekly(this@MainActivity, on)
            toast(if (on) "Weekly summary on: Sundays" else "Weekly summary off")
        }

        // ---- read aloud ----

        @JavascriptInterface
        fun speak(text: String, id: String, rate: Float) {
            val s = speech ?: Speech(this@MainActivity) { event, uid ->
                runOnUiThread {
                    webView?.evaluateJavascript("window.onLoopwiseSpeech && window.onLoopwiseSpeech(${JSONObject.quote(event)}, ${JSONObject.quote(uid)})", null)
                }
            }.also { speech = it }
            s.speak(text, id, rate)
        }

        @JavascriptInterface
        fun stopSpeaking() { speech?.stop() }

        @JavascriptInterface
        fun chooseBackupFolder() = runOnUiThread {
            try {
                pickFolder.launch(null)
            } catch (e: ActivityNotFoundException) {
                toast("No file manager available to pick a folder")
            }
        }

        @JavascriptInterface
        fun clearBackupFolder() = runOnUiThread {
            AutoBackup.setFolder(this@MainActivity, null)
            toast("Backups are kept on this phone only")
            backupChanged()
        }

        // ---- reading ----

        @JavascriptInterface
        fun getTextZoom(): Int = textZoom()

        @JavascriptInterface
        fun setTextZoom(percent: Int) = runOnUiThread {
            val z = percent.coerceIn(70, 200)
            settings().edit().putInt("textZoom", z).apply()
            webView?.settings?.textZoom = z
        }

        // ---- mock interview ----

        /** {running, paused, title, phase, next, elapsed (seconds)} */
        @JavascriptInterface
        fun mockState(json: String) = runOnUiThread {
            val running = runCatching { JSONObject(json).optBoolean("running") }.getOrDefault(false)
            // Keep the screen on for the whole round: you are talking, not touching it.
            if (running) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            lastMockState = json
            val paused = runCatching { JSONObject(json).optBoolean("paused") }.getOrDefault(false)
            if (running && !paused) QuietRounds.begin(this@MainActivity) else QuietRounds.end(this@MainActivity)
            if (running && needsNotifyPermission()) {
                val prefs = settings()
                if (!prefs.getBoolean("askedMockNotify", false)) {
                    prefs.edit().putBoolean("askedMockNotify", true).apply()
                    mockNotifyPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                }
                return@runOnUiThread
            }
            MockTimer.update(this@MainActivity, json)
        }

        // ---- mock interview: sketches, transcripts, AI interviewer ----

        @JavascriptInterface
        fun saveImage(name: String, base64: String) {
            val bytes = runCatching { Base64.decode(base64, Base64.DEFAULT) }.getOrNull() ?: return
            runOnUiThread {
                pendingImage = bytes
                createImage.launch(name)
            }
        }

        /** The recording arrives in base64 pieces (a long round is several MB); piece 0 starts a new file. */
        @JavascriptInterface
        fun transcribeChunk(id: String, index: Int, base64: String): Boolean {
            val f = transcriptFile(id) ?: return false
            val bytes = runCatching { Base64.decode(base64, Base64.DEFAULT) }.getOrNull() ?: return false
            return runCatching { java.io.FileOutputStream(f, index > 0).use { it.write(bytes) } }.isSuccess
        }

        /** Answers with window.onLoopwiseTranscript(id, json). */
        @JavascriptInterface
        fun transcribe(id: String) {
            val f = transcriptFile(id)
            if (f == null || !f.exists()) return js("onLoopwiseTranscript", JSONObject.quote(id), JSONObject.quote("{\"error\":\"No recording\"}"))
            Transcriber.run(this@MainActivity, f) { result ->
                f.delete()
                js("onLoopwiseTranscript", JSONObject.quote(id), JSONObject.quote(result.toString()))
            }
        }

        @JavascriptInterface
        fun aiConfigured(): Boolean = AiInterviewer.configured(this@MainActivity)

        /** {provider, model, base, has: {provider: key saved}}: never the keys themselves. */
        @JavascriptInterface
        fun aiConfig(): String = AiInterviewer.config(this@MainActivity)

        /** {provider?, model?, base?}. */
        @JavascriptInterface
        fun setAiConfig(json: String) = AiInterviewer.setConfig(this@MainActivity, json)

        /** The key of the current provider; blank removes it. */
        @JavascriptInterface
        fun setAiKey(key: String) {
            AiInterviewer.setKey(this@MainActivity, key)
            val who = AiInterviewer.providerName(this@MainActivity)
            runOnUiThread { toast(if (key.isBlank()) "$who API key removed" else "$who API key saved on this phone") }
        }

        /** payload: {system, user, image?, effort}. Answers with window.onLoopwiseAI(id, ok, text). */
        @JavascriptInterface
        fun aiAsk(id: String, payload: String) = AiInterviewer.ask(this@MainActivity, payload) { ok, text ->
            js("onLoopwiseAI", JSONObject.quote(id), ok.toString(), JSONObject.quote(text))
        }

        // ---- live transcript (on-device speech recognition of the page's audio) ----

        @JavascriptInterface
        fun liveAvailable(): Boolean = LiveTranscriber.available(this@MainActivity)

        /** Results arrive as window.onLoopwiseLive(id, json): {final, partial} or {error}. */
        @JavascriptInterface
        fun liveStart(id: String): Boolean {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || !LiveTranscriber.available(this@MainActivity)) return false
            runOnUiThread {
                val ok = LiveTranscriber.start(this@MainActivity, id) { json -> js("onLoopwiseLive", JSONObject.quote(id), JSONObject.quote(json)) }
                if (!ok) js("onLoopwiseLive", JSONObject.quote(id), JSONObject.quote("{\"error\":\"The live transcript could not start.\"}"))
            }
            return true
        }

        /** 16 kHz mono 16-bit little-endian PCM, base64. */
        @JavascriptInterface
        fun liveFeed(id: String, base64: String): Boolean {
            val pcm = runCatching { Base64.decode(base64, Base64.DEFAULT) }.getOrNull() ?: return false
            return LiveTranscriber.feed(id, pcm)
        }

        @JavascriptInterface
        fun liveStop(id: String) = runOnUiThread { LiveTranscriber.stop(id) }

        // ---- sharing, calendar ----

        /** The share sheet with a PNG (a scored mock round). */
        @JavascriptInterface
        fun shareImage(name: String, base64: String, text: String) {
            val bytes = runCatching { Base64.decode(base64, Base64.DEFAULT) }.getOrNull() ?: return
            runOnUiThread {
                runCatching {
                    val dir = java.io.File(cacheDir, "shared").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
                    val f = java.io.File(dir, name.replace(Regex("[^\\w .-]+"), "").take(80).ifBlank { "Loopwise.png" })
                    f.writeBytes(bytes)
                    val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.files", f)
                    val send = Intent(Intent.ACTION_SEND).setType("image/png")
                        .putExtra(Intent.EXTRA_STREAM, uri)
                        .putExtra(Intent.EXTRA_TEXT, text)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    send.clipData = ClipData.newRawUri(null, uri)
                    startActivity(Intent.createChooser(send, "Share your round"))
                }.onFailure { toast("Could not share the image") }
            }
        }

        /** {title, start (epoch ms), mins, details, allDay}: opens the calendar app's new-event screen. */
        @JavascriptInterface
        fun addToCalendar(json: String) = runOnUiThread {
            try {
                startActivity(Calendars.insertIntent(json))
            } catch (e: ActivityNotFoundException) {
                toast("No calendar app on this phone")
            } catch (e: Exception) {
                toast("Could not open the calendar")
            }
        }

        /** Answers with window.onLoopwiseCalendar(json): {events: [{title, date, time}]} or {error}. */
        @JavascriptInterface
        fun findCalendarInterviews() = runOnUiThread {
            if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.READ_CALENDAR) == PackageManager.PERMISSION_GRANTED) findInterviews()
            else calendarPermission.launch(Manifest.permission.READ_CALENDAR)
        }

        // ---- problem log: LeetCode import ----

        /** Answers with window.onLoopwiseLeetCode(ok, text): text is a JSON array of {title, slug, at}, or a message. */
        @JavascriptInterface
        fun leetcodeRecent(username: String) = LeetCode.recent(username) { ok, text ->
            js("onLoopwiseLeetCode", ok.toString(), JSONObject.quote(text))
        }

        // ---- mock rounds: Do Not Disturb ----

        @JavascriptInterface
        fun quietState(): String = JSONObject()
            .put("on", QuietRounds.wanted(this@MainActivity) && QuietRounds.allowed(this@MainActivity))
            .put("allowed", QuietRounds.allowed(this@MainActivity))
            .toString()

        @JavascriptInterface
        fun setQuiet(on: Boolean) = runOnUiThread {
            if (on && !QuietRounds.allowed(this@MainActivity)) {
                pendingQuiet = true
                toast("Allow Loopwise to change Do Not Disturb, then come back")
                runCatching { startActivity(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)) }
                    .onFailure { pendingQuiet = false; toast("This phone has no Do Not Disturb settings for apps") }
                return@runOnUiThread
            }
            QuietRounds.setWanted(this@MainActivity, on)
        }

        // ---- flashcard widget ----

        /** Grades made on the card widget since the last call: [{id, g, at}]. */
        @JavascriptInterface
        fun takeCardGrades(): String = CardWidget.takeGrades(this@MainActivity)

        // ---- updates ----

        @JavascriptInterface
        fun appVersion(): String = UpdateCheck.currentVersion(this@MainActivity)

        /** False for Play installs, which Play updates; the page then hides "Check for updates". */
        @JavascriptInterface
        fun updatesFromGitHub(): Boolean = !UpdateCheck.fromPlay(this@MainActivity)

        @JavascriptInterface
        fun checkForUpdates() = UpdateCheck.check(this@MainActivity, manual = true) { r, failed ->
            runOnUiThread {
                when {
                    r != null -> showUpdate(r)
                    failed -> toast("Could not reach GitHub. Try again when you are online.")
                    else -> toast("Loopwise is up to date (${UpdateCheck.currentVersion(this@MainActivity)})")
                }
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView?.let { wv -> outState.putBundle(KEY_WEB_STATE, Bundle().also { wv.saveState(it) }) }
    }

    override fun onDestroy() {
        if (isFinishing) { MockTimer.stop(this); QuietRounds.end(this) }
        pendingMic?.deny()
        pendingMic = null
        speech?.shutdown()
        speech = null
        webView = null
        super.onDestroy()
    }

    companion object {
        const val ASSET_HOST = "appassets.androidplatform.net"
        /** Closes the pages' slide-out menu (common/shell.js); true if it was open. */
        private const val CLOSE_MENU =
            "document.documentElement.classList.contains('drawer') && (document.querySelector('.menu').click(), true)"
        const val HOME = "https://$ASSET_HOST/site/"
        private const val KEY_WEB_STATE = "web_state"
        private const val SETTINGS = "settings"
    }
}
