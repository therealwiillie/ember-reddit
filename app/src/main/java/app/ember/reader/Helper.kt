package app.ember.reader

import android.annotation.SuppressLint
import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.Locale

/**
 * The app's own unseen page.
 *
 * Some work has to be done as you, with the login the WebView keeps, but belongs
 * to no page you are looking at: reading your list of subreddits, asking Reddit
 * whether you are still logged in, logging out, forgetting what was kept for an
 * account. It used to be done by whichever page was on screen, which meant that
 * opening another page, or leaving the app for a moment, threw the work away.
 *
 * Now it has a WebView of its own that is never shown. It is handed the same bare
 * page a fast page starts from, at an address on old Reddit that is never sent to
 * Reddit (the app answers it itself), so it has old Reddit's cookies and nothing
 * else: no feed is loaded for it and it costs Reddit nothing to keep. ember.js
 * runs on it exactly as on every other page, which matters for two reasons: the
 * requests it makes are the same ones, from the same browser, that a visible page
 * would make, and the code that reads Reddit's answers arrives with every look
 * update, so it can be mended without a new app. The password and the cookies
 * never leave the WebView; this class sees neither.
 *
 * Work is asked for with run(): one job, one answer (or null when none came in
 * time). The page does one request to Reddit per job; whoever asks decides what
 * comes next, and so keeps its place if the phone pauses everything in between.
 */
