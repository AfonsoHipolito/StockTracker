package com.stocktracker.app

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Lets the web app fetch prices from Yahoo Finance (the browser rules inside the WebView block
 * those requests). Only Yahoo Finance hosts are allowed. The answer comes back through
 * window.__netDone(id, ok, body).
 */
class NetBridge(private val webView: WebView) {
    private val pool = Executors.newFixedThreadPool(4)
    private val main = Handler(Looper.getMainLooper())

    @JavascriptInterface
    fun get(id: Int, url: String) {
        pool.execute {
            val (ok, body) = try {
                val u = URL(url)
                require(u.protocol == "https" && u.host in ALLOWED_HOSTS) { "Host not allowed" }
                val conn = (u.openConnection() as HttpURLConnection).apply {
                    connectTimeout = 12_000
                    readTimeout = 12_000
                    setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 15) StockTracker")
                    setRequestProperty("Accept", "application/json")
                }
                try {
                    val code = conn.responseCode
                    val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                    val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
                    if (code in 200..299 || text.contains("\"chart\"")) true to text else false to "HTTP $code"
                } finally {
                    conn.disconnect()
                }
            } catch (e: Exception) {
                false to (e.message ?: e.javaClass.simpleName)
            }
            val js = "window.__netDone($id, $ok, ${JSONObject.quote(body)})"
            main.post { webView.evaluateJavascript(js, null) }
        }
    }

    companion object {
        private val ALLOWED_HOSTS = setOf("query1.finance.yahoo.com", "query2.finance.yahoo.com")
    }
}
