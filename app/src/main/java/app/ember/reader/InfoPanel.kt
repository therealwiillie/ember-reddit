package app.ember.reader

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.view.View
import android.view.ViewGroup
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import androidx.core.view.isVisible
import com.google.android.material.button.MaterialButton
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * The slide-out panel on the right: about the subreddit on screen.
 *
 * From the top: the subreddit's icon, its name (with an NSFW tag where that
 * applies) and its one-line title; how many members it has, how many are online
 * and when it was made; a Subscribe or Unsubscribe button with a star beside it
 * (the same favourites as the stars in the menu); under it "Hide from All", which
 * keeps the subreddit out of r/all and Popular, or lets it back in; then, in a small page of its
 * own, the short description with the full sidebar text folded under "More", the
 * subreddit's rules in a folding "Rules" section, and links to its wiki, its
 * moderators, and a message to them.
 *
 * ember.js sends all of it (the note "side"). Inside a subreddit's feed the first
 * of it comes from the side column Reddit already sends with the page, so nothing
 * is loaded for that. The rest (title, icon, numbers, both descriptions) is asked
 * for the first time the panel is opened: one small request, kept for a day. The
 * rules are asked for only when the Rules section is first opened, and kept for a
 * day too. Anything Reddit does not give is simply left out.
 *
 * The small page cannot run scripts or fetch anything. Its two folding sections
 * open and shut by a mark this class puts on the page's body, so the page is drawn
 * again (at the same place) when one is tapped. The icon is not part of it: it is
 * fetched here, only while the panel is out, unless the menu already has it.
 *
 * On a person's profile the same panel shows the person instead (UserPanel). The
 * two keep their views side by side inside the panel, and the app shows one set or
 * the other; the panel's background, painted here, lies behind both.
 */
