package app.ember.reader

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.net.Uri
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import com.google.android.material.button.MaterialButton

/**
 * The slide-out panel on the right: about the subreddit on screen.
 *
 * From the top: the subreddit's name, how many members it has and how many are
 * online, a Subscribe or Unsubscribe button, then the description its moderators
 * wrote (which is where most subreddits keep their rules).
 *
 * Inside a subreddit's feed everything shown comes from the side column Reddit
 * already sends with the page, which ember.js passes on, so opening the panel
 * loads nothing. On a post opened from somewhere else (r/all, Home) only the
 * subreddit's name is known; the rest is asked for (one small request, kept for a
 * day) the first time the panel is opened there.
 * The description is drawn in a small page of its own that cannot run scripts or
 * fetch anything.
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

        /** A link inside the description was tapped. */
        fun onPanelLink(uri: Uri)
    }

    data class Info(
        val subreddit: String,
        val members: String,
        val online: String,
        val subscribed: Boolean,
        val loggedIn: Boolean,
        val html: String,
        /** Only the name is known so far; the rest is asked for when the panel is opened. */
        val partial: Boolean = false
    )

    private val name: TextView = panel.findViewById(R.id.info_name)
    private val numbers: TextView = panel.findViewById(R.id.info_numbers)
    private val button: MaterialButton = panel.findViewById(R.id.info_subscribe)
    private val holder: FrameLayout = panel.findViewById(R.id.info_text)

    private val density = context.resources.displayMetrics.density

    private var web: WebView? = null
    private var shown: Info? = null
    private var drawnText: String? = null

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
        applyTheme(theme)
    }

    /** Recolours the panel. Called once at the start and again whenever the theme changes. */
    fun applyTheme(theme: Theme) {
        this.theme = theme
        panel.background = Dialogs.panelBackground(theme, hairlineOnRight = false, density = density)
        name.setTextColor(theme.text)
        numbers.setTextColor(theme.muted)
        button.rippleColor = ColorStateList.valueOf(Themes.withAlpha(theme.text, 0.12f))
        web?.setBackgroundColor(theme.bg)
        // The description is a small page of its own, so it is drawn again in the new colours.
        drawnText = null
        shown?.let {
            drawButton(it)
            drawText(it)
        }
    }

    /** Fills the panel in. Cheap to call again with the same subreddit. */
    fun show(info: Info) {
        shown = info
        name.text = "r/${info.subreddit}"
        val parts = ArrayList<String>()
        if (info.members.isNotBlank()) parts += "${info.members} members"
        if (info.online.isNotBlank()) parts += "${info.online} online"
        numbers.text = parts.joinToString("  ·  ")
        numbers.visibility = if (parts.isEmpty()) View.GONE else View.VISIBLE
        drawButton(info)
        drawText(info)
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

    @SuppressLint("SetJavaScriptEnabled")
    private fun drawText(info: Info) {
        val key = info.subreddit + "\n" + info.html
        if (key == drawnText) return
        drawnText = key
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
                    listener.onPanelLink(request.url)
                    return true
                }
            }
            val fill = ViewGroup.LayoutParams.MATCH_PARENT
            holder.addView(created, FrameLayout.LayoutParams(fill, fill))
            web = created
        }
        val body = info.html.ifBlank {
            if (info.partial) "<p class=\"quiet\">Loading…</p>"
            else "<p class=\"quiet\">This subreddit has no description.</p>"
        }
        val page = pageStart(theme) + body +
            "<p class=\"more\"><a href=\"/r/${info.subreddit}/about/rules\">Rules page</a></p></body></html>"
        view.loadDataWithBaseURL("https://old.reddit.com/r/${info.subreddit}/", page, "text/html", "utf-8", null)
    }

    fun shutDown() {
        web?.let {
            holder.removeView(it)
            it.destroy()
        }
        web = null
    }

    /**
     * The top of the description's page, in the theme's colours. They are written
     * out here because this page stands alone: it cannot see ember.css.
     */
    private fun pageStart(theme: Theme): String {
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
            ":root{color-scheme:" + (if (theme.light) "light" else "dark") + "}" +
            "html,body{background:$bg;color:$text;margin:0}" +
            "body{font:15px/1.5 Roboto,'Noto Sans',sans-serif;padding:4px 16px 28px;overflow-wrap:anywhere}" +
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
            ".more{margin-top:18px;padding-top:14px;border-top:1px solid $line}" +
            "</style></head><body>"
    }
}
