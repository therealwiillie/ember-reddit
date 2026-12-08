package app.ember.reader

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import org.json.JSONTokener
import java.io.ByteArrayInputStream
import java.util.Locale

/**
 * Ember: a personal Reddit client.
 *
 * Each bottom-bar tab is its own WebView showing old.reddit.com, restyled by the CSS
 * and JavaScript in app/src/main/assets. The tabs stay loaded in the background, so
 * switching between them is instant. Login happens on Reddit's own page; the app never
 * sees or stores the password, only the cookies the WebView keeps itself.
 */
class MainActivity : AppCompatActivity() {

    /** One bottom-bar tab: a WebView that stays loaded while you use the other tabs. */
    private inner class Page(val itemId: Int) {
        val swipe = SwipeRefreshLayout(this@MainActivity)
        val web = WebView(this@MainActivity)

        /** Handle for the restyle script, so it can be swapped when a new look arrives. */
        var script: ScriptHandler? = null

        /** Has this tab been asked to load anything yet? */
        var started = false

        /** When its most recent page finished loading (0 while the first one is loading). */
        var loadedAt = 0L

        /** Loaded under a different login; go back to its first page before showing it. */
        var stale = false

        /** Forget this tab's back history once the page being loaded has arrived. */
        var clearHistoryWhenLoaded = false

        /** The page on screen is an error page (Reddit said no, or the network failed). */
        var showingError = false

        // Remembers the last address we moved from new Reddit to old Reddit, so that if
        // old Reddit bounces it straight back we let it through instead of looping forever.
        var lastRewrittenPath: String? = null
        var lastRewriteAt = 0L
    }

    private lateinit var container: FrameLayout
    private lateinit var nav: BottomNavigationView
    private lateinit var progress: ProgressBar
    private lateinit var prefs: SharedPreferences
    private lateinit var updater: Updater

    private val pages = LinkedHashMap<Int, Page>()
    private var current: Page? = null

    /** The restyle script: ember.js with ember.css embedded in it. */
    private lateinit var restyleScript: String