class InfoPanel(
    private val context: Context,
    private val panel: View,
    private var theme: Theme,
    private val listener: Listener
) {

    interface Listener {
        /** The button was pressed. Nothing changes on screen until Reddit has answered. */
        fun onSubscribeAsked(subreddit: String, subscribe: Boolean)

        /** A link inside the description, or one of the links under it, was tapped. */
        fun onPanelLink(uri: Uri)

        /** The Rules section was opened (or "Try again" tapped) and the rules are not in yet. */
        fun onRulesAsked(subreddit: String)

        /** Is this subreddit one of the starred favourites? */
        fun isFavourite(subreddit: String): Boolean

        /** Which of them it is, from 0, in the order they were made; -1 when it is none. */
        fun favouritePlace(subreddit: String): Int

        /** The star was tapped: make it a favourite, or stop it being one. */
        fun onFavouriteAsked(subreddit: String, favourite: Boolean)

        /** Is this subreddit kept out of r/all and Popular? */
        fun isHiddenFromAll(subreddit: String): Boolean

        /** "Hide from All" or "Show in All" was tapped. */
        fun onHideFromAllAsked(subreddit: String, hide: Boolean)

        /** The menu's own picture for this subreddit, when it has one ready (null otherwise). */
        fun savedIcon(subreddit: String): Bitmap?
    }

    data class Info(
        val subreddit: String,
        val members: String,
        val online: String,
        val subscribed: Boolean,
        val loggedIn: Boolean,
        /** The page below the button, ready to show (see sidePanelHtml in ember.js). */
        val html: String,
        /** Only the name is known so far; the rest is asked for when the panel is opened. */
        val partial: Boolean = false,
        /** Reddit's details (about.json) are in. Until they are, opening the panel asks for them. */
        val about: Boolean = false,
        val title: String = "",
        /** The address of the subreddit's icon, exactly as Reddit gave it. */
        val icon: String = "",
        /** "Created 12 Mar 2021", or "". */
        val created: String = "",
        val nsfw: Boolean = false,
        /** The rules: "" not asked yet, "loading", "list", "none", "failed" or "slow". */
        val rules: String = ""
    )

    private val name: TextView = panel.findViewById(R.id.info_name)
    private val title: TextView = panel.findViewById(R.id.info_title)
    private val nsfw: TextView = panel.findViewById(R.id.info_nsfw)
    private val icon: ImageView = panel.findViewById(R.id.info_icon)
    private val numbers: TextView = panel.findViewById(R.id.info_numbers)
    private val button: MaterialButton = panel.findViewById(R.id.info_subscribe)
    private val star: ImageView = panel.findViewById(R.id.info_star)
    private val hide: MaterialButton = panel.findViewById(R.id.info_hide)
    private val holder: FrameLayout = panel.findViewById(R.id.info_text)

    private val density = context.resources.displayMetrics.density

    private var web: WebView? = null
    private var shown: Info? = null
    private var drawnText: String? = null

    /** Which of the two folding sections are open. Both start shut for each subreddit. */
    private var moreOpen = false
    private var rulesOpen = false

    /** The rules have been asked for and nothing has come back yet. */
    private var rulesWaiting = false

    /** Where the small page was scrolled to before it was drawn again; put back once it is. */
    private var scrollAfterDraw = 0

    /** Is the panel out (or on its way out)? The icon is only fetched then. */
    private var out = false

    // The icons fetched for the panel: a few, in memory only.
    private val main = Handler(Looper.getMainLooper())
    private val iconWorker: ExecutorService = Executors.newSingleThreadExecutor()
    private val icons = LruCache<String, Bitmap>(24)
    private val iconsLoading = HashSet<String>()
    private val iconsFailed = HashSet<String>()
    private var stopped = false
    private val userAgent: String by lazy {
        runCatching { WebSettings.getDefaultUserAgent(context) }.getOrDefault("Mozilla/5.0 (Linux; Android) Ember")
    }

    /** The subreddit a Subscribe or Unsubscribe request is under way for, if any. */
    var waitingFor: String? = null
        private set

    init {
        button.setOnClickListener {
            val info = shown ?: return@setOnClickListener
            if (waitingFor != null || !info.loggedIn) return@setOnClickListener
            waitingFor = info.subreddit
            drawButton(info)
            listener.onSubscribeAsked(info.subreddit, !info.subscribed)
        }
        star.setOnClickListener {
            val info = shown ?: return@setOnClickListener
            if (!info.loggedIn) return@setOnClickListener
            listener.onFavouriteAsked(info.subreddit, !listener.isFavourite(info.subreddit))
            drawStar(info)
        }
        hide.setOnClickListener {
            val info = shown ?: return@setOnClickListener
            if (!info.loggedIn) return@setOnClickListener
            listener.onHideFromAllAsked(info.subreddit, !listener.isHiddenFromAll(info.subreddit))
            drawHide(info)
        }
        nsfw.text = "NSFW"
        applyTheme(theme)
    }

    /** Recolours the panel. Called once at the start and again whenever the theme changes. */
    fun applyTheme(theme: Theme) {
        this.theme = theme
        panel.background = Dialogs.panelBackground(theme, hairlineOnRight = false, density = density)
        name.setTextColor(theme.text)
        title.setTextColor(theme.muted)
        numbers.setTextColor(theme.muted)
        nsfw.setTextColor(theme.danger)
        nsfw.background = Dialogs.pill(theme.dangerSoft, 6 * density)
        button.rippleColor = ColorStateList.valueOf(Themes.withAlpha(theme.text, 0.12f))
        hide.rippleColor = button.rippleColor
        hide.setTextColor(theme.text)
        hide.backgroundTintList = ColorStateList.valueOf(theme.raised)
        web?.setBackgroundColor(theme.bg)
        // The words are a small page of their own, so they are drawn again in the new colours.
        drawnText = null
        shown?.let {
            drawButton(it)
            drawStar(it)
            drawHide(it)
            drawText(it)
        }
    }

    /** Fills the panel in. Cheap to call again with the same subreddit. */
    fun show(info: Info) {
        val before = shown
        if (before == null || !before.subreddit.equals(info.subreddit, ignoreCase = true)) {
            // Another subreddit: its sections start shut, at the top.
            moreOpen = false
            rulesOpen = false
            rulesWaiting = false
        }
        // An answer about the rules (whatever it says) has come.
        if (info.rules.isNotEmpty()) rulesWaiting = false
        shown = info
        name.text = "r/${info.subreddit}"
        title.text = info.title
        title.isVisible = info.title.isNotBlank()
        nsfw.isVisible = info.nsfw
        val counts = ArrayList<String>()
        if (info.members.isNotBlank()) counts += "${info.members} members"
        if (info.online.isNotBlank()) counts += "${info.online} online"
        val lines = ArrayList<String>()
        if (counts.isNotEmpty()) lines += counts.joinToString("  ·  ")
        if (info.created.isNotBlank()) lines += info.created
        numbers.text = lines.joinToString("\n")
        numbers.visibility = if (lines.isEmpty()) View.GONE else View.VISIBLE
        drawButton(info)
        drawStar(info)
        drawHide(info)
        drawIcon(info)
        drawText(info)
        askForRulesIfOpen()
    }

    /**
     * The panel has come out (true) or gone away (false). Coming out, the star and
     * "Hide from All" are brought up to date (they may have been changed elsewhere
     * meanwhile), the icon is
     * fetched if it is still missing, and the rules are asked for if their section
     * was left open.
     */
    fun setOut(value: Boolean) {
        if (value == out) return
        out = value
        if (!value) {
            // Opening the panel again asks again for rules that never came.
            rulesWaiting = false
            return
        }
        val info = shown ?: return
        drawStar(info)
        drawHide(info)
        drawIcon(info)
        askForRulesIfOpen()
    }

    /** Reddit has answered (or never did): the button can be pressed again. */
    fun doneWaiting() {
        waitingFor = null
        shown?.let { drawButton(it) }
    }

    private fun drawButton(info: Info) {
        val waiting = waitingFor != null
        val joins = !info.subscribed
        button.text = when {
            !info.loggedIn -> "Log in to subscribe"
            waiting && joins -> "Subscribing…"
            waiting -> "Unsubscribing…"
            joins -> "Subscribe"
            else -> "Unsubscribe"
        }
        button.isEnabled = info.loggedIn && !waiting
        // The accent invites you in; once you have joined, the button goes quiet.
        val filled = info.loggedIn && joins && !waiting
        button.backgroundTintList = ColorStateList.valueOf(if (filled) theme.accent else theme.raised)
        button.setTextColor(if (filled) theme.onAccent else if (button.isEnabled) theme.text else theme.muted)
    }

    private fun drawStar(info: Info) {
        // Favourites belong to an account: with nobody logged in there is nothing to star.
        star.isVisible = info.loggedIn
        val starred = listener.isFavourite(info.subreddit)
        star.setImageDrawable(Dialogs.favourite(star.context, theme, starred, listener.favouritePlace(info.subreddit)))
        star.imageTintList = ColorStateList.valueOf(if (starred) theme.accent else theme.muted)
        star.contentDescription =
            if (starred) "r/${info.subreddit} is a favourite. Tap to take it out of your favourites."
            else "Tap to make r/${info.subreddit} a favourite."
    }

    /** "Hide from All", or "Show in All" for a subreddit that is hidden. The list belongs to an account, like the stars. */
    private fun drawHide(info: Info) {
        hide.isVisible = info.loggedIn
        val hidden = listener.isHiddenFromAll(info.subreddit)
        hide.text = if (hidden) "Show in All" else "Hide from All"
        hide.contentDescription =
            if (hidden) "r/${info.subreddit} is kept out of r/all and Popular. Tap to show it there again."
            else "Keep r/${info.subreddit} out of r/all and Popular."
    }

    /**
     * The icon: the menu's own copy when it has one, else one fetched here. Fetching
     * only happens while the panel is out, only from Reddit's picture servers, and
     * each address at most once (a failed one is not tried again while the app runs).
     */
    private fun drawIcon(info: Info) {
        val address = info.icon
        val ready = listener.savedIcon(info.subreddit) ?: (if (address.isNotEmpty()) icons.get(address) else null)
        if (ready != null) {
            icon.setImageBitmap(ready)
            icon.isVisible = true
            return
        }
        icon.setImageDrawable(null)
        icon.isVisible = false
        if (!out || stopped || address.isEmpty() || !mayFetchIcon(address)) return
        if (address in iconsLoading || address in iconsFailed) return
        iconsLoading += address
        val agent = userAgent
        val size = (44 * density).toInt().coerceIn(48, 240)
        iconWorker.execute {
            val picture = runCatching { IconStore.download(address, agent)?.let { IconStore.round(it, size) } }.getOrNull()
            main.post {
                iconsLoading -= address
                if (stopped) return@post
                if (picture == null) {
                    iconsFailed += address
                    return@post
                }
                icons.put(address, picture)
                val now = shown
                if (now != null && now.icon == address) {
                    icon.setImageBitmap(picture)
                    icon.isVisible = true
                }
            }
        }
    }

    /** Only https, and only from the servers Reddit keeps its pictures on. */
    private fun mayFetchIcon(address: String): Boolean {
        val uri = runCatching { Uri.parse(address) }.getOrNull() ?: return false
        val host = uri.host?.lowercase(Locale.ROOT) ?: return false
        if (uri.scheme != "https") return false
        return ICON_HOSTS.any { host == it || host.endsWith(".$it") }
    }

    /** The Rules section is open and nothing is in it yet: ask for the rules, once. */
    private fun askForRulesIfOpen() {
        val info = shown ?: return
        if (!out || !rulesOpen || rulesWaiting || info.rules.isNotEmpty()) return
        rulesWaiting = true
        listener.onRulesAsked(info.subreddit)
    }

    /** A tap on "More", on "Rules" or on "Try again" in the small page. */
    private fun onControl(what: String) {
        val info = shown ?: return
        when (what) {
            "more" -> moreOpen = !moreOpen
            "rules" -> rulesOpen = !rulesOpen
            "rules-retry" -> {
                rulesOpen = true
                if (!rulesWaiting) {
                    rulesWaiting = true
                    listener.onRulesAsked(info.subreddit)
                }
            }
            else -> return
        }
        drawText(info)
        askForRulesIfOpen()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun drawText(info: Info) {
        val body = info.html.ifBlank {
            if (info.partial) "<p class=\"quiet\">Loading…</p>"
            else "<p class=\"quiet\">This subreddit has no description.</p>"
        }
        val marks = bodyMarks(moreOpen, rulesOpen)
        val key = info.subreddit + "\n" + marks + "\n" + body
        if (key == drawnText) return
        val view = web ?: WebView(context).also { created ->
            created.setBackgroundColor(theme.bg)
            created.settings.apply {
                // Words only: no scripts, and nothing is fetched from anywhere.
                javaScriptEnabled = false
                blockNetworkLoads = true
                allowFileAccess = false
                allowContentAccess = false
                textZoom = 100
                // The text is not to be zoomed, by pinching or by a double tap.
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
            }
            created.isVerticalScrollBarEnabled = false
            created.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    val url = request.url
                    // The page's own controls ("More", "Rules", "Try again") have an
                    // address of their own kind; every other link opens like a link.
                    if (url.scheme == CONTROL_SCHEME) onControl(url.schemeSpecificPart.orEmpty())
                    else listener.onPanelLink(url)
                    return true
                }

                override fun onPageFinished(view: WebView, url: String?) {
                    val y = scrollAfterDraw
                    if (y > 0) view.post { view.scrollTo(0, y) }
                }

                // The phone stopped the process that web views run in: this one is of no
                // use any more. The words are here in the app, so they are drawn in a new one.
                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    main.post {
                        if (web !== view) return@post
                        web = null
                        drawnText = null
                        runCatching {
                            holder.removeView(view)
                            view.destroy()
                        }
                        if (!stopped && out) shown?.let { drawText(it) }
                    }
                    return true
                }
            }
            val fill = ViewGroup.LayoutParams.MATCH_PARENT
            holder.addView(created, FrameLayout.LayoutParams(fill, fill))
            web = created
        }
        // The same subreddit drawn again (a section opened, the rules came): stay at the same place.
        val sameSubreddit = drawnText?.substringBefore('\n')?.equals(info.subreddit, ignoreCase = true) == true
        scrollAfterDraw = if (sameSubreddit) view.scrollY else 0
        drawnText = key
        view.loadDataWithBaseURL(
            "https://old.reddit.com/r/${info.subreddit}/", panelPage(theme, body, marks), "text/html", "utf-8", null
        )
    }

    fun shutDown() {
        stopped = true
        iconWorker.shutdownNow()
        main.removeCallbacksAndMessages(null)
        web?.let {
            holder.removeView(it)
            it.destroy()
        }
        web = null
    }

    companion object {
        /** The address kind of the small page's own controls: ember-panel:more, ember-panel:rules… */
        const val CONTROL_SCHEME = "ember-panel"

        /** Where a subreddit's icon may be fetched from. */
        private val ICON_HOSTS = listOf("redditmedia.com", "redd.it", "redditstatic.com")

        /** The marks on the small page's body that open its folding sections. */
        fun bodyMarks(moreOpen: Boolean, rulesOpen: Boolean): String =
            listOfNotNull(
                if (moreOpen) "ember-more-open" else null,
                if (rulesOpen) "ember-rules-open" else null
            ).joinToString(" ")

        /**
         * The whole small page: the theme's colours, then `body` (made by ember.js,
         * already made safe there). Written out here because this page stands alone:
         * it cannot see ember.css. The colours are given under the same names ember.css
         * uses, which is what the panel's own part of the page (from ember.js) is
         * written against.
         */
        fun panelPage(theme: Theme, body: String, marks: String): String {
            val bg = Themes.css(theme.bg)
            val text = Themes.css(theme.text)
            val muted = Themes.css(theme.muted)
            val line = Themes.css(theme.line)
            val raised = Themes.css(theme.raised)
            val link = Themes.css(theme.link)
            return "<!DOCTYPE html><html><head><meta charset=\"utf-8\">" +
                "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, minimum-scale=1, " +
                "maximum-scale=1, user-scalable=no\">" +
                "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'\">" +
                "<style>" +
                ":root{color-scheme:" + (if (theme.light) "light" else "dark") +
                ";--bg:$bg;--text:$text;--muted:$muted;--line:$line;--raised:$raised;--link:$link" +
                ";--accent:" + Themes.css(theme.accent) + ";--on-accent:" + Themes.css(theme.onAccent) +
                ";--danger:" + Themes.css(theme.danger) + ";--danger-soft:" + Themes.css(theme.dangerSoft) + "}" +
                "html,body{background:$bg;color:$text;margin:0}" +
                "body{font:15px/1.5 Roboto,'Noto Sans',sans-serif;padding:4px 16px 28px;overflow-wrap:anywhere;" +
                "-webkit-tap-highlight-color:transparent}" +
                "a{color:$link;text-decoration:none}" +
                "p{margin:0 0 10px}" +
                "h1,h2,h3,h4,h5,h6{font-size:15px;line-height:1.35;margin:18px 0 6px;color:$text}" +
                "ul,ol{margin:0 0 10px;padding-left:22px}" +
                "blockquote{margin:0 0 10px;padding:2px 0 2px 10px;border-left:3px solid $line;color:$muted}" +
                "pre,code{background:$raised;border-radius:6px;font-size:13px}" +
                "pre{padding:10px;overflow-x:auto}" +
                "table{display:block;overflow-x:auto;max-width:100%;border-collapse:collapse;margin:0 0 10px}" +
                "th,td{border:1px solid $line;padding:5px 8px}" +
                "hr{border:0;height:1px;background:$line;margin:14px 0}" +
                "img{max-width:100%;height:auto}" +
                ".quiet{color:$muted}" +
                "</style></head><body class=\"$marks\">" + body + "</body></html>"
        }
    }
}
