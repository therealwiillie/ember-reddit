package app.ember.reader

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.text.InputType
import android.util.TypedValue
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.webkit.MimeTypeMap
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.GravityCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.drawerlayout.widget.DrawerLayout
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.ScriptHandler
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import app.ember.reader.hosts.HostedClip
import app.ember.reader.hosts.HostedPicture
import app.ember.reader.hosts.MediaHosts
import com.google.android.material.materialswitch.MaterialSwitch
import org.json.JSONObject
import org.json.JSONTokener
import java.io.ByteArrayInputStream
import java.io.File
import java.math.BigInteger
import java.security.SecureRandom
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Ember: a personal Reddit client.
 *
 * The screen is a slim title bar over a WebView showing old.reddit.com, restyled by
 * the CSS and JavaScript in app/src/main/assets. All navigation is in the slide-out
 * menu on the left (SideMenu); Search and Submit sit at the right of the title bar,
 * and inside a subreddit a second panel slides in from the right (InfoPanel); on a
 * person's profile that panel is about the person instead (UserPanel).
 * r/all and Home each keep their own WebView loaded in
 * the background, so switching between them is instant; everything else shares a
 * third one. Login happens on Reddit's own page; the app never sees or stores the
 * password, only the cookies the WebView keeps itself. While nobody is logged in
 * the app shows its login screen and nothing else (LoginScreen), because old
 * Reddit can only be used with an account; see "who is logged in" below.
 *
 * Work that belongs to no page on screen (reading your subreddits, checking the
 * login, logging out) is done by one more WebView that is never shown (Helper).
 *
 * Feeds, posts, profiles, search results and the new post form open through a "fast
 * page": the app hands the WebView a bare page
 * at once, and ember.js draws on it, first from the copy saved on the phone and then
 * from Reddit's answer (see shellFor). Pictures and videos open in a full-screen
 * viewer that lies over everything (MediaViewer).
 *
 * Every colour comes from the chosen theme (Themes.kt): this screen, the panels,
 * Settings and the dialogs read it directly, and the pages are handed the same
 * values (see pageScript). Choosing another theme re-colours all of it at once,
 * without loading anything again.
 */
