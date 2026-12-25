package com.abhinavxt.loopwise

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.Manifest
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Build
import androidx.core.content.ContextCompat
import android.net.Uri
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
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
import androidx.webkit.WebViewAssetLoader

/**
 * Shows the bundled Loopwise site (app/src/main/assets/site) in a WebView.
 *
 * Pages are served from https://appassets.androidplatform.net/site/ so they get a
 * normal https origin: localStorage keeps progress, and relative links between the
 * courses work. Links to any other site open in the user's browser.
 */
class MainActivity : ComponentActivity() {

    private var webView: WebView? = null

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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Reminders.schedule(this) // re-arm after a force stop, which clears alarms
        enableEdgeToEdge()
        val webState = savedInstanceState?.getBundle(KEY_WEB_STATE)
        // Back walks the WebView's history first, then leaves the app.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val wv = webView
                if (wv != null && wv.canGoBack()) {
                    wv.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                }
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
                            if (webState == null || wv.restoreState(webState) == null) {
                                wv.loadUrl(HOME)
                            }
                        }
                    },
                )
            }
        }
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
            addJavascriptInterface(Bridge(), "LoopwiseApp")

            webViewClient = object : WebViewClient() {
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

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()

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
            val needsAsk = Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(
                this@MainActivity, Manifest.permission.POST_NOTIFICATIONS,
            ) != PackageManager.PERMISSION_GRANTED
            if (needsAsk) {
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

        /** Latest due counts from the home page, used in the reminder's text. */
        @JavascriptInterface
        fun updateStats(json: String) {
            if (json.length < 500) Reminders.saveStats(this@MainActivity, json)
        }

        @JavascriptInterface
        fun copyText(text: String) = runOnUiThread {
            getSystemService(ClipboardManager::class.java)
                .setPrimaryClip(ClipData.newPlainText("Loopwise", text))
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView?.let { wv -> outState.putBundle(KEY_WEB_STATE, Bundle().also { wv.saveState(it) }) }
    }

    override fun onDestroy() {
        webView = null
        super.onDestroy()
    }

    private companion object {
        const val ASSET_HOST = "appassets.androidplatform.net"
        const val HOME = "https://$ASSET_HOST/site/"
        const val KEY_WEB_STATE = "web_state"
    }
}
