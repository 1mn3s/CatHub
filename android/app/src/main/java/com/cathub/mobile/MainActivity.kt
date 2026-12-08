package com.cathub.mobile

import android.annotation.SuppressLint
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    private val prefs by lazy {
        getSharedPreferences("cathub_mobile_prefs", MODE_PRIVATE)
    }

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        val data = result.data
        val uris = when {
            result.resultCode != RESULT_OK || data == null -> null
            data.clipData != null -> {
                val clip = data.clipData!!
                Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
            }
            data.data != null -> arrayOf(data.data!!)
            else -> null
        }
        callback.onReceiveValue(uris)
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0C0F17"))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.allowFileAccess = true
            settings.allowContentAccess = true
            settings.loadsImagesAutomatically = true
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            settings.userAgentString = "${settings.userAgentString} CatHubAndroid/${BuildConfig.CATHUB_VERSION}"
        }

        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(webView, true)
        }

        webView.addJavascriptInterface(CatHubJsBridge(), "CatHubMobile")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val target = request.url
                val scheme = target.scheme?.lowercase() ?: return false
                if (scheme == "file" || scheme == "about") return false

                val savedUri = Uri.parse(getSavedServerUrl())
                val savedScheme = savedUri.scheme?.lowercase()
                val savedHost = savedUri.host
                val savedPort = effectivePort(savedScheme, savedUri.port)
                val targetPort = effectivePort(scheme, target.port)
                if (
                    savedScheme != null &&
                    savedHost != null &&
                    scheme == savedScheme &&
                    target.host.equals(savedHost, ignoreCase = true) &&
                    targetPort == savedPort
                ) {
                    return false
                }

                // External links (GitHub Releases, Vercel Portal, web citations) open in Android browser
                if (scheme == "http" || scheme == "https" || scheme == "mailto") {
                    openExternal(target.toString())
                    return true
                }
                return false
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                if (request.isForMainFrame) {
                    val failedUrl = request.url?.toString() ?: ""
                    if (!failedUrl.startsWith("file://")) {
                        val reason = Uri.encode("Não foi possível alcançar o servidor ($failedUrl). Verifique se o CatHub está ligado no PC/VPS e na mesma rede.")
                        view.loadUrl("file:///android_asset/connect.html?error=$reason")
                    }
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams
            ): Boolean {
                this@MainActivity.filePathCallback?.onReceiveValue(null)
                this@MainActivity.filePathCallback = filePathCallback

                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    val acceptTypes = fileChooserParams.acceptTypes.filter { it.isNotBlank() }
                    if (acceptTypes.isNotEmpty()) {
                        putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes.toTypedArray())
                    }
                    if (fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }
                return try {
                    fileChooserLauncher.launch(Intent.createChooser(intent, "Selecionar arquivo"))
                    true
                } catch (_: Exception) {
                    this@MainActivity.filePathCallback = null
                    false
                }
            }
        }

        webView.setDownloadListener { url, _, _, _, _ ->
            openExternal(url)
        }

        setContentView(webView)

        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        ViewCompat.setOnApplyWindowInsetsListener(webView) { view, windowInsets ->
            val insets = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime()
            )
            view.setPadding(insets.left, insets.top, insets.right, insets.bottom)
            windowInsets
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })

        val savedUrl = getSavedServerUrl()
        if (savedUrl.isNotEmpty()) {
            webView.loadUrl(savedUrl)
        } else {
            openConnectScreen()
        }
    }

    private fun effectivePort(scheme: String?, port: Int): Int {
        if (port > 0) return port
        return if (scheme == "https") 443 else 80
    }

    private fun getSavedServerUrl(): String {
        return prefs.getString("server_url", "")?.trim() ?: ""
    }

    private fun saveServerUrl(url: String) {
        val clean = url.trim().trimEnd('/')
        prefs.edit().putString("server_url", clean).apply()

        val recent = readRecentServers().toMutableList()
        recent.removeAll { it.equals(clean, ignoreCase = true) }
        recent.add(0, clean)
        val trimmed = recent.take(6)
        val json = JSONArray(trimmed).toString()
        prefs.edit().putString("recent_servers", json).apply()
    }

    private fun readRecentServers(): List<String> {
        val raw = prefs.getString("recent_servers", "[]") ?: "[]"
        return try {
            val arr = JSONArray(raw)
            List(arr.length()) { i -> arr.optString(i) }.filter { it.isNotBlank() }
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun removeRecent(url: String) {
        val next = readRecentServers().filterNot { it.equals(url, ignoreCase = true) }
        prefs.edit().putString("recent_servers", JSONArray(next).toString()).apply()
        if (getSavedServerUrl().equals(url, ignoreCase = true)) {
            prefs.edit().remove("server_url").apply()
        }
    }

    private fun openConnectScreen() {
        webView.loadUrl("file:///android_asset/connect.html")
    }

    private fun openExternal(url: String) {
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
            startActivity(intent)
        } catch (_: Exception) {
            // Ignore malformed URLs
        }
    }

    inner class CatHubJsBridge {
        @JavascriptInterface
        fun getAppVersion(): String = BuildConfig.CATHUB_VERSION

        @JavascriptInterface
        fun isPlayStore(): Boolean = BuildConfig.IS_PLAY_STORE

        @JavascriptInterface
        fun getSavedServerUrl(): String = this@MainActivity.getSavedServerUrl()

        @JavascriptInterface
        fun getRecentServersJson(): String = JSONArray(readRecentServers()).toString()

        @JavascriptInterface
        fun connectToServer(rawUrl: String) {
            val trimmed = rawUrl.trim()
            if (trimmed.isEmpty()) return
            val normalized = if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
                trimmed
            } else {
                "http://$trimmed"
            }.trimEnd('/')
            runOnUiThread {
                saveServerUrl(normalized)
                webView.loadUrl(normalized)
            }
        }

        @JavascriptInterface
        fun removeRecentServer(rawUrl: String) {
            runOnUiThread { removeRecent(rawUrl) }
        }

        @JavascriptInterface
        fun openServerPicker() {
            runOnUiThread { openConnectScreen() }
        }

        @JavascriptInterface
        fun openSynchronizer() {
            runOnUiThread {
                startActivity(Intent(this@MainActivity, com.cathub.mobile.sync.SyncActivity::class.java))
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String) {
            runOnUiThread { openExternal(url) }
        }

        @JavascriptInterface
        fun openOfflineEditor() {
            runOnUiThread { webView.loadUrl("file:///android_asset/offline-editor.html") }
        }

        @JavascriptInterface
        fun getOfflineNotesJson(): String =
            prefs.getString("offline_notes_json", "[]") ?: "[]"

        @JavascriptInterface
        fun saveOfflineNotesJson(json: String) {
            synchronized(this@MainActivity) {
                JSONArray(json)
                check(prefs.edit().putString("offline_notes_json", json).commit())
            }
        }

        @JavascriptInterface
        fun clearOfflineNotes() {
            prefs.edit().remove("offline_notes_json").apply()
        }

        @JavascriptInterface
        fun acknowledgeOfflineNote(id: String, updatedAt: String) {
            synchronized(this@MainActivity) {
                val notes = JSONArray(prefs.getString("offline_notes_json", "[]") ?: "[]")
                val remaining = JSONArray()
                for (i in 0 until notes.length()) {
                    val note = notes.getJSONObject(i)
                    if (note.optString("id") != id || note.optString("updatedAt") != updatedAt) {
                        remaining.put(note)
                    }
                }
                // Persist acknowledgment before returning; failed writes leave the queue retryable.
                check(prefs.edit().putString("offline_notes_json", remaining.toString()).commit())
            }
        }
    }
}