class Helper(
    private val activity: Activity,
    private val holder: FrameLayout,
    private val script: () -> String,
    private val note: (String) -> Unit,
    private val onSlow: () -> Unit
) {

    private class Waiting(val kind: String, val arg: JSONObject?, val timeoutMs: Long, val done: (JSONObject?) -> Unit) {
        /** How often the page turned out not to be ready for this job. */
        var tries = 0
    }

    private val handler = Handler(Looper.getMainLooper())
    private val supported =
        WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)

    private var web: WebView? = null
    private var handle: ScriptHandler? = null

    /** The page has said it is there and listening. */
    private var ready = false

    /** The page is being loaded, and since when. */
    private var loadingSince = 0L

    /** How many times in a row the page failed to come up. */
    private var failedLoads = 0

    private val queue = ArrayDeque<Waiting>()
    private val pending = HashMap<Int, Waiting>()
    private var nextId = 0
    private var shutDown = false

    /** Can this phone's WebView do this at all? (Every WebView from the last several years can.) */
    val isSupported: Boolean get() = supported

    /**
     * Asks the page to do one job. `done` is always called, once, on the main
     * thread: with the page's answer, or with null if none came within `timeoutMs`
     * (the page could not be started, or Reddit never answered).
     */
    fun run(kind: String, arg: JSONObject?, timeoutMs: Long, done: (JSONObject?) -> Unit) {
        if (shutDown || !supported) {
            handler.post { done(null) }
            return
        }
        val job = Waiting(kind, arg, timeoutMs, done)
        if (ready) send(job) else {
            queue.addLast(job)
            // A job that waits for the page is not kept waiting for ever either.
            handler.postDelayed({
                if (queue.remove(job)) job.done(null)
            }, PAGE_TIMEOUT_MS + timeoutMs)
            load()
        }
    }

    /** The look was updated, or the theme or a setting changed: the page starts again with the new script. */
    fun restart() {
        if (shutDown || !supported) return
        val view = web ?: return
        handle?.remove()
        handle = WebViewCompat.addDocumentStartJavaScript(view, script(), setOf("https://$HOST"))
        // Jobs under way finish on the page as it is; it is swapped when it is idle.
        if (pending.isEmpty()) {
            ready = false
            loadingSince = 0L
            load()
        } else {
            restartWhenIdle = true
        }
    }

    private var restartWhenIdle = false

    /** Empties the WebView's own store of files (shared by every WebView in the app). */
    fun clearWebCache() {
        web?.clearCache(true)
    }

    fun shutDown() {
        shutDown = true
        handler.removeCallbacksAndMessages(null)
        queue.clear()
        pending.clear()
        destroyView()
    }

    // ------------------------------------------------------------------ the page

    @SuppressLint("SetJavaScriptEnabled")
    private fun view(): WebView {
        web?.let { return it }
        val view = WebView(activity)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.setSupportMultipleWindows(false)
        // Never seen, never touched: one pixel, in a corner, under everything.
        view.visibility = View.INVISIBLE
        view.isFocusable = false
        view.isFocusableInTouchMode = false
        view.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        holder.addView(view, 0, ViewGroup.LayoutParams(1, 1))

        handle = WebViewCompat.addDocumentStartJavaScript(view, script(), setOf("https://$HOST"))
        WebViewCompat.addWebMessageListener(view, "EmberNative", setOf("https://$HOST")) { _, message, _, isMainFrame, _ ->
            val text = message.data
            if (isMainFrame && text != null) handler.post { onMessage(text) }
        }
        view.webViewClient = object : WebViewClient() {
            // The page never goes anywhere: whatever it tries to open is refused.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

            // Runs on the WebView's own thread. The page itself is answered here, so
            // Reddit is never asked for it; what the page then asks Reddit goes out as usual.
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                if (!request.isForMainFrame) return null
                val uri = request.url
                val own = uri.scheme == "https" && uri.host?.lowercase(Locale.ROOT) == HOST && uri.path == PATH
                val body = if (own) PAGE else "<!DOCTYPE html><html><head></head><body></body></html>"
                return WebResourceResponse(
                    "text/html", "utf-8", 200, "OK",
                    mapOf("Cache-Control" to "no-store"),
                    ByteArrayInputStream(body.toByteArray(Charsets.UTF_8))
                )
            }

            override fun onPageFinished(view: WebView, url: String?) {
                // The page says "worker" for itself when ember.js has started on it.
                // Should it not (an old WebView, a broken look), the watch below gives up.
            }

            // The WebView's own process was stopped by the phone (it does that to save
            // memory). The view is thrown away; the next job starts a new one.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                handler.post {
                    note("helper page: the phone stopped it; it starts again when next needed")
                    destroyView()
                    failAll()
                }
                return true
            }
        }
        web = view
        return view
    }

    private fun destroyView() {
        val view = web ?: return
        web = null
        handle = null
        ready = false
        loadingSince = 0L
        runCatching {
            (view.parent as? ViewGroup)?.removeView(view)
            view.destroy()
        }
    }

    private fun load() {
        if (shutDown) return
        val now = android.os.SystemClock.elapsedRealtime()
        if (loadingSince != 0L && now - loadingSince < PAGE_TIMEOUT_MS) return
        loadingSince = now
        val started = now
        view().loadUrl("https://$HOST$PATH")
        handler.postDelayed({
            if (ready || loadingSince != started) return@postDelayed
            // It never said it was there.
            loadingSince = 0L
            failedLoads++
            note("helper page did not start (try $failedLoads)")
            if (failedLoads <= 2 && queue.isNotEmpty()) {
                destroyView()
                load()
            } else {
                failAll()
            }
        }, PAGE_TIMEOUT_MS)
    }

    private fun failAll() {
        val waiting = queue.toList() + pending.values.toList()
        queue.clear()
        pending.clear()
        for (job in waiting) job.done(null)
    }

    private fun send(job: Waiting) {
        val view = web
        if (view == null) {
            job.done(null)
            return
        }
        val id = ++nextId
        pending[id] = job
        val arg = job.arg?.toString() ?: "null"
        val call = "(function () { try { if (window.__ember && window.__ember.job) " +
            "return window.__ember.job($id, ${JSONObject.quote(job.kind)}, $arg); } catch (e) {} return 'no'; })();"
        view.evaluateJavascript(call) { raw ->
            if (raw != "\"ok\"" && pending.remove(id) != null) {
                // The page is not what it should be: start it again, and this job with it.
                ready = false
                loadingSince = 0L
                if (++job.tries <= 2) {
                    queue.addLast(job)
                    load()
                } else {
                    job.done(null)
                }
            }
        }
        handler.postDelayed({
            if (pending.remove(id) != null) {
                job.done(null)
                idle()
            }
        }, job.timeoutMs)
    }

    private fun onMessage(text: String) {
        if (shutDown) return
        val message = runCatching { JSONObject(text) }.getOrNull() ?: return
        when (message.optString("t")) {
            "worker" -> {
                ready = true
                loadingSince = 0L
                failedLoads = 0
                while (queue.isNotEmpty()) send(queue.removeFirst())
            }
            "job" -> {
                val job = pending.remove(message.optInt("id")) ?: return
                job.done(message)
                idle()
            }
            // Reddit answered "too many requests" to something this page asked for.
            "slow" -> onSlow()
        }
    }

    /** Nothing is under way: a restart that was waiting for that happens now. */
    private fun idle() {
        if (restartWhenIdle && pending.isEmpty()) {
            restartWhenIdle = false
            ready = false
            loadingSince = 0L
            load()
        }
    }

    private companion object {
        const val HOST = "old.reddit.com"

        /** The address of the unseen page. ember.js knows it by the same name. Never sent to Reddit. */
        const val PATH = "/ember-worker"

        /** The same bare page a fast page starts from. */
        const val PAGE = "<!DOCTYPE html><html class=\"ember-shell\"><head><meta charset=\"utf-8\">" +
            "<title>reddit</title></head><body></body></html>"

        /** How long the page may take to say it is there. */
        const val PAGE_TIMEOUT_MS = 8_000L
    }
}
