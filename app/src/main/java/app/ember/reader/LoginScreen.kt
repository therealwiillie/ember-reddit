package app.ember.reader

import android.annotation.SuppressLint
import android.app.Activity
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Typeface
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.view.isVisible
import androidx.webkit.ScriptHandler
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.Locale

/**
 * The screen Ember opens on when nobody is logged in.
 *
 * Old Reddit can only be used with an account, so without one there is nothing
 * to show: no feed, no saved copy, no error. This screen says so in one line
 * under the app's name and icon, and shows Reddit's own login page underneath.
 * The menu, search and every other control are out of reach while it is up; only
 * a small "Settings" link remains, for the theme and for Diagnostics.
 *
 * The password is typed into Reddit's page and goes to Reddit. Ember never reads
 * what is typed, and keeps nothing but what the WebView itself keeps to stay
 * logged in (Reddit's cookies, in the app's private storage). To notice that the
 * login has gone through, this screen looks only at three things: the address
 * the page has moved to, whether a cookie with the name Reddit gives a login
 * exists (its name only, never its contents), and whether a page of old Reddit
 * says "logged in". It then asks the app to check with Reddit who is logged in.
 *
 * Reddit's login page is coloured from the theme by ember.js (the part called
 * otherRedditPage), which arrives with every look update. The same script hides
 * the ways of signing in that cannot work inside an app; the two that are refused
 * outright (Google and Apple will not sign anyone in from inside another app) are
 * also stopped here, with a message, should a link to them be followed anyway.
 *
 * Reddit's page is never seen half-done. A cover in the theme's background lies
 * over it (with a turning circle if it takes more than a moment) from the moment
 * a page starts loading until ember.js says the page has been coloured and
 * tidied. The same cover comes down the moment the login seems to have gone
 * through, so the page Reddit moves on to afterwards (its front page) is never
 * shown here either. The cover can never stay for good: it lifts by itself a
 * little after a page has finished, and after a few seconds whatever happens.
 */