    /** True when the WebView can inject the script before the page starts drawing. */
    private val injectsAtDocumentStart =
        WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)

    /** Reddit username of the logged-in account, or null when logged out or unknown. */
    private var username: String? = null

    /** When Reddit last answered "too many requests". Automatic loading pauses after that. */
    private var slowDownAt = 0L

    /** Times of recent page loads the app started by itself, to keep them rare. */
    private val automaticLoads = ArrayDeque<Long>()

    // A short diary of recent page loads, shown by long-pressing the Profile tab.
    // It records addresses without their private parts (see describe()).
    private val diary = ArrayDeque<String>()
    private val startedAt = SystemClock.elapsedRealtime()

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.BLACK),
            navigationBarStyle = SystemBarStyle.dark(Color.BLACK)
        )
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        container = findViewById(R.id.pages)
        nav = findViewById(R.id.nav)
        progress = findViewById(R.id.progress)

        prefs = getPreferences(Context.MODE_PRIVATE)
        username = prefs.getString(PREF_USERNAME, null)

        updater = Updater(this, { note(it, null) }, ::onRestyleChanged)
        restyleScript = updater.restyleScript()

        // Cookies are what keep you logged in. The WebView saves them to the phone's
        // private app storage; we only make sure they are switched on and written promptly.
        CookieManager.getInstance().setAcceptCookie(true)

        setUpInsets()
        setUpBottomBar()
        setUpBackButton()

        showTab(R.id.nav_all)
    }

    // ---------------------------------------------------------------- set-up

    /** Keeps the page clear of the status bar, the gesture bar and the keyboard. */
    private fun setUpInsets() {
        val root = findViewById<ViewGroup>(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
            val keyboardOpen = insets.isVisible(WindowInsetsCompat.Type.ime())
            view.updatePadding(
                left = bars.left,
                top = bars.top,
                right = bars.right,
                bottom = maxOf(bars.bottom, keyboard.bottom)
            )
            // The bottom bar would sit on top of the keyboard and waste space while typing.
            nav.isVisible = !keyboardOpen
            WindowInsetsCompat.CONSUMED
        }
    }

    private fun setUpBottomBar() {
        // The bar must not restore an old selection by itself after the app is restarted.
        nav.isSaveEnabled = false
        nav.setOnItemSelectedListener { item ->
            showTab(item.itemId)
            true
        }
        // Tapping the tab you are already on: back to its first page, then to the top,
        // then a reload.
        nav.setOnItemReselectedListener {
            val page = current ?: return@setOnItemReselectedListener
            val stepsBack = page.web.copyBackForwardList().currentIndex
            when {
                stepsBack > 0 -> page.web.goBackOrForward(-stepsBack)
                page.web.scrollY > 0 ->
                    page.web.evaluateJavascript("window.scrollTo({top:0,behavior:'smooth'});", null)
                else -> page.web.reload()
            }
        }
        // Hidden helper: press and hold the Profile tab to see the diagnostics screen.
        nav.findViewById<View>(R.id.nav_profile)?.setOnLongClickListener {
            showDiagnostics()
            true
        }
    }

    private fun setUpBackButton() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val page = current
                when {
                    page != null && page.web.canGoBack() -> page.web.goBack()
                    page != null && page.itemId != R.id.nav_all -> nav.selectedItemId = R.id.nav_all
                    else -> finish()
                }
            }
        })
    }

    // ------------------------------------------------------------------ tabs

    @SuppressLint("SetJavaScriptEnabled")
    private fun createPage(itemId: Int): Page {
        val page = Page(itemId)
        val web = page.web
        web.setBackgroundColor(Color.BLACK)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            // Lay pages out at the phone's own width instead of a zoomed-out desktop width.
            useWideViewPort = false
            loadWithOverviewMode = false
            textZoom = 100
            setSupportMultipleWindows(false)
            setSupportZoom(true)
            builtInZoomControls = true
            displayZoomControls = false
            mediaPlaybackRequiresUserGesture = true
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)

        if (pages.isEmpty()) clearStaleCacheOnce(web)
        attachRestyle(page)

        web.webViewClient = PageClient(page)
        web.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                if (newProgress >= 100) page.swipe.isRefreshing = false
                if (page !== current) return
                progress.progress = newProgress
                if (newProgress >= 100) progress.isVisible = false
            }
        }

        page.swipe.setColorSchemeColors(getColor(R.color.ember_accent))
        page.swipe.setProgressBackgroundColorSchemeColor(getColor(R.color.ember_bar))
        // Only let the pull gesture start when the page is scrolled to the very top.
        page.swipe.setOnChildScrollUpCallback { _, _ -> web.scrollY > 0 }
        page.swipe.setOnRefreshListener { web.reload() }

        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        page.swipe.addView(web, ViewGroup.LayoutParams(fill, fill))
        // Invisible, not gone: the tab keeps its size, so a page loading in the
        // background is laid out at the right width.
        page.swipe.visibility = View.INVISIBLE
        container.addView(page.swipe, FrameLayout.LayoutParams(fill, fill))

        pages[itemId] = page
        return page
    }

    /** Brings a tab to the front, loading or refreshing it only when it needs it. */
    private fun showTab(itemId: Int) {
        val page = pages[itemId] ?: createPage(itemId)
        for (other in pages.values) {
            other.swipe.visibility = if (other === page) View.VISIBLE else View.INVISIBLE
        }
        current = page
        progress.isVisible = false

        val age = SystemClock.elapsedRealtime() - page.loadedAt
        val finishedLoading = page.loadedAt != 0L
        val atFirstPage = !page.web.canGoBack()
        // A courtesy refresh: the inbox should show new messages, and a feed left alone
        // for a while is brought up to date, but never under your thumb.
        val wantsRefresh = atFirstPage && !page.showingError && (
            (itemId == R.id.nav_inbox && age > INBOX_MAX_AGE_MS) ||
                (page.web.scrollY == 0 && age > FEED_MAX_AGE_MS)
            )
        when {
            !page.started || page.stale -> loadRoot(page)
            !finishedLoading -> progress.isVisible = true
            wantsRefresh && mayLoadAutomatically() -> page.web.reload()
        }
    }

    /**
     * May the app start a page load that you did not directly ask for? Not for a few
     * minutes after Reddit says "too many requests", and never more than a handful a
     * minute. Asking counts as using one, so only ask when about to load.
     */
    private fun mayLoadAutomatically(): Boolean {
        val now = SystemClock.elapsedRealtime()
        if (slowDownAt != 0L && now - slowDownAt < SLOW_DOWN_MS) return false
        while (automaticLoads.isNotEmpty() && now - automaticLoads.first() > 60_000) automaticLoads.removeFirst()
        if (automaticLoads.size >= MAX_AUTOMATIC_LOADS_PER_MINUTE) {
            note("automatic load skipped (too many)", null)
            return false
        }
        automaticLoads.addLast(now)
        return true
    }

    /** Loads a tab's own first page and forgets where the tab had been. */
    private fun loadRoot(page: Page) {
        val url = urlForTab(page.itemId)
        note("tab", Uri.parse(url))
        page.clearHistoryWhenLoaded = page.started
        page.started = true
        page.stale = false
        page.loadedAt = 0L
        page.web.loadUrl(url)
    }

    /**
     * Quietly loads the Home feed a few seconds after the first tab has arrived, so
     * the most common switch is instant from the start. Every other tab loads the
     * first time you tap it and stays loaded after that. Loading them all up front
     * sent Reddit a burst of requests each time the app opened.
     */
    private fun preloadHome() {
        if (isFinishing || isDestroyed) return
        if (username == null || pages[R.id.nav_home] != null) return
        if (pages.values.any { it.showingError || (it.started && it.loadedAt == 0L) }) return
        if (!mayLoadAutomatically()) return
        loadRoot(createPage(R.id.nav_home))
    }

    private fun urlForTab(itemId: Int): String = when (itemId) {
        R.id.nav_home -> URL_HOME
        R.id.nav_subs -> URL_SUBS
        R.id.nav_inbox -> URL_INBOX
        R.id.nav_profile -> username?.let { "https://$OLD_HOST/user/$it/" } ?: URL_LOGIN
        else -> URL_ALL
    }

    // ------------------------------------------------------------ navigation

    private inner class PageClient(private val page: Page) : WebViewClient() {

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame) return false
            val handled = handleNavigation(page, request.url, request.isRedirect)
            note(
                (if (request.isRedirect) "redirect" else "link") + (if (handled) " (taken over)" else ""),
                request.url
            )
            return handled
        }

        // Runs off the main thread for every image, script and frame a page asks for.
        // Ad and tracker requests get an instant empty answer so pages finish sooner.
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            if (request.isForMainFrame) return null
            val host = request.url.host?.lowercase(Locale.ROOT) ?: return null
            if (BLOCKED_HOSTS.none { host == it || host.endsWith(".$it") }) return null
            return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
        }

        override fun onReceivedHttpError(
            view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse
        ) {
            if (!request.isForMainFrame) return
            val code = errorResponse.statusCode
            note("http $code", request.url)
            page.showingError = true
            if (code == 429) {
                slowDownAt = SystemClock.elapsedRealtime()
                Toast.makeText(
                    this@MainActivity,
                    "Reddit asked us to slow down. Wait a few minutes, then pull down to refresh.",
                    Toast.LENGTH_LONG
                ).show()
            }
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            note("network error ${error.errorCode}", request.url)
            page.showingError = true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            note("start", parse(url))
            page.showingError = false
            if (page === current) {
                progress.progress = 0
                progress.isVisible = true
            }
        }

        override fun onPageCommitVisible(view: WebView, url: String?) {
            injectFallback(page)
        }

        override fun onPageFinished(view: WebView, url: String?) {
            note("done", parse(url))
            injectFallback(page)
            page.loadedAt = SystemClock.elapsedRealtime()
            page.swipe.isRefreshing = false
            if (page.clearHistoryWhenLoaded) {
                page.clearHistoryWhenLoaded = false
                view.clearHistory()
            }
            if (page === current) progress.isVisible = false
            CookieManager.getInstance().flush()
            readUsername(page)
            container.postDelayed({ preloadHome() }, PRELOAD_DELAY_MS)
        }
    }

    /**
     * Decides where a tapped link goes.
     * Returns true when we have dealt with it ourselves, false to let the WebView load it.
     */
    private fun handleNavigation(page: Page, uri: Uri, isRedirect: Boolean): Boolean {
        val scheme = uri.scheme?.lowercase(Locale.ROOT)
        if (scheme != "http" && scheme != "https") {
            openExternally(uri)
            return true
        }
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        if (host == OLD_HOST) return false

        if (host in NEW_REDDIT_HOSTS) {
            val path = uri.path ?: "/"
            // Login and a few new-Reddit-only pages have to stay where they are.
            if (KEEP_ON_NEW_REDDIT.any { path.startsWith(it) }) return false
            val now = SystemClock.elapsedRealtime()
            if (isRedirect && path == page.lastRewrittenPath && now - page.lastRewriteAt < 8_000) return false
            page.lastRewrittenPath = path
            page.lastRewriteAt = now
            page.web.loadUrl(uri.buildUpon().scheme("https").encodedAuthority(OLD_HOST).build().toString())
            return true
        }

        if (isRedditHost(host)) return false

        openExternally(uri)
        return true
    }

    private fun isRedditHost(host: String): Boolean =
        host == "redd.it" || host.endsWith(".redd.it") ||
            host.endsWith(".reddit.com") || host.endsWith(".redditmedia.com")

    /** Hands a link to the phone's browser (or to whichever app claims it). */
    private fun openExternally(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show()
        } catch (e: SecurityException) {
            Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show()
        }
    }

    private fun parse(url: String?): Uri? = url?.let { runCatching { Uri.parse(it) }.getOrNull() }

    // ------------------------------------------------------------- restyling

    /** Registers the restyle script so it runs before each old.reddit.com page draws. */
    private fun attachRestyle(page: Page) {
        if (!injectsAtDocumentStart) return
        page.script?.remove()
        page.script = WebViewCompat.addDocumentStartJavaScript(
            page.web, restyleScript, setOf("https://$OLD_HOST")
        )
    }

    /** For old WebViews that cannot inject at document start. The script ignores repeat runs. */
    private fun injectFallback(page: Page) {
        if (!injectsAtDocumentStart) page.web.evaluateJavascript(restyleScript, null)
    }

    /** Called by the updater when a newer look has been downloaded. */
    private fun onRestyleChanged(script: String) {
        restyleScript = script
        for (page in pages.values) {
            attachRestyle(page)
            // Reload the tabs that are sitting at the top of their first page; leave
            // alone anything you might be in the middle of reading.
            val idleAtTop = page.loadedAt != 0L && page.web.scrollY == 0 && !page.web.canGoBack()
            if (idleAtTop && !page.showingError && mayLoadAutomatically()) page.web.reload()
        }
    }

    /** Asks the page who is logged in, so the Profile tab knows where to go. */
    private fun readUsername(page: Page) {
        val host = parse(page.web.url)?.host?.lowercase(Locale.ROOT)
        if (host != OLD_HOST) return
        // An error page says nothing about whether you are logged in.
        if (page.showingError) return
        page.web.evaluateJavascript(READ_USERNAME_JS) { raw ->
            // A tab loaded before you logged in or out would give an out-of-date answer.
            if (page.stale || page.showingError) return@evaluateJavascript
            val value = runCatching { JSONTokener(raw).nextValue() as? String }.getOrNull()
            when {
                value.isNullOrEmpty() -> Unit // page had no answer, keep what we know
                value == "-" -> saveUsername(null, page)
                else -> saveUsername(value, page)
            }
        }
    }

    private fun saveUsername(name: String?, reportedBy: Page) {
        if (name == username) return
        username = name
        prefs.edit().putString(PREF_USERNAME, name).apply()
        note(if (name == null) "logged out" else "logged in", null)

        // Reddit answers some addresses differently when logged out (it sends you to the
        // login page) and the WebView remembers those answers. Forget them when the
        // account changes so they cannot replay after you have logged in.
        reportedBy.web.clearCache(true)

        // Every other tab was loaded as the previous account (or as nobody). They are
        // only marked here and reload the next time you open them, never all at once.
        for (page in pages.values) {
            if (page !== reportedBy && page.started) page.stale = true
        }
        // You have just logged in from the Profile tab: show your profile there.
        if (name != null && reportedBy.itemId == R.id.nav_profile && mayLoadAutomatically()) {
            loadRoot(reportedBy)
        }
    }

    // ----------------------------------------------------------- diagnostics

    /** Throws away remembered pages once after an update that needs it. */
    private fun clearStaleCacheOnce(web: WebView) {
        if (prefs.getInt(PREF_CACHE_EPOCH, 0) >= CACHE_EPOCH) return
        web.clearCache(true)
        prefs.edit().putInt(PREF_CACHE_EPOCH, CACHE_EPOCH).apply()
        note("cache cleared after update", null)
    }

    /**
     * An address with its private parts removed: the names of the "?" settings are kept
     * but not their values, except `dest`, which is only ever another page address.
     */
    private fun describe(uri: Uri): String {
        val text = StringBuilder().append(uri.host ?: "?").append(uri.path ?: "")
        val names = runCatching { uri.queryParameterNames }.getOrDefault(emptySet())
        if (names.isNotEmpty()) {
            text.append(" ?").append(names.joinToString(","))
            val dest = runCatching { uri.getQueryParameter("dest") }.getOrNull()
            val destUri = parse(dest)
            if (destUri != null) text.append(" dest=").append(destUri.host ?: "").append(destUri.path ?: "")
        }
        return text.toString()
    }

    private fun note(event: String, uri: Uri?) {
        val seconds = (SystemClock.elapsedRealtime() - startedAt) / 1000.0
        val line = String.format(Locale.ROOT, "%7.1fs  %s", seconds, event) +
            (uri?.let { "  " + describe(it) } ?: "")
        synchronized(diary) {
            diary.addLast(line)
            while (diary.size > 80) diary.removeFirst()
        }
    }

    private fun showDiagnostics() {
        val webViewVersion = WebViewCompat.getCurrentWebViewPackage(this)?.versionName
        val report = buildString {
            append("Ember ").append(updater.version())
            append(" (app build ").append(BuildConfig.VERSION_CODE)
            append(", look build ").append(updater.restyleBuild()).append(")\n")
            append("WebView ").append(webViewVersion ?: "?").append('\n')
            append("Fast restyle: ").append(if (injectsAtDocumentStart) "yes" else "no").append('\n')
            append("Logged in: ").append(if (username != null) "yes" else "no or unknown").append('\n')
            append("Tabs loaded: ").append(pages.size).append("\n\n")
            synchronized(diary) { diary.forEach { append(it).append('\n') } }
        }
        MaterialAlertDialogBuilder(this)
            .setTitle("Diagnostics")
            .setMessage(report)
            .setPositiveButton("Copy") { _, _ ->
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("Ember diagnostics", report))
                Toast.makeText(this, "Copied", Toast.LENGTH_SHORT).show()
            }
            .setNeutralButton("Updates") { _, _ -> updater.showDialog() }
            .setNegativeButton("Close", null)
            .show()
    }

    // ------------------------------------------------------------- lifecycle

    override fun onResume() {
        super.onResume()
        for (page in pages.values) page.web.onResume()
        updater.check(userAsked = false)
    }

    override fun onPause() {
        for (page in pages.values) page.web.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        updater.shutDown()
        for (page in pages.values) {
            page.swipe.removeView(page.web)
            page.web.destroy()
        }
        pages.clear()
        super.onDestroy()
    }

    private companion object {
        const val OLD_HOST = "old.reddit.com"
        const val URL_ALL = "https://old.reddit.com/r/all/"
        const val URL_HOME = "https://old.reddit.com/"
        const val URL_SUBS = "https://old.reddit.com/subreddits/mine/"
        const val URL_INBOX = "https://old.reddit.com/message/inbox/"
        const val URL_LOGIN = "https://old.reddit.com/login"
        const val PREF_USERNAME = "username"
        const val PREF_CACHE_EPOCH = "cacheEpoch"

        /** Raise this number to make every phone forget its remembered pages once. */
        const val CACHE_EPOCH = 1

        /** A feed sitting untouched at the top for this long is refreshed when you return. */
        const val FEED_MAX_AGE_MS = 15 * 60 * 1000L

        /** The inbox is refreshed when you return to it after this long. */
        const val INBOX_MAX_AGE_MS = 60 * 1000L

        /** How long after the first tab arrives before Home is loaded in the background. */
        const val PRELOAD_DELAY_MS = 3_000L

        /** After Reddit says "too many requests", the app starts nothing by itself for this long. */
        const val SLOW_DOWN_MS = 10 * 60 * 1000L

        /** Ceiling on page loads the app starts by itself (not from your taps). */
        const val MAX_AUTOMATIC_LOADS_PER_MINUTE = 3

        /** Other addresses for the same Reddit pages; links to these are moved to old Reddit. */
        val NEW_REDDIT_HOSTS = setOf(
            "reddit.com", "www.reddit.com", "new.reddit.com", "np.reddit.com",
            "m.reddit.com", "sh.reddit.com", "amp.reddit.com"
        )

        /** Paths that only work on new Reddit (login above all), so they are left alone. */
        val KEEP_ON_NEW_REDDIT = listOf(
            "/login", "/register", "/account", "/password", "/verification",
            "/svc/", "/media", "/gallery/", "/poll/"
        )

        /** Advertising and tracking servers. Nothing Reddit needs to work lives on these. */
        val BLOCKED_HOSTS = listOf(
            "doubleclick.net", "googlesyndication.com", "googletagservices.com",
            "googletagmanager.com", "google-analytics.com", "googleadservices.com",
            "amazon-adsystem.com", "adsrvr.org", "adnxs.com", "rubiconproject.com",
            "pubmatic.com", "criteo.com", "criteo.net", "openx.net", "casalemedia.com",
            "scorecardresearch.com", "quantserve.com", "moatads.com", "taboola.com",
            "outbrain.com", "alb.reddit.com", "pixel.redditmedia.com"
        )

        // Answers the user name, "-" for "definitely logged out", or "" for "cannot tell".
        // Error pages and other odd pages have no account strip, so they answer "".
        const val READ_USERNAME_JS = """
            (function () {
              var b = document.body;
              var strip = document.querySelector('#header-bottom-right');
              if (!b || !strip) return '';
              if (b.classList.contains('loggedin')) {
                var a = strip.querySelector('.user a');
                return a ? a.textContent.trim() : '';
              }
              return strip.querySelector('.user a.login-required') ? '-' : '';
            })();
        """
    }
}
