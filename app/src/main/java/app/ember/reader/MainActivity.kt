package app.ember.reader

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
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
import org.json.JSONObject
import org.json.JSONTokener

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
                return handleNavigation(request.url, request.isRedirect)
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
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
            web.loadUrl(urlForTab(item.itemId))
            true
        }
        // Tapping the tab you are already on: jump to the top, or reload if already there.
        nav.setOnItemReselectedListener { item ->
            val tabUrl = urlForTab(item.itemId)
            when {
                web.url != tabUrl -> web.loadUrl(tabUrl)
                web.scrollY > 0 -> web.evaluateJavascript("window.scrollTo({top:0,behavior:'smooth'});", null)
                else -> web.reload()
            }
        }
    }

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
        getPreferences(Context.MODE_PRIVATE).edit().putString(PREF_USERNAME, name).apply()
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
