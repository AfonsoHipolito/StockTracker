package com.stocktracker.app

import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebView
import org.json.JSONObject
import java.net.CookieHandler
import java.net.CookieManager
import java.net.CookiePolicy
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.Executors

/**
 * Lets the web app call Yahoo Finance (the WebView's browser rules block those requests).
 * Only Yahoo hosts are allowed. A URL containing {crumb} gets a Yahoo session first, the same
 * way yfinance does (cookie from fc.yahoo.com, then /v1/test/getcrumb). The answer comes back
 * through window.__netDone(id, ok, body).
 */
class NetBridge(private val webView: WebView) {
    private val pool = Executors.newFixedThreadPool(4)
    private val main = Handler(Looper.getMainLooper())

    @Volatile private var crumb: String? = null
    private val crumbLock = Any()

    init {
        if (CookieHandler.getDefault() == null) CookieHandler.setDefault(CookieManager(null, CookiePolicy.ACCEPT_ALL))
    }

    @JavascriptInterface
    fun get(id: Int, url: String) {
        pool.execute {
            val (ok, body) = try {
                if (url.contains("{crumb}")) withCrumb(url) else request(url)
            } catch (e: Exception) {
                false to (e.message ?: e.javaClass.simpleName)
            }
            val js = "window.__netDone($id, $ok, ${JSONObject.quote(body)})"
            main.post { webView.evaluateJavascript(js, null) }
        }
    }

    private fun withCrumb(url: String): Pair<Boolean, String> {
        val first = request(url.replace("{crumb}", enc(sessionCrumb(false))))
        if (first.first) return first
        // Expired session: get a new crumb once and try again.
        return request(url.replace("{crumb}", enc(sessionCrumb(true))))
    }

    private fun sessionCrumb(renew: Boolean): String = synchronized(crumbLock) {
        if (!renew) crumb?.let { return it }
        request("https://fc.yahoo.com/") // sets the session cookie (the page itself answers 404)
        val (ok, text) = request("https://query1.finance.yahoo.com/v1/test/getcrumb")
        val c = text.trim()
        require(ok && c.isNotEmpty() && !c.contains('<') && !c.contains('{')) { "Yahoo session refused" }
        crumb = c
        c
    }

    private fun request(url: String): Pair<Boolean, String> {
        val u = URL(url)
        require(u.protocol == "https" && u.host in ALLOWED_HOSTS) { "Host not allowed" }
        val conn = (u.openConnection() as HttpURLConnection).apply {
            connectTimeout = 12_000
            readTimeout = 15_000
            instanceFollowRedirects = true
            setRequestProperty("User-Agent", USER_AGENT)
            setRequestProperty("Accept", "application/json,text/plain,*/*")
        }
        return try {
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
            if (code in 200..299 || text.contains("\"chart\"")) true to text else false to "HTTP $code"
        } finally {
            conn.disconnect()
        }
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    companion object {
        private val ALLOWED_HOSTS = setOf("query1.finance.yahoo.com", "query2.finance.yahoo.com", "fc.yahoo.com")
        private const val USER_AGENT =
            "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"
    }
}
