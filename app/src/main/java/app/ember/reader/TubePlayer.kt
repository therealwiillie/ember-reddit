package app.ember.reader

import android.annotation.SuppressLint
import android.app.Activity
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/**
 * YouTube's own small player, in a web view of its own, for one video.
 *
 * This is the way YouTube allows its videos to be shown in another app, and the rules it
 * sets for that are kept here and in [TubeLayout]: the player is used as it comes, with
 * its own buttons, links and adverts; nothing lies over it; it is never smaller than 200
 * by 200; it says who is showing it (the "Referer" that the page's own address gives);
 * nothing plays while Ember is not on the screen; the file is never fetched apart from
 * the player, so there is no download. Touches on it are YouTube's alone.
 *
 * The web view is made when a video is opened and thrown away when it is closed. It has
 * nothing to do with the ones Reddit's pages are in, and cookies from other sites are
 * refused in it, so YouTube is not told who you are by anything Ember keeps.
 *
 * It is not to be seen until YouTube says that the player is ready. If that takes too
 * long, or YouTube says the video may not be played here, [Listener.onTubeFailed] is
 * called, once.
 */
@SuppressLint("SetJavaScriptEnabled")
class TubePlayer(
    private val activity: Activity,
    /** Where the player goes. It fills this. */
    private val host: FrameLayout,
    /** What the player's own full screen button fills: all of the screen, above everything. */
    private val wholeScreen: FrameLayout,
    private val link: TubeLink,
    private val listener: Listener
) {

    interface Listener {
        /** The player is there and can be seen; it is now asked to play. */
        fun onTubeReady()

        fun onTubePlaying()

        /** It stopped: paused by you, or `ended`. */
        fun onTubeStopped(ended: Boolean)

        /** The player's own full screen button was pressed, or full screen was left. */
        fun onTubeWholeScreen(on: Boolean)

        /** Something in the player leads elsewhere: the video's page, a channel, an advert. */
        fun onTubeLink(uri: Uri)

        /** It cannot be played here. `words` says so to the person; `detail` is for the diary. */
        fun onTubeFailed(words: String, detail: String, hasPlayed: Boolean)

        fun onTubeNote(text: String)
    }

    /** Who is showing the player, in the form YouTube asks of an Android app: its package name as an address. */
    private val ownAddress = "https://" + activity.packageName

    private val main = Handler(Looper.getMainLooper())
    private var web: WebView? = null
    private var ready = false
    private var hasPlayed = false
    private var ended = false
    private var over = false
    private var at = link.start

    /** Ember is on the screen. Nothing may play while it is not, and that is YouTube's rule as well. */
    private var onScreen = true

    /** It has still to be asked to play: it became ready while Ember was away. */
    private var mayPlay = false

    /** What the player's full screen button has put up, and how to tell it that it was taken down. */
    private var big: View? = null
    private var bigDone: WebChromeClient.CustomViewCallback? = null
    private var turnedFrom = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED

    val isWholeScreen: Boolean get() = big != null

    private val tooLong = Runnable { fail("YouTube's player did not load.", "not ready after ${READY_WAIT_MS / 1000} s") }
    private val notPlaying = Runnable { listener.onTubeNote("YouTube: ready, but not playing after ${PLAY_WAIT_MS / 1000} s (an advert, or waiting for a tap)") }

    fun start() {
        if (!isSupported) {
            main.post { fail("This phone's web view is too old for YouTube's player.", "the page cannot talk to the app") }
            return
        }
        val made = runCatching { create() }.getOrElse {
            main.post { fail("YouTube's player did not load.", "no web view: ${it.javaClass.simpleName}") }
            return
        }
        web = made
        // (Seen only when the player is ready; until then the thumbnail stands in.)
        made.alpha = 0f
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        host.addView(made, FrameLayout.LayoutParams(fill, fill))
        val page = activity.assets.open("youtube.html").bufferedReader().use { it.readText() }
            .replace("__APP__", activity.packageName)
            .replace("__VIDEO__", link.id)
            .replace("__START__", link.start.toString())
        made.loadDataWithBaseURL(ownAddress, page, "text/html", "utf-8", null)
        main.postDelayed(tooLong, READY_WAIT_MS)
    }

    private fun create(): WebView = WebView(activity).apply {
        setBackgroundColor(Color.TRANSPARENT)
        isHorizontalScrollBarEnabled = false
        isVerticalScrollBarEnabled = false
        overScrollMode = View.OVER_SCROLL_NEVER
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            // The player is asked to play once it is on the screen: your tap on the link was the tap for that.
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
        // Only the page that came with the app can send notes, not YouTube's player inside it.
        WebViewCompat.addWebMessageListener(this, "EmberTube", setOf(ownAddress)) { view, message, _, isMainFrame, _ ->
            if (isMainFrame && view === web) message.data?.let { onNote(it) }
        }
        webViewClient = Client()
        webChromeClient = Chrome()
    }

    // ------------------------------------------------------------ from the page

    private fun onNote(text: String) {
        if (over) return
        val note = runCatching { JSONObject(text) }.getOrNull() ?: return
        when (note.optString("t")) {
            "ready" -> if (!ready) {
                ready = true
                main.removeCallbacks(tooLong)
                web?.alpha = 1f
                listener.onTubeReady()
                if (over) return
                mayPlay = true
                playIfOnScreen()
            }
            "state" -> {
                if (hasPlayed) at = note.optInt("at", at)
                when (note.optInt("state", UNSTARTED)) {
                    PLAYING -> {
                        main.removeCallbacks(notPlaying)
                        hasPlayed = true
                        ended = false
                        listener.onTubePlaying()
                    }
                    PAUSED -> listener.onTubeStopped(ended = false)
                    ENDED -> {
                        at = 0
                        ended = true
                        listener.onTubeStopped(ended = true)
                    }
                }
            }
            "blocked" -> listener.onTubeNote("YouTube: this phone did not let the player start by itself; its own play button does")
            "error" -> {
                val code = note.optInt("code")
                fail(TubeErrors.words(code), TubeErrors.detail(code))
            }
            "broken" -> fail("YouTube's player did not load.", note.optString("why").take(80))
        }
    }

    /** Your tap on the link was for this: it plays once the player is there and Ember is on the screen. */
    private fun playIfOnScreen() {
        if (!mayPlay || !onScreen || over) return
        mayPlay = false
        ask("play")
        main.postDelayed(notPlaying, PLAY_WAIT_MS)
    }

    private fun ask(what: String) {
        web?.evaluateJavascript("window.emberTube && window.emberTube.$what();", null)
    }

    private fun fail(words: String, detail: String) {
        if (over) return
        over = true
        main.removeCallbacksAndMessages(null)
        listener.onTubeFailed(words, "YouTube: $detail", hasPlayed)
    }

    // ------------------------------------------------------------- from the app

    /**
     * Where the video is now, in seconds, asked from the player itself (it only tells by
     * itself when it starts and stops). Answers at once with what it last said if the
     * player does not answer.
     */
    fun whereNow(done: (Int) -> Unit) {
        val view = web
        var answered = false
        fun answer(seconds: Int) {
            if (answered) return
            answered = true
            done(seconds)
        }
        // (Before it has played the player does not know of the link's start, and after the
        // end it is at the very end: there what was noted here is better.)
        if (view == null || !hasPlayed || ended) {
            answer(at)
            return
        }
        view.evaluateJavascript("window.emberTube ? window.emberTube.now() : -1") { raw ->
            answer(raw?.toIntOrNull()?.takeIf { it >= 0 } ?: at)
        }
        Handler(Looper.getMainLooper()).postDelayed({ answer(at) }, 400)
    }

    fun pause() = ask("pause")

    /** Ember leaves the screen: the video stops with it. It stays paused afterwards, like Reddit's. */
    fun onPause() {
        onScreen = false
        pause()
        web?.onPause()
    }

    fun onResume() {
        onScreen = true
        web?.onResume()
        playIfOnScreen()
    }

    /** Leaves full screen. False when it was not on. */
    fun leaveWholeScreen(): Boolean {
        val view = big ?: return false
        val done = bigDone
        big = null
        bigDone = null
        wholeScreen.removeView(view)
        wholeScreen.visibility = View.GONE
        activity.requestedOrientation = turnedFrom
        runCatching { done?.onCustomViewHidden() }
        listener.onTubeWholeScreen(false)
        return true
    }

    /** Stops it and lets go of everything. */
    fun close() {
        over = true
        main.removeCallbacksAndMessages(null)
        leaveWholeScreen()
        val view = web ?: return
        web = null
        host.removeView(view)
        view.stopLoading()
        // (An empty page first, so that the sound stops now and not when the web view is cleared away.)
        view.loadUrl("about:blank")
        view.destroy()
    }

    // ------------------------------------------------------------- the web view

    private inner class Client : WebViewClient() {
        /** The player's links (its title, YouTube's sign, an advert) lead out of the small player. */
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            val web = uri.scheme == "https" || uri.scheme == "http"
            if (!request.isForMainFrame && web) return false
            // (Nothing may take the page away by itself, without a finger on the player.)
            if (request.hasGesture() && (web || uri.scheme == "vnd.youtube")) listener.onTubeLink(uri)
            return true
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (isPlayer(request)) fail("YouTube's player did not load.", "could not be reached (${error.errorCode})")
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (isPlayer(request)) fail("YouTube's player did not load.", "its page answered ${response.statusCode}")
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view === web) {
                // This web view cannot be used any more, and is taken out here (see close).
                leaveWholeScreen()
                host.removeView(view)
                web = null
                fail("YouTube's player stopped working.", if (detail.didCrash()) "the web view crashed" else "the phone ran out of memory")
            }
            view.destroy()
            return true
        }

        private fun isPlayer(request: WebResourceRequest): Boolean =
            !ready && !request.isForMainFrame && request.url.path.orEmpty().startsWith("/embed/") &&
                TubeLink.isYouTube(request.url.host.orEmpty())
    }

    private inner class Chrome : WebChromeClient() {
        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            if (big != null || over) {
                callback.onCustomViewHidden()
                return
            }
            big = view
            bigDone = callback
            val fill = ViewGroup.LayoutParams.MATCH_PARENT
            wholeScreen.addView(view, FrameLayout.LayoutParams(fill, fill))
            wholeScreen.visibility = View.VISIBLE
            wholeScreen.bringToFront()
            // A wide video fills the screen with the phone on its side, either way up. A Short stays upright.
            turnedFrom = activity.requestedOrientation
            if (!link.tall) activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            listener.onTubeWholeScreen(true)
        }

        override fun onHideCustomView() {
            leaveWholeScreen()
        }
    }

    companion object {
        /** YouTube has this long to put its player up. */
        const val READY_WAIT_MS = 12_000L
        private const val PLAY_WAIT_MS = 20_000L

        private const val UNSTARTED = -1
        private const val ENDED = 0
        private const val PLAYING = 1
        private const val PAUSED = 2

        val isSupported: Boolean get() = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)
    }
}