class LoginScreen(
    private val activity: Activity,
    private val root: FrameLayout,
    private var theme: Theme,
    private val script: () -> String,
    private val listener: Listener
) {

    interface Listener {
        /** The small Settings link was tapped. */
        fun onLoginSettings()

        /**
         * Something suggests the login has gone through: `why` says what. `name` is
         * the user name when a page of Reddit's own showed it. The app checks with Reddit.
         */
        fun onLoginSeen(why: String, name: String?)

        /** A link on the login page leads away from Reddit: it belongs in the browser. */
        fun onLoginOutsideLink(uri: Uri)

        /** A line for Settings > Diagnostics. */
        fun onLoginNote(text: String)
    }

    private val density = activity.resources.displayMetrics.density
    private val handler = Handler(Looper.getMainLooper())
    private val column = LinearLayout(activity)
    private val icon = ImageView(activity)
    private val name = TextView(activity)
    private val line = TextView(activity)
    private val settingsLink = TextView(activity)
    private val status = TextView(activity)
    private val retry = TextView(activity)
    private val progress = ProgressBar(activity, null, android.R.attr.progressBarStyleHorizontal)
    private val webHolder = FrameLayout(activity)

    /** What lies over Reddit's page while it is not ready to be seen: the theme's background, a turning circle, a few words. */
    private val veil = LinearLayout(activity)
    private val veilCircle = ProgressBar(activity)
    private val veilWords = TextView(activity)

    /** The cover is down because the login seems to have gone through and Reddit is being asked. */
    private var checking = false
    private val showCircle = Runnable { if (veil.isVisible) veilCircle.visibility = View.VISIBLE }
    private val liftLate = Runnable { if (!checking && !failed) lift() }
    private val stopChecking = Runnable { stillOut() }
    private var web: WebView? = null
    private var handle: ScriptHandler? = null

    /** Did the login cookie exist when this screen last looked? (Its name only.) */
    private var hadCookie = false
    private var lastSeenAt = 0L
    private var watching = false
    private var failed = false

    val isOpen: Boolean get() = root.isVisible

    init {
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        fun dp(value: Int) = (value * density).toInt()

        icon.setImageResource(R.mipmap.ic_launcher_round)
        icon.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO

        name.setText(R.string.app_name)
        name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
        name.typeface = Typeface.DEFAULT_BOLD

        settingsLink.text = "Settings"
        settingsLink.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        settingsLink.gravity = Gravity.CENTER
        settingsLink.setPadding(dp(14), 0, dp(14), 0)
        settingsLink.isClickable = true
        settingsLink.isFocusable = true
        settingsLink.setOnClickListener { listener.onLoginSettings() }

        val head = LinearLayout(activity)
        head.orientation = LinearLayout.HORIZONTAL
        head.gravity = Gravity.CENTER_VERTICAL
        // The heading is kept small: the room belongs to Reddit's login page, which
        // should fit under it without scrolling.
        head.setPadding(dp(16), dp(8), dp(10), 0)
        head.addView(icon, LinearLayout.LayoutParams(dp(32), dp(32)).apply { marginEnd = dp(10) })
        head.addView(name, LinearLayout.LayoutParams(0, wrap, 1f))
        head.addView(settingsLink, LinearLayout.LayoutParams(wrap, dp(36)))

        line.text = "Log in on Reddit's own page. Ember never sees your password."
        line.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        line.setLineSpacing(0f, 1.2f)
        line.setPadding(dp(16), dp(4), dp(16), dp(6))

        status.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        status.setLineSpacing(0f, 1.25f)
        status.setPadding(dp(16), 0, dp(16), dp(8))
        status.isVisible = false

        retry.text = "Try again"
        retry.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        retry.typeface = Typeface.DEFAULT_BOLD
        retry.gravity = Gravity.CENTER
        retry.setPadding(dp(22), 0, dp(22), 0)
        retry.isClickable = true
        retry.isFocusable = true
        retry.isVisible = false
        retry.setOnClickListener { reload() }

        progress.max = 100
        progress.isVisible = false

        column.orientation = LinearLayout.VERTICAL
        column.addView(head, LinearLayout.LayoutParams(fill, wrap))
        column.addView(line, LinearLayout.LayoutParams(fill, wrap))
        column.addView(status, LinearLayout.LayoutParams(fill, wrap))
        column.addView(
            retry,
            LinearLayout.LayoutParams(wrap, dp(40)).apply {
                marginStart = dp(16)
                bottomMargin = dp(10)
            }
        )
        column.addView(progress, LinearLayout.LayoutParams(fill, dp(3)))
        column.addView(webHolder, LinearLayout.LayoutParams(fill, 0, 1f))

        veil.orientation = LinearLayout.VERTICAL
        veil.gravity = Gravity.CENTER_HORIZONTAL
        veil.setPadding(dp(24), dp(72), dp(24), 0)
        // Nothing under the cover can be touched while it is down.
        veil.isClickable = true
        veilCircle.isIndeterminate = true
        veilCircle.visibility = View.INVISIBLE
        veilWords.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        veilWords.gravity = Gravity.CENTER
        veilWords.isVisible = false
        veil.addView(veilCircle, LinearLayout.LayoutParams(dp(36), dp(36)))
        veil.addView(veilWords, LinearLayout.LayoutParams(wrap, wrap).apply { topMargin = dp(14) })
        veil.isVisible = false
        webHolder.addView(veil, FrameLayout.LayoutParams(fill, fill))
        root.addView(column, FrameLayout.LayoutParams(fill, fill))
        root.isClickable = true
        root.isFocusable = true
        root.visibility = View.GONE
        applyTheme(theme)
    }

    // ------------------------------------------------------------- from the app

    /** Shows the screen with Reddit's login page loaded afresh. */
    fun show() {
        root.visibility = View.VISIBLE
        failed = false
        showStatus("", false)
        hadCookie = hasLoginCookie()
        checking = false
        lower("")
        val view = web ?: createWeb()
        view.onResume()
        view.loadUrl(URL)
        if (!watching) {
            watching = true
            handler.postDelayed(::watch, WATCH_MS)
        }
    }

    /**
     * Shows the screen with a line of words and without Reddit's page. For the
     * moment while an old login is being ended: Reddit's login page must not be
     * loaded before that is done, or Reddit would skip straight past it.
     */
    fun cover(text: String) {
        watching = false
        handler.removeCallbacksAndMessages(null)
        checking = false
        veil.isVisible = false
        dropWeb()
        root.visibility = View.VISIBLE
        failed = false
        progress.isVisible = false
        showStatus(text, false)
    }

    /** Takes the screen away and lets go of Reddit's login page. */
    fun hide() {
        root.visibility = View.GONE
        watching = false
        handler.removeCallbacksAndMessages(null)
        checking = false
        veil.isVisible = false
        dropWeb()
    }

    /**
     * Reddit has answered that nobody is logged in after all (or gave no clear
     * answer): the cover that came down for the question lifts again.
     */
    fun stillOut() {
        if (!checking) return
        checking = false
        handler.removeCallbacks(stopChecking)
        lift()
    }

    // ----------------------------------------------------------------- the cover

    /** Lays the cover over Reddit's page. The circle only shows if this lasts more than a moment. */
    private fun lower(words: String) {
        veilWords.text = words
        veilWords.isVisible = words.isNotEmpty()
        if (!veil.isVisible || veilCircle.visibility != View.VISIBLE) {
            veil.isVisible = true
            veilCircle.visibility = View.INVISIBLE
            handler.removeCallbacks(showCircle)
            handler.postDelayed(showCircle, CIRCLE_AFTER_MS)
        }
        veil.bringToFront()
    }

    private fun lift() {
        handler.removeCallbacks(showCircle)
        handler.removeCallbacks(liftLate)
        veil.isVisible = false
    }

    /** The login seems to have gone through: nothing of Reddit's shows while the app asks Reddit. */
    private fun lowerForCheck() {
        checking = true
        lower("Checking with Reddit…")
        handler.removeCallbacks(liftLate)
        handler.removeCallbacks(stopChecking)
        // (Should no answer ever come, the page is not left covered.)
        handler.postDelayed(stopChecking, CHECK_MAX_MS)
    }

    private fun dropWeb() {
        val view = web ?: return
        web = null
        handle = null
        runCatching {
            webHolder.removeView(view)
            view.stopLoading()
            view.destroy()
        }
    }

    /** Back steps back inside Reddit's login pages (from "Forgot password?", say). False when there is nowhere to step to. */
    fun goBack(): Boolean {
        val view = web ?: return false
        if (!view.canGoBack()) return false
        view.goBack()
        return true
    }

    /** A line under the heading: the check with Reddit failed, say. Empty takes it away. */
    fun showStatus(text: String, withRetry: Boolean) {
        status.text = text
        status.isVisible = text.isNotEmpty()
        retry.isVisible = withRetry
    }

    fun applyInsets(left: Int, top: Int, right: Int, bottom: Int) {
        root.setPadding(left, top, right, bottom)
    }

    fun applyTheme(theme: Theme) {
        this.theme = theme
        root.setBackgroundColor(theme.bg)
        name.setTextColor(theme.text)
        line.setTextColor(theme.muted)
        status.setTextColor(theme.text)
        settingsLink.setTextColor(theme.accent)
        settingsLink.background = Dialogs.pill(theme.raised, 20 * density)
        retry.setTextColor(theme.onAccent)
        retry.background = Dialogs.pill(theme.accent, 20 * density)
        veil.setBackgroundColor(theme.bg)
        veilCircle.indeterminateTintList = ColorStateList.valueOf(theme.accent)
        veilWords.setTextColor(theme.muted)
        progress.progressTintList = ColorStateList.valueOf(theme.accent)
        progress.progressBackgroundTintList = ColorStateList.valueOf(0)
        web?.let { view ->
            view.setBackgroundColor(theme.bg)
            attachScript(view)
            // The page that is showing changes over where it is.
            view.evaluateJavascript(
                "(function () { if (window.top !== window.self) return; window.__emberTheme = ${theme.pageJson}; " +
                    "if (window.__emberOther) window.__emberOther(window.__emberTheme); })();",
                null
            )
        }
    }

    /** A newer look has been downloaded: pages loaded from now on use it. */
    fun onScriptChanged() {
        web?.let { attachScript(it) }
    }

    fun onResume() {
        web?.onResume()
        if (isOpen) lookForLogin("back in the app")
    }

    fun onPause() {
        web?.onPause()
    }

    fun shutDown() {
        hide()
    }

    // ------------------------------------------------------------------ the page

    private fun attachScript(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        handle?.remove()
        // The same script as everywhere, told that this is the login screen: on
        // whatever Reddit shows here it only colours and tidies (otherRedditPage).
        handle = WebViewCompat.addDocumentStartJavaScript(
            view, "window.__emberLoginView = true;\n" + script(), REDDIT_ORIGINS
        )
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWeb(): WebView {
        val view = WebView(activity)
        view.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            useWideViewPort = false
            loadWithOverviewMode = false
            textZoom = 100
            setSupportMultipleWindows(false)
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
        }
        // The page is coloured from the theme by ember.js, so the WebView's own
        // darkening of pages (which guesses) is left off here.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(view.settings, false)
        }
        view.setBackgroundColor(theme.bg)
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(view, true)
        attachScript(view)

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            // Only Reddit's own top page may speak, and it is only ever heard for two
            // things: a line for Diagnostics about the colouring, and "this page of
            // old Reddit says you are logged in".
            WebViewCompat.addWebMessageListener(view, "EmberLogin", REDDIT_ORIGINS) { _, message, _, isMainFrame, _ ->
                val text = message.data
                if (isMainFrame && text != null && text.length < 2000) handler.post { onPageNote(text) }
            }
        }

        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                val uri = request.url
                val scheme = uri.scheme?.lowercase(Locale.ROOT)
                val host = uri.host?.lowercase(Locale.ROOT).orEmpty()
                if (scheme != "https" && scheme != "http") {
                    listener.onLoginOutsideLink(uri)
                    return true
                }
                if (isReddit(host)) return false
                // A load that had begun towards another page of Reddit's ends here
                // instead (it was sent on to another site): no check is coming for it.
                if (checking && !hasLoginCookie()) stillOut()
                if (GOOGLE.any { host == it || host.endsWith(".$it") } || APPLE.any { host == it || host.endsWith(".$it") }) {
                    // Both refuse to sign anyone in from inside another app.
                    listener.onLoginNote("login: sign-in through " + (if (host.contains("apple")) "Apple" else "Google") + " stopped (it cannot work inside an app)")
                    showStatus(
                        "Signing in with Google or Apple does not work inside an app. " +
                            "Use your Reddit user name (or email) and password. If you have no Reddit " +
                            "password yet, \"Forgot password?\" lets you set one.",
                        false
                    )
                    return true
                }
                // Anything else that leaves Reddit (its help pages, its rules) opens in the browser.
                listener.onLoginOutsideLink(uri)
                return true
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                failed = false
                progress.progress = 0
                progress.isVisible = true
                // The page that is arriving is not seen until it says it is ready
                // ("ready", from ember.js), or until it has finished and a moment has
                // passed, or after a few seconds whatever happens.
                val to = runCatching { Uri.parse(url) }.getOrNull()
                val toHost = to?.host?.lowercase(Locale.ROOT).orEmpty()
                if (!checking && isRedditSite(toHost) && !LOGIN_PATH.containsMatchIn(to?.path.orEmpty())) {
                    // Reddit is moving on from its login pages: that is what it does once
                    // the login has gone through. The page it goes to is not shown; the
                    // app asks Reddit first (see onPageFinished). If nobody turns out to
                    // be logged in (you followed a link to Reddit's rules, say), the
                    // cover lifts again and the page is there.
                    lowerForCheck()
                } else if (!checking) {
                    lower("")
                    handler.removeCallbacks(liftLate)
                    handler.postDelayed(liftLate, VEIL_MAX_MS)
                }
                listener.onLoginNote("login page: start " + plain(url))
            }

            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                lookForLogin("the page moved on")
            }

            override fun onPageFinished(view: WebView, url: String?) {
                progress.isVisible = false
                CookieManager.getInstance().flush()
                listener.onLoginNote("login page: done " + plain(url))
                if (!checking && !failed && veil.isVisible) {
                    handler.removeCallbacks(liftLate)
                    handler.postDelayed(liftLate, AFTER_FINISH_MS)
                }
                if (!failed && status.text.startsWith("Reddit's login page")) showStatus("", false)
                lookForLogin("a page finished")
                // A page of old Reddit that is not a login page has arrived: that is
                // where Reddit sends you once the login has gone through.
                val uri = runCatching { Uri.parse(url) }.getOrNull()
                val path = uri?.path.orEmpty()
                // (Or a page of Reddit's other site, if the login ends there instead.)
                val host = uri?.host?.lowercase(Locale.ROOT).orEmpty()
                if (isRedditSite(host) && !LOGIN_PATH.containsMatchIn(path)) {
                    seen("Reddit moved on from its login page", null)
                }
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) return
                failed = true
                listener.onLoginNote("login page: network error ${error.errorCode}")
                // The cover stays over the WebView's own plain error page; the words above it say what happened.
                checking = false
                handler.removeCallbacks(stopChecking)
                handler.removeCallbacks(showCircle)
                handler.removeCallbacks(liftLate)
                veil.isVisible = true
                veilCircle.visibility = View.INVISIBLE
                veilWords.isVisible = false
                showStatus("Reddit's login page could not be reached. Check your connection.", true)
            }

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // The phone stopped the WebView's process: a new page is made.
                handler.post {
                    if (web === view) {
                        web = null
                        handle = null
                        runCatching {
                            webHolder.removeView(view)
                            view.destroy()
                        }
                        // Not loaded again by itself: a page that keeps failing must not become a string of requests.
                        if (isOpen) {
                            failed = true
                            showStatus("Reddit's login page stopped working. Tap Try again.", true)
                        }
                    }
                }
                return true
            }
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.progress = newProgress
                if (newProgress >= 100) progress.isVisible = false
            }
        }
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        // (Underneath the cover.)
        webHolder.addView(view, 0, FrameLayout.LayoutParams(fill, fill))
        web = view
        return view
    }

    private fun reload() {
        showStatus("", false)
        failed = false
        checking = false
        lower("")
        val view = web ?: createWeb()
        view.loadUrl(URL)
    }

    private fun onPageNote(text: String) {
        val message = runCatching { JSONObject(text) }.getOrNull() ?: return
        when (message.optString("t")) {
            "loginnote" -> listener.onLoginNote(message.optString("text").replace('\n', ' ').take(160))
            // The page has been coloured and tidied: it may be seen.
            "ready" -> if (!checking && !failed) lift()
            "loggedin" -> {
                val who = message.optString("name").takeIf { USER_NAME.matches(it) }
                seen("a page of old Reddit says you are logged in", who)
            }
        }
    }

    /** Looks for the cookie Reddit gives a login, by its name only. Its contents are never read into anything. */
    private fun hasLoginCookie(): Boolean {
        val all = runCatching { CookieManager.getInstance().getCookie("https://old.reddit.com/") }.getOrNull() ?: return false
        return all.split(';').any { it.trim().startsWith("$LOGIN_COOKIE=") && it.trim().length > LOGIN_COOKIE.length + 1 }
    }

    private fun lookForLogin(why: String) {
        if (!isOpen) return
        val has = hasLoginCookie()
        if (has && !hadCookie) seen("Reddit's login cookie has appeared ($why)", null)
        hadCookie = has
    }

    /** While the screen is up: a look every few seconds, in case the page logs in without moving anywhere. */
    private fun watch() {
        if (!watching || !isOpen) {
            watching = false
            return
        }
        lookForLogin("still on the page")
        handler.postDelayed(::watch, WATCH_MS)
    }

    private fun seen(why: String, name: String?) {
        if (!isOpen) return
        val now = SystemClock.elapsedRealtime()
        // (The app itself spaces out its checks with Reddit; this only stops a burst of the same news.)
        if (name == null && now - lastSeenAt < 1_500L) return
        lastSeenAt = now
        lowerForCheck()
        listener.onLoginSeen(why, name)
    }

    /** An address without the part after "?", which can hold things nobody else should read. */
    private fun plain(url: String?): String {
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return "?"
        // Only the first part of the path: what follows can be a one-time code in a link Reddit sent.
        val first = uri.pathSegments.firstOrNull()?.take(24)
        return (uri.host ?: "?") + "/" + (first ?: "")
    }

    /** Reddit's own site (not the places it keeps pictures and scripts). */
    private fun isRedditSite(host: String): Boolean = host == "reddit.com" || host.endsWith(".reddit.com")

    private fun isReddit(host: String): Boolean =
        host == "reddit.com" || host.endsWith(".reddit.com") || host == "redd.it" || host.endsWith(".redd.it") ||
            host.endsWith(".redditstatic.com") || host.endsWith(".redditmedia.com")

    private companion object {
        /** Old Reddit's login address: Reddit sends it on to whatever its login page is today. */
        const val URL = "https://old.reddit.com/login"

        /** The name of the cookie Reddit gives a login. */
        const val LOGIN_COOKIE = "reddit_session"
        const val WATCH_MS = 3_000L

        /** The turning circle shows only if the cover has been down this long. */
        const val CIRCLE_AFTER_MS = 450L

        /** The cover lifts this long after a page has finished, if the page never said it was ready. */
        const val AFTER_FINISH_MS = 1_200L

        /** The cover never stays longer than this over a page that is loading. */
        const val VEIL_MAX_MS = 6_000L

        /** Nor longer than this while Reddit is asked whether the login went through (the question itself gives up sooner). */
        const val CHECK_MAX_MS = 50_000L
        val REDDIT_ORIGINS = setOf("https://reddit.com", "https://*.reddit.com")
        val LOGIN_PATH = Regex("^/(login|register|account|password|resetpassword|forgot|verification|verify|svc)(/|$)", RegexOption.IGNORE_CASE)
        val USER_NAME = Regex("[A-Za-z0-9_-]{2,24}")
        val GOOGLE = listOf("accounts.google.com", "accounts.youtube.com", "google.com")
        val APPLE = listOf("appleid.apple.com", "apple.com")
    }
}