class MainActivity :
    AppCompatActivity(),
    SideMenu.Listener,
    InfoPanel.Listener,
    UserPanel.Listener,
    MediaViewer.Listener,
    SettingsScreen.Listener,
    LoginScreen.Listener,
    SubsLoader.Host {

    /** Somewhere the menu can take you: a name for it and the address to load. */
    private data class Dest(val key: String, val url: String)

    /** One WebView that stays loaded while you look at the others. */
    private inner class Page(val slot: String) {
        val swipe: SwipeRefreshLayout = PullRefreshLayout(this@MainActivity)
        val web = WebView(this@MainActivity)

        /** About the subreddit this page is showing, for the panel on the right. */
        var side: InfoPanel.Info? = null

        /** The subreddit whose details this page has already been asked for, if any. */
        var sideAsked: String? = null

        /**
         * About the person whose profile this page is showing, for the same panel.
         * It is kept while a post lies open over the profile, so the panel is theirs
         * again as soon as the post is closed.
         */
        var user: UserPanel.Info? = null

        /** The person whose details this page has already been asked for, if any. */
        var userAsked: String? = null

        /** The last address this page asked to have loaded as Reddit's own page, and when. */
        var noShellPath: String? = null
        var noShellAt = 0L

        /** A post is open over this page (drawn by ember.js inside it), and is it scrolled to its top? */
        var postOpen = false
        var postAtTop = true

        /** The address of the fast page the app last handed this WebView, until that page has finished. */
        @Volatile
        var shellUrl: String? = null

        /** Counts this WebView's page loads, and when the latest began and first drew. */
        var loadCount = 0
        var loadStartedAt = 0L
        var firstDrawnAt = 0L

        /**
         * A page load has begun whose time has not been written to Diagnostics yet.
         * (The WebView sometimes says "finished" for a page that never "started",
         * when a page only changes its own address. Timing that against the last
         * real start gave lines like "finished 516739 ms".)
         */
        var timingOpen = false

        /** What the menu last asked this page to show. */
        var dest: Dest? = null

        /** The handle for the injected script, so it can be swapped when a new look arrives. */
        var script: ScriptHandler? = null

        /** Has this page been asked to load anything yet? */
        var started = false

        /** When its most recent page finished loading (0 while the first one is loading). */
        var loadedAt = 0L

        /** Loaded under a different login; go back to its first page before showing it. */
        var stale = false

        /** Forget this page's back history once the page being loaded has arrived. */
        var clearHistoryWhenLoaded = false

        /** The address this page was at when its new first page was asked for. */
        var leavingUrl: String? = null

        /** How many loads had begun in this page at that moment (see loadCount). */
        var leavingLoads = 0

        /** The page on screen is an error page (Reddit said no, or the network failed). */
        var showingError = false

        /**
         * The page could not be reached at all, so the WebView is showing its own
         * "not available" screen. Only used to lay the app's themed message over it.
         */
        var unreachable = false

        /** The page has asked for pull-to-refresh to be off (a post is being written on it). */
        var noPull = false

        /** When the page load now under way began (0 when none is). */
        var busySince = 0L

        /** When you last refreshed this page yourself. */
        var refreshedAt = 0L

        /** The last address this page asked to have loaded as a fast page again, and when. */
        var useShellPath: String? = null
        var useShellAt = 0L

        /**
         * Pictures of pages this WebView has left, by their place in its trail (the
         * first page is 0). A swipe back shows the one for the page before under the
         * page sliding away. Only the most recent few are kept.
         */
        val shots = HashMap<Int, BackSwipe.Shot>()

        // Remembers the last address we moved from new Reddit to old Reddit, so that if
        // old Reddit bounces it straight back we let it through instead of looping forever.
        var lastRewrittenPath: String? = null
        var lastRewriteAt = 0L
    }

    private lateinit var drawer: DrawerLayout
    private lateinit var menuPanel: View
    private lateinit var menu: SideMenu
    private lateinit var menuDot: View
    private lateinit var infoPanel: View
    private lateinit var info: InfoPanel

    /** The same panel on a person's profile, and the two sets of views inside it: one shows at a time. */
    private lateinit var userPanel: UserPanel
    private lateinit var subredditViews: View
    private lateinit var userViews: View
    private lateinit var titleView: TextView
    private lateinit var menuIcon: ImageView
    private lateinit var titleNote: TextView
    private lateinit var eyeButton: ImageView
    private lateinit var searchButton: ImageView
    private lateinit var submitButton: ImageView
    private lateinit var container: FrameLayout
    private lateinit var progress: ProgressBar
    private lateinit var netError: View
    private lateinit var prefs: SharedPreferences
    /** Which of the two apps this is, Ember or Ember Beta, and which build of it. */
    private val thisApp by lazy { ThisApp.read(this) }
    private lateinit var updater: Updater
    private lateinit var viewer: MediaViewer
    private lateinit var settings: SettingsScreen
    private lateinit var backSwipe: BackSwipe
    private lateinit var login: LoginScreen
    private lateinit var helper: Helper
    private lateinit var subs: SubsLoader

    /** The subreddits each account keeps out of r/all and Popular ("Hidden from All" in Settings). */
    private lateinit var hidden: HiddenList

    /** What the account has opened, for good: the one list that says which titles look read. */
    private lateinit var reads: ReadList

    /** "Blur NSFW thumbnails" in Settings. Off unless switched on. */
    private var blurNsfw = false

    /** Themes show what they have of their own besides colours (see Touches.kt). */
    private var decorations = true

    /** "Feed layout" in Settings. Cards unless Compact was chosen. */
    private var feedLayout = FeedLayout.CARDS

    /** The side the thumbnails are on, switched with the tab at the foot of a feed. */
    private var thumbSide = ThumbSide.RIGHT

    /** The eye in the title bar: feeds leave out what you have read. Off unless switched on. */
    private var hideRead = false

    /** Where a link to a YouTube video opens (Settings, "YouTube links"). */
    private var youTube = YouTubeChoice.APP

    /** Being logged out is under way (Reddit is asked, things are cleared): nothing else starts meanwhile. */
    private var loggingOut = false

    /** When the login last went through, so that a stale page cannot throw you straight back out. */
    private var loggedInAt = 0L

    /** A check with Reddit of who is logged in is under way, when the last one began, and whether another is wanted. */
    private var whoBusy = false
    private var whoAt = 0L
    private var whoAgain = false
    private var whoQueued = false

    /** How often, and when last, Reddit was asked only to learn the account's name (see askForNameIfUnknown). */
    private var nameAsks = 0
    private var nameAskedAt = 0L

    /** A login has been seen and is being taken up (what was kept for the account before is being forgotten first). */
    private var loggingIn = false

    /** Names from a subreddit list still on its way are being shown in the menu. */
    private var subsPartialShown = false

    /**
     * The safety net. Kinds of screen ("feed", "post", "profile"...) that Ember
     * could not draw several times in a row, and until when (clock time) each is
     * shown as Reddit's own pages instead. Read from the WebView's own thread too.
     */
    private val kindOff = ConcurrentHashMap<String, Long>()

    /** How badly each kind has been failing lately (see onCannotShow), and when it last did. */
    private val kindScore = HashMap<String, Pair<Int, Long>>()
    private val kindLastPath = HashMap<String, String>()

    /** Opens the phone's "save a file" screen for "Export my setup". */
    private val saveSetup = registerForActivityResult(ActivityResultContracts.CreateDocument(Setup.MIME)) { uri ->
        if (uri != null) writeSetup(uri)
    }

    /** Opens the phone's "save a file" screen for "Save a sample of this page" (see takeSample). */
    private val saveSample = registerForActivityResult(ActivityResultContracts.CreateDocument(Sample.MIME)) { uri ->
        onSampleFileChosen(uri)
    }

    /** A sample of a page, made and waiting for you to choose where it is saved; and what kind of page it was. */
    private var pendingSample: String? = null
    private var pendingSampleKind = ""

    /** Opens the phone's file picker for "Import my setup". */
    private val openSetup = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) readSetup(uri)
    }

    /** The page a swipe back is sliding away (or has just slid away), and its load count when it was told to go back. */
    private var backSwipePage: Page? = null
    private var backSwipeCount = 0
    private var backSwipeTo = -1
    private var backSwipeWent = -1

    /** Is a finger on the screen, and where was it last? (For a swipe that ember.js hands over part-way.) */
    private var fingerDown = false
    private var fingerX = 0f
    private var fingerY = 0f

    /** The theme in use: every colour in the app comes from here. */
    private lateinit var palette: Theme

    /** Whether the status and navigation bars were last set up for a dark screen (null: not yet). */
    private var barsForDark: Boolean? = null

    /** A page is waiting for you to choose a file (a picture or video to post). */
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    /** Opens the phone's file chooser and hands what you picked back to the page that asked. */
    private val pickFile = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val callback = fileCallback
        fileCallback = null
        callback?.onReceiveValue(if (result.resultCode == RESULT_OK) chosenFiles(result.data) else null)
    }

    /** The page that asked for the viewer, so it can be asked where a video really is. */
    private var viewerPage: Page? = null

    /** What was on the screen when the phone stopped the page it was in (see pageGone), until it is shown again. */
    private var lostDest: Dest? = null

    /** The box for feedback, while it is open. */
    private var feedback: FeedbackDialog? = null

    /** Numbers for viewers the app opens by itself (a tapped picture link). Always below zero. */
    private var ownViewerToken = 0

    /** Fast pages are switched on (Settings). Read from the WebView's own thread too. */
    @Volatile
    private var fastPages = true

    /** Addresses where a fast page turned out not to work; Reddit's own page is loaded there. */
    private val noFastPage: MutableSet<String> = ConcurrentHashMap.newKeySet()

    /** How long recent pages and posts took, stage by stage. Shown under Diagnostics. */
    private val timings = ArrayDeque<String>()

    /** Collects the parts of a "Clear cache" as they finish. */
    private var cachePart: ((Long) -> Unit)? = null
    private var cacheRun = 0

    private val pages = LinkedHashMap<String, Page>()
    private var current: Page? = null

    /** A finger that may be starting a swipe for the menu on a screen the app draws itself. */
    private var swipeWatched = false

    /** The swipe opened the menu: the rest of that touch goes nowhere, so nothing under the finger is tapped. */
    private var swipeSwallowed = false
    private var swipeDownX = 0f
    private var swipeDownY = 0f

    /** openMenu() has set the menu sliding out and it has not come to rest yet. */
    private var menuOpening = false

    /** The restyle script: ember.js with ember.css embedded in it. */
    private lateinit var restyleScript: String

    /** True when the WebView can inject the script before the page starts drawing. */
    private val injectsAtDocumentStart =
        WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)

    /** True when pages can send notes to the app (unread mail, share, the subreddit list). */
    private val pagesCanTalk =
        WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)

    /** Reddit username of the logged-in account, or null when logged out or unknown. */
    private var username: String? = null

    /** When Reddit last answered "too many requests". Automatic loading pauses after that. */
    private var slowDownAt = 0L

    /** Times of recent page loads the app started by itself, to keep them rare. */
    private val automaticLoads = ArrayDeque<Long>()

    /** Subreddits you joined or left a moment ago here, and when. */
    private val subscribedLately = HashMap<String, Pair<Boolean, Long>>()
    private var subscribeRequest = 0

    /** People you followed or unfollowed, and blocked or unblocked, a moment ago here, and when. */
    private val followedLately = HashMap<String, Pair<Boolean, Long>>()
    private val blockedLately = HashMap<String, Pair<Boolean, Long>>()
    private var userActRequest = 0

    // A short diary of recent page loads, shown under Settings > Diagnostics.
    // It records addresses without their private parts (see describe()).
    private val diary = ArrayDeque<String>()
    private val startedAt = SystemClock.elapsedRealtime()

    override fun onCreate(savedInstanceState: Bundle?) {
        // The theme is read before anything is drawn, so even the first frame is in its colours.
        prefs = getPreferences(Context.MODE_PRIVATE)
        decorations = prefs.getBoolean(PREF_DECORATIONS, true)
        palette = dressed(Themes.byId(prefs.getString(PREF_THEME, null)))
        skyShown = skyOf(palette)
        setTheme(palette.styleRes)
        applySystemBars()
        super.onCreate(savedInstanceState)
        window.setBackgroundDrawable(ColorDrawable(palette.bg))
        setContentView(R.layout.activity_main)

        drawer = findViewById(R.id.drawer)
        menuPanel = findViewById(R.id.menu)
        menuDot = findViewById(R.id.menu_dot)
        infoPanel = findViewById(R.id.info)
        subredditViews = findViewById(R.id.info_sub)
        userViews = findViewById(R.id.info_user)
        titleView = findViewById(R.id.title)
        menuIcon = findViewById(R.id.menu_icon)
        titleNote = findViewById(R.id.title_note)
        eyeButton = findViewById(R.id.eye_button)
        searchButton = findViewById(R.id.search_button)
        submitButton = findViewById(R.id.submit_button)
        container = findViewById(R.id.pages)
        progress = findViewById(R.id.progress)
        netError = findViewById(R.id.net_error)

        username = prefs.getString(PREF_USERNAME, null)?.takeIf { USER_NAME.matches(it) }
        fastPages = prefs.getBoolean(PREF_FAST_PAGES, true)
        blurNsfw = prefs.getBoolean(PREF_BLUR_NSFW, false)
        feedLayout = FeedLayout.byId(prefs.getString(PREF_FEED_LAYOUT, null)) ?: FeedLayout.CARDS
        thumbSide = ThumbSide.byId(prefs.getString(PREF_THUMB_SIDE, null)) ?: ThumbSide.RIGHT
        hideRead = prefs.getBoolean(PREF_HIDE_READ, false)
        youTube = YouTubeChoice.byId(prefs.getString(PREF_YOUTUBE, null)) ?: YouTubeChoice.APP
        // (Before any page is made: the first thing a page does is ask.)
        hidden = HiddenList(prefs)
        hidden.setAccount(username.takeIf { it != NAME_UNKNOWN })
        // (One for as long as the app is running, so that a screen made anew carries on with it.)
        reads = readsKept ?: ReadList(File(noBackupFilesDir, "read"), READS_WRITER).also { readsKept = it }
        reads.onReadable = readsReadable
        // (While Reddit has not said who is logged in, what is on the list waits for the name.)
        if (username != NAME_UNKNOWN) reads.setAccount(username)
        readKindsOff()
        viewer = MediaViewer(this, findViewById(R.id.viewer), prefs, palette, this)
        backSwipe = BackSwipe(this, container, palette.bg) { goBackAfterSwipe() }
        settings = SettingsScreen(this, findViewById(R.id.settings), palette, this)

        updater = Updater(this, thisApp, { palette }, { note(it, null) }, ::onRestyleChanged)
        restyleScript = updater.restyleScript()

        // The page that is never shown, for work that belongs to no page on screen.
        helper = Helper(this, findViewById(R.id.frame), ::pageScript, { note(it, null) }) {
            note("helper page was told to slow down", null)
            slowDownAt = SystemClock.elapsedRealtime()
        }
        subs = SubsLoader(prefs, this)
        login = LoginScreen(this, findViewById(R.id.login), palette, ::pageScript, this)

        // Cookies are what keep you logged in. The WebView saves them to the phone's
        // private app storage; we only make sure they are switched on and written promptly.
        CookieManager.getInstance().setAcceptCookie(true)

        menu = SideMenu(this, menuPanel, prefs, palette, this)
        menu.setAccount(username.takeIf { it != NAME_UNKNOWN })
        menu.setLoggedIn(username != null)
        if (username != null && subs.knownEmpty) menu.setStatus(SideMenu.Status(SideMenu.StatusKind.EMPTY))
        info = InfoPanel(this, infoPanel, palette, this)
        userPanel = UserPanel(this, infoPanel, palette, this)

        // "Try again" on the message shown when a page could not be reached. Your tap, your load.
        findViewById<View>(R.id.net_error_retry).setOnClickListener {
            val lost = lostDest
            if (current == null && lost != null) showDest(lost, asLeft = true)
            else current?.let { refreshByYou(it, showSpinner = false) }
        }

        applyThemeToScreen()
        setUpInsets()
        setUpMenu()
        setUpBackButton()

        // With nobody logged in there is nothing Reddit will show: the login screen,
        // and nothing else. Otherwise the first feed you see is always r/all.
        if (username == null) {
            note("nobody is logged in: showing the login screen", null)
            if (prefs.getBoolean(PREF_LOGOUT_DUE, false)) {
                // The app was closed in the middle of logging out: the old login is
                // removed from the phone before Reddit's login page is loaded.
                login.cover("One moment…")
                removeLoginThen {
                    if (!isFinishing && !isDestroyed && username == null && !loggingOut) login.show()
                }
            } else {
                login.show()
            }
            updateEdges()
        } else {
            showDest(destAll())
            // The login may have run out while the app was closed. Reddit says so
            // itself when r/all is asked for; where even the cookie of a login is
            // missing, Reddit is asked straight away.
            if (!hasLoginCookie()) suspectLoggedOut("no login cookie at the start", sure = false)
        }
    }

    // ---------------------------------------------------------------- set-up

    /** Keeps the page and the menu clear of the status bar, the gesture bar and the keyboard. */
    private fun setUpInsets() {
        val root = findViewById<ViewGroup>(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.frame)) { _, insets ->
            val sides = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            // The full-screen viewer can hide the phone's bars. While it is open, the room
            // they take when showing is kept all the same, so nothing behind it (or its own
            // buttons) moves or is laid out again as they come and go.
            val bars = if (viewer.keepsBarRoom) insets.getInsetsIgnoringVisibility(sides) else insets.getInsets(sides)
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
            val bottom = maxOf(bars.bottom, keyboard.bottom)
            root.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = bottom)
            menuPanel.updatePadding(left = bars.left, top = bars.top, bottom = bottom)
            infoPanel.updatePadding(top = bars.top, right = bars.right, bottom = bottom)
            viewer.applyInsets(bars.left, bars.top, bars.right, bars.bottom)
            settings.applyInsets(bars.left, bars.top, bars.right, bottom)
            login.applyInsets(bars.left, bars.top, bars.right, bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    // ------------------------------------------------------------- the theme

    /**
     * Sets up the status bar (top) and navigation bar (bottom) for the theme. Both
     * are see-through, so the theme's own background shows behind them; this only
     * decides whether their icons are light (for a dark screen) or dark (for the
     * light theme). The full-screen viewer lies on glass in the theme's own colour,
     * so the same holds while it is open.
     */
    private fun applySystemBars() {
        val dark = !palette.light
        if (barsForDark == dark) return
        barsForDark = dark
        val style = if (dark) {
            SystemBarStyle.dark(Color.TRANSPARENT)
        } else {
            SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        }
        enableEdgeToEdge(statusBarStyle = style, navigationBarStyle = style)
    }

    /** Puts the theme's colours on everything this screen draws itself, and on each page's surroundings. */
    private fun applyThemeToScreen() {
        val theme = palette
        val density = resources.displayMetrics.density
        // What Android draws by itself from now on (a list opened by a web page, a
        // ripple) is light or dark to match. Everything already on screen is coloured below.
        setTheme(theme.styleRes)
        window.setBackgroundDrawable(ColorDrawable(theme.bg))
        findViewById<View>(R.id.frame).setBackgroundColor(theme.bg)
        findViewById<View>(R.id.root).setBackgroundColor(theme.bg)
        drawer.setBackgroundColor(theme.bg)
        drawer.setScrimColor(theme.scrim)

        val ink = ColorStateList.valueOf(theme.text)
        menuIcon.imageTintList = ink
        searchButton.imageTintList = ink
        submitButton.imageTintList = ink
        titleView.setTextColor(theme.title)
        showTitleGlow(theme)
        titleNote.setTextColor(theme.accent)
        showEye()
        progress.progressTintList = ColorStateList.valueOf(theme.accent)
        menuDot.background = Dialogs.dot(theme, density)

        netError.setBackgroundColor(theme.bg)
        findViewById<TextView>(R.id.net_error_title).setTextColor(theme.text)
        findViewById<TextView>(R.id.net_error_text).setTextColor(theme.muted)
        findViewById<TextView>(R.id.net_error_retry).apply {
            setTextColor(theme.onAccent)
            background = Dialogs.pill(theme.accent, 22 * density)
        }

        backSwipe.applyTheme(theme.bg)
        for (page in pages.values) {
            themePage(page)
            // Pictures of pages taken in the old colours would look wrong under a swipe back.
            page.shots.clear()
        }
        applySystemBars()
    }

    /** The parts of one page that the app draws: what shows before the page does, and the pull-down circle. */
    private fun themePage(page: Page) {
        page.web.setBackgroundColor(palette.bg)
        page.swipe.setColorSchemeColors(palette.accent)
        page.swipe.setProgressBackgroundColorSchemeColor(palette.bar)
        // Pages with no dark look of their own (Reddit's login and error pages, for
        // instance) are darkened by the WebView under a dark theme, so nothing is ever
        // white. Under the light theme they are left as they are.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(page.web.settings, !palette.light)
        }
    }

    /**
     * A theme was picked in Settings. Everything is re-coloured where it stands: the
     * app's own screens directly, and each page by handing it the new colours.
     * Nothing is loaded again.
     */
    private fun chooseTheme(theme: Theme) {
        if (theme.id == palette.id) return
        prefs.edit().putString(PREF_THEME, theme.id).apply()
        note("theme: ${theme.id}", null)
        putOn(dressed(theme))
    }

    /** The theme as it is to be shown: with its own touches, or plain when decorations are switched off. */
    private fun dressed(theme: Theme): Theme = if (decorations) theme else theme.plain

    /** "Theme decorations" in Settings. Like a change of theme: nothing is loaded again. */
    private fun setDecorations(on: Boolean) {
        if (on == decorations) return
        decorations = on
        prefs.edit().putBoolean(PREF_DECORATIONS, on).apply()
        note(if (on) "theme decorations are on" else "theme decorations are off", null)
        putOn(dressed(Themes.byId(palette.id)))
    }

    /** What lies behind the pages now, in a theme whose background follows the clock. Nothing in any other. */
    private var skyShown: List<Touches.Layer>? = null
    private fun skyOf(theme: Theme) = theme.touches?.takeIf { it.followsClock }?.groundAt(Touches.hourNow())

    /**
     * In a theme whose background follows the clock: has the hour come for another one? Looked
     * at when the app comes to the front, and every half hour while it is there (a full hour
     * is not the same moment everywhere).
     */
    private val skyLook = object : Runnable {
        override fun run() {
            container.removeCallbacks(this)
            val now = skyOf(palette) ?: return
            if (now != skyShown) {
                putOn(palette)                  // (which comes back here)
                return
            }
            val half = 1_800_000L
            container.postDelayed(this, half - System.currentTimeMillis() % half + 500)
        }
    }

    private fun putOn(theme: Theme) {
        palette = theme
        skyShown = skyOf(theme)
        applyThemeToScreen()
        menu.applyTheme(theme)
        info.applyTheme(theme)
        userPanel.applyTheme(theme)
        viewer.applyTheme(theme)
        settings.applyTheme(theme)
        login.applyTheme(theme)

        // On old Reddit ember.js takes the new colours; on Reddit's other pages (its
        // login page, say) the part of it that only colours them does.
        val live = "(function () { if (window.top !== window.self || !/(^|\\.)reddit\\.com${'$'}/.test(location.hostname)) return; " +
            "window.__emberTheme = ${theme.pageJson}; " +
            "if (window.__ember && window.__ember.setTheme) window.__ember.setTheme(window.__emberTheme); " +
            "else if (window.__emberOther) window.__emberOther(window.__emberTheme); })();"
        for (page in pages.values) {
            // Pages loaded from now on start in the new colours...
            attachRestyle(page)
            // ...and the one already showing changes over where it is.
            page.web.evaluateJavascript(live, null)
        }
        skyLook.run()
    }

    /**
     * What is injected into Reddit's pages: the theme's colours, the choices from
     * Settings that a page needs, then ember.js (with ember.css inside it).
     */
    private fun pageScript(): String =
        "window.__emberTheme = ${palette.pageJson};\nwindow.__emberSet = ${optionsJson()};\n$restyleScript"

    /** The choices a page needs to know: see "options" at the top of ember.js. */
    private fun optionsJson(): String {
        val beta = Edition.tryOf(updater.version())
        val off = org.json.JSONArray()
        val now = System.currentTimeMillis()
        for ((kind, until) in kindOff) if (until > now) off.put(kind)
        return JSONObject()
            .put("blurNsfw", blurNsfw)
            .put("layout", feedLayout.id)
            .put("side", thumbSide.id)
            .put("hideRead", hideRead)
            // (The stand-in for "name not known yet" is not a name: pages then use what they know themselves.)
            .put("me", username?.takeIf { it != NAME_UNKNOWN } ?: "")
            .put("off", off)
            .put("hidden", org.json.JSONArray(hidden.names))
            // (Only in Ember Beta: the note after an update is then shown for every test version.)
            .apply { if (beta > 0) put("beta", beta) }
            .toString()
    }

    /** A choice changed: pages loaded from now on know it, and the ones that are open are told. */
    private fun pushOptions() {
        val live = "(function () { if (window.top !== window.self || location.hostname !== '$OLD_HOST') return; " +
            "window.__emberSet = ${optionsJson()}; " +
            "if (window.__ember && window.__ember.setOptions) window.__ember.setOptions(window.__emberSet); })();"
        for (page in pages.values) {
            attachRestyle(page)
            page.web.evaluateJavascript(live, null)
        }
    }

    // ------------------------------------------------------- what you have opened

    // The list itself is ReadList's; ember.js says what was opened and dims the titles
    // (see "what you have opened" there). The list has no end, so no page is given it:
    // before a page draws its posts it asks which of them are on it, and has the answer at
    // once (ReadAnswers). It can ask because it is handed a key as it starts, by a small
    // script of its own, on old Reddit's pages only. While it is open it is told of every
    // thing that is opened on another page, and when to ask everything again.

    /** Gives a page the key it asks with: to ember.js if it is there already, or left ready for it to take. */
    private fun readKeyScript(): String =
        "(function () { if (window.top !== window.self || location.hostname !== '$OLD_HOST') return; " +
            "if (window.__ember && window.__ember.setReadKey) window.__ember.setReadKey('$READS_KEY'); " +
            "else Object.defineProperty(window, '__emberReadKey', { value: '$READS_KEY', configurable: true }); })();"

    /** Is this one of the pages that may ask? No other is handed the key, not even inside a script that would not run there. */
    private fun isOldReddit(page: Page): Boolean = parse(page.web.url)?.host?.lowercase(Locale.ROOT) == OLD_HOST

    /** Lets the pages this WebView will load ask about their posts. */
    private fun attachReads(page: Page) {
        page.web.addJavascriptInterface(ReadAnswers(READS_KEY, reads), "EmberReads")
        if (injectsAtDocumentStart) {
            WebViewCompat.addDocumentStartJavaScript(page.web, readKeyScript(), setOf("https://$OLD_HOST"))
        }
    }

    /** Tells the open pages what was put on the list; without `added`, that it is another list now and they have to ask again. */
    private fun pushReads(added: List<String>? = null) {
        val call = if (added == null) "askReadAgain()" else "addRead('${added.joinToString(" ")}')"
        val live = "(function () { if (window.top === window.self && location.hostname === '$OLD_HOST' && " +
            "window.__ember && window.__ember.askReadAgain) window.__ember.$call; })();"
        for (page in pages.values) if (isOldReddit(page)) page.web.evaluateJavascript(live, null)
    }

    /** The list could not be read for a moment, and a page asked in vain: now it can ask again. */
    private val readsReadable: () -> Unit = { runOnUiThread { if (!isFinishing && !isDestroyed) pushReads() } }

    /** A page says something was opened: a post's pictures, its video, its link or its comments. */
    private fun onOpened(message: JSONObject) {
        if (username == null) return
        val sent = message.optJSONArray("marks") ?: return
        val marks = (0 until minOf(sent.length(), ReadMarks.MAX_MARKS)).map { sent.optString(it) }.filter { ReadMarks.MARK.matches(it) }
        if (reads.open(marks)) pushReads(marks)
    }

    private fun forgetReads(say: Boolean) {
        reads.forget()
        pushReads()
        note("the list of what was opened was emptied", null)
        if (say) Toast.makeText(this, "Nothing looks read now", Toast.LENGTH_SHORT).show()
    }

    // ------------------------------------------------------------ the panels

    private fun setUpMenu() {
        findViewById<View>(R.id.menu_button).setOnClickListener { openMenu() }
        // Tapping the title: to the top of what is on screen, and when already there, a refresh.
        findViewById<View>(R.id.title_box).setOnClickListener { current?.let { topOrRefresh(it) } }
        eyeButton.setOnClickListener { setHideRead(!hideRead) }
        searchButton.setOnClickListener { askWhatToSearchFor() }
        submitButton.setOnClickListener {
            // A new post to the subreddit on screen.
            val sub = currentSubreddit() ?: return@setOnClickListener
            showDest(Dest("submit", "https://$OLD_HOST/r/$sub/submit"))
        }

        drawer.addDrawerListener(object : DrawerLayout.SimpleDrawerListener() {
            override fun onDrawerClosed(drawerView: View) {
                if (drawerView === menuPanel) {
                    menu.onClosed()
                } else {
                    info.setOut(false)
                    // If the subreddit's details did not arrive, opening the panel again asks again.
                    if (current?.side?.let { it.partial || !it.about } == true) current?.sideAsked = null
                    // The same for a person's details.
                    forgetUserAsk(current)
                }
            }

            // Every time a panel comes to rest, open, shut or let go half-way.
            override fun onDrawerStateChanged(newState: Int) {
                if (newState == DrawerLayout.STATE_IDLE) {
                    menuOpening = false
                    updateEdges()
                }
                if (drawer.isDrawerVisible(GravityCompat.END)) {
                    if (panelUser(current) == null) info.setOut(true)
                    askForPanelDetails()
                }
            }

            override fun onDrawerOpened(drawerView: View) {
                if (drawerView !== menuPanel) askForPanelDetails()
            }
        })

        // On phones with gesture navigation a swipe from the left edge normally means
        // "back". Android lets an app claim a strip of that edge (200dp tall at most)
        // for itself, so the middle of the left edge opens the menu instead. Back still
        // works from the left edge above and below the strip. Inside a subreddit and on
        // a person's profile the same strip is claimed on the right edge, for the panel
        // there; everywhere else the whole right edge still means "back".
        drawer.addOnLayoutChangeListener { _, _, _, _, _, _, _, _, _ -> updateGestureStrips() }
        updateEdges()
    }

    private fun updateGestureStrips() {
        val height = drawer.height
        val width = drawer.width
        if (height == 0 || width == 0) return
        val density = resources.displayMetrics.density
        val strip = (200 * density).toInt()
        val edge = (32 * density).toInt()
        val middle = height / 2
        val strips = ArrayList<Rect>()
        // While the full-screen viewer is open every edge belongs to the Back gesture.
        // The same on the login screen: there is no menu to pull out.
        if (viewer.isOpen || username == null) {
            ViewCompat.setSystemGestureExclusionRects(drawer, strips)
            return
        }
        // The menu's strip is there on every screen, Settings included. The panel's
        // (about a subreddit or a person) is not while Settings covers the page.
        // Nor is the menu's while the left edge belongs to going back (see
        // backOwnsLeftEdge): there the phone's own Back gesture works from that edge.
        if (!backOwnsLeftEdge()) strips += Rect(0, middle - strip / 2, edge, middle + strip / 2)
        if (pageHasPanel(current) && !settings.isOpen) {
            strips += Rect(width - edge, middle - strip / 2, width, middle + strip / 2)
        }
        ViewCompat.setSystemGestureExclusionRects(drawer, strips)
    }

    /**
     * Decides which edges may be dragged to pull a panel out: the left edge unless
     * it belongs to going back (see backOwnsLeftEdge), and the right edge inside a
     * subreddit and on a person's profile.
     */
    private fun updateEdges() {
        // Nobody is logged in: no menu and no panel, on the login screen or in Settings over it.
        if (username == null) {
            drawer.setDrawerLockMode(DrawerLayout.LOCK_MODE_LOCKED_CLOSED, GravityCompat.START)
            drawer.setDrawerLockMode(DrawerLayout.LOCK_MODE_LOCKED_CLOSED, GravityCompat.END)
            updateGestureStrips()
            return
        }
        val page = current
        // Settings lies over the page, so the page's own panel stays away while it is open.
        val hasPanel = pageHasPanel(page) && !settings.isOpen
        // (A menu that openMenu() has just set sliding out counts as out, even before
        // its first step on screen, so that it is not shut again here.)
        val menuOut = drawer.isDrawerVisible(GravityCompat.START) || menuOpening
        val panelOut = drawer.isDrawerVisible(GravityCompat.END)
        // While one panel is out, the other edge is off, so only one is ever open.
        // The left edge is also off while it belongs to going back (see backOwnsLeftEdge).
        if (!menuOut) {
            drawer.setDrawerLockMode(
                if (panelOut || backOwnsLeftEdge()) DrawerLayout.LOCK_MODE_LOCKED_CLOSED
                else DrawerLayout.LOCK_MODE_UNLOCKED,
                GravityCompat.START
            )
        }
        if (!panelOut) {
            drawer.setDrawerLockMode(
                if (hasPanel && !menuOut) DrawerLayout.LOCK_MODE_UNLOCKED
                else DrawerLayout.LOCK_MODE_LOCKED_CLOSED,
                GravityCompat.END
            )
        } else if (!hasPanel) {
            drawer.closeDrawer(GravityCompat.END)
        }
        updateGestureStrips()
    }

    /**
     * Should the left edge leave the menu alone, so that a touch there reaches the
     * page? Yes while there is something to go back to (a post open over the page,
     * or a page behind this one) on an old Reddit page where ember.js runs and can
     * talk to the app: there ember.js turns a swipe to the right from anywhere,
     * the left edge included, into "back" (see backKind in ember.js). The menu
     * button still opens the menu (openMenu unlocks the edge for that moment).
     * Not over Settings, which has no "back" of its own: there the edge pulls the
     * menu as always.
     */
    private fun backOwnsLeftEdge(): Boolean {
        val page = current ?: return false
        if (username == null || settings.isOpen) return false
        if (!pagesCanTalk || !injectsAtDocumentStart) return false
        if (parse(page.web.url)?.host?.lowercase(Locale.ROOT) != OLD_HOST) return false
        return page.postOpen || page.web.canGoBack()
    }

    private fun openMenu() {
        if (username == null) return
        if (drawer.isDrawerVisible(GravityCompat.END)) drawer.closeDrawer(GravityCompat.END)
        // The left edge may be locked shut for going back (see backOwnsLeftEdge); the
        // menu is let out all the same. Once it has slid shut again the lock comes
        // back (updateEdges runs each time the menu comes to rest).
        // (Already out: nothing will move, so there is nothing to wait for.)
        menuOpening = !drawer.isDrawerOpen(GravityCompat.START)
        drawer.setDrawerLockMode(DrawerLayout.LOCK_MODE_UNLOCKED, GravityCompat.START)
        drawer.openDrawer(GravityCompat.START)
    }

    /** Opens the panel about the subreddit or the person on screen, when there is one. */
    private fun openPanel() {
        val page = current ?: return
        if (!pageHasPanel(page)) return
        if (drawer.isDrawerVisible(GravityCompat.START) || settings.isOpen) return
        fillPanel(page)
        drawer.setDrawerLockMode(DrawerLayout.LOCK_MODE_UNLOCKED, GravityCompat.END)
        drawer.openDrawer(GravityCompat.END)
    }

    /** Is there anything for the panel on the right to show on this page: a person, or a subreddit? */
    private fun pageHasPanel(page: Page?): Boolean = page != null && (panelUser(page) != null || page.side != null)

    /**
     * Puts into the panel on the right what belongs to this page. On a person's
     * profile that is the person; anywhere else that has a panel it is the subreddit.
     * With nothing to show the panel is left as it was (it is shut, or shutting).
     */
    private fun fillPanel(page: Page) {
        val person = panelUser(page)
        val side = page.side
        if (person != null) {
            subredditViews.isVisible = false
            userViews.isVisible = true
            userPanel.show(person)
        } else if (side != null) {
            userViews.isVisible = false
            subredditViews.isVisible = true
            info.show(side)
        }
    }

    /**
     * The menu normally "peeks" out when a finger rests near the left edge for a
     * moment, and takes the touch away from the page. That would swallow a slow press
     * on the upvote arrow, which sits by that edge. This cancels the peek; dragging in
     * from the edge still opens the menu.
     */
    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                fingerDown = true
                swipeSwallowed = false
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> fingerDown = false
        }
        fingerX = ev.x
        fingerY = ev.y
        // A swipe back is under way: the page follows the finger and nothing else hears the touch.
        if (backSwipe.dragging) {
            backSwipe.onTouch(ev)
            return true
        }
        // The page is sliding away or lies under the picture of the one before: a
        // touch now would land on the page being left, so it lands on nothing.
        if (backSwipe.busy) return true
        if (swipeSwallowed) return true
        if (watchForMenuSwipe(ev)) {
            // The swipe is the menu's. What was under the finger (the title, a row
            // in Settings) is told the touch is over, so lifting the finger does not
            // tap it, and the rest of the touch is kept from it.
            val cancel = MotionEvent.obtain(ev)
            cancel.action = MotionEvent.ACTION_CANCEL
            super.dispatchTouchEvent(cancel)
            cancel.recycle()
            swipeSwallowed = true
            openMenu()
            return true
        }
        val handled = super.dispatchTouchEvent(ev)
        if (ev.actionMasked == MotionEvent.ACTION_DOWN &&
            !drawer.isDrawerVisible(GravityCompat.START) && !drawer.isDrawerVisible(GravityCompat.END)
        ) {
            drawer.requestDisallowInterceptTouchEvent(true)
            drawer.requestDisallowInterceptTouchEvent(false)
        }
        return handled
    }

    /**
     * The wide swipe that opens the menu: a clearly sideways swipe to the right that
     * starts anywhere on the left half of the screen. On Reddit's pages ember.js
     * watches for it, because only the page knows when the finger is on something
     * that itself scrolls sideways (the row of sort tabs, a wide table). Everywhere
     * ember.js is not running the app watches for it here, with the same measures:
     * Settings, the title bar, the "could not be loaded" message, the login page and
     * any other page that is not old Reddit. The touch itself is left alone, so taps
     * and scrolling work as always. Returns true at the moment a swipe is recognised.
     */
    private fun watchForMenuSwipe(ev: MotionEvent): Boolean {
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                swipeDownX = ev.x
                swipeDownY = ev.y
                swipeWatched = ev.x < drawer.width / 2f && appWatchesSwipeAt(ev.x, ev.y)
            }
            MotionEvent.ACTION_MOVE -> if (swipeWatched) {
                if (ev.pointerCount != 1) {
                    swipeWatched = false
                    return false
                }
                val density = resources.displayMetrics.density
                val dx = ev.x - swipeDownX
                val dy = kotlin.math.abs(ev.y - swipeDownY)
                when {
                    // Up or down: a scroll, not a swipe.
                    dy > 14 * density && dy > kotlin.math.abs(dx) / 2 -> swipeWatched = false
                    // To the left: nothing of ours.
                    dx < -28 * density -> swipeWatched = false
                    dx >= 28 * density && dx >= dy * 2 -> {
                        swipeWatched = false
                        return !viewer.isOpen && !drawer.isDrawerVisible(GravityCompat.START) &&
                            !drawer.isDrawerVisible(GravityCompat.END)
                    }
                }
            }
            else -> swipeWatched = false
        }
        return false
    }

    /** Is the finger on something ember.js cannot see, so that the app must watch the swipe itself? */
    private fun appWatchesSwipeAt(x: Float, y: Float): Boolean {
        if (viewer.isOpen || username == null) return false
        if (drawer.isDrawerVisible(GravityCompat.START) || drawer.isDrawerVisible(GravityCompat.END)) return false
        if (settings.isOpen || netError.isVisible) return true
        // The title bar (anything above or beside the page).
        val place = IntArray(2)
        container.getLocationInWindow(place)
        val onPage = x >= place[0] && x < place[0] + container.width &&
            y >= place[1] && y < place[1] + container.height
        if (!onPage) return true
        // A page ember.js does not run on, or one that cannot send the app notes.
        val page = current ?: return true
        if (!pagesCanTalk || !injectsAtDocumentStart) return true
        if (parse(page.web.url)?.host?.lowercase(Locale.ROOT) == OLD_HOST) return false
        // Another site's page (Reddit's login page, say). Not while it can itself be
        // moved to the right: something wider than the screen, scrolled along.
        return !page.web.canScrollHorizontally(-1)
    }

    // ---------------------------------------------------------- the swipe back

    /**
     * ember.js has recognised a swipe to the right that means "back" on a page of
     * its own (see BackSwipe.kt; a post open over a feed is slid away by ember.js
     * itself). From here the page follows the finger, with a picture of the page
     * before underneath, and what was under the finger is told the touch is over.
     */
    private fun startBackSwipe(page: Page) {
        if (page !== current || backSwipe.busy || viewer.isOpen || settings.isOpen) return
        if (drawer.isDrawerVisible(GravityCompat.START) || drawer.isDrawerVisible(GravityCompat.END)) return
        if (!page.web.canGoBack()) return
        val trail = page.web.copyBackForwardList()
        val before = trail.currentIndex - 1
        if (before < 0) return
        val shot = page.shots[before]?.takeIf { sameAddress(it.address, trail.getItemAtIndex(before)?.url) }
        val held = fingerDown
        if (!backSwipe.begin(page.swipe, shot, if (held) fingerX else null)) return
        backSwipePage = page
        backSwipeTo = before
        note("swipe back" + if (shot == null) " (no picture of the page before)" else "", null)
        if (held) {
            val now = SystemClock.uptimeMillis()
            val cancel = MotionEvent.obtain(now, now, MotionEvent.ACTION_CANCEL, fingerX, fingerY, 0)
            super.dispatchTouchEvent(cancel)
            cancel.recycle()
        }
    }

    /** The page has slid away: now it really goes back. The picture covers it until the page before has drawn. */
    private fun goBackAfterSwipe() {
        val page = backSwipePage
        if (page == null || !page.web.canGoBack()) {
            backSwipe.reset()
            return
        }
        val before = page.web.copyBackForwardList().currentIndex - 1
        // A page that arrived during the swipe moved the trail on: the picture shown
        // is then of the wrong page, so it goes and the step back is drawn plainly.
        if (before != backSwipeTo) backSwipe.dropPicture()
        page.shots.keys.removeAll { it >= before }
        backSwipeCount = page.loadCount
        backSwipeWent = backSwipe.runId
        page.web.goBack()
    }

    /**
     * The page under the picture has something to show (or has finished loading):
     * the picture can go. `sameDocument` is for a step back that loads nothing (to
     * another place on the same page); otherwise it must be the page gone back to
     * that is speaking, not the one that was left.
     */
    private fun uncoverAfterSwipe(page: Page, sameDocument: Boolean = false) {
        if (page !== backSwipePage) return
        if (sameDocument || page.loadCount != backSwipeCount) backSwipe.uncover()
    }

    /**
     * A link is taking this page somewhere else: a picture of it is taken first, for
     * a swipe back to show. (Cheap: the graphics chip copies the screen at half size.)
     */
    private fun shootBeforeLeaving(page: Page) {
        if (page !== current || backSwipe.busy || viewer.isOpen || settings.isOpen) return
        if (drawer.isDrawerVisible(GravityCompat.START) || drawer.isDrawerVisible(GravityCompat.END)) return
        val trail = page.web.copyBackForwardList()
        val index = trail.currentIndex
        val address = trail.currentItem?.url ?: return
        if (index < 0) return
        val count = page.loadCount
        backSwipe.shoot(address) { shot ->
            if (shot == null || isFinishing || isDestroyed) return@shoot
            // Whatever lay beyond this step of the trail is about to be replaced.
            page.shots.keys.removeAll { it >= index }
            // If the new page has already begun to draw, the picture is of the wrong page.
            if (page.loadCount != count && page.firstDrawnAt != 0L) return@shoot
            page.shots[index] = shot
            while (page.shots.size > MAX_SHOTS) page.shots.remove(page.shots.keys.min())
        }
    }

    /** Are two addresses the same page, give or take the part after "#" and a closing slash? */
    private fun sameAddress(a: String?, b: String?): Boolean {
        fun plain(address: String?) = address?.substringBefore('#')?.trimEnd('/')
        return a != null && b != null && plain(a) == plain(b)
    }

    /** Tells the page whether there is a page behind it, which decides what its swipes to the right do. */
    private fun tellCanGoBack(page: Page) {
        val can = page.web.canGoBack()
        page.web.evaluateJavascript(
            "(function () { if (location.hostname !== '$OLD_HOST' || window.top !== window.self) return; " +
                "window.__emberCanGoBack = $can; " +
                "if (window.__ember && window.__ember.setBack) window.__ember.setBack($can); })();",
            null
        )
    }

    private fun setUpBackButton() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val page = current
                when {
                    viewer.onBackPressed() -> Unit
                    // (In the moment a swipe back is finishing, Back has nothing more to do.)
                    backSwipe.busy -> Unit
                    drawer.isDrawerVisible(GravityCompat.END) -> drawer.closeDrawer(GravityCompat.END)
                    // The menu can be open over Settings, so it is closed first.
                    drawer.isDrawerVisible(GravityCompat.START) -> drawer.closeDrawer(GravityCompat.START)
                    settings.onBackPressed() -> Unit
                    // On the login screen Back steps back inside Reddit's login pages, then leaves the app.
                    login.isOpen -> if (!login.goBack()) finish()
                    page != null && page.web.canGoBack() -> page.web.goBack()
                    // Back out of the last page: r/all again, exactly as you left it.
                    page != null && page.slot != SLOT_ALL -> showDest(destAll(), asLeft = true)
                    else -> finish()
                }
            }
        })
    }

    // ----------------------------------------------------------- destinations

    private fun destAll() = Dest("all", URL_ALL)

    private fun destProfile(): Dest =
        username?.let { Dest("profile", "https://$OLD_HOST/user/$it/") } ?: destAll()

    /** r/all and Home have a WebView each; every other destination shares the third. */
    private fun slotFor(key: String): String = when (key) {
        "all" -> SLOT_ALL
        "home" -> SLOT_HOME
        else -> SLOT_OTHER
    }

    /** Closes Settings because something else was chosen. True when it was open. */
    private fun leaveSettings(): Boolean {
        val wasOpen = settings.isOpen
        settings.close()
        return wasOpen
    }

    override fun onFeedChosen(key: String, subreddit: String?) {
        drawer.closeDrawer(GravityCompat.START)
        val dest = when {
            key == "all" -> destAll()
            key == "home" -> Dest("home", URL_HOME)
            key == "popular" -> Dest("popular", "https://$OLD_HOST/r/popular/")
            subreddit != null && SideMenu.SUBREDDIT_NAME.matches(subreddit) ->
                Dest(key, "https://$OLD_HOST/r/$subreddit/")
            else -> return
        }
        showDest(dest, uncovered = leaveSettings())
    }

    override fun onMultiChosen(key: String, path: String) {
        drawer.closeDrawer(GravityCompat.START)
        if (!SideMenu.MULTI_PATH.matches(path)) return
        showDest(Dest(key, "https://$OLD_HOST$path"), uncovered = leaveSettings())
    }

    override fun onActionChosen(action: SideMenu.Action) {
        drawer.closeDrawer(GravityCompat.START)
        when (action) {
            SideMenu.Action.INBOX -> showDest(Dest("inbox", URL_INBOX), uncovered = leaveSettings())
            SideMenu.Action.PROFILE -> showDest(destProfile(), uncovered = leaveSettings())
            SideMenu.Action.SETTINGS -> settings.open()
        }
    }

    override fun onSettingsMenuAsked() = openMenu()

    /** You pulled down inside the menu, or tapped the line that says the list failed to load. */
    override fun onRefreshAsked() {
        // The line under "Subscriptions" shows the turning circle from here on.
        menu.setRefreshing(false)
        subs.start(byYou = true)
    }

    /** The subreddit on screen, or null on All, Home, Popular, multireddits and non-feed pages. */
    private fun currentSubreddit(): String? = subredditOf(current)

    private fun subredditOf(page: Page?): String? {
        val segments = parse(page?.web?.url)?.takeIf { it.host == OLD_HOST }?.pathSegments ?: return null
        if (segments.size < 2 || segments[0] != "r") return null
        val name = segments[1]
        if (name.equals("all", true) || name.equals("popular", true)) return null
        return name.takeIf { SideMenu.SUBREDDIT_NAME.matches(it) }
    }

    /**
     * The person whose profile (or one of its lists: posts, comments, saved and so
     * on) this page's address is on, or null anywhere else. A multireddit's address
     * also starts with a person's name, but it is a feed, not a profile.
     */
    private fun userOf(page: Page?): String? {
        val segments = parse(page?.web?.url)?.takeIf { it.host == OLD_HOST }?.pathSegments ?: return null
        if (segments.size < 2 || (segments[0] != "user" && segments[0] != "u")) return null
        if (segments.getOrNull(2) == "m") return null
        if (segments.getOrNull(2) == "comments" && segments.size > 3) return null     // a post on their profile, not the profile
        return segments[1].takeIf { USER_NAME.matches(it) }
    }

    /**
     * The person the panel on the right is about on this page, or null when the
     * panel is not a person's there. What a page said about a person only counts
     * while its address is on that person's profile: with a post open over the
     * profile the address is the post's, and the panel is the post's subreddit's.
     */
    private fun panelUser(page: Page?): UserPanel.Info? =
        page?.user?.takeIf { it.name.equals(userOf(page), ignoreCase = true) }

    // ----------------------------------------------------------------- pages

    @SuppressLint("SetJavaScriptEnabled")
    private fun createPage(slot: String): Page {
        val page = Page(slot)
        val web = page.web

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            // Lay pages out at the phone's own width instead of a zoomed-out desktop width.
            useWideViewPort = false
            loadWithOverviewMode = false
            textZoom = 100
            setSupportMultipleWindows(false)
            // No zooming of pages, by pinching or by a double tap: they are laid out
            // for the phone's own width. (Pictures are zoomed in the full-screen viewer.)
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            // A GIF shown small inside a comment is a silent video, and has to be able to
            // start by itself when it scrolls onto the screen. (Nothing with sound is
            // ever started by a page: videos with sound play in the viewer, on a tap.)
            mediaPlaybackRequiresUserGesture = false
        }
        themePage(page)
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true)

        if (pages.isEmpty()) clearStaleCacheOnce(web)
        attachReads(page)
        attachRestyle(page)
        if (pagesCanTalk) {
            // Only the top page of old.reddit.com may talk to the app, never a frame
            // inside it and never another site.
            WebViewCompat.addWebMessageListener(web, "EmberNative", setOf("https://$OLD_HOST")) {
                    _, message, _, isMainFrame, _ ->
                val text = message.data
                if (isMainFrame && text != null) runOnUiThread { onPageMessage(page, text) }
            }
        }

        web.webViewClient = PageClient(page)
        web.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView, newProgress: Int) {
                if (page !== current) return
                progress.progress = newProgress
                if (newProgress >= 100) progress.isVisible = false
            }

            // A page wants a file from the phone: "Choose file" on the submit page.
            override fun onShowFileChooser(
                view: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: WebChromeClient.FileChooserParams
            ): Boolean {
                chooseFile(filePathCallback, fileChooserParams)
                return true
            }
        }

        // Only let the pull gesture start when the page is scrolled to the very top.
        // (An open post scrolls inside the page, so the page says where that is.)
        // A page on which a post is being written switches the gesture off altogether.
        page.swipe.setOnChildScrollUpCallback { _, _ ->
            when {
                page.noPull -> true
                page.postOpen -> !page.postAtTop
                else -> web.scrollY > 0
            }
        }
        page.swipe.setOnRefreshListener { refreshByYou(page, showSpinner = false) }

        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        page.swipe.addView(web, ViewGroup.LayoutParams(fill, fill))
        // Invisible, not gone: the page keeps its size, so one loading in the
        // background is laid out at the right width.
        page.swipe.visibility = View.INVISIBLE
        container.addView(page.swipe, FrameLayout.LayoutParams(fill, fill))

        pages[slot] = page
        return page
    }

    /**
     * Brings a destination to the front: always the feed (or page) itself, never
     * wherever you wandered to from it last time.
     *
     *  - Not loaded yet, or a different destination in the shared page: it is loaded.
     *    A feed you left part-way down a little while ago comes back at that place
     *    (ember.js keeps it; see loadRoot).
     *  - Loaded, but you had gone on from it to a post, another subreddit or a
     *    profile: the page steps back to the feed, which is where you left it.
     *  - Already on screen: to the top, and a refresh.
     *
     * `uncovered` says the page was hidden under Settings until this moment, so
     * choosing it is a return to it, not a request to refresh it. `asLeft` is for
     * the Back button, which returns to a page exactly as it was left, wherever in
     * it that was.
     */
    private fun showDest(dest: Dest, uncovered: Boolean = false, asLeft: Boolean = false) {
        // Nothing of Reddit's is opened while nobody is logged in: the login screen stays.
        if (username == null || loggingOut) return
        val page = pages[slotFor(dest.key)] ?: createPage(slotFor(dest.key))
        val previous = current
        // Whatever a swipe back was doing, it is over once the menu takes you somewhere.
        if (backSwipe.busy) backSwipe.reset()
        for (other in pages.values) {
            other.swipe.visibility = if (other === page) View.VISIBLE else View.INVISIBLE
        }
        current = page
        progress.isVisible = false
        showUnreachable()
        fillPanel(page)
        updateEdges()

        val sameDest = page.dest == dest
        val age = SystemClock.elapsedRealtime() - page.loadedAt
        val finishedLoading = page.loadedAt != 0L
        val atFirstPage = !page.web.canGoBack()
        // A courtesy refresh: the inbox should show new messages, and a feed left alone
        // for a while is brought up to date, but never under your thumb.
        val wantsRefresh = atFirstPage && !page.showingError && (
            (dest.key == "inbox" && age > INBOX_MAX_AGE_MS) ||
                (page.web.scrollY == 0 && age > FEED_MAX_AGE_MS)
            )
        // How many steps you have gone on from the destination's own page. (While a
        // newly asked-for page is still arriving, the old trail does not count.)
        val trail = page.web.copyBackForwardList()
        val stepsOn = if (page.clearHistoryWhenLoaded) 0 else trail.currentIndex
        // The first step of the page's trail should be the destination's own page.
        // Now and then it is not (the form for a new post turns into the subreddit
        // once the post is sent; logging in or out leaves another page first): then
        // the destination is simply loaded again.
        val rootIsWrong = sameDest && !page.clearHistoryWhenLoaded && trail.size > 0 &&
            !isOwnPage(trail.getItemAtIndex(0), dest)
        when {
            !page.started || page.stale || !sameDest || rootIsWrong -> {
                page.dest = dest
                loadRoot(page)
            }
            // You had wandered on from it: back to the feed itself, where you left it.
            // Nothing is asked of Reddit unless the feed's saved copy has grown old.
            stepsOn > 0 && !asLeft -> {
                note("back to the feed itself ($stepsOn)", parse(dest.url))
                // (A word for the feed first, so that it can tell this from an ordinary step back.)
                val web = page.web
                val count = page.loadCount
                var gone = false
                val goBack = {
                    if (!gone && !isFinishing && !isDestroyed && pages.containsValue(page) && page.dest == dest) {
                        gone = true
                        // (Something else was loaded in the same moment, a link you had just tapped: the menu has the last word.)
                        if (page.loadCount == count) web.goBackOrForward(-stepsOn) else loadRoot(page)
                    }
                }
                web.evaluateJavascript(MENU_BACK_JS) { goBack() }
                // (A page that is busy drawing takes its time to answer. Your tap does not wait for it.)
                web.postDelayed({ goBack() }, MENU_BACK_PATIENCE_MS)
            }
            // Choosing the feed you are already looking at: to the top, and refresh.
            previous === page && !uncovered && !asLeft && stepsOn == 0 -> {
                page.web.evaluateJavascript("window.scrollTo(0, 0);", null)
                refreshByYou(page, showSpinner = true)
            }
            !finishedLoading -> progress.isVisible = true
            wantsRefresh && mayLoadAutomatically() -> page.web.reload()
            // The feed is still there from before, and you have come to it again: what you
            // have read since is left out now, if the eye says so. Nothing is loaded.
            (previous !== page || uncovered) && !asLeft && stepsOn == 0 -> page.web.evaluateJavascript(FEED_AGAIN_JS, null)
        }
        refreshTitle()
    }

    /**
     * A refresh you asked for: by pulling down, by tapping the title at the top of a
     * page, or by choosing in the menu the feed you are already on. It is your
     * load, so the ceiling on the app's own loads does not apply, but Reddit's
     * limits still do: a page that is already loading is not asked for twice, two
     * refreshes are never sent within a few seconds, and for a minute after Reddit
     * has said "too many requests" nothing is sent at all, with a short message
     * saying so. If Reddit refuses the refresh itself, the page and the app say so
     * (see onFed and onReceivedHttpError).
     */
    private fun refreshByYou(page: Page, showSpinner: Boolean) {
        val now = SystemClock.elapsedRealtime()
        // A post being written there is never thrown away by a refresh.
        if (page.noPull) {
            page.swipe.isRefreshing = false
            return
        }
        val sinceRefused = now - slowDownAt
        if (slowDownAt != 0L && sinceRefused < REFRESH_HOLD_MS) {
            page.swipe.isRefreshing = false
            val seconds = ((REFRESH_HOLD_MS - sinceRefused) / 1000).coerceAtLeast(1)
            note("refresh held back (Reddit said slow down)", null)
            Toast.makeText(
                this, "Reddit asked Ember to slow down. Try again in $seconds seconds.", Toast.LENGTH_SHORT
            ).show()
            return
        }
        // Already on its way (also when the page itself is still loading): the spinner
        // is taken away when that arrives, or by the timer below.
        // (One of Reddit's own pages can be reported "finished" early; the WebView's
        // own progress says whether it is really still coming in.)
        val loading = !page.postOpen && now - page.loadStartedAt < FAST_PAGE_TIMEOUT_MS &&
            (page.busySince != 0L || page.web.progress < 100)
        val justAsked = page.refreshedAt != 0L && now - page.refreshedAt < REFRESH_MIN_GAP_MS
        if (loading || justAsked) {
            if (!loading) page.swipe.isRefreshing = false
            else container.postDelayed({ page.swipe.isRefreshing = false }, REFRESH_TIMEOUT_MS)
            return
        }
        page.refreshedAt = now
        if (showSpinner) page.swipe.isRefreshing = true
        note("refresh", parse(page.web.url))
        refresh(page)
    }

    /**
     * Carries out a refresh. A post that is open over a feed is refreshed by the
     * page itself, because reloading the whole page would throw the feed away.
     */
    private fun refresh(page: Page) {
        val count = page.loadCount
        if (page.postOpen) {
            page.web.evaluateJavascript(REFRESH_POST_JS) { raw ->
                if (raw != "\"ok\"" && page.loadCount == count) page.web.reload()
            }
        } else {
            page.web.reload()
        }
        // The page says when it is done. If it never does, stop the spinner anyway.
        container.postDelayed({ page.swipe.isRefreshing = false }, REFRESH_TIMEOUT_MS)
    }

    /**
     * A tap on the title: to the top of whatever is on screen (the feed, or the post
     * open over it). A tap when already at the top refreshes it.
     */
    private fun topOrRefresh(page: Page) {
        val count = page.loadCount
        page.web.evaluateJavascript(TO_TOP_JS) { raw ->
            if (isFinishing || isDestroyed || page !== current || page.loadCount != count) return@evaluateJavascript
            when (raw) {
                "\"moved\"" -> Unit
                "\"top\"" -> refreshByYou(page, showSpinner = true)
                // A page ember.js is not running on (the login page, an error page).
                else -> if (page.web.scrollY > 0) {
                    page.web.evaluateJavascript("window.scrollTo(0, 0);", null)
                } else {
                    refreshByYou(page, showSpinner = true)
                }
            }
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

    /**
     * Loads a page's own first address and forgets where the page had been.
     *
     * A feed is loaded with a mark on the end of its address ("#ember-menu"), which
     * Reddit never sees. It tells ember.js that this is the feed the menu stands
     * for: ember.js keeps your place in such a feed, and when the menu brings you
     * back to it later, after other feeds have been shown in the same page, it puts
     * the posts and your place back from what the phone kept, without a fresh start.
     */
    private fun loadRoot(page: Page) {
        val dest = page.dest ?: return
        val url = dest.url
        note("open", Uri.parse(url))
        // After a change of login, or of fast loading, the feed starts afresh and the
        // old place is forgotten: that is the second mark.
        val feed = isFeedKey(dest.key)
        val mark = if (!feed) "" else if (page.stale) MENU_NEW_MARK else MENU_MARK
        // The address the page is really at (not one still on its way).
        val shown = page.web.copyBackForwardList().currentItem?.url?.substringBefore('#')
        // (Loading the address the page is already at: nothing tells the two apart.)
        page.leavingUrl = if (shown == url) null else shown
        page.leavingLoads = page.loadCount
        // The trail starts again, so the pictures of where it had been mean nothing now.
        page.shots.clear()
        page.clearHistoryWhenLoaded = page.started
        page.started = true
        page.stale = false
        page.loadedAt = 0L
        if (feed && shown == url) {
            // Already at this very address (you had wandered to it by a link): a mark
            // alone would load nothing. The page is left a note instead, and reloaded.
            page.web.evaluateJavascript(
                "(function () { try { sessionStorage.setItem('ember-menu-next', location.pathname + location.search); } " +
                    "catch (e) {} })();"
            ) { page.web.reload() }
        } else {
            page.web.loadUrl(url + mark)
        }
    }

    /** Is this step of a page's trail the destination's own page (whatever Reddit then made of the address)? */
    private fun isOwnPage(item: android.webkit.WebHistoryItem?, dest: Dest): Boolean {
        if (item == null) return true
        val wanted = dest.url.trimEnd('/')
        fun same(address: String?) = address?.substringBefore('#')?.trimEnd('/') == wanted
        // The form for a new post only counts while its address still says so.
        return same(item.url) || (dest.key != "submit" && same(item.originalUrl))
    }

    /** Is this menu entry a feed: All, Home, Popular, a subreddit or a multireddit? */
    private fun isFeedKey(key: String): Boolean =
        key == "all" || key == "home" || key == "popular" || key.startsWith("r/") || key.startsWith("m/")

    /**
     * Quietly loads the Home feed a few seconds after the first page has arrived, so
     * the most common switch is instant from the start. Everything else loads the
     * first time you open it. Loading more up front sent Reddit a burst of requests
     * each time the app opened. The inbox is never opened in the background, because
     * opening it marks your messages as read.
     */
    private fun preloadHome() {
        if (isFinishing || isDestroyed) return
        if (username == null || pages[SLOT_HOME] != null) return
        if (pages.values.any { it.showingError || (it.started && it.loadedAt == 0L) }) return
        if (!mayLoadAutomatically()) return
        val page = createPage(SLOT_HOME)
        page.dest = Dest("home", URL_HOME)
        loadRoot(page)
    }

    /**
     * Shows or hides the app's own "could not be loaded" message, which lies over the
     * WebView's plain error screen so that it follows the theme. Purely for show: it
     * changes nothing about what is loaded or when.
     */
    private fun showUnreachable() {
        if (current != null) lostDest = null
        netError.isVisible = current?.unreachable == true || lostDest != null
        findViewById<TextView>(R.id.net_error_title).setText(if (lostDest != null) R.string.page_gone_title else R.string.net_error_title)
        findViewById<TextView>(R.id.net_error_text).setText(if (lostDest != null) R.string.page_gone_text else R.string.net_error_text)
    }

    /**
     * The phone stopped the process that web pages run in (to save memory, or because it
     * crashed), and a page that was in it cannot be used any more. Its view is thrown away.
     * Nothing is loaded again by itself: a page that keeps failing must not become a
     * string of requests. If it was the page you were looking at, the app says so, with
     * "Try again"; the others are simply made anew when you next go to them.
     *
     * (Until 1.29 nothing here answered when this happened, and then Android closes the
     * whole app.)
     */
    private fun pageGone(page: Page, crashed: Boolean) {
        if (!alive(page) || isFinishing || isDestroyed) return
        note(if (crashed) "the web view crashed; page \"${page.slot}\" was closed" else "the phone stopped the web view to save memory; page \"${page.slot}\" was closed", null)
        if (page === backSwipePage || page === current) {
            if (backSwipe.busy) backSwipe.reset()
            backSwipePage = null
        }
        if (page === viewerPage) viewerPage = null
        pages.remove(page.slot)
        // Anything still waiting on this page sees that it has moved on.
        page.loadCount++
        page.shots.clear()
        runCatching {
            container.removeView(page.swipe)
            page.swipe.removeView(page.web)
            page.web.destroy()
        }
        if (page !== current) return
        fileCallback?.onReceiveValue(null)
        fileCallback = null
        current = null
        lostDest = page.dest ?: destAll()
        progress.isVisible = false
        showUnreachable()
        updateEdges()
    }

    // ------------------------------------------------------- choosing a file

    /**
     * A page asked for a file (the picture or video for a new post). The phone's own
     * chooser is opened, limited to the kinds of file the page accepts. The page is
     * always given an answer, also when you back out or no chooser can be opened,
     * because otherwise it could never ask again.
     */
    private fun chooseFile(callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams) {
        // Only one chooser can be open. Should an earlier request still be waiting, it is answered "nothing".
        fileCallback?.onReceiveValue(null)
        fileCallback = callback

        val kinds = LinkedHashSet<String>()
        for (entry in params.acceptTypes.orEmpty()) {
            for (raw in entry.split(',')) {
                val kind = raw.trim().lowercase(Locale.ROOT)
                when {
                    kind.isEmpty() -> Unit
                    // ".png" and the like: turned into the kind of file it means.
                    kind.startsWith(".") ->
                        MimeTypeMap.getSingleton().getMimeTypeFromExtension(kind.substring(1))?.let { kinds += it }
                    kind.contains('/') -> kinds += kind
                }
            }
        }
        val intent = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
        if (kinds.size == 1) {
            intent.type = kinds.first()
        } else {
            intent.type = "*/*"
            if (kinds.isNotEmpty()) intent.putExtra(Intent.EXTRA_MIME_TYPES, kinds.toTypedArray())
        }
        if (params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        try {
            pickFile.launch(intent)
        } catch (e: ActivityNotFoundException) {
            fileCallback = null
            callback.onReceiveValue(null)
            Toast.makeText(this, "No app on this phone can choose a file.", Toast.LENGTH_LONG).show()
        } catch (e: IllegalStateException) {
            fileCallback = null
            callback.onReceiveValue(null)
        }
    }

    /** The files you picked, from the chooser's answer. Null when there are none. */
    private fun chosenFiles(data: Intent?): Array<Uri>? {
        if (data == null) return null
        val files = ArrayList<Uri>()
        val several = data.clipData
        if (several != null) {
            for (i in 0 until several.itemCount) several.getItemAt(i).uri?.let { files += it }
        }
        if (files.isEmpty()) data.data?.let { files += it }
        return if (files.isEmpty()) null else files.toTypedArray()
    }

    // ---------------------------------------------------- title and highlight

    /** Works out, from the address on screen, what to call it and which menu row it is. */
    private fun refreshTitle() {
        val page = current ?: return
        val uri = parse(page.web.url) ?: parse(page.dest?.url)
        val host = uri?.host?.lowercase(Locale.ROOT)
        val segments = uri?.pathSegments.orEmpty()
        val first = segments.getOrNull(0)?.lowercase(Locale.ROOT)
        val second = segments.getOrNull(1)
        val onSubmitPage = host == OLD_HOST && first == "r" && segments.getOrNull(2) == "submit"
        var key: String? = null
        val title: String = when {
            host != OLD_HOST -> if (uri?.path?.startsWith("/login") == true) "Log in" else "Reddit"
            first == null -> { key = "home"; "Home" }
            first == "r" && second != null -> when (second.lowercase(Locale.ROOT)) {
                "all" -> { key = "all"; "All" }
                "popular" -> { key = "popular"; "Popular" }
                else -> {
                    key = "r/" + second.lowercase(Locale.ROOT)
                    // Writing a new post: the page itself says which subreddit it is for.
                    if (onSubmitPage) "New post" else "r/$second"
                }
            }
            (first == "user" || first == "u") && second != null -> {
                val multi = segments.getOrNull(3)?.takeIf { segments.getOrNull(2) == "m" }
                val list = segments.getOrNull(2)?.lowercase(Locale.ROOT)
                val mine = second.equals(username, ignoreCase = true)
                when {
                    multi != null -> {
                        key = "m/" + second.lowercase(Locale.ROOT) + "/" + multi.lowercase(Locale.ROOT)
                        "m/$multi"
                    }
                    list == "saved" -> "Saved"
                    // The other lists of your own that only you can open are called by what they hold.
                    mine && list == "upvoted" -> "Upvoted"
                    mine && list == "downvoted" -> "Downvoted"
                    mine && list == "hidden" -> "Hidden"
                    // A profile and its posts and comments, yours or anyone's.
                    else -> "u/$second"
                }
            }
            first == "message" -> "Inbox"
            first == "search" -> "Search"
            first == "submit" -> "Submit"
            first == "prefs" -> "Reddit preferences"
            first == "login" -> "Log in"
            first == "subreddits" -> "Subreddits"
            // Home sorted another way: /new, /top and so on.
            first in HOME_SORTS -> { key = "home"; "Home" }
            else -> "Reddit"
        }
        titleView.text = title
        menu.setCurrent(key)
        // Submit posts to the subreddit on screen, so it only shows inside one, and not
        // while you are already writing a post.
        submitButton.isVisible = currentSubreddit() != null && !onSubmitPage
        // The eye only where it does something: on a feed, not in a post, a search or a profile.
        // (A page that cannot ask the app what you have read has nothing to leave out.)
        eyeButton.isVisible = host == OLD_HOST && pagesCanTalk && HideRead.worksAt(uri?.path.orEmpty())
        showEye()
    }

    /**
     * In the theme with neon the title is a sign: the letters keep their colour and the light round
     * them is the accent's. The title gets room for the light on every side (taken back by the
     * margins, so the words stay where they are), or it would end in straight edges.
     */
    private fun showTitleGlow(theme: Theme) {
        val neon = theme.touches?.own == "neon"
        val density = resources.displayMetrics.density
        val room = if (neon) (16 * density).toInt() else 0
        titleView.setPadding(room, room, room, room)
        (titleView.layoutParams as ViewGroup.MarginLayoutParams).let {
            it.setMargins(-room, -room, -room, -room)
            titleView.layoutParams = it
        }
        val holder = titleView.parent as ViewGroup
        holder.clipChildren = !neon
        holder.clipToPadding = !neon
        (holder.parent as ViewGroup).clipChildren = !neon
        if (neon) titleView.setShadowLayer(9 * density, 0f, 0f, theme.accent) else titleView.setShadowLayer(0f, 0f, 0f, 0)
    }

    /** The eye as the switch stands, and the line under the feed's name that says read posts are hidden. */
    private fun showEye() {
        val own = palette.touches?.eye
        if (own != null) eyeButton.setImageDrawable(MarkDrawable(if (hideRead) own.on else own.off, resources.displayMetrics.density))
        else eyeButton.setImageResource(if (hideRead) R.drawable.ic_eye_off else R.drawable.ic_eye)
        eyeButton.imageTintList = ColorStateList.valueOf(if (hideRead) palette.accent else palette.text)
        eyeButton.contentDescription = HideRead.tapDoes(hideRead)
        val note = hideRead && eyeButton.isVisible
        titleNote.isVisible = note
        // The bar has room for two lines up to a point: with the phone's letters set very
        // large, the two together grow no further than that.
        val metrics = resources.displayMetrics
        fun size(view: TextView, sp: Float) {
            val wanted = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, metrics)
            val most = if (note) sp * TWO_LINES_MOST * metrics.density else Float.MAX_VALUE
            view.setTextSize(TypedValue.COMPLEX_UNIT_PX, minOf(wanted, most))
        }
        size(titleView, 18f)
        size(titleNote, 11.5f)
    }

    // ------------------------------------------------------------ navigation

    private inner class PageClient(private val page: Page) : WebViewClient() {

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (!request.isForMainFrame) return false
            val handled = handleNavigation(page, request.url, request.isRedirect)
            // A link you tapped is about to replace this page with another of Reddit's.
            if (!handled && !request.isRedirect && request.url.host?.lowercase(Locale.ROOT) == OLD_HOST) {
                shootBeforeLeaving(page)
            }
            note(
                (if (request.isRedirect) "redirect" else "link") + (if (handled) " (taken over)" else ""),
                request.url
            )
            return handled
        }

        // Runs off the main thread for every image, script and frame a page asks for.
        // Ad and tracker requests get an instant empty answer so pages finish sooner,
        // and so do subreddit themes, which must never show.
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            if (request.isForMainFrame) return shellFor(page, request)
            val host = request.url.host?.lowercase(Locale.ROOT) ?: return null
            if (host.endsWith(".thumbs.redditmedia.com") && request.url.path?.endsWith(".css") == true) {
                return WebResourceResponse("text/css", "utf-8", ByteArrayInputStream(ByteArray(0)))
            }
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
            // The WebView now shows its own plain "not available" screen; the app's
            // message in the theme's colours is laid over it. Nothing else changes.
            page.unreachable = true
            if (page === current) showUnreachable()
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) {
            note("start", parse(url))
            page.showingError = false
            page.unreachable = false
            page.noPull = false
            if (page === current) showUnreachable()
            page.loadCount++
            page.busySince = SystemClock.elapsedRealtime()
            page.loadStartedAt = SystemClock.elapsedRealtime()
            page.firstDrawnAt = 0L
            page.timingOpen = true
            // What the last page said about itself no longer holds.
            page.side = null
            page.sideAsked = null
            page.user = null
            page.userAsked = null
            page.postOpen = false
            page.postAtTop = true
            if (page === current) updateEdges()
            if (page === current) {
                progress.progress = 0
                progress.isVisible = true
            }
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
            // The new first page has arrived: this is the moment to forget the old trail.
            // (onPageFinished is too early; it also fires for a load that was replaced.)
            // (The page being left can still note something about itself in the
            // meantime, such as how far down you were; that is not the arrival. Nor is a
            // post's address while nothing new has begun to load: that is a post you
            // opened over the page being left, in its last moment.)
            val stillLeaving = page.leavingUrl != null && (
                url?.substringBefore('#') == page.leavingUrl ||
                    (page.loadCount == page.leavingLoads && FAST_POST.matches(parse(url)?.path.orEmpty()))
                )
            if (page.clearHistoryWhenLoaded && !stillLeaving) {
                page.clearHistoryWhenLoaded = false
                page.leavingUrl = null
                view.clearHistory()
                page.shots.clear()
            }
            tellCanGoBack(page)
            // After a swipe back the page has now changed its address. If it has
            // nothing more to say (a step back within one page), the picture over it
            // goes after a moment all the same.
            // (Only for the swipe that has really gone back, and not once a new page
            // has started loading after it: that one speaks for itself.)
            if (page === backSwipePage && backSwipe.covering && backSwipeWent == backSwipe.runId &&
                page.loadCount == backSwipeCount
            ) {
                val swipe = backSwipe.runId
                container.postDelayed({
                    if (swipe == backSwipe.runId && page.loadCount == backSwipeCount) uncoverAfterSwipe(page, sameDocument = true)
                }, 400)
            }
            // The page being left may have sent a last note after the new one started.
            // Whatever it said is cleared again now that the new page is really here.
            // (This also runs when a post opens or closes inside a page.)
            val side = page.side
            if (side != null && !side.subreddit.equals(subredditOf(page), ignoreCase = true)) {
                page.side = null
                page.sideAsked = null
            }
            // What is known about a person is kept while the address is somewhere else
            // (a post open over their profile), so the panel is theirs again when the
            // address returns. It only goes when the address is another person's profile.
            val person = page.user
            val profile = userOf(page)
            if (person != null && profile != null && !person.name.equals(profile, ignoreCase = true)) {
                page.user = null
                page.userAsked = null
            }
            // The address decides whose panel it is (a person's or a subreddit's), so
            // the panel is filled in again for where the page is now.
            if (page === current) fillPanel(page)
            if (page === current) updateEdges()
            if (page === current) refreshTitle()
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            val crashed = detail.didCrash()
            container.post { pageGone(page, crashed) }
            return true
        }

        override fun onPageCommitVisible(view: WebView, url: String?) {
            injectFallback(page)
            if (page.firstDrawnAt == 0L) page.firstDrawnAt = SystemClock.elapsedRealtime()
        }

        override fun onPageFinished(view: WebView, url: String?) {
            val finished = parse(url)
            val handed = parse(page.shellUrl)
            // (A profile's fast page writes its address the one way, /user/Name/, as it
            // starts, so the address that finished can differ from the one handed out.)
            val fast = handed != null && (handed.path == finished?.path ||
                (FAST_USER.matches(handed.path.orEmpty()) && FAST_USER.matches(finished?.path.orEmpty())))
            note(if (fast) "done (fast page)" else "done", finished)
            injectFallback(page)
            tellCanGoBack(page)
            // After a swipe back: one of Reddit's own pages, or another site's, is in.
            // (A fast page says for itself when it has drawn something: the note "shown".)
            if (!fast && page === backSwipePage) container.postDelayed({ uncoverAfterSwipe(page) }, 150)
            if (page === current) {
                progress.isVisible = false
                refreshTitle()
            }
            CookieManager.getInstance().flush()
            if (fast) {
                page.timingOpen = false
                // The bare page is in; ember.js is now asking Reddit for what goes on it
                // and says when that has arrived (the note "fed"). Should it never say,
                // the page is counted as loaded after a while all the same.
                val count = page.loadCount
                container.postDelayed({
                    if (page.loadCount == count && page.loadedAt == 0L) pageSettled(page)
                }, FAST_PAGE_TIMEOUT_MS)
                // Safety net: if ember.js is not running on the fast page at all (a broken
                // look update, say), the page would stay blank. Reddit's own page is
                // loaded there instead.
                val path = finished?.path
                container.postDelayed({
                    if (page.loadCount != count || isFinishing || isDestroyed || path == null) return@postDelayed
                    view.evaluateJavascript("(function () { return window.__ember ? 'ok' : 'no'; })();") { raw ->
                        if (raw == "\"no\"" && page.loadCount == count && parse(view.url)?.path == path &&
                            noFastPage.add(path)
                        ) {
                            note("fast page did not start; loading Reddit's own page", finished)
                            view.reload()
                        }
                    }
                }, FAST_PAGE_WATCHDOG_MS)
                return
            }
            // Timed once for each load that really started. (A "finished" with no
            // "started" before it is a page changing its own address, not a load.)
            if (finished?.host == OLD_HOST && page.timingOpen && page.loadStartedAt != 0L) {
                val now = SystemClock.elapsedRealtime()
                val drawn = if (page.firstDrawnAt in page.loadStartedAt..now) {
                    "first drawn ${page.firstDrawnAt - page.loadStartedAt} ms, "
                } else {
                    ""
                }
                addTiming("Reddit's own page ${finished.path}: ${drawn}finished ${now - page.loadStartedAt} ms")
            }
            page.timingOpen = false
            // One of Reddit's own pages where a screen of Ember's would normally be
            // (the safety net, or "Open Reddit's page"): a small note says so.
            val ownPath = finished?.path
            if (fastPages && injectsAtDocumentStart && pagesCanTalk && finished?.host == OLD_HOST &&
                ownPath != null && !page.showingError && kindOfPath(ownPath) != null
            ) {
                view.evaluateJavascript(
                    "(function () { if (window.__ember && window.__ember.fellBack) return window.__ember.fellBack(); return 'no'; })();",
                    null
                )
            }
            pageSettled(page)
        }
    }

    /** A page has what it was loading (or has given up). */
    private fun pageSettled(page: Page) {
        if (isFinishing || isDestroyed) return
        page.loadedAt = SystemClock.elapsedRealtime()
        page.busySince = 0L
        page.swipe.isRefreshing = false
        // A fast page's request to Reddit is answered after the page itself "finished".
        CookieManager.getInstance().flush()
        readUsername(page)
        // A quiet moment as a logged-in user: the subreddit list starts if it is due.
        subs.kick()
        container.postDelayed({ preloadHome() }, PRELOAD_DELAY_MS)
    }

    /**
     * The fast page. For feeds, posts, profiles, search results and the new post form
     * on old Reddit, the WebView is handed a bare
     * page straight away, with no request to Reddit. ember.js then draws on it: first
     * the copy saved on the phone from last time, then what Reddit answers to the one
     * request it makes itself. That request replaces the page load, so Reddit is asked
     * exactly as often as before. Where a fast page turns out not to work (a private
     * subreddit, an "are you over 18" page) ember.js says so and Reddit's own page is
     * loaded there from then on.
     *
     * Runs on the WebView's own thread.
     */
    private fun shellFor(page: Page, request: WebResourceRequest): WebResourceResponse? {
        if (!fastPages || !injectsAtDocumentStart || !pagesCanTalk) return null
        // From here on this is the page's newest main-frame request. Unless it is
        // handed the fast page below, the page is one of Reddit's own.
        page.shellUrl = null
        if (!request.method.equals("GET", ignoreCase = true)) return null
        val uri = request.url
        if (uri.scheme != "https" || uri.host?.lowercase(Locale.ROOT) != OLD_HOST) return null
        val path = uri.path ?: return null
        val kind = kindOfPath(path) ?: return null
        if (path in noFastPage) return null
        // This kind of screen failed several times a short while ago: Reddit's own pages for now.
        if (kindIsOff(kind)) return null
        page.shellUrl = uri.toString()
        return WebResourceResponse(
            "text/html", "utf-8", 200, "OK",
            mapOf("Cache-Control" to "no-store"),
            ByteArrayInputStream(FAST_PAGE_HTML.toByteArray(Charsets.UTF_8))
        )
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
        // One of Reddit's share links (reddit.com/r/name/s/AbCdEf): only new Reddit knows
        // which post it stands for, and answers by sending the page on to that post
        // (which then comes back here and is shown the usual way). Old Reddit would read
        // "/s/…" as its old "submit this link" shortcut and open a New post form.
        if (isShareLink(uri.path)) {
            if (host == OLD_HOST) {
                if (isRedirect) return false                  // never round in a circle
                page.web.loadUrl(uri.buildUpon().scheme("https").encodedAuthority(SHARE_HOST).build().toString())
                return true
            }
            if (host in NEW_REDDIT_HOSTS) {
                note("share link left to new Reddit", uri)
                return false
            }
        }
        if (host == OLD_HOST) return false

        // A link straight to a picture opens in the viewer, not as a page of its own.
        if (scheme == "https" && isPictureAddress(host, uri.path.orEmpty())) {
            showPicture(page, uri)
            return true
        }
        // So does a picture, album, GIF or video on one of the sites the viewer can
        // show (see the "hosts" folder), and a link straight to a video file.
        if (scheme == "https" && page === current && showHosted(page, 0, null, uri.toString())) return true

        if (host in NEW_REDDIT_HOSTS) {
            val path = uri.path ?: "/"
            // Login and a few new-Reddit-only pages have to stay where they are.
            if (KEEP_ON_NEW_REDDIT.any { path.startsWith(it) }) {
                // Reddit sending a page to its login is what happens when the login has
                // ended. Reddit is asked; if so, the login screen takes over.
                if (isRedirect && path.startsWith("/login")) suspectLoggedOut("Reddit sent a page to its login page", sure = false)
                return false
            }
            val now = SystemClock.elapsedRealtime()
            if (isRedirect && path == page.lastRewrittenPath && now - page.lastRewriteAt < 8_000) return false
            page.lastRewrittenPath = path
            page.lastRewriteAt = now
            page.web.loadUrl(uri.buildUpon().scheme("https").encodedAuthority(OLD_HOST).build().toString())
            return true
        }

        if (isRedditHost(host)) return false

        // (Nothing plays over the screen you are on for the sake of a page behind it.)
        openExternally(uri, outside = page !== current)
        return true
    }

    private fun isRedditHost(host: String): Boolean =
        host == "redd.it" || host.endsWith(".redd.it") ||
            host.endsWith(".reddit.com") || host.endsWith(".redditmedia.com")

    private fun isPictureAddress(host: String, path: String): Boolean =
        host in PICTURE_HOSTS && PICTURE_PATH.containsMatchIn(path)

    /** Opens one picture, given only its address, in the full-screen viewer. */
    private fun showPicture(page: Page, uri: Uri) {
        if (page !== current) return
        val shown = uri.toString()
        // Reddit's lighter copies live on preview.redd.it; the original has the same name on i.redd.it.
        val name = uri.lastPathSegment.orEmpty()
        val original = if (uri.host == "preview.redd.it" && PLAIN_FILE_NAME.matches(name)) {
            "https://i.redd.it/$name"
        } else {
            shown
        }
        val token = --ownViewerToken
        viewerPage = null
        viewer.openLoading(token, null, shown)
        updateGestureStrips()
        viewer.showPictures(token, listOf(MediaViewer.Picture(shown, original, 0, 0)), 0)
    }

    /**
     * Opens the viewer on a link to another site, if one of the pieces in the
     * "hosts" folder takes that address. The viewer shows itself at once and asks
     * the site where the file is (one request). False when no piece takes it:
     * nothing has happened then, and the link belongs in another app or the browser.
     *
     * `pageToken` is the number ember.js gave the request, or 0 for a link the app
     * caught by itself.
     */
    private fun showHosted(page: Page, pageToken: Int, thumb: String?, address: String): Boolean {
        if (page !== current) return false
        val host = parse(address)?.host?.lowercase(Locale.ROOT) ?: return false
        // YouTube has a way of its own (see playYouTube), whatever its address ends in.
        if (TubeLink.isYouTube(host) || MediaHosts.forAddress(address) == null) return false
        val token = if (pageToken > 0) pageToken else --ownViewerToken
        viewerPage = if (pageToken > 0) page else null
        if (drawer.isDrawerVisible(GravityCompat.END)) drawer.closeDrawer(GravityCompat.END)
        viewer.openLoading(token, thumb, address)
        updateGestureStrips()
        if (!viewer.showHosted(token, address)) {
            viewer.close()
            return false
        }
        return true
    }

    /**
     * Plays a YouTube link in the viewer, in YouTube's own small player, when Settings
     * says "Inside Ember". This is the one place that looks at that choice. False when
     * the link belongs in the YouTube app: because you chose so, because it is not one
     * video (a playlist, a channel, a clip), or because the player cannot be shown here.
     *
     * `pageToken` is the number ember.js gave the request, or 0 for a link the app
     * caught by itself.
     */
    private fun playYouTube(uri: Uri, page: Page?, pageToken: Int = 0, thumb: String? = null): Boolean {
        if (youTube != YouTubeChoice.EMBER || page !== current) return false
        if (viewer.isOpen || login.isOpen) return false
        val link = TubeLink.of(uri.toString()) ?: return false
        if (!TubePlayer.isSupported || !viewer.hasRoomFor(link)) {
            note(if (TubePlayer.isSupported) "YouTube: no room for its player in this window" else "YouTube: this web view is too old for its player", null)
            return false
        }
        val token = if (pageToken > 0) pageToken else --ownViewerToken
        viewerPage = if (pageToken > 0) page else null
        if (drawer.isDrawerVisible(GravityCompat.END)) drawer.closeDrawer(GravityCompat.END)
        viewer.openLoading(token, thumb, uri.toString())
        updateGestureStrips()
        if (!viewer.showTube(token, link)) {
            viewer.close()
            return false
        }
        note("YouTube: opened inside Ember", null)
        return true
    }

    /**
     * Hands a link to another app. YouTube links go straight to the YouTube app when
     * it is installed, unless Settings says they are to be played inside Ember (see
     * [playYouTube]; `outside` is for when it must be the app all the same: you asked
     * for it, or it would not play here). Anything else goes to whichever app on the
     * phone has claimed that site (Twitch, Streamable and so on), and to the browser
     * when none has.
     */
    private fun openExternally(uri: Uri, outside: Boolean = false) {
        if (!outside && playYouTube(uri, current)) return
        val host = uri.host?.lowercase(Locale.ROOT).orEmpty()
        // (The address of the small player's own site is not one to open by itself.)
        val known = if (host.endsWith("youtube-nocookie.com")) parse(TubeLink.of(uri.toString())?.address()) ?: uri else uri
        if (TubeLink.isYouTube(host)) {
            try {
                startActivity(
                    Intent(Intent.ACTION_VIEW, known)
                        .setPackage(YOUTUBE_APP)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                )
                return
            } catch (e: ActivityNotFoundException) {
                // No YouTube app: fall through to the browser.
            } catch (e: SecurityException) {
                // Same.
            }
        }
        try {
            startActivity(Intent(Intent.ACTION_VIEW, known).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show()
        } catch (e: SecurityException) {
            Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_SHORT).show()
        }
    }

    private fun parse(url: String?): Uri? = url?.let { runCatching { Uri.parse(it) }.getOrNull() }

    // ------------------------------------------------- notes from the pages

    /** A note sent by ember.js from a page on old.reddit.com. */
    private fun onPageMessage(page: Page, text: String) {
        if (isFinishing || isDestroyed) return
        // A page that has been put away (the account it was loaded for is gone) has nothing more to say.
        if (!alive(page)) return
        val message = runCatching { JSONObject(text) }.getOrNull() ?: return
        when (message.optString("t")) {
            // The page met Reddit's "log in to use old Reddit" (or was told by Reddit that nobody is logged in).
            "who" -> if (message.optString("state") == "out" && !page.stale) {
                val why = message.optString("why").replace('\n', ' ').take(80).ifEmpty { "a page says so" }
                suspectLoggedOut(why, sure = true)
            }
            "mail" -> {
                // The envelope in Reddit's header is lit: show the orange dots.
                val unread = message.optBoolean("unread")
                menuDot.isVisible = unread
                menu.setUnread(unread)
                settings.setUnread(unread)
            }
            "share" -> {
                val url = message.optString("url")
                if (!url.startsWith("https://")) return
                val send = Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, message.optString("title"))
                    .putExtra(Intent.EXTRA_TEXT, url)
                runCatching { startActivity(Intent.createChooser(send, null)) }
            }
            "slow" -> {
                // Reddit answered "too many requests" to something the page asked for.
                note("page was told to slow down", null)
                slowDownAt = SystemClock.elapsedRealtime()
            }
            // A swipe to the right began on the left half of the page.
            "menu" -> if (page === current && !viewer.isOpen && !drawer.isDrawerVisible(GravityCompat.END)) openMenu()
            // A swipe to the left began at the right edge of the page.
            "panel" -> if (page === current && !viewer.isOpen) openPanel()
            // A swipe to the right, away from the menu's part of the screen, on a page with one behind it.
            "back" -> startBackSwipe(page)
            // The page has drawn something: a picture left over it by a swipe back can go.
            "shown" -> uncoverAfterSwipe(page)
            "side" -> onSideInfo(page, message)
            "subscribed" -> onSubscribeAnswer(message)
            "user" -> onUserInfo(page, message)
            "useracted" -> onUserActAnswer(message)
            "view" -> onViewerAsked(page, message)
            "inline" -> onInlineAsked(page, message)
            "fed" -> onFed(page, message)
            "noshell" -> if (message.optBoolean("auto")) onCannotShow(page, message) else {
                // A fast page cannot show this address. Load Reddit's own page there,
                // now and for the rest of this session. (Asked once per address, so a
                // confused page can never set off a chain of reloads.)
                // The page names the address it means: by the time this note arrives the
                // WebView may already be showing another one (a post opened over a feed).
                val shown = parse(page.web.url)?.path ?: return
                val path = message.optString("path").takeIf { it.startsWith("/") && it.length < 400 } ?: shown
                if (noFastPage.size > 300) noFastPage.clear()
                val first = noFastPage.add(path)
                if (path != shown) return
                // The same address may ask again later (another tab had already marked
                // it): the reload is then served by Reddit itself, so it cannot loop.
                val now = SystemClock.elapsedRealtime()
                if (!first && page.noShellPath == path && now - page.noShellAt < 10_000L) return
                page.noShellPath = path
                page.noShellAt = now
                note("fast page not usable here; loading Reddit's own page", parse(page.web.url))
                page.web.reload()
            }
            "useshell" -> {
                // "Use Ember's form": you tapped to have a fast page at an address that
                // had been handed back to Reddit's own page. Asked for by a tap only, and
                // never twice in quick succession, so it cannot set off a chain of reloads.
                val shown = parse(page.web.url)?.path ?: return
                val path = message.optString("path").takeIf { it.startsWith("/") && it.length < 400 } ?: shown
                // Only for the page that is showing, and only where Reddit's own page is
                // what is showing (the list of such addresses may have been emptied since).
                if (path != shown) return
                val wasListed = noFastPage.remove(path)
                if (!wasListed && page.shellUrl != null) return
                val now = SystemClock.elapsedRealtime()
                if (page.useShellPath == path && now - page.useShellAt < 10_000L) return
                page.useShellPath = path
                page.useShellAt = now
                note("fast page asked for again", parse(page.web.url))
                page.web.reload()
            }
            // A post is being written on this page: a pull must not reload it and wipe the words.
            "nopull" -> {
                page.noPull = message.optBoolean("on")
                if (page.noPull) page.swipe.isRefreshing = false
            }
            // A post was pressed and held: the small buzz every long press on the phone gives.
            // (Android leaves it out where touch feedback is switched off.)
            "held" -> if (page === current) page.web.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
            "opened" -> onOpened(message)
            // The tab that switches the thumbnails' side was held. (The page has already changed over.)
            "thumbs" -> setThumbSide(if (message.optBoolean("left")) ThumbSide.LEFT else ThumbSide.RIGHT)
            // "Show read posts" was tapped at the end of a feed.
            "hideread" -> setHideRead(message.optBoolean("on"))
            // "See every version" was tapped in the note after an update.
            "news" -> if (page === current && !viewer.isOpen && !login.isOpen && !drawer.isDrawerVisible(GravityCompat.START) &&
                !drawer.isDrawerVisible(GravityCompat.END)) settings.openChanges()
            // "Hide r/name from All", or Undo, was tapped in a feed.
            "hidesub" -> onHideFromPage(message.optString("sub"), message.optBoolean("on"))
            "timing" -> addTiming(message.optString("text"))
            "post" -> {
                val wasOpen = page.postOpen
                page.postOpen = message.optBoolean("open")
                page.postAtTop = message.optBoolean("top", true)
                // A post opening or closing decides whether the left edge pulls the menu
                // (see backOwnsLeftEdge). Only then: this note also comes while you scroll.
                if (page === current && page.postOpen != wasOpen) updateEdges()
            }
            "refreshed" -> page.swipe.isRefreshing = false
            "cache" -> cachePart?.let { done ->
                if (message.optInt("run") == cacheRun) done(message.optLong("freed").coerceIn(0L, 1L shl 40))
            }
        }
    }

    /** A fast page says Reddit has answered (or refused) the one request it made. */
    private fun onFed(page: Page, message: JSONObject) {
        if (!message.optBoolean("ok")) {
            val status = message.optInt("status")
            note("fast page could not load (code $status)", parse(page.web.url))
            page.showingError = true
            if (status == 429) {
                slowDownAt = SystemClock.elapsedRealtime()
                Toast.makeText(
                    this, "Reddit asked us to slow down. Wait a few minutes, then pull down to refresh.",
                    Toast.LENGTH_LONG
                ).show()
            }
        } else {
            // This kind of screen works (again): earlier failures of it are forgotten.
            parse(page.web.url)?.path?.let { kindOfPath(it) }?.let { kindScore.remove(it) }
        }
        pageSettled(page)
    }

    // ------------------------------------------------------- the safety net

    /** Which of Ember's own screens an address on old Reddit opens as, or null where Reddit's own page is shown. */
    private fun kindOfPath(path: String): String? = when {
        FAST_POST.matches(path) -> "post"
        FAST_SUBMIT.matches(path) -> "submit"
        FAST_COMPOSE.matches(path) -> "compose"
        FAST_USER.matches(path) -> "profile"
        FAST_SEARCH.matches(path) -> "search"
        FAST_INBOX.matches(path) -> "inbox"
        FAST_FEED.matches(path) -> "feed"
        else -> null
    }

    /** Is this kind of screen being shown as Reddit's own pages for now? Asked from the WebView's own thread too. */
    private fun kindIsOff(kind: String): Boolean {
        val until = kindOff[kind] ?: return false
        if (until > System.currentTimeMillis()) return true
        kindOff.remove(kind)
        return false
    }

    private fun readKindsOff() {
        val saved = runCatching { JSONObject(prefs.getString(PREF_KINDS_OFF, null) ?: "{}") }.getOrNull() ?: return
        val now = System.currentTimeMillis()
        for (kind in saved.keys()) {
            val until = saved.optLong(kind)
            // (A time further off than this code ever sets means the clock was changed: ignored.)
            if (kind in KIND_WORDS && until > now && until - now <= KIND_OFF_MS) kindOff[kind] = until
        }
    }

    private fun saveKindsOff() {
        val json = JSONObject()
        for ((kind, until) in kindOff) json.put(kind, until)
        prefs.edit().putString(PREF_KINDS_OFF, json.toString()).apply()
    }

    /** Every screen is Ember's own again: after a look update, "Clear cache", or a change of Fast loading. */
    private fun forgetFailures() {
        noFastPage.clear()
        kindScore.clear()
        kindLastPath.clear()
        if (kindOff.isNotEmpty()) {
            kindOff.clear()
            saveKindsOff()
        }
    }

    /**
     * ember.js could not draw one of Ember's own screens from what Reddit sent: the
     * answer made no sense to it, or Reddit refused that kind of question. Reddit's
     * own page for the address is loaded in its place (restyled as always), and
     * Diagnostics says what happened. Only that one address changes over.
     *
     * Should the same kind of screen keep failing, that kind is shown as Reddit's
     * pages for a few hours without trying first; the other kinds carry on. A look
     * update, "Clear cache" and switching Fast loading off and on all end that at once.
     *
     * The one load this causes is the app's own, so it comes under the same ceiling
     * as every other automatic load. Where that says no, the page keeps its own
     * message with "Open Reddit's page" on it, and nothing is loaded.
     */
    private fun onCannotShow(page: Page, message: JSONObject) {
        val shown = parse(page.web.url)?.path ?: return
        val path = message.optString("path").takeIf { it.startsWith("/") && it.length < 400 } ?: shown
        val kind = message.optString("kind").takeIf { it in KIND_WORDS } ?: kindOfPath(path) ?: return
        val words = KIND_WORDS[kind] ?: kind
        val code = message.optInt("code")
        val why = message.optString("why").replace('\n', ' ').trim().take(120).ifEmpty { "Reddit sent something Ember could not read" }
        val stay = message.optBoolean("stay")
        note("safety net: Ember could not draw this $words (${if (code != 0) "code $code, " else ""}$why)", parse(page.web.url))

        val now = SystemClock.elapsedRealtime()
        val before = kindScore[kind]
        // The same address failing again says nothing new about the kind as a whole.
        val again = kindLastPath[kind] == path
        kindLastPath[kind] = path
        val score = (if (before != null && now - before.second < KIND_SCORE_AGE_MS) before.first else 0) +
            when {
                again -> 0
                code == 0 -> 3              // an answer that made no sense: the likeliest sign that Reddit has changed
                // Reddit refusing this one address, or putting a page of its own in the way
                // (a private subreddit, an "are you over 18" page), says nothing about the rest.
                code in 300..399 || code == 403 || code == 404 || code == 451 -> 0
                else -> 2
            }
        kindScore[kind] = score to now
        if (score >= KIND_OFF_AT && !kindIsOff(kind)) {
            kindOff[kind] = System.currentTimeMillis() + KIND_OFF_MS
            saveKindsOff()
            pushOptions()
            note("safety net: this keeps happening, so every $words is shown as Reddit's own page for the next ${KIND_OFF_MS / 3_600_000L} hours", null)
        }

        if (noFastPage.size > 300) noFastPage.clear()
        val first = noFastPage.add(path)
        // A saved copy is on screen: it stays. The address opens as Reddit's page from the next time on.
        if (stay) {
            note("safety net: the saved copy stays on screen", null)
            return
        }
        if (path != shown || page.noPull) return
        // Never behind your back: a page you are not looking at (the inbox above all,
        // which opening marks as read) changes over the next time you open it.
        if (page !== current) {
            page.stale = true
            return
        }
        if (!first && page.noShellPath == path && now - page.noShellAt < 10_000L) return
        if (!mayLoadAutomatically()) {
            note("safety net: Reddit's own page not loaded by itself (the app's own loads are being held back)", null)
            return
        }
        page.noShellPath = path
        page.noShellAt = now
        note("safety net: loading Reddit's own page in its place", parse(page.web.url))
        page.web.reload()
    }

    private fun addTiming(text: String) {
        val line = text.replace('\n', ' ').trim().take(260)
        if (line.isEmpty()) return
        val seconds = (SystemClock.elapsedRealtime() - startedAt) / 1000.0
        timings.addLast(String.format(Locale.ROOT, "%7.1fs  %s", seconds, line))
        while (timings.size > 24) timings.removeFirst()
    }

    // ------------------------------------------------- the full-screen viewer

    /** ember.js asks for a picture, a gallery or a video to be shown full screen. */
    /**
     * A page is about to show a link as a small picture inside a comment (it has
     * scrolled near it) and the link is to a GIF's page on Giphy, Tenor or Imgur:
     * find the file, the same way the viewer does, and tell the page. Only a picture
     * or a silent GIF is handed back; anything with sound stays a link.
     */
    private fun onInlineAsked(page: Page, message: JSONObject) {
        val id = message.optInt("id")
        val link = message.optString("url").takeIf { it.startsWith("https://") && it.length < 2000 }
        if (id <= 0) return
        fun answer(found: JSONObject) {
            found.put("id", id)
            runCatching {
                page.web.evaluateJavascript(
                    "(function () { if (window.__ember && window.__ember.inlineFound) window.__ember.inlineFound($found); })();",
                    null
                )
            }
        }
        fun no(why: String) = answer(JSONObject().put("ok", false).put("why", why))
        val host = link?.let { parse(it)?.host?.lowercase(Locale.ROOT) }
        if (link == null || host == null || TubeLink.isYouTube(host)) return no("not known")
        val asked = SystemClock.elapsedRealtime()
        val taken = viewer.findHosted(link) { found, problem ->
            val item = found?.items?.firstOrNull()
            fun https(text: String?) = text?.takeIf { it.startsWith("https://") && it.length < 4000 }
            when {
                item is HostedPicture && https(item.src) != null ->
                    answer(JSONObject().put("ok", true).put("kind", "picture").put("src", item.src).put("count", found?.items?.size ?: 1))
                item is HostedClip && item.silent && https(item.mp4) != null ->
                    answer(
                        JSONObject().put("ok", true).put("kind", "clip").put("mp4", item.mp4)
                            .put("other", https(item.other).orEmpty()).put("gif", https(item.gif).orEmpty())
                            .put("count", found?.items?.size ?: 1)
                    )
                item is HostedClip -> no("sound")
                else -> {
                    // Said in the diary once per link, with how long it took; never the link itself.
                    val detail = problem?.detail?.takeIf { it.isNotEmpty() } ?: "nothing found"
                    note("small picture not shown: $detail (${SystemClock.elapsedRealtime() - asked} ms)", null)
                    no("failed")
                }
            }
        }
        if (!taken) no("not known")
    }

    private fun onViewerAsked(page: Page, message: JSONObject) {
        if (page !== current) return
        val token = message.optInt("id")
        if (token <= 0) return
        fun address(from: JSONObject, name: String): String? =
            from.optString(name).takeIf { it.startsWith("https://") && it.length < 4000 }
        when (message.optString("state")) {
            "open" -> {
                viewerPage = page
                if (drawer.isDrawerVisible(GravityCompat.END)) drawer.closeDrawer(GravityCompat.END)
                viewer.openLoading(token, address(message, "thumb"), address(message, "link").orEmpty())
                updateGestureStrips()
            }
            "pictures" -> {
                val pictures = ArrayList<MediaViewer.Picture>()
                val items = message.optJSONArray("items")
                if (items != null) {
                    for (i in 0 until minOf(items.length(), MAX_GALLERY)) {
                        val item = items.optJSONObject(i) ?: continue
                        val shown = address(item, "src") ?: continue
                        pictures += MediaViewer.Picture(
                            shown, address(item, "full") ?: shown, item.optInt("w"), item.optInt("h")
                        )
                    }
                }
                if (pictures.isEmpty()) viewer.fail(token) else viewer.showPictures(token, pictures, message.optInt("at"))
            }
            "video" -> viewer.showVideo(
                token,
                MediaViewer.Video(
                    hls = address(message, "hls"),
                    dash = address(message, "dash"),
                    mp4 = address(message, "mp4"),
                    width = message.optInt("w"),
                    height = message.optInt("h"),
                    loops = message.optBoolean("loops"),
                    guessed = message.optBoolean("guessed"),
                    gif = address(message, "gif")
                )
            )
            // A post kept on another site. The link goes to the browser (or that
            // site's own app) when the viewer has no piece for it.
            "host" -> {
                val link = address(message, "link") ?: return
                val thumb = address(message, "thumb")
                if (showHosted(page, token, thumb, link)) return
                val uri = parse(link) ?: return
                if (!playYouTube(uri, page, token, thumb)) openExternally(uri, outside = true)
            }
            "fail" -> viewer.fail(token)
        }
    }

    override fun onViewerClosed() {
        viewerPage = null
        updateGestureStrips()
    }

    /** A video's guessed address did not play. Ask the page to find out from Reddit where it really is. */
    override fun onViewerNeedsBetterSource(token: Int) {
        val page = viewerPage
        if (page == null || token <= 0) {
            container.post { viewer.fail(token) }
            return
        }
        val script = "(function () { if (window.__ember && window.__ember.viewerAsk) { " +
            "window.__ember.viewerAsk($token); return 'ok'; } return 'no'; })();"
        page.web.evaluateJavascript(script) { raw -> if (raw != "\"ok\"") viewer.fail(token) }
    }

    override fun onViewerOpenLink(url: String) {
        parse(url)?.let { openExternally(it, outside = true) }
    }

    override fun onViewerOpenYouTube(url: String) {
        parse(url)?.let { openExternally(it, outside = true) }
    }

    override fun onViewerNote(text: String) = note(text, null)

    // ------------------------------------------------- the subreddit panel

    /** A subreddit page has passed on what Reddit's side column says about it. */
    private fun onSideInfo(page: Page, message: JSONObject) {
        val sub = message.optString("sub")
        // Only believe a page about the subreddit it is actually showing.
        if (!SideMenu.SUBREDDIT_NAME.matches(sub) || !sub.equals(subredditOf(page), ignoreCase = true)) return
        val key = sub.lowercase(Locale.ROOT)
        val lately = subscribedLately[key]?.takeIf { SystemClock.elapsedRealtime() - it.second < LATELY_MS }
        val subscribed = when {
            // The page may be a copy from before you pressed the button.
            lately != null -> lately.first
            message.isNull("subscribed") -> menu.subscriptionNames().any { it.equals(sub, ignoreCase = true) }
            else -> message.optBoolean("subscribed")
        }
        val partial = message.optBoolean("partial")
        val about = message.optBoolean("about")
        val known = page.side
        // A note with only the name never replaces the full details already here.
        if (partial && known != null && !known.partial && known.subreddit.equals(sub, ignoreCase = true)) return
        page.side = InfoPanel.Info(
            subreddit = sub,
            members = message.optString("members").take(20),
            online = message.optString("online").take(20),
            subscribed = subscribed,
            loggedIn = message.optBoolean("loggedIn"),
            html = message.optString("html").take(MAX_SIDE_HTML),
            partial = partial,
            about = about,
            title = message.optString("title").take(300),
            icon = message.optString("icon").takeIf { it.startsWith("https://") && it.length <= 2000 }.orEmpty(),
            created = message.optString("created").take(40),
            nsfw = message.optBoolean("nsfw"),
            rules = message.optString("rules").takeIf { it in SIDE_RULE_STATES }.orEmpty()
        )
        if (page === current) {
            fillPanel(page)
            updateEdges()
            // (Asked once per page and opening: see askForSideDetails.)
            if ((partial || !about) && drawer.isDrawerVisible(GravityCompat.END)) askForPanelDetails()
        }
    }

    /**
     * The panel is out, or coming out: if only a name is known for what it shows,
     * the rest is asked for. On a person's profile that is the person; anywhere
     * else it is the subreddit.
     */
    private fun askForPanelDetails() {
        if (panelUser(current) != null) askForUserDetails() else askForSideDetails()
    }

    /**
     * The panel is coming out and Reddit's details for the subreddit are not in yet
     * (only its name is known, or only what the page's side column said): ask the
     * page for the rest. One small request, made by ember.js, and only because you
     * opened the panel. Asked once for each opening, until the details are in.
     */
    private fun askForSideDetails() {
        val page = current ?: return
        val side = page.side ?: return
        if ((!side.partial && side.about) || page.sideAsked.equals(side.subreddit, ignoreCase = true)) return
        if (!SideMenu.SUBREDDIT_NAME.matches(side.subreddit)) return
        page.sideAsked = side.subreddit
        page.web.evaluateJavascript(
            "(function () { if (window.__ember && window.__ember.sideAsk) window.__ember.sideAsk('${side.subreddit}'); })();",
            null
        )
    }

    override fun onSubscribeAsked(subreddit: String, subscribe: Boolean) {
        val page = current
        if (page == null || !SideMenu.SUBREDDIT_NAME.matches(subreddit) ||
            !subreddit.equals(page.side?.subreddit, ignoreCase = true)
        ) {
            info.doneWaiting()
            return
        }
        val request = ++subscribeRequest
        note(if (subscribe) "asking to subscribe" else "asking to unsubscribe", null)
        val script = "(function () { if (window.__ember && window.__ember.subscribe) { " +
            "window.__ember.subscribe(${JSONObject.quote(subreddit)}, $subscribe); return 'ok'; } return 'no'; })();"
        page.web.evaluateJavascript(script) { raw ->
            if (raw != "\"ok\"" && request == subscribeRequest && info.waitingFor != null) {
                subscribeFailed("The page was not ready. Nothing was changed.")
            }
        }
        container.postDelayed({
            if (request == subscribeRequest && info.waitingFor != null) {
                subscribeFailed("Reddit did not answer in time. Open this subreddit again to see whether it went through.")
            }
        }, SUBSCRIBE_TIMEOUT_MS)
    }

    private fun subscribeFailed(reason: String) {
        subscribeRequest++
        info.doneWaiting()
        note("subscribe failed: $reason", null)
        Toast.makeText(this, reason, Toast.LENGTH_LONG).show()
    }

    /** Reddit has answered a Subscribe or Unsubscribe. Only now does anything change. */
    private fun onSubscribeAnswer(message: JSONObject) {
        val sub = message.optString("sub")
        if (!SideMenu.SUBREDDIT_NAME.matches(sub)) return
        val waiting = sub.equals(info.waitingFor, ignoreCase = true)
        if (!message.optBoolean("ok")) {
            if (waiting) subscribeFailed("Reddit did not confirm that. Nothing was changed.")
            return
        }
        // A yes from Reddit counts even if it arrives after we stopped waiting for it.
        if (waiting) subscribeRequest++
        val subscribed = message.optBoolean("subscribed")
        subscribedLately[sub.lowercase(Locale.ROOT)] = subscribed to SystemClock.elapsedRealtime()
        for (page in pages.values) {
            val side = page.side ?: continue
            if (side.subreddit.equals(sub, ignoreCase = true)) page.side = side.copy(subscribed = subscribed)
        }
        if (waiting) info.doneWaiting()
        current?.let { fillPanel(it) }
        // Keep the menu's list in step, when there is a list to keep.
        val names = menu.subscriptionNames()
        if (names.isNotEmpty()) {
            val others = names.filterNot { it.equals(sub, ignoreCase = true) }
            menu.setSubscriptions(if (subscribed) others + sub else others)
        }
        note(if (subscribed) "subscribed" else "unsubscribed", null)
        Toast.makeText(
            this, if (subscribed) "Subscribed to r/$sub" else "Unsubscribed from r/$sub", Toast.LENGTH_SHORT
        ).show()
    }

    override fun onPanelLink(uri: Uri) {
        drawer.closeDrawer(GravityCompat.END)
        val page = current ?: return
        if (!handleNavigation(page, uri, false)) page.web.loadUrl(uri.toString())
    }

    /** The panel's Rules section was opened: the page asks Reddit for them (once, kept a day). */
    override fun onRulesAsked(subreddit: String) {
        val page = current ?: return
        if (!SideMenu.SUBREDDIT_NAME.matches(subreddit) || !subreddit.equals(page.side?.subreddit, ignoreCase = true)) return
        page.web.evaluateJavascript(
            "(function () { if (window.__ember && window.__ember.rulesAsk) window.__ember.rulesAsk('$subreddit'); })();",
            null
        )
    }

    override fun isFavourite(subreddit: String): Boolean = menu.isFavourite(subreddit)

    override fun favouritePlace(subreddit: String): Int = menu.favouritePlace(subreddit)

    /** The star in the panel: the same favourites as the menu's stars. */
    override fun onFavouriteAsked(subreddit: String, favourite: Boolean) {
        if (!SideMenu.SUBREDDIT_NAME.matches(subreddit)) return
        menu.setFavourite(subreddit, favourite)
        note(if (favourite) "made a favourite from the panel" else "no longer a favourite, from the panel", null)
    }

    // ---- subreddits kept out of r/all and Popular

    override fun isHiddenFromAll(subreddit: String): Boolean = hidden.has(subreddit)

    /** "Hide from All" or "Show in All" in the subreddit's panel. */
    override fun onHideFromAllAsked(subreddit: String, hide: Boolean) {
        val words = when {
            changeHidden(subreddit, hide) ->
                if (hide) "r/$subreddit is hidden from All and Popular" else "r/$subreddit shows in All and Popular again"
            else -> hideProblem()
        }
        Toast.makeText(this, words, Toast.LENGTH_SHORT).show()
    }

    /** The page has already left the posts out (or put them back); the list itself is kept here. */
    private fun onHideFromPage(subreddit: String, hide: Boolean) {
        if (changeHidden(subreddit, hide)) return
        // It could not be kept: the page is told the list as it is, so the posts come back.
        pushOptions()
        Toast.makeText(this, hideProblem(), Toast.LENGTH_LONG).show()
    }

    /** Changes the list and tells every open page (the one that asked has nothing left to do). False when it could not be changed. */
    private fun changeHidden(subreddit: String, hide: Boolean): Boolean {
        if (!HiddenNames.NAME.matches(subreddit) || !hidden.set(subreddit, hide)) return false
        note(if (hide) "a subreddit was hidden from All" else "a subreddit shows in All again", null)
        pushOptions()
        settings.refresh()
        return true
    }

    private fun hideProblem(): String =
        if (!hidden.ready) "Ember does not know your user name yet. Open your profile once, then try again."
        else "Your list is full (${HiddenNames.MAX} subreddits)."

    /** Settings > "Hidden from All". */
    private fun showHiddenList() {
        if (!hidden.ready) {
            Toast.makeText(this, hideProblem(), Toast.LENGTH_LONG).show()
            return
        }
        HiddenDialog(this, palette, { hidden.names }) { name, on -> changeHidden(name, on) }.show()
    }

    override fun savedIcon(subreddit: String): Bitmap? = menu.savedIcon(subreddit)

    // ------------------------------------------------- the panel about a person

    /**
     * A profile page has said whose it is (`partial`: only the name so far), or has
     * passed on what Reddit says about that person, or why that could not be fetched.
     */
    private fun onUserInfo(page: Page, message: JSONObject) {
        val name = message.optString("name")
        // Only believe a page about the profile it is actually on.
        if (!USER_NAME.matches(name) || !name.equals(userOf(page), ignoreCase = true)) return
        val partial = message.optBoolean("partial")
        val known = page.user?.takeIf { it.name.equals(name, ignoreCase = true) }
        // A note with only the name never replaces the full details already here.
        if (partial && known != null && !known.partial) return

        // A number or a yes/no that Reddit did not give arrives as "null": not known.
        fun count(field: String): Long? =
            if (message.isNull(field)) null else message.optLong(field, Long.MIN_VALUE).takeIf { it != Long.MIN_VALUE }
        fun flag(field: String): Boolean? = if (message.isNull(field)) null else message.optBoolean(field)

        val key = name.lowercase(Locale.ROOT)
        val now = SystemClock.elapsedRealtime()
        // The page may be working from a copy made before you pressed a button here.
        val followed = followedLately[key]?.takeIf { now - it.second < LATELY_MS }
        val blocked = blockedLately[key]?.takeIf { now - it.second < LATELY_MS }
        val error = if (message.isNull("error")) "" else message.optString("error").trim().take(MAX_USER_WORDS)
        page.user = UserPanel.Info(
            name = name,
            partial = partial,
            loggedIn = message.optBoolean("loggedIn"),
            postKarma = count("postKarma"),
            commentKarma = count("commentKarma"),
            created = message.optLong("created").coerceAtLeast(0L),
            following = followed?.first ?: flag("following"),
            blocked = blocked?.first ?: flag("blocked"),
            gone = message.optString("gone").takeIf { it == "suspended" || it == "missing" }.orEmpty(),
            // A page that comes back to the front says its name again. That does not
            // wipe away the reason the details could not be fetched a moment ago.
            error = error.ifBlank { if (partial) known?.error.orEmpty() else "" }
        )
        if (page === current) {
            fillPanel(page)
            updateEdges()
            if (partial && drawer.isDrawerVisible(GravityCompat.END)) askForPanelDetails()
        }
    }

    /**
     * The panel is coming out and only the person's name is known: ask the page for
     * the rest. One small request, made by ember.js, and only because you opened the
     * panel. Asked once for each time a page says it only knows the name. If the
     * answer is that the rest could not be fetched, the panel says why and nothing
     * more is asked; closing the panel and opening it again asks again (see
     * forgetUserAsk).
     */
    private fun askForUserDetails() {
        val page = current ?: return
        val person = panelUser(page) ?: return
        // Nothing more to ask about an account that is suspended or gone.
        if (!person.partial || person.gone.isNotEmpty()) return
        if (page.userAsked.equals(person.name, ignoreCase = true)) return
        if (!USER_NAME.matches(person.name)) return
        page.userAsked = person.name
        // An earlier try failed (the reason arrived while the panel was shut): this
        // is a new try, so the panel says "Loading…" again.
        if (person.error.isNotBlank()) {
            page.user = person.copy(error = "")
            fillPanel(page)
        }
        page.web.evaluateJavascript(
            "(function () { if (window.__ember && window.__ember.userAsk) window.__ember.userAsk('${person.name}'); })();",
            null
        )
    }

    /**
     * The panel has closed. If the person's details never arrived, what was asked
     * and why it failed are both forgotten, so that opening the panel again shows
     * "Loading…" and asks again.
     */
    private fun forgetUserAsk(page: Page?) {
        if (page == null) return
        val person = page.user ?: return
        if (!person.partial) return
        page.userAsked = null
        if (person.error.isNotBlank()) {
            page.user = person.copy(error = "")
            if (page === current && panelUser(page) != null) fillPanel(page)
        }
    }

    override fun ownUsername(): String? = username

    /**
     * "Send a message", or a link to one of the person's lists. The panel closes and
     * the address opens in the page, exactly like a link in a subreddit's description.
     */
    override fun onUserLink(uri: Uri) = onPanelLink(uri)

    override fun onUserActAsked(name: String, act: UserPanel.Act) {
        val page = current
        if (page == null || !USER_NAME.matches(name) || !name.equals(panelUser(page)?.name, ignoreCase = true)) {
            userPanel.doneWaiting()
            return
        }
        val request = ++userActRequest
        note("asking to ${act.word} a person", null)
        val script = "(function () { if (window.__ember && window.__ember.userAct) { " +
            "window.__ember.userAct(${JSONObject.quote(name)}, '${act.word}'); return 'ok'; } return 'no'; })();"
        page.web.evaluateJavascript(script) { raw ->
            if (raw != "\"ok\"" && request == userActRequest && userPanel.waitingFor != null) {
                userActFailed("The page was not ready. Nothing was changed.")
            }
        }
        container.postDelayed({
            if (request == userActRequest && userPanel.waitingFor != null) {
                userActFailed("Reddit did not answer in time. Open this profile again to see whether it went through.")
            }
        }, USER_ACT_TIMEOUT_MS)
    }

    private fun userActFailed(reason: String) {
        userActRequest++
        userPanel.doneWaiting()
        note("follow or block failed: $reason", null)
        Toast.makeText(this, reason, Toast.LENGTH_LONG).show()
    }

    /** Reddit has answered a Follow, Unfollow, Block or Unblock. Only now does anything change. */
    private fun onUserActAnswer(message: JSONObject) {
        val name = message.optString("name")
        val act = UserPanel.Act.from(message.optString("act"))
        if (!USER_NAME.matches(name) || act == null) return
        val waiting = name.equals(userPanel.waitingFor, ignoreCase = true) && act == userPanel.waitingAct
        if (!message.optBoolean("ok")) {
            // Reddit's own words for why not, when it gave any.
            val why = if (message.isNull("why")) "" else message.optString("why").trim().take(MAX_USER_WORDS)
            if (waiting) userActFailed(why.ifBlank { "Reddit did not confirm that. Nothing was changed." })
            return
        }
        // A yes from Reddit counts even if it arrives after we stopped waiting for it.
        if (waiting) userActRequest++
        val key = name.lowercase(Locale.ROOT)
        val now = SystemClock.elapsedRealtime()
        when (act) {
            UserPanel.Act.FOLLOW -> followedLately[key] = true to now
            UserPanel.Act.UNFOLLOW -> followedLately[key] = false to now
            // Blocking someone also stops you following them.
            UserPanel.Act.BLOCK -> {
                blockedLately[key] = true to now
                followedLately[key] = false to now
            }
            UserPanel.Act.UNBLOCK -> blockedLately[key] = false to now
        }
        for (page in pages.values) {
            val person = page.user ?: continue
            if (!person.name.equals(name, ignoreCase = true)) continue
            page.user = when (act) {
                UserPanel.Act.FOLLOW -> person.copy(following = true)
                UserPanel.Act.UNFOLLOW -> person.copy(following = false)
                UserPanel.Act.BLOCK -> person.copy(blocked = true, following = false)
                UserPanel.Act.UNBLOCK -> person.copy(blocked = false)
            }
        }
        if (waiting) userPanel.doneWaiting()
        current?.let { fillPanel(it) }
        note(
            when (act) {
                UserPanel.Act.FOLLOW -> "followed a person"
                UserPanel.Act.UNFOLLOW -> "unfollowed a person"
                UserPanel.Act.BLOCK -> "blocked a person"
                UserPanel.Act.UNBLOCK -> "unblocked a person"
            },
            null
        )
        Toast.makeText(
            this,
            when (act) {
                UserPanel.Act.FOLLOW -> "Following u/$name"
                UserPanel.Act.UNFOLLOW -> "Unfollowed u/$name"
                UserPanel.Act.BLOCK -> "Blocked u/$name"
                UserPanel.Act.UNBLOCK -> "Unblocked u/$name"
            },
            Toast.LENGTH_SHORT
        ).show()
    }

    // ---------------------------------------------------- who is logged in

    // Old Reddit shows nothing without an account, so the app is in one of two
    // states. Logged in: `username` is set and everything works as usual. Logged
    // out: `username` is null, the login screen covers everything, no page of
    // Reddit's is open behind it and nothing kept for the last account is left.
    //
    // Whether somebody is logged in is always Reddit's word, never a guess. A page
    // that meets Reddit's "log in to use old Reddit" says so; the app then asks
    // Reddit once more through its unseen page before it puts everything away,
    // because being wrong would cost you your saved pages. The other way round,
    // the login screen only reports that a login seems to have gone through; the
    // same question to Reddit confirms it and gives the name.

    /** Is this page still one of the app's? (Pages are put away when the account goes.) */
    private fun alive(page: Page): Boolean = pages[page.slot] === page

    /** Looks for the cookie Reddit gives a login, by its name only. Its contents are never read into anything. */
    private fun hasLoginCookie(): Boolean {
        val all = runCatching { CookieManager.getInstance().getCookie("https://$OLD_HOST/") }.getOrNull() ?: return false
        return all.split(';').any { it.trim().startsWith("$LOGIN_COOKIE=") && it.trim().length > LOGIN_COOKIE.length + 1 }
    }

    /**
     * Something suggests that nobody is logged in any more. `sure`: a page showed
     * Reddit's own "log in" notice (or Reddit told it so); otherwise it is only a hint.
     */
    private fun suspectLoggedOut(why: String, sure: Boolean) {
        if (username == null || loggingOut) return
        note("perhaps logged out: $why", null)
        checkLogin(why, sure)
    }

    /**
     * Asks Reddit, through the unseen page, who is logged in, and acts on the
     * answer (see onWho). One question at a time and never two within a few
     * seconds, however many pages report the same thing at once.
     */
    private fun checkLogin(why: String, sure: Boolean) {
        if (loggingOut || loggingIn || isFinishing || isDestroyed) return
        if (!helper.isSupported) {
            // This WebView cannot run the unseen page. What the pages say has to do.
            if (username != null) {
                if (sure) enterLoggedOut(why, askReddit = false)
            } else {
                enterLoggedIn(NAME_UNKNOWN, why)
            }
            return
        }
        val now = SystemClock.elapsedRealtime()
        if (whoBusy) {
            // On the login screen a later sign may be the one that counts: asked once more afterwards.
            if (username == null) whoAgain = true
            return
        }
        val wait = WHO_MIN_GAP_MS - (now - whoAt)
        if (whoAt != 0L && wait > 0L) {
            if (!whoQueued) {
                whoQueued = true
                container.postDelayed({
                    whoQueued = false
                    checkLogin(why, sure)
                }, wait + 100L)
            }
            return
        }
        // While Reddit has just said "too many requests", a logged-in app does not ask.
        // (On the login screen the question is part of your own login, and is asked.)
        if (username != null && slowDownAt != 0L && now - slowDownAt < SLOW_DOWN_MS) {
            note("not asking Reddit who is logged in (it asked us to slow down)", null)
            return
        }
        whoBusy = true
        whoAt = now
        whoAgain = false
        val wasLoggedIn = username != null
        note("asking Reddit who is logged in", null)
        helper.run("who", null, WHO_TIMEOUT_MS) { answer ->
            whoBusy = false
            if (isFinishing || isDestroyed) return@run
            onWho(answer, why, sure, wasLoggedIn)
            if (whoAgain) {
                whoAgain = false
                if (username == null && !loggingIn && !loggingOut && login.isOpen) checkLogin("asked again", sure = false)
                else login.stillOut()
            }
        }
    }

    private fun onWho(answer: JSONObject?, why: String, sure: Boolean, wasLoggedIn: Boolean) {
        val state = answer?.optString("state").orEmpty().ifEmpty { "unknown" }
        val name = answer?.optString("name")?.takeIf { USER_NAME.matches(it) }
        val codes = answer?.optString("codes").orEmpty().replace('\n', ' ').take(60)
        note(
            "Reddit says: " + when (state) {
                "in" -> "somebody is logged in"
                "out" -> "nobody is logged in"
                else -> "no clear answer"
            } + if (codes.isNotEmpty()) " ($codes)" else "",
            null
        )
        // The state changed while Reddit was being asked: the answer belongs to the old one.
        if (wasLoggedIn != (username != null) || loggingOut || loggingIn) return
        if (username == null) {
            when (state) {
                "in" -> enterLoggedIn(name ?: NAME_UNKNOWN, "Reddit confirmed the login")
                // Still on Reddit's login page: nothing has changed, and the page shows
                // again (unless Reddit is about to be asked once more: see checkLogin).
                "out" -> if (!whoAgain) login.stillOut()
                else -> if (login.isOpen) {
                    if (!whoAgain) login.stillOut()
                    login.showStatus(
                        "Ember could not check with Reddit whether the login went through. " +
                            "Check your connection, then tap Try again.",
                        true
                    )
                }
            }
            return
        }
        when (state) {
            "out" -> enterLoggedOut("Reddit says nobody is logged in ($why)", askReddit = false)
            "in" -> if (name != null) onNameSeen(name)
            // Reddit gave no clear answer. A page that showed Reddit's own "log in"
            // notice is believed; a mere hint is not.
            else -> if (sure) enterLoggedOut("$why, and Reddit gave no other answer", askReddit = false)
        }
    }

    /**
     * The login was confirmed without Reddit naming the account, so the app only
     * has its stand-in for a name. Ember's own pages never show the name, and
     * without it the app cannot tell what you wrote from what others wrote (no
     * Edit, no Delete, no "Your post"). Reddit is asked for the name: one small
     * request through the unseen page (never a page load), at most three times
     * while the app is open and ten minutes apart, and not at all while Reddit has
     * asked the app to slow down. Nothing but a name is taken from the answer: it
     * can never log you out.
     */
    private fun askForNameIfUnknown() {
        if (username != NAME_UNKNOWN || loggingOut || loggingIn || !helper.isSupported) return
        val now = SystemClock.elapsedRealtime()
        if (slowDownAt != 0L && now - slowDownAt < SLOW_DOWN_MS) return
        if (nameAsks >= 3 || (nameAskedAt != 0L && now - nameAskedAt < 10 * 60_000L)) return
        nameAsks++
        nameAskedAt = now
        note("asking Reddit for the account's name", null)
        helper.run("name", null, 25_000L) { answer ->
            if (isFinishing || isDestroyed) return@run
            val name = answer?.optString("name")?.takeIf { USER_NAME.matches(it) }
            note(if (name != null) "Reddit gave the account's name" else "Reddit did not give the account's name", null)
            if (name != null && username == NAME_UNKNOWN) onNameSeen(name)
        }
    }

    /** Reddit (or one of its pages) names the account that is logged in. */
    private fun onNameSeen(name: String) {
        val known = username ?: return   // logged out: the login screen decides
        if (loggingOut || loggingIn) return
        if (name.equals(known, ignoreCase = true)) {
            if (name != known) {
                username = name
                prefs.edit().putString(PREF_USERNAME, name).apply()
            }
            return
        }
        if (known == NAME_UNKNOWN) {
            // The login was confirmed without a name; here it is.
            username = name
            prefs.edit().putString(PREF_USERNAME, name).apply()
            note("the account's name is known now", null)
            menu.setAccount(name)
            hidden.setAccount(name)
            if (reads.setAccount(name)) pushReads()
            settings.refresh()
            userPanel.redraw()
            pushOptions()
            helper.restart()
            return
        }
        // Another account than the one Ember knew. What was kept belongs to the
        // other one: it is all put away, and the app starts again as this account.
        note("a different account is logged in now", null)
        // (Not from inside the answer of the page that said so: that page is put away here.)
        container.post {
            if (isFinishing || isDestroyed || loggingOut || loggingIn || username != known) return@post
            settings.close()
            forgetAccount()
            enterLoggedIn(name, "the account changed")
        }
    }

    /**
     * Somebody is logged in: the login screen goes, r/all opens, and your
     * subreddits start loading a moment later (so that r/all is asked for first).
     * Anything still kept from an account before is forgotten first.
     */
    private fun enterLoggedIn(name: String, why: String) {
        if (username != null || loggingOut || loggingIn) return
        loggingIn = true
        note("logged in ($why)", null)
        if (login.isOpen) login.showStatus("Logged in. Opening r/all…", false)
        wipeIfDue {
            loggingIn = false
            if (isFinishing || isDestroyed || loggingOut || username != null) return@wipeIfDue
            loggedInAt = SystemClock.elapsedRealtime()
            username = name
            prefs.edit().putString(PREF_USERNAME, name).apply()
            CookieManager.getInstance().flush()
            menu.setAccount(name.takeIf { it != NAME_UNKNOWN })
            hidden.setAccount(name.takeIf { it != NAME_UNKNOWN })
            if (reads.setAccount(name.takeIf { it != NAME_UNKNOWN })) pushReads()
            menu.setLoggedIn(true)
            settings.close()
            settings.refresh()
            userPanel.redraw()
            // The unseen page starts again knowing whose it is. (Pages are made anew: none is left from before.)
            helper.restart()
            login.hide()
            updateEdges()
            showDest(destAll())
            container.postDelayed({
                if (!isFinishing && !isDestroyed && username != null && !loggingOut && !subs.isRunning) {
                    if (helper.isSupported) subs.start(byYou = false)
                }
            }, SUBS_AFTER_LOGIN_MS)
        }
    }

    /**
     * Nobody is logged in any more: you logged out (`askReddit`: Reddit is told to
     * end the login first), or Reddit says the login has ended. Everything kept
     * for the account is cleared, so that the next account never sees it: the
     * pages that were open, the saved feeds and posts, the subreddit list, its
     * icons and multireddits, the pictures the viewer kept, and Reddit's cookies.
     * Favourites (kept under the account's name) and your choices in Settings
     * stay, and so, for what is left of its day, does the account's list of what
     * was opened: only that account is shown it again. Then the login screen is shown.
     */
    private fun enterLoggedOut(why: String, askReddit: Boolean) {
        if (loggingOut || (username == null && login.isOpen)) return
        loggingOut = true
        loggingIn = false
        // Remembered until the old login is really off this phone, in case the app is closed meanwhile.
        prefs.edit().putBoolean(PREF_LOGOUT_DUE, true).apply()
        note("logged out: $why", null)
        settings.close()
        forgetAccount()
        // The login screen covers everything at once, but Reddit's login page is only
        // loaded once the old login is really gone (it would skip straight past otherwise).
        login.cover(if (askReddit) "Logging out…" else "Reddit has logged you out. One moment…")
        updateEdges()

        var finished = false
        fun showLogin() {
            if (finished) return
            finished = true
            loggingOut = false
            if (isFinishing || isDestroyed) return
            CookieManager.getInstance().flush()
            login.show()
            updateEdges()
        }
        fun clearAndShow() {
            wipeIfDue {
                // (If this took so long that the login screen is already up, a new login is left alone.)
                if (finished) return@wipeIfDue
                helper.clearWebCache()
                removeLoginThen { showLogin() }
            }
        }
        if (askReddit && helper.isSupported) {
            helper.run("logout", null, 25_000L) { answer ->
                val ok = answer?.optBoolean("ok") == true
                note(
                    if (ok) "Reddit ended the login (code ${answer?.optInt("status")})"
                    else "Reddit did not confirm the logout (${answer?.optString("problem").orEmpty().ifEmpty { "no answer" }}); the login is removed from this phone all the same",
                    null
                )
                clearAndShow()
            }
        } else {
            clearAndShow()
        }
        // Whatever happens to those steps, the login screen is never left waiting.
        container.postDelayed({
            if (!finished) {
                note("logging out took too long; showing the login screen", null)
                removeLoginThen { showLogin() }
            }
        }, 45_000L)
    }

    /**
     * Removes the login from this phone: Reddit's cookies are what a login is here.
     * They are removed, never read. `then` runs once they are gone.
     */
    private fun removeLoginThen(then: () -> Unit) {
        var done = false
        fun finish() {
            if (done) return
            done = true
            prefs.edit().remove(PREF_LOGOUT_DUE).apply()
            runCatching { CookieManager.getInstance().flush() }
            then()
        }
        runCatching {
            CookieManager.getInstance().removeAllCookies { runOnUiThread { finish() } }
        }.onFailure { finish() }
    }

    /**
     * Puts away everything the app holds for the account that was logged in.
     * What ember.js keeps (saved feeds and posts) is marked to be forgotten and
     * is cleared by wipeIfDue, which needs a moment.
     */
    private fun forgetAccount() {
        username = null
        prefs.edit().remove(PREF_USERNAME).putBoolean(PREF_WIPE_DUE, true).apply()
        subs.reset()
        subsPartialShown = false
        menu.setRefreshing(false)
        menu.setSubscriptions(emptyList())
        menu.setMultis(emptyList())
        menu.clearIcons()
        menu.setAccount(null)
        hidden.setAccount(null)
        // (Nothing to push: every page is put away below, and new ones start with an empty list.)
        reads.setAccount(null)
        menu.setLoggedIn(false)
        menu.setUnread(false)
        menuDot.isVisible = false
        settings.setUnread(false)
        subscribedLately.clear()
        followedLately.clear()
        blockedLately.clear()
        noFastPage.clear()
        drawer.closeDrawers()
        if (viewer.isOpen) viewer.close()
        dropPages()
        helper.clearWebCache()
        settings.refresh()
        userPanel.redraw()
        // The pictures and videos the viewer kept were the last account's too.
        Thread { runCatching { viewer.clearCaches() } }.start()
    }

    /** Takes every page of Reddit's off the screen and lets go of it: its trail, its place, what it had drawn. */
    private fun dropPages() {
        if (backSwipe.busy) backSwipe.reset()
        backSwipePage = null
        viewerPage = null
        fileCallback?.onReceiveValue(null)
        fileCallback = null
        val old = pages.values.toList()
        pages.clear()
        current = null
        for (page in old) {
            // Anything still waiting on this page sees that it has moved on.
            page.loadCount++
            page.shots.clear()
            runCatching {
                page.web.stopLoading()
                container.removeView(page.swipe)
                page.swipe.removeView(page.web)
                page.web.destroy()
            }
        }
        progress.isVisible = false
        showUnreachable()
    }

    /**
     * Forgets what ember.js kept for the last account (saved feeds and posts, what
     * it knew about the login), if that has not been done yet, then carries on.
     * `then` is always called, on the main thread.
     */
    private fun wipeIfDue(then: () -> Unit) {
        if (!prefs.getBoolean(PREF_WIPE_DUE, false)) {
            then()
            return
        }
        if (!helper.isSupported) {
            // No unseen page on this WebView (and so no fast pages or saved copies
            // either): the WebView's own store for pages is emptied instead.
            runCatching { android.webkit.WebStorage.getInstance().deleteAllData() }
            prefs.edit().remove(PREF_WIPE_DUE).apply()
            then()
            return
        }
        helper.run("wipe", null, 10_000L) { answer ->
            if (answer?.optBoolean("ok") == true) {
                prefs.edit().remove(PREF_WIPE_DUE).apply()
                note("what was kept for the last account is cleared", null)
            } else {
                // It stays due and is tried again at the next login. Saved copies made
                // before now are not shown meanwhile either way: ember.js only ever
                // shows copies made since the last clearing it knows of.
                note("clearing what was kept for the last account did not finish; it will be tried again", null)
            }
            if (!isFinishing && !isDestroyed) then()
        }
    }

    // LoginScreen.Listener

    override fun onLoginSettings() = settings.open()

    override fun onLoginSeen(why: String, name: String?) {
        if (username != null || loggingOut || loggingIn) {
            // (Nothing is asked here. A login being taken up ends with the login
            // screen gone; in any other case its cover must not wait for an answer.)
            if (!loggingIn) login.stillOut()
            return
        }
        note("login screen: $why", null)
        // One of Reddit's own pages named the account: that is Reddit's word already.
        if (name != null) enterLoggedIn(name, why) else checkLogin(why, sure = false)
    }

    // (Over the login screen nothing plays: a link there always leads out of Ember.)
    override fun onLoginOutsideLink(uri: Uri) = openExternally(uri, outside = true)

    override fun onLoginNote(text: String) = note(text, null)

    // --------------------------------------------- your list of subreddits

    // The list is fetched by SubsLoader, one request at a time, through the unseen
    // page (Helper). Nothing here depends on which page is on screen, on the menu
    // being open, or on the app staying in front. See SubsLoader for the rules.

    /** You asked for the list. False when it cannot even be started (said on screen). */
    private fun startSubsByYou(): Boolean {
        if (username == null) return false
        if (!helper.isSupported) {
            Toast.makeText(this, "This phone's WebView is too old to read your subreddit list.", Toast.LENGTH_LONG).show()
            return false
        }
        subs.start(byYou = true)
        return true
    }

    /** One line for Diagnostics about the list. */
    private fun subsState(): String {
        val now = System.currentTimeMillis()
        val at = prefs.getLong(SubsLoader.PREF_AT, 0L)
        val next = prefs.getLong(SubsLoader.PREF_NEXT_AT, 0L)
        return when {
            username == null -> "nobody is logged in"
            subs.isRunning -> "loading now"
            next > now -> "last try failed; next try in ${(next - now) / 60_000L + 1} min"
            at in 1..now -> "loaded ${(now - at) / 60_000L} min ago" + if (subs.knownEmpty) " (no subreddits joined)" else ""
            else -> "not loaded yet"
        }
    }

    override fun subsRun(step: JSONObject, done: (JSONObject?) -> Unit) =
        helper.run("subs", step, SubsLoader.STEP_TIMEOUT_MS, done)

    override fun subsLoggedIn(): Boolean = username != null && !loggingOut && helper.isSupported

    override fun subsHeldBack(byYou: Boolean): Boolean {
        if (slowDownAt == 0L) return false
        val since = SystemClock.elapsedRealtime() - slowDownAt
        return since < (if (byYou) REFRESH_HOLD_MS else SLOW_DOWN_MS)
    }

    override fun subsSlowedDown() {
        note("Reddit said slow down while the subreddit list was read", null)
        slowDownAt = SystemClock.elapsedRealtime()
    }

    override fun subsSawLoggedOut() =
        suspectLoggedOut("Reddit asked for a login when the subreddit list was read", sure = true)

    override fun subsNote(text: String) = note(text, null)

    override fun subsStatus(status: SideMenu.Status) = menu.setStatus(status)

    override fun subsPartial(names: List<String>) {
        // Only where the menu has nothing to show yet: a list already there is not
        // swapped for half of a new one.
        if (menu.subscriptionCount() == 0 || subsPartialShown) {
            subsPartialShown = true
            menu.setSubscriptions(names)
        }
    }

    override fun subsLoaded(
        names: List<String>, icons: Map<String, String>?, multis: List<SideMenu.Multi>?, askedByYou: Boolean
    ) {
        subsPartialShown = false
        menu.setRefreshing(false)
        menu.setSubscriptions(names)
        if (multis != null) menu.setMultis(multis)
        if (icons != null) menu.setIcons(icons)
        if (askedByYou) {
            Toast.makeText(
                this,
                if (names.isEmpty()) "You haven't joined any subreddits yet" else "${names.size} subreddits loaded",
                Toast.LENGTH_SHORT
            ).show()
        }
    }

    override fun subsFailed(reason: String, askedByYou: Boolean) {
        subsPartialShown = false
        menu.setRefreshing(false)
        if (askedByYou) Toast.makeText(this, reason, Toast.LENGTH_LONG).show()
    }

    // ------------------------------------------------- export and import

    /** Your setup as it is now: exactly what "Export my setup" writes. */
    private fun currentSetup(): Setup.Data = Setup.Data(
        theme = palette.id,
        decorations = decorations,
        fastLoading = fastPages,
        blurNsfw = blurNsfw,
        feedLayout = feedLayout,
        thumbSide = thumbSide,
        hideRead = hideRead,
        videoMuted = prefs.getBoolean(PREF_MUTED, false),
        folded = menu.foldedSections(),
        favourites = menu.favouritesByAccount(),
        hiddenFromAll = hidden.byAccount()
    )

    /** "Export my setup": writes the file where you chose. */
    private fun writeSetup(uri: Uri) {
        val text = Setup.write(currentSetup(), updater.version())
        Thread {
            val ok = runCatching {
                val stream = contentResolver.openOutputStream(uri, "wt") ?: error("no stream")
                stream.use { it.write(text.toByteArray(Charsets.UTF_8)) }
            }.isSuccess
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                note(if (ok) "setup exported" else "setup could not be exported", null)
                Toast.makeText(
                    this, if (ok) "Your setup was saved" else "The file could not be written there.", Toast.LENGTH_LONG
                ).show()
            }
        }.start()
    }

    /** "Import my setup": reads the file you chose and shows what it would change before changing anything. */
    private fun readSetup(uri: Uri) {
        Thread {
            val text = runCatching {
                val stream = contentResolver.openInputStream(uri) ?: error("no stream")
                stream.use { input ->
                    val out = java.io.ByteArrayOutputStream()
                    val buffer = ByteArray(16 * 1024)
                    while (out.size() <= Setup.MAX_BYTES) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        out.write(buffer, 0, n)
                    }
                    if (out.size() > Setup.MAX_BYTES) null else String(out.toByteArray(), Charsets.UTF_8)
                }
            }.getOrNull()
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                val read = if (text == null) Setup.Read(null, "This file could not be read, or is not an Ember setup file.")
                else Setup.read(text)
                val data = read.data
                if (data == null) {
                    note("setup not imported: ${read.problem}", null)
                    Dialogs.build(this, palette, title = "Import my setup", message = read.problem, positive = "OK").show()
                    return@runOnUiThread
                }
                val changes = Setup.changes(data, currentSetup())
                if (changes.isEmpty()) {
                    Dialogs.build(
                        this, palette, title = "Import my setup",
                        message = "Nothing to change: this file is the same as your setup now.", positive = "OK"
                    ).show()
                    return@runOnUiThread
                }
                Dialogs.build(
                    this, palette,
                    title = "Import this setup?",
                    message = "This will change:\n\n" + changes.joinToString("\n") { "• $it" } +
                        "\n\nNothing else is touched. Your login is not part of a setup file.",
                    positive = "Import",
                    onPositive = { applySetup(data) },
                    negative = "Cancel"
                ).show()
            }
        }.start()
    }

    private fun applySetup(data: Setup.Data) {
        data.folded?.let { menu.setFoldedSections(it) }
        for ((account, names) in data.favourites) menu.setFavouritesFor(account, names)
        if (data.hiddenFromAll.isNotEmpty()) {
            for ((account, names) in data.hiddenFromAll) hidden.setFor(account, names)
            pushOptions()
        }
        data.videoMuted?.let { prefs.edit().putBoolean(PREF_MUTED, it).apply() }
        data.blurNsfw?.let { setBlurNsfw(it) }
        data.feedLayout?.let { setFeedLayout(it) }
        data.thumbSide?.let { setThumbSide(it) }
        data.hideRead?.let { setHideRead(it) }
        data.fastLoading?.let { if (it != fastPages) setFastPages(it) }
        data.decorations?.let { setDecorations(it) }
        data.theme?.let { id -> Themes.all.firstOrNull { it.id == id }?.let { chooseTheme(it) } }
        settings.refresh()
        note("setup imported", null)
        Toast.makeText(this, "Setup imported", Toast.LENGTH_SHORT).show()
    }

    // ------------------------------------------------------ search, settings

    private fun askWhatToSearchFor() {
        val sub = currentSubreddit()
        val density = resources.displayMetrics.density
        val pad = (24 * density).toInt()
        val box = EditText(this).apply {
            hint = if (sub != null) "Search r/$sub" else "Search all of Reddit"
            inputType = InputType.TYPE_CLASS_TEXT
            imeOptions = EditorInfo.IME_ACTION_SEARCH
            maxLines = 1
        }
        Dialogs.styleInput(box, palette)
        // Inside a subreddit the search stays inside it unless this is switched on.
        val everywhere = MaterialSwitch(this).apply {
            text = "Search all of Reddit"
            isChecked = false
            isVisible = sub != null
            setOnCheckedChangeListener { _, checked ->
                box.hint = if (checked || sub == null) "Search all of Reddit" else "Search r/$sub"
            }
        }
        Dialogs.styleSwitch(everywhere, palette)
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad / 3, pad, 0)
            addView(box)
            addView(
                everywhere,
                LinearLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply { topMargin = pad / 2 }
            )
        }
        var dialog: AlertDialog? = null

        fun go() {
            val words = box.text.toString().trim()
            if (words.isEmpty()) return
            val address = Uri.parse("https://$OLD_HOST").buildUpon()
            if (sub != null && !everywhere.isChecked) {
                address.appendPath("r").appendPath(sub).appendPath("search")
                    .appendQueryParameter("q", words)
                    .appendQueryParameter("restrict_sr", "on")
            } else {
                address.appendPath("search").appendQueryParameter("q", words)
            }
            dialog?.dismiss()
            showDest(Dest("search", address.build().toString()))
        }

        box.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_SEARCH) {
                go()
                true
            } else {
                false
            }
        }
        val built = Dialogs.build(
            this, palette,
            title = "Search",
            content = content,
            positive = "Search",
            negative = "Cancel",
            onShown = { shown ->
                // Pressing Search with an empty box leaves the dialog open.
                shown.getButton(android.content.DialogInterface.BUTTON_POSITIVE).setOnClickListener { go() }
            }
        )
        dialog = built
        built.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
        built.show()
        box.requestFocus()
    }

    // --------------------------------------------------------------- settings

    override fun onThemeChosen(theme: Theme) = chooseTheme(theme)

    override fun settingsState(): SettingsScreen.State {
        val version = updater.version()
        // The words about what is new, only when they are about the version in use.
        val news = updater.whatsNew()?.takeIf { it.first == Edition.number(version) }?.second
        return SettingsScreen.State(
            name = thisApp.name, version = version, betaBuild = if (thisApp.isBeta) updater.restyleBuild() else null,
            decorations = decorations,
            fastLoading = fastPages, loggedIn = username != null, blurNsfw = blurNsfw,
            feedLayout = feedLayout, hiddenFromAll = hidden.names.size, youTube = youTube,
            whatsNew = news, sampleAllowed = sampleAllowed(current)
        )
    }

    override fun changesState(): ChangesList.State =
        ChangesList.State(updater.whatChanged(), updater.version(), updater.restyleBuild())

    override fun onSettingsShown(open: Boolean) {
        // With Settings open the menu still opens from the left; the subreddit panel does not.
        updateEdges()
    }

    override fun onSettingsAction(action: SettingsScreen.Action) {
        when (action) {
            SettingsScreen.Action.UPDATES -> updater.showDialog()
            SettingsScreen.Action.WHAT_CHANGED -> settings.openChanges()
            SettingsScreen.Action.RELOAD_SUBREDDITS -> {
                if (startSubsByYou() && subs.isRunning) {
                    Toast.makeText(this, "Loading your subreddits. The menu shows how far it has got.", Toast.LENGTH_SHORT).show()
                }
            }
            SettingsScreen.Action.FEEDBACK -> askForFeedback()
            SettingsScreen.Action.CLEAR_CACHE ->
                ClearDialog.build(this, palette, if (username != null) reads.count else null) { saved, read ->
                    if (saved) clearCache()
                    // (With both, the message about the cache comes by itself a moment later.)
                    if (read) forgetReads(say = !saved)
                }.show()
            SettingsScreen.Action.FAST_LOADING -> {
                setFastPages(!fastPages)
                settings.refresh()
            }
            SettingsScreen.Action.REDDIT_PREFERENCES -> {
                settings.close()
                showDest(Dest("prefs", "https://$OLD_HOST/prefs/"), uncovered = true)
            }
            SettingsScreen.Action.DIAGNOSTICS -> showDiagnostics()
            SettingsScreen.Action.SAVE_SAMPLE -> takeSample()
            // (The screen is drawn again with the theme.)
            SettingsScreen.Action.DECORATIONS -> setDecorations(!decorations)
            SettingsScreen.Action.BLUR_NSFW -> {
                setBlurNsfw(!blurNsfw)
                settings.refresh()
            }
            SettingsScreen.Action.LAYOUT_CARDS -> {
                setFeedLayout(FeedLayout.CARDS)
                settings.refresh()
            }
            SettingsScreen.Action.LAYOUT_COMPACT -> {
                setFeedLayout(FeedLayout.COMPACT)
                settings.refresh()
            }
            SettingsScreen.Action.YOUTUBE_APP -> setYouTube(YouTubeChoice.APP)
            SettingsScreen.Action.YOUTUBE_EMBER -> chooseYouTubeInEmber()
            SettingsScreen.Action.YOUTUBE_TERMS -> openInBrowser(YOUTUBE_TERMS)
            SettingsScreen.Action.GOOGLE_PRIVACY -> openInBrowser(GOOGLE_PRIVACY)
            SettingsScreen.Action.HIDDEN_FROM_ALL -> showHiddenList()
            SettingsScreen.Action.EXPORT_SETUP ->
                runCatching { saveSetup.launch(Setup.fileName(thisApp.isBeta)) }.onFailure {
                    Toast.makeText(this, "This phone has no app for choosing where to save a file.", Toast.LENGTH_LONG).show()
                }
            SettingsScreen.Action.IMPORT_SETUP ->
                runCatching { openSetup.launch(arrayOf(Setup.MIME, "text/*", "application/octet-stream")) }.onFailure {
                    Toast.makeText(this, "This phone has no app for choosing a file.", Toast.LENGTH_LONG).show()
                }
            SettingsScreen.Action.LOG_OUT -> if (username != null) confirmLogOut()
        }
    }

    private fun setBlurNsfw(on: Boolean) {
        if (on == blurNsfw) return
        blurNsfw = on
        prefs.edit().putBoolean(PREF_BLUR_NSFW, on).apply()
        note(if (on) "NSFW thumbnails are blurred" else "NSFW thumbnails are not blurred", null)
        // Pages that are open change where they are; nothing is loaded again.
        pushOptions()
    }

    private fun setFeedLayout(layout: FeedLayout) {
        if (layout == feedLayout) return
        feedLayout = layout
        prefs.edit().putString(PREF_FEED_LAYOUT, layout.id).apply()
        note("feed layout is now ${layout.title}", null)
        // Feeds that are open change where they are; nothing is loaded again.
        pushOptions()
    }

    private fun setThumbSide(side: ThumbSide) {
        if (side == thumbSide) return
        thumbSide = side
        prefs.edit().putString(PREF_THUMB_SIDE, side.id).apply()
        note("thumbnails are now ${side.words}", null)
        // Every feed that is open changes where it is; nothing is loaded again.
        pushOptions()
    }

    /** The eye in the title bar, or "Show read posts" at the end of a feed: one switch for every feed. */
    private fun setHideRead(on: Boolean) {
        if (on == hideRead) return
        hideRead = on
        prefs.edit().putBoolean(PREF_HIDE_READ, on).apply()
        note(if (on) "read posts are hidden in feeds" else "read posts show in feeds", null)
        showEye()
        // Every feed that is open changes where it is; nothing is loaded again.
        pushOptions()
    }

    private fun setYouTube(choice: YouTubeChoice) {
        if (choice != youTube) {
            youTube = choice
            prefs.edit().putString(PREF_YOUTUBE, choice.id).apply()
            note("YouTube links open ${if (choice == YouTubeChoice.EMBER) "inside Ember" else "in the YouTube app"}", null)
        }
        settings.refresh()
    }

    /**
     * "Inside Ember" was chosen for YouTube links. The first time, what comes with it is
     * said and agreed to: YouTube asks every app that shows its player for that.
     */
    private fun chooseYouTubeInEmber() {
        if (youTube == YouTubeChoice.EMBER) return
        if (prefs.getBoolean(PREF_YOUTUBE_TERMS, false)) {
            setYouTube(YouTubeChoice.EMBER)
            return
        }
        Dialogs.build(
            this, palette,
            title = "YouTube inside Ember",
            message = Dialogs.withLinks(
                "YouTube videos will play here in YouTube's own player, with its own buttons and adverts. " +
                    "Being signed in to YouTube, or having Premium, does not carry over. " +
                    "Nothing comes from YouTube until you tap a video.\n\n" +
                    "By turning this on you agree to YouTube's Terms of Service. " +
                    "Google's Privacy Policy says what Google may do with what you watch.",
                "Terms of Service" to { openInBrowser(YOUTUBE_TERMS) },
                "Privacy Policy" to { openInBrowser(GOOGLE_PRIVACY) }
            ),
            positive = "Turn on",
            onPositive = {
                prefs.edit().putBoolean(PREF_YOUTUBE_TERMS, true).apply()
                setYouTube(YouTubeChoice.EMBER)
            },
            negative = "Cancel"
        ).show()
    }

    /** Opens a page in the browser itself, also where another app has claimed the site (YouTube's own terms, say). */
    private fun openInBrowser(address: String) {
        val uri = parse(address) ?: return
        val browser = Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        // Only an app that opens every web address will do.
        browser.selector = Intent(Intent.ACTION_VIEW, Uri.fromParts("https", "", null)).addCategory(Intent.CATEGORY_BROWSABLE)
        try {
            startActivity(browser)
        } catch (e: ActivityNotFoundException) {
            openExternally(uri, outside = true)
        } catch (e: SecurityException) {
            openExternally(uri, outside = true)
        }
    }

    /** "Send feedback": a box to write in. Nothing is sent before you press Send in it. */
    private fun askForFeedback() {
        val about = Feedback.about(thisApp.name, updater.version(), Build.VERSION.RELEASE, palette.name)
        feedback?.close()
        feedback = FeedbackDialog(this, palette, about, object : FeedbackDialog.Listener {
            override fun feedbackDraft(): String = prefs.getString(PREF_FEEDBACK_DRAFT, null).orEmpty()

            override fun keepFeedbackDraft(text: String) {
                prefs.edit().apply { if (text.isBlank()) remove(PREF_FEEDBACK_DRAFT) else putString(PREF_FEEDBACK_DRAFT, text) }.apply()
            }

            override fun openFeedbackPage(address: String) = openInBrowser(address)

            override fun onFeedbackNote(text: String) = note(text, null)
        }).also { it.show() }
    }

    /**
     * Empties everything Ember keeps only to be quick: the saved copies of feeds and
     * posts, the pictures the viewer has shown, and the WebView's own store of files.
     * Your login, favourites, subreddit list and icons are not touched.
     */
    private fun clearCache() {
        val run = ++cacheRun
        // Screens the safety net had handed to Reddit's own pages are tried as Ember's again.
        forgetFailures()
        pushOptions()
        var waitingFor = 2
        var freed = 0L
        var told = false
        fun finish() {
            if (told || run != cacheRun || isFinishing || isDestroyed) return
            told = true
            cachePart = null
            val megabytes = freed / (1024.0 * 1024.0)
            val amount = if (megabytes >= 0.1) String.format(Locale.ROOT, " (about %.1f MB)", megabytes) else ""
            note("cache cleared$amount", null)
            Toast.makeText(this, "Cache cleared$amount", Toast.LENGTH_SHORT).show()
        }
        val part: (Long) -> Unit = { bytes ->
            if (run == cacheRun && !told) {
                freed += bytes
                if (--waitingFor <= 0) finish()
            }
        }
        cachePart = part

        // 1. Pictures the viewer has kept, and any half-finished downloads.
        Thread {
            val bytes = runCatching { viewer.clearCaches() }.getOrDefault(0L)
            runOnUiThread { part(bytes) }
        }.start()

        // 2. The WebView's own store, and the saved feeds and posts (kept by ember.js).
        val page = (listOfNotNull(current) + pages.values).firstOrNull {
            !it.showingError && parse(it.web.url)?.host == OLD_HOST
        }
        // (The store of files is one for every WebView in the app.)
        (page ?: current)?.web?.clearCache(true) ?: helper.clearWebCache()
        if (page == null) {
            part(0L)
        } else {
            val script = "(function () { if (window.__ember && window.__ember.clearCache) { " +
                "window.__ember.clearCache($run); return 'ok'; } return 'no'; })();"
            page.web.evaluateJavascript(script) { raw -> if (raw != "\"ok\"") part(0L) }
        }
        container.postDelayed({ finish() }, 6_000L)
    }

    /** Fast pages on or off. Off means every page is loaded the old way, from Reddit's own pages. */
    private fun setFastPages(on: Boolean) {
        fastPages = on
        prefs.edit().putBoolean(PREF_FAST_PAGES, on).apply()
        forgetFailures()
        pushOptions()
        note(if (on) "fast loading switched on" else "fast loading switched off", null)
        Toast.makeText(
            this, if (on) "Fast loading is on" else "Fast loading is off. Pages load the old way.", Toast.LENGTH_SHORT
        ).show()
        // Pages already open change over the next time they load.
        for (page in pages.values) if (page !== current && page.started) page.stale = true
        // A post being written is left alone; that page changes over when it next loads.
        val shown = current ?: return
        if (shown.noPull) shown.stale = true else shown.web.reload()
    }

    private fun confirmLogOut() {
        Dialogs.build(
            this, palette,
            title = "Log out of Reddit?",
            message = "Ember goes back to its login screen. The feeds, posts and subreddit list kept on this phone " +
                "are cleared. Your favourites, hidden subreddits, read marks and choices in Settings stay.",
            positive = "Log out",
            onPositive = { enterLoggedOut("you logged out", askReddit = true) },
            negative = "Cancel"
        ).show()
    }

    // ------------------------------------------------------------- restyling

    /** Registers the restyle script so it runs before each old.reddit.com page draws. */
    private fun attachRestyle(page: Page) {
        if (!injectsAtDocumentStart) return
        page.script?.remove()
        page.script = WebViewCompat.addDocumentStartJavaScript(
            page.web, pageScript(), REDDIT_ORIGINS
        )
    }

    /** For old WebViews that cannot inject at document start. The script ignores repeat runs. */
    private fun injectFallback(page: Page) {
        if (injectsAtDocumentStart) return
        if (isOldReddit(page)) page.web.evaluateJavascript(readKeyScript(), null)
        page.web.evaluateJavascript(pageScript(), null)
    }

    /** Called by the updater when a newer look has been downloaded. */
    private fun onRestyleChanged(script: String) {
        restyleScript = script
        // A newer look may well be the mend for a screen the safety net had handed to
        // Reddit's own pages: every screen is tried as Ember's own again.
        forgetFailures()
        login.onScriptChanged()
        helper.restart()
        for (page in pages.values) {
            attachRestyle(page)
            // Never reload the inbox behind your back: that would mark messages as read.
            if (page !== current && page.dest?.key == "inbox") continue
            // Reload the pages that are sitting at the top of their first screen; leave
            // alone anything you might be in the middle of reading.
            val idleAtTop = page.loadedAt != 0L && page.web.scrollY == 0 && !page.web.canGoBack()
            if (idleAtTop && !page.showingError && !page.noPull && mayLoadAutomatically()) page.web.reload()
        }
    }

    /** Asks one of Reddit's own pages who it says is logged in. (A fast page has no such strip and gives no answer.) */
    private fun readUsername(page: Page) {
        val host = parse(page.web.url)?.host?.lowercase(Locale.ROOT)
        if (host != OLD_HOST) {
            askForNameIfUnknown()
            return
        }
        // An error page says nothing about whether you are logged in.
        if (page.showingError) return
        page.web.evaluateJavascript(READ_USERNAME_JS) { raw ->
            // A page loaded before you logged in or out would give an out-of-date answer.
            if (!alive(page) || page.stale || page.showingError) return@evaluateJavascript
            val value = runCatching { JSONTokener(raw).nextValue() as? String }.getOrNull()
            when {
                // The page had no answer (Ember's own pages never have): what is known
                // stands, and if that is no name at all, Reddit is asked for it.
                value == null || value.isEmpty() -> askForNameIfUnknown()
                value == "-" -> suspectLoggedOut("one of Reddit's pages shows nobody logged in", sure = true)
                USER_NAME.matches(value) -> onNameSeen(value)
            }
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
            append(thisApp.name).append(' ').append(updater.version())
            append(" (app build ").append(thisApp.build)
            append(", look build ").append(updater.restyleBuild()).append(")\n")
            if (thisApp.isBeta) {
                append("Beta: ").append(updater.version()).append(", a test version (").append(thisApp.packageName)
                append("). It follows the beta releases only.\n")
            }
            append("WebView ").append(webViewVersion ?: "?").append('\n')
            append("Theme: ").append(palette.name).append(if (decorations) "" else ", without its decorations").append('\n')
            append("Fast restyle: ").append(if (injectsAtDocumentStart) "yes" else "no").append('\n')
            append("Pages can talk to app: ").append(if (pagesCanTalk) "yes" else "no").append('\n')
            append("Logged in: ").append(if (username != null) "yes" else "no (login screen)").append('\n')
            append("Background helper page: ").append(if (helper.isSupported) "yes" else "not possible with this WebView").append('\n')
            append("Subreddit list: ").append(subsState()).append('\n')
            append("Blur NSFW thumbnails: ").append(if (blurNsfw) "on" else "off").append('\n')
            append("Feed layout: ").append(feedLayout.title).append('\n')
            append("Thumbnails: ").append(thumbSide.words).append('\n')
            append("Read posts in feeds: ").append(if (hideRead) "hidden" else "shown").append('\n')
            append("YouTube links: ").append(youTube.title).append('\n')
            append("Subreddits hidden from All: ").append(hidden.names.size).append('\n')
            append("Read marks: ").append(reads.count).append(" (kept until you clear them)")
            reads.trouble?.let { append(", ").append(it) }
            append('\n')
            val handed = kindOff.keys.filter { kindIsOff(it) }.sorted()
            append("Shown as Reddit's own pages for now: ")
                .append(if (handed.isEmpty()) "nothing" else handed.joinToString(", ") { KIND_WORDS[it] ?: it }).append('\n')
            append("Subreddits saved: ").append(menu.subscriptionCount()).append('\n')
            append("Multireddits saved: ").append(menu.multiCount()).append('\n')
            append("Subreddit icons saved: ").append(menu.iconCount()).append('\n')
            append("Fast loading: ").append(
                when {
                    !fastPages -> "off"
                    !injectsAtDocumentStart || !pagesCanTalk -> "not possible with this WebView"
                    else -> "on"
                }
            ).append('\n')
            append("Pages loaded: ").append(pages.size).append("\n\n")
            append("Timings (newest last)\n")
            if (timings.isEmpty()) append("  none yet: open a feed and a post first\n")
            timings.forEach { append(it).append('\n') }
            append("\nRecent events\n")
            synchronized(diary) { diary.forEach { append(it).append('\n') } }
        }
        Dialogs.build(
            this, palette,
            title = "Diagnostics",
            message = report,
            selectable = true,
            positive = "Copy",
            onPositive = {
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("Ember diagnostics", report))
                Toast.makeText(this, "Copied", Toast.LENGTH_SHORT).show()
            },
            negative = "Close"
        ).show()
    }

    // ---------------------------------------------------- a sample of this page

    // Settings > Diagnostics > "Save a sample of this page". Ember is tested against
    // made-up pages, because the machines that build it cannot reach Reddit. This
    // saves what Reddit actually sent for the page behind Settings to a file on the
    // phone, for you to share if you want to; Ember itself never sends it anywhere.
    // The page makes the sample and takes out everything that could identify you or
    // log in as you (see "a sample of this page" in ember.js); Sample takes your name
    // out once more and writes the file. The inbox, messages, preferences and the
    // login pages are never sampled, here or in the page.
    //
    // The page hands the sample over as the answer to evaluateJavascript, not as a
    // note: the answer comes back to the very request that asked for it, on any
    // WebView (notes need one that lets pages talk to the app), and a few megabytes
    // of text are no trouble for it.

    /** Can a sample be taken of this page? */
    private fun sampleAllowed(page: Page?): Boolean =
        page != null && username != null && alive(page) && !page.showingError && Sample.allowed(page.web.url)

    private fun takeSample() {
        val page = current
        if (page == null || !sampleAllowed(page)) {
            Toast.makeText(
                this,
                "Not available on this page. A sample can be saved of a feed, a post, a profile or a search, " +
                    "never of your inbox, messages, preferences or the login pages.",
                Toast.LENGTH_LONG
            ).show()
            return
        }
        val name = username?.takeIf { it != NAME_UNKNOWN }.orEmpty()
        val version = updater.version() + " (app build " + thisApp.build + ")"
        val script = "(function () { if (window.__ember && window.__ember.sampleAsk) " +
            "return window.__ember.sampleAsk(${JSONObject.quote(name)}); return null; })();"
        page.web.evaluateJavascript(script) { raw ->
            if (isFinishing || isDestroyed) return@evaluateJavascript
            // The page may have moved on (to the inbox, say) while it answered.
            if (page !== current || !sampleAllowed(page)) {
                Toast.makeText(this, "The page changed before the sample was ready. Nothing was saved.", Toast.LENGTH_LONG).show()
                return@evaluateJavascript
            }
            Thread {
                val reply = Sample.read(raw)
                val answer = reply.answer
                val text = answer?.let { Sample.write(it, name, version, java.util.Date()) }
                runOnUiThread {
                    if (isFinishing || isDestroyed) return@runOnUiThread
                    if (answer == null || text == null) {
                        Toast.makeText(
                            this,
                            when (reply.why) {
                                "refused" -> "Never taken of your inbox, messages, preferences or the login pages. Open a post first, then try again."
                                "empty" -> "Nothing has been fetched for this page yet. Pull down to refresh it, then try again."
                                "not ready" -> "The page was not ready. Try again in a moment."
                                else -> "The sample could not be made."
                            },
                            Toast.LENGTH_LONG
                        ).show()
                        return@runOnUiThread
                    }
                    pendingSample = text
                    pendingSampleKind = answer.kind
                    runCatching { saveSample.launch(Sample.fileName(answer.kind, java.util.Date())) }.onFailure {
                        pendingSample = null
                        Toast.makeText(this, "This phone has no app for choosing where to save a file.", Toast.LENGTH_LONG).show()
                    }
                }
            }.start()
        }
    }

    /** You chose where the sample goes (or did not: then it is simply dropped). */
    private fun onSampleFileChosen(uri: Uri?) {
        val text = pendingSample
        val kind = pendingSampleKind
        pendingSample = null
        if (uri == null) return
        if (text == null) {
            // (The app was closed in between, and the sample with it.) The empty file is not left behind.
            runCatching { android.provider.DocumentsContract.deleteDocument(contentResolver, uri) }
            Toast.makeText(this, "The sample was lost on the way. Please try again.", Toast.LENGTH_LONG).show()
            return
        }
        Thread {
            val bytes = text.toByteArray(Charsets.UTF_8)
            val ok = runCatching {
                val stream = contentResolver.openOutputStream(uri, "wt") ?: error("no stream")
                stream.use { it.write(bytes) }
            }.isSuccess
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                val size = String.format(Locale.ROOT, "%.1f", bytes.size / 1024.0)
                // The diary gets the size and the kind of page, never what is in it.
                note(if (ok) "page sample saved: $kind, $size KB" else "page sample could not be written", null)
                if (!ok) {
                    Toast.makeText(this, "The file could not be written there.", Toast.LENGTH_LONG).show()
                    return@runOnUiThread
                }
                Dialogs.build(
                    this, palette,
                    title = "Sample saved",
                    message = "A plain text file of $size KB. Your user name was replaced by ${Sample.PLACEHOLDER}, and " +
                        "Reddit's keys, tokens and any email addresses were taken out. Ember has not sent it anywhere: " +
                        "share it yourself if you want to.",
                    positive = "Share",
                    onPositive = { shareSample(uri) },
                    negative = "Close"
                ).show()
            }
        }.start()
    }

    /** Hands the saved file to an app of your choosing. */
    private fun shareSample(uri: Uri) {
        val send = Intent(Intent.ACTION_SEND)
            .setType(Sample.MIME)
            .putExtra(Intent.EXTRA_STREAM, uri)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        send.clipData = ClipData.newRawUri("Ember page sample", uri)
        runCatching { startActivity(Intent.createChooser(send, "Share the sample")) }.onFailure {
            Toast.makeText(this, "No app on this phone can share the file. It is saved where you chose.", Toast.LENGTH_LONG).show()
        }
    }

    // ------------------------------------------------------------- lifecycle

    override fun onResume() {
        super.onResume()
        for (page in pages.values) page.web.onResume()
        viewer.onActivityResumed()
        login.onResume()
        skyLook.run()
        // Back in the app: a subreddit list the phone paused part-way carries on.
        subs.kick()
        updater.check(userAsked = false)
    }

    override fun onPause() {
        container.removeCallbacks(skyLook)
        viewer.onActivityPaused()
        login.onPause()
        // (The unseen helper page is never paused: a request of its own finishes if the phone lets it.)
        for (page in pages.values) page.web.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onDestroy() {
        // (A box may not outlive the screen it is on. What was written in it is kept.)
        feedback?.close()
        if (reads.onReadable === readsReadable) reads.onReadable = null
        updater.shutDown()
        subs.shutDown()
        helper.shutDown()
        login.shutDown()
        info.shutDown()
        viewer.onActivityDestroyed()
        menu.shutDown()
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
        const val URL_INBOX = "https://old.reddit.com/message/inbox/"
        const val YOUTUBE_APP = "com.google.android.youtube"

        const val SLOT_ALL = "all"
        const val SLOT_HOME = "home"
        const val SLOT_OTHER = "other"

        /** What a page needs to ask what was opened (see ReadAnswers): made up afresh each time the app starts. */
        private val READS_KEY = BigInteger(130, SecureRandom()).toString(36)

        /** The list of what was opened (see `reads`), and the one thread that writes its database. */
        @Volatile
        private var readsKept: ReadList? = null
        private val READS_WRITER = Executors.newSingleThreadExecutor()

        const val PREF_USERNAME = "username"
        const val PREF_CACHE_EPOCH = "cacheEpoch"
        const val PREF_DECORATIONS = "themeDecorations"
        const val PREF_BLUR_NSFW = "blurNsfw"
        const val PREF_FEED_LAYOUT = "feed_layout"
        const val PREF_THUMB_SIDE = "thumb_side"
        const val PREF_HIDE_READ = "hide_read"

        /** How far the feed's name and the line under it may grow together with the phone's letters. */
        const val TWO_LINES_MOST = 1.3f
        const val PREF_YOUTUBE = "youtube_links"
        const val PREF_FEEDBACK_DRAFT = "feedback_draft"

        /** Set once YouTube's and Google's terms have been shown and agreed to. */
        const val PREF_YOUTUBE_TERMS = "youtube_terms_agreed"
        const val YOUTUBE_TERMS = "https://www.youtube.com/t/terms"
        const val GOOGLE_PRIVACY = "https://policies.google.com/privacy"
        const val PREF_KINDS_OFF = "kindsOff"

        /** What was kept for the last account (saved feeds and posts) has still to be forgotten. */
        const val PREF_WIPE_DUE = "wipeDue"

        /** A logout was begun and the login has still to be removed from this phone. */
        const val PREF_LOGOUT_DUE = "logoutDue"

        /** Where the viewer keeps "videos start muted" (see MediaViewer). Part of "Export my setup". */
        const val PREF_MUTED = "viewerMuted"

        /**
         * Stands in for the user name in the rare case that Reddit confirms a login
         * without saying whose. Reddit's own address /user/me/ leads to your profile,
         * and the real name replaces this as soon as a page shows it.
         */
        const val NAME_UNKNOWN = "me"

        /** The name of the cookie Reddit gives a login. Only ever looked for by name. */
        const val LOGIN_COOKIE = "reddit_session"

        /** Where the restyle script runs: old Reddit, and Reddit's other pages (which it only colours). */
        val REDDIT_ORIGINS = setOf("https://reddit.com", "https://*.reddit.com")
        const val PREF_FAST_PAGES = "fastPages"
        const val PREF_THEME = "theme"

        /**
         * The bare page handed to the WebView for feeds, posts, profiles, search results
         * and the new post form. ember.js draws everything on it. The "viewport" part
         * says the page is as wide as the phone and is not to be zoomed.
         */
        const val FAST_PAGE_HTML = "<!DOCTYPE html><html class=\"ember-shell\"><head><meta charset=\"utf-8\">" +
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, minimum-scale=1, " +
            "maximum-scale=1, user-scalable=no\">" +
            "<title>reddit</title></head><body></body></html>"

        /** Feeds a fast page can show: Home, a subreddit (or several joined by +) and a multireddit, in any sort. */
        val FAST_FEED = Regex(
            "/(?:(?:r/[A-Za-z0-9_+]{2,300}|user/[A-Za-z0-9_-]{3,20}/m/[A-Za-z0-9_]{1,50})" +
                "(?:/(?:hot|new|rising|top|controversial|best))?/?" +
                "|(?:hot|new|rising|top|controversial|best)/?)?"
        )

        /** A post's own address, with or without a single comment picked out. */
        val FAST_POST = Regex(
            "/(?:(?:r|user|u)/[A-Za-z0-9_-]{2,24}/)?comments/[a-z0-9]{2,20}(?:/[^/]*)?(?:/[a-z0-9]{2,20})?/?"
        )

        /** A subreddit's "new post" address. ember.js draws Ember's own form on the fast page there. */
        val FAST_SUBMIT = Regex("/r/[A-Za-z0-9_]{2,24}/submit/?")

        /**
         * A person's profile and its lists: posts, comments, saved and so on. (Not a
         * multireddit, whose address also starts with a person's name: that is a feed.)
         */
        val FAST_USER = Regex(
            "/(?:user|u)/[A-Za-z0-9_-]{2,24}" +
                "(?:/(?:overview|submitted|comments|saved|upvoted|downvoted|hidden|gilded))?/?"
        )

        /** Search results: for all of Reddit, or inside one subreddit (or several joined by +). */
        val FAST_SEARCH = Regex("/search/?|/r/[A-Za-z0-9_+]{2,300}/search/?")

        /** The inbox and its lists: unread, messages, replies, mentions, sent. */
        val FAST_INBOX = Regex("/message/(?:inbox|unread|messages|comments|selfreply|mentions|sent)/?")

        /** Writing a new private message. ember.js draws Ember's own form there. */
        val FAST_COMPOSE = Regex("/message/compose/?")

        /** The kinds of screen Ember draws itself, in the words Diagnostics uses for them. */
        val KIND_WORDS = mapOf(
            "feed" to "feed", "post" to "post", "profile" to "profile", "search" to "search",
            "inbox" to "inbox", "submit" to "new post form", "compose" to "new message form"
        )

        /** The safety net: how much failing switches a kind of screen over, and for how long. */
        const val KIND_OFF_AT = 6
        const val KIND_OFF_MS = 6 * 60 * 60 * 1000L
        const val KIND_SCORE_AGE_MS = 30 * 60 * 1000L

        /** Two checks with Reddit of who is logged in are never closer together than this. */
        const val WHO_MIN_GAP_MS = 4_000L
        const val WHO_TIMEOUT_MS = 40_000L

        /** How long after a login before your subreddits are asked for, so r/all goes first. */
        const val SUBS_AFTER_LOGIN_MS = 2_500L

        /** What a Reddit username looks like. */
        val USER_NAME = Regex("[A-Za-z0-9_-]{2,24}")

        /** If a fast page has not said it is done after this long, it is counted as loaded anyway. */
        const val FAST_PAGE_TIMEOUT_MS = 25_000L

        /** How long after a fast page is in before checking that ember.js is running on it. */
        const val FAST_PAGE_WATCHDOG_MS = 4_000L

        /** The pull-to-refresh spinner never turns for longer than this. */
        const val REFRESH_TIMEOUT_MS = 12_000L

        /** Two refreshes you ask for are never sent closer together than this. */
        const val REFRESH_MIN_GAP_MS = 3_000L

        /** After Reddit says "too many requests", even a refresh you ask for waits this long. */
        const val REFRESH_HOLD_MS = 60_000L

        /** Added to a feed's address when the menu opens it. ember.js takes it off again; Reddit never sees it. */
        const val MENU_MARK = "#ember-menu"

        /** The same, but the feed starts afresh and the place kept for it is forgotten. */
        const val MENU_NEW_MARK = "#ember-menu-new"

        /** The most pictures the viewer takes from one gallery. */
        const val MAX_GALLERY = 60

        /** How many pictures of pages left behind each WebView keeps for the swipe back. */
        const val MAX_SHOTS = 3

        /** Hosts whose picture links open in the viewer, and what such a link ends in. */
        val PICTURE_HOSTS = setOf("i.redd.it", "preview.redd.it", "external-preview.redd.it", "i.imgur.com")
        val PICTURE_PATH = Regex("\\.(?:jpe?g|png|gif|webp)$", RegexOption.IGNORE_CASE)
        val PLAIN_FILE_NAME = Regex("[A-Za-z0-9]+\\.(?:jpe?g|png|gif|webp)", RegexOption.IGNORE_CASE)

        /** Raise this number to make every phone forget its remembered pages once. */
        const val CACHE_EPOCH = 1

        /** A feed sitting untouched at the top for this long is refreshed when you return. */
        const val FEED_MAX_AGE_MS = 15 * 60 * 1000L

        /** The inbox is refreshed when you return to it after this long. */
        const val INBOX_MAX_AGE_MS = 60 * 1000L

        /** How long after the first page arrives before Home is loaded in the background. */
        const val PRELOAD_DELAY_MS = 3_000L

        /** After Reddit says "too many requests", the app starts nothing by itself for this long. */
        const val SLOW_DOWN_MS = 10 * 60 * 1000L

        /** Ceiling on page loads the app starts by itself (not from your taps). */
        const val MAX_AUTOMATIC_LOADS_PER_MINUTE = 3

        /** The most of the subreddit panel's words (description, rules, links) the panel will take. */
        const val MAX_SIDE_HTML = 400_000

        /** What the subreddit panel's note may say about the rules (see InfoPanel.Info.rules). */
        val SIDE_RULE_STATES = setOf("loading", "list", "none", "failed", "slow")

        /** How long to wait for Reddit to answer Subscribe or Unsubscribe. */
        const val SUBSCRIBE_TIMEOUT_MS = 20_000L

        /**
         * How long a Subscribe or Unsubscribe made here outranks what an older page says.
         * The same goes for following or blocking a person.
         */
        const val LATELY_MS = 30 * 60 * 1000L

        /** How long to wait for Reddit to answer Follow, Unfollow, Block or Unblock. */
        const val USER_ACT_TIMEOUT_MS = 20_000L

        /** The most of a sentence from a page (why something about a person failed) the app will show. */
        const val MAX_USER_WORDS = 200

        /** Ways of sorting the Home feed, which appear as the first part of its address. */
        val HOME_SORTS = setOf("hot", "new", "rising", "controversial", "top", "gilded", "best")

        /** Other addresses for the same Reddit pages; links to these are moved to old Reddit. */
        val NEW_REDDIT_HOSTS = setOf(
            "reddit.com", "www.reddit.com", "new.reddit.com", "np.reddit.com",
            "m.reddit.com", "sh.reddit.com", "amp.reddit.com"
        )

        /** Paths that only work on new Reddit (login above all), so they are left alone. */
        const val SHARE_HOST = "www.reddit.com"
        private val SHARE_LINK = Regex("/(?:r|u|user)/[A-Za-z0-9_-]{2,24}/s/[A-Za-z0-9]{4,24}/?")

        /** Is this the path of one of Reddit's share links, which only new Reddit can follow? */
        fun isShareLink(path: String?): Boolean = path != null && SHARE_LINK.matches(path)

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

        // Asks ember.js to go to the top of what is on screen. It answers "moved", or
        // "top" when it was there already; a page without ember.js answers "no".
        const val TO_TOP_JS = """
            (function () {
              if (window.__ember && window.__ember.toTop) return window.__ember.toTop();
              return 'no';
            })();
        """

        /** How long a page may take to say that it has been told so before the step is taken anyway. */
        const val MENU_BACK_PATIENCE_MS = 300L

        /** Leaves word that the next step back is the menu's (see "menuBack" in ember.js). */
        const val MENU_BACK_JS =
            "(function () { try { if (location.hostname === '$OLD_HOST') sessionStorage.setItem('ember-menu-back', String(Date.now())); } catch (e) {} })();"

        /** Tells a feed that is still open that you have come to it again (see "feedAgain" in ember.js). */
        const val FEED_AGAIN_JS = "(function () { if (window.__ember && window.__ember.feedAgain) window.__ember.feedAgain(); })();"

        // Asks ember.js to refresh the post that is open over the feed. It answers "ok"
        // when it has started, and sends the note "refreshed" when it is done.
        const val REFRESH_POST_JS = """
            (function () {
              if (window.__ember && window.__ember.refreshPost && window.__ember.refreshPost()) return 'ok';
              return 'no';
            })();
        """
    }
}
