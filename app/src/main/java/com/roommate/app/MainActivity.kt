package com.roommate.app

import android.annotation.SuppressLint
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.text.DateFormat
import java.util.Date

/**
 * Launcher activity. Hosts the Three.js room in a WebView and a compact native clock.
 * Also registered for the HOME intent (see AndroidManifest.xml).
 */
class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var timeView: TextView
    private lateinit var dateView: TextView
    private val handler = Handler(Looper.getMainLooper())
    private var roomReady = false

    private val clockTick = object : Runnable {
        override fun run() {
            updateClock()
            handler.postDelayed(this, 15_000L)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = false

        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mediaPlaybackRequiresUserGesture = false
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest
                ): WebResourceResponse? = assetLoader.shouldInterceptRequest(request.url)

                // Never let the room page navigate away from our own asset origin.
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean = request.url.host != WebViewAssetLoader.DEFAULT_DOMAIN
            }
            addJavascriptInterface(Bridge(), "AndroidBridge")
        }
        root.addView(
            webView,
            FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT)
        )

        // Compact time/date, top-left, kept small so it never covers the character.
        timeView = TextView(this).apply {
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 30f)
            setShadowLayer(6f, 0f, 2f, 0xAA000000.toInt())
        }
        dateView = TextView(this).apply {
            setTextColor(0xDDFFFFFF.toInt())
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setShadowLayer(6f, 0f, 2f, 0xAA000000.toInt())
        }
        val clockBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            addView(timeView)
            addView(dateView)
        }
        val pad = (16 * resources.displayMetrics.density).toInt()
        root.addView(
            clockBox,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.START
            )
        )
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            clockBox.setPadding(pad + bars.left, pad + bars.top, pad, 0)
            insets
        }

        setContentView(root)
        updateClock()

        webView.loadUrl("https://${WebViewAssetLoader.DEFAULT_DOMAIN}/assets/room/index.html")
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        runJs("window.Room && window.Room.resume()")
        handler.post(clockTick)
    }

    override fun onPause() {
        handler.removeCallbacks(clockTick)
        runJs("window.Room && window.Room.pause()")
        webView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        (webView.parent as? FrameLayout)?.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }

    // A launcher should not close on Back.
    @Deprecated("Launcher stays open on back")
    override fun onBackPressed() { /* no-op */ }

    private fun updateClock() {
        val now = Date()
        timeView.text = DateFormat.getTimeInstance(DateFormat.SHORT).format(now)
        dateView.text = java.text.SimpleDateFormat("EEEE, d MMMM", java.util.Locale.getDefault()).format(now)
    }

    private fun runJs(script: String) {
        if (!::webView.isInitialized) return
        webView.evaluateJavascript(script, null)
    }

    /**
     * JS -> Kotlin bridge. Every message is JSON and validated against a fixed allow-list
     * of types; anything else is dropped.
     */
    inner class Bridge {
        @JavascriptInterface
        fun post(json: String?) {
            if (json == null || json.length > MAX_MESSAGE_CHARS) return
            val msg = try { JSONObject(json) } catch (e: Exception) { return }
            when (msg.optString("type")) {
                "ready" -> { roomReady = true; Log.i(TAG, "Room ready: ${msg.optString("character")}") }
                "error" -> Log.e(TAG, "Room error: ${msg.optString("message").take(300)}")
                "fps" -> Log.d(TAG, "Room fps: ${msg.optDouble("value", -1.0)}")
                else -> Log.w(TAG, "Dropped unknown bridge message type")
            }
        }
    }

    companion object {
        private const val TAG = "Roommate"
        private const val MAX_MESSAGE_CHARS = 4096
    }
}
