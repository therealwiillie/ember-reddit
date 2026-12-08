package app.ember.reader

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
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
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.android.material.bottomnavigation.BottomNavigationView
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayInputStream
import java.util.Locale

/**
 * Ember: a personal Reddit client.
 *
 * The whole app is one WebView showing old.reddit.com, restyled by the CSS and
 * JavaScript in app/src/main/assets. Login happens on Reddit's own page; the app
 * never sees or stores the password, only the cookies the WebView keeps itself.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private lateinit var swipe: SwipeRefreshLayout
    private lateinit var nav: BottomNavigationView
    private lateinit var progress: ProgressBar

    /** Script built from assets/ember.js with assets/ember.css embedded in it. */
    private lateinit var restyleScript: String

    /** True when the WebView can inject the script before the page starts drawing. */
    private var injectsAtDocumentStart = false

    /** Reddit username of the logged-in account, or null when logged out or unknown. */
    private var username: String? = null

    // Remembers the last address we moved from new Reddit to old Reddit, so that if
    // old Reddit bounces it straight back we let it through instead of looping forever.
    private var lastRewrittenPath: String? = null
    private var lastRewriteAt = 0L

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

        web = findViewById(R.id.web)
        swipe = findViewById(R.id.swipe)
        nav = findViewById(R.id.nav)
        progress = findViewById(R.id.progress)

        username = getPreferences(Context.MODE_PRIVATE).getString(PREF_USERNAME, null)
        restyleScript = buildRestyleScript()

        setUpInsets()
        setUpWebView()
        setUpPullToRefresh()
        setUpBottomBar()
        setUpBackButton()
        clearStaleCacheOnce()

        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) {
            web.loadUrl(URL_ALL)
        }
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

    @SuppressLint("SetJavaScriptEnabled")
    private fun setUpWebView() {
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

        // Cookies are what keep you logged in. The WebView saves them to the phone's
        // private app storage; we only make sure they are switched on and written promptly.
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            setAcceptThirdPartyCookies(web, true)
        }

        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web, restyleScript, setOf("https://$OLD_HOST"))
            injectsAtDocumentStart = true
        }

        web.webViewClient = object : WebViewClient() {

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                val handled = handleNavigation(request.url, request.isRedirect)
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

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
                note("start", url?.let { runCatching { Uri.parse(it) }.getOrNull() })
                progress.progress = 0
                progress.isVisible = true
            }

            override fun onPageCommitVisible(view: WebView, url: String?) {
                injectFallback()
            }

            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                syncBottomBar(url)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                note("done", url?.let { runCatching { Uri.parse(it) }.getOrNull() })
                injectFallback()
                swipe.isRefreshing = false
                progress.isVisible = false
                CookieManager.getInstance().flush()
                readUsername()
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                progress.progress = newProgress
                if (newProgress >= 100) {
                    progress.isVisible = false
                    swipe.isRefreshing = false
                }
            }
        }
    }

    private fun setUpPullToRefresh() {
        swipe.setColorSchemeColors(getColor(R.color.ember_accent))
        swipe.setProgressBackgroundColorSchemeColor(getColor(R.color.ember_bar))
        // Only let the pull gesture start when the page is scrolled to the very top.
        swipe.setOnChildScrollUpCallback { _, _ -> web.scrollY > 0 }
        swipe.setOnRefreshListener { web.reload() }
    }

    private fun setUpBottomBar() {
        // The page decides which tab is lit (see syncBottomBar), so the bar must not
        // restore an old selection by itself and reload that tab over the restored page.
        nav.isSaveEnabled = false
        nav.setOnItemSelectedListener { item ->
            openTab(item.itemId)
            true
        }
        // Tapping the tab you are already on: jump to the top, or reload if already there.
        nav.setOnItemReselectedListener { item ->
            when {
                !isShowing(urlForTab(item.itemId)) -> openTab(item.itemId)
                web.scrollY > 0 -> web.evaluateJavascript("window.scrollTo({top:0,behavior:'smooth'});", null)
                else -> web.reload()
            }
        }
        // Hidden helper: press and hold the Profile tab to see the diagnostics screen.
        nav.findViewById<View>(R.id.nav_profile)?.setOnLongClickListener {
            showDiagnostics()
            true
        }
    }

    private fun openTab(itemId: Int) {
        val url = urlForTab(itemId)
        note("tab", Uri.parse(url))
        web.loadUrl(url)
    }

    /** True when the page on screen is `url`, ignoring anything after a "?". */
    private fun isShowing(url: String): Boolean =
        web.url?.substringBefore('?')?.substringBefore('#') == url

    private fun setUpBackButton() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })
    }

    // ------------------------------------------------------------ navigation

    private fun urlForTab(itemId: Int): String = when (itemId) {
        R.id.nav_home -> URL_HOME
        R.id.nav_subs -> URL_SUBS
        R.id.nav_inbox -> URL_INBOX
        R.id.nav_profile -> username?.let { "https://$OLD_HOST/user/$it/" } ?: URL_LOGIN
        else -> URL_ALL
    }

    /** Lights up the tab that matches the page being shown. Does not trigger a load. */
    private fun syncBottomBar(url: String?) {
        val uri = url?.let { runCatching { Uri.parse(it) }.getOrNull() } ?: return
        if (uri.host?.lowercase() != OLD_HOST) return
        val path = (uri.path ?: "/").lowercase()
        val me = username?.lowercase()
        val itemId = when {
            path.startsWith("/r/all") -> R.id.nav_all
            path.startsWith("/subreddits") -> R.id.nav_subs
            path.startsWith("/message") -> R.id.nav_inbox
            me != null && path.startsWith("/user/$me") -> R.id.nav_profile
            path.trimEnd('/') in HOME_PATHS -> R.id.nav_home
            else -> return
        }
        nav.menu.findItem(itemId)?.isChecked = true
    }

    /**
     * Decides where a tapped link goes.
     * Returns true when we have dealt with it ourselves, false to let the WebView load it.
     */
    private fun handleNavigation(uri: Uri, isRedirect: Boolean): Boolean {
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") {
            openExternally(uri)
            return true
        }
        val host = uri.host?.lowercase() ?: return false
        if (host == OLD_HOST) return false

        if (host in NEW_REDDIT_HOSTS) {
            val path = uri.path ?: "/"
            // Login and a few new-Reddit-only pages have to stay where they are.
            if (KEEP_ON_NEW_REDDIT.any { path.startsWith(it) }) return false
            val now = SystemClock.elapsedRealtime()
            if (isRedirect && path == lastRewrittenPath && now - lastRewriteAt < 8_000) return false
            lastRewrittenPath = path
            lastRewriteAt = now
            web.loadUrl(uri.buildUpon().scheme("https").encodedAuthority(OLD_HOST).build().toString())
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

    // ------------------------------------------------------------- restyling

    private fun readAsset(name: String): String =
        assets.open(name).bufferedReader().use { it.readText() }

    private fun buildRestyleScript(): String {
        val css = readAsset("ember.css")
        val js = readAsset("ember.js")
        return js.replace("\"__EMBER_CSS__\"", JSONObject.quote(css))
    }

    /** For old WebViews that cannot inject at document start. The script ignores repeat runs. */
    private fun injectFallback() {
        if (!injectsAtDocumentStart) web.evaluateJavascript(restyleScript, null)
    }

    /** Asks the page who is logged in, so the Profile tab knows where to go. */
    private fun readUsername() {
        val host = web.url?.let { runCatching { Uri.parse(it).host }.getOrNull() }?.lowercase()
        if (host != OLD_HOST) return
        web.evaluateJavascript(READ_USERNAME_JS) { raw ->
            val value = runCatching { JSONTokener(raw).nextValue() as? String }.getOrNull()
            when {
                value.isNullOrEmpty() -> Unit // page had no answer, keep what we know
                value == "-" -> saveUsername(null)
                else -> saveUsername(value)
            }
        }
    }

    private fun saveUsername(name: String?) {
        if (name == username) return
        username = name
        // Reddit answers some addresses differently when logged out (it sends you to the
        // login page) and the WebView remembers those answers. Forget them when the
        // account changes so they cannot replay after you have logged in.
        web.clearCache(true)
        note(if (name == null) "logged out, cache cleared" else "logged in, cache cleared", null)
        getPreferences(Context.MODE_PRIVATE).edit().putString(PREF_USERNAME, name).apply()
    }

    // ----------------------------------------------------------- diagnostics

    /** Throws away remembered pages once after an update that needs it. */
    private fun clearStaleCacheOnce() {
        val prefs = getPreferences(Context.MODE_PRIVATE)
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
            val destUri = dest?.let { runCatching { Uri.parse(it) }.getOrNull() }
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
            while (diary.size > 60) diary.removeFirst()
        }
    }

    private fun showDiagnostics() {
        val version = runCatching { packageManager.getPackageInfo(packageName, 0).versionName }.getOrNull()
        val webViewVersion = WebViewCompat.getCurrentWebViewPackage(this)?.versionName
        val report = buildString {
            append("Ember ").append(version ?: "?").append('\n')
            append("WebView ").append(webViewVersion ?: "?").append('\n')
            append("Fast restyle: ").append(if (injectsAtDocumentStart) "yes" else "no").append('\n')
            append("Logged in: ").append(if (username != null) "yes" else "no or unknown").append("\n\n")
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
            .setNegativeButton("Close", null)
            .show()
    }

    // ------------------------------------------------------------- lifecycle

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onPause() {
        web.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        (web.parent as? ViewGroup)?.removeView(web)
        web.destroy()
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

        /** Advertising and tracking servers. Nothing Reddit needs to work lives on these. */
        val BLOCKED_HOSTS = listOf(
            "doubleclick.net", "googlesyndication.com", "googletagservices.com",
            "googletagmanager.com", "google-analytics.com", "googleadservices.com",
            "amazon-adsystem.com", "adsrvr.org", "adnxs.com", "rubiconproject.com",
            "pubmatic.com", "criteo.com", "criteo.net", "openx.net", "casalemedia.com",
            "scorecardresearch.com", "quantserve.com", "moatads.com", "taboola.com",
            "outbrain.com", "alb.reddit.com", "pixel.redditmedia.com"
        )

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

        /** The front page and its sort tabs, with any trailing slash removed. */
        val HOME_PATHS = setOf("", "/hot", "/new", "/rising", "/controversial", "/top", "/gilded", "/best")

        const val READ_USERNAME_JS = """
            (function () {
              var b = document.body;
              if (!b) return '';
              if (!b.classList.contains('loggedin')) return '-';
              var a = document.querySelector('#header-bottom-right .user a');
              return a ? a.textContent.trim() : '';
            })();
        """
    }
}
