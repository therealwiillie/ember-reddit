package app.ember.reader

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.RippleDrawable
import android.text.Spanned
import android.text.TextUtils
import android.text.method.LinkMovementMethod
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.isVisible
import com.google.android.material.materialswitch.MaterialSwitch

/**
 * The Settings screen: a screen of its own that lies over the rest of the app.
 *
 * From the top: the theme, as one row that names the theme in use and opens the page
 * to choose another; the feed layout, with its two choices side by side (as further
 * down for YouTube links); and the list of subreddits kept out of r/all and Popular. Then
 * the app's other settings as plain rows, and at the foot the
 * version in use with a few words on what is new in it. The top bar matches every other screen: the menu button
 * on the left (the menu opens over Settings, by the button or by a swipe from the
 * left, and choosing anything in it leaves Settings), then the heading, and a cross
 * on the right that closes the screen. The phone's Back closes it too.
 *
 * Two of its rows open a page of their own over the settings. "Theme" (drawn by
 * ThemePicker) has an arrow back in the place of the menu button. Tapping a theme there
 * re-colours the whole app at once, this screen included, and the page stays as it is, so
 * that several can be tried. "What changed" (drawn by ChangesList) keeps the menu button
 * and the cross. From both the phone's Back leads to the settings again, or, when
 * "What changed" was opened by the note after an update, back to the page that note was on.
 *
 * Like everything else it is drawn in the chosen theme's colours, and it is simply
 * drawn again whenever those change.
 */
class SettingsScreen(
    private val context: Context,
    private val root: FrameLayout,
    private var theme: Theme,
    private val listener: Listener
) {

    /** The rows under the theme picker. (The feed layout and YouTube links have one for each of their two choices.) */
    enum class Action {
        DECORATIONS, LAYOUT_CARDS, LAYOUT_COMPACT, HIDDEN_FROM_ALL,
        UPDATES, WHAT_CHANGED, FEEDBACK, RELOAD_SUBREDDITS, CLEAR_CACHE, FAST_LOADING, BLUR_NSFW,
        YOUTUBE_APP, YOUTUBE_EMBER, YOUTUBE_TERMS, GOOGLE_PRIVACY, EXPORT_SETUP, IMPORT_SETUP,
        REDDIT_PREFERENCES, DIAGNOSTICS, SAVE_SAMPLE, LOG_OUT
    }

    /**
     * What the rows need to know to word themselves. With nobody logged in (the
     * login screen is showing underneath) the rows that need an account are left
     * out, and so is the menu button: there is no menu to open then.
     *
     * `whatsNew`: a few words on what is new in this version, shown under the
     * version number at the foot of the screen. Null to show nothing there.
     */
    data class State(
        /** "Ember", or "Ember Beta" for the app that tries versions first. */
        val name: String,
        val version: String,
        /** Do themes show what they have of their own besides colours? */
        val decorations: Boolean,
        /** In Ember Beta only: the build number in use, for the line at the top that says what this is. */
        val betaBuild: Int?,
        val fastLoading: Boolean,
        val loggedIn: Boolean,
        val blurNsfw: Boolean,
        val feedLayout: FeedLayout,
        /** How many subreddits this account keeps out of r/all and Popular. */
        val hiddenFromAll: Int,
        /** Where a link to a YouTube video opens. */
        val youTube: YouTubeChoice,
        val whatsNew: String? = null,
        /** Can a sample be saved of the page behind Settings? (Not of the inbox, messages, preferences or login.) */
        val sampleAllowed: Boolean = false
    )

    interface Listener {
        /** A theme's preview was tapped. */
        fun onThemeChosen(theme: Theme)

        /** One of the rows was tapped. */
        fun onSettingsAction(action: Action)

        /** Asked each time the screen is drawn. */
        fun settingsState(): State

        /** What the "What changed" page shows. Asked each time that page is drawn. */
        fun changesState(): ChangesList.State

        /** The screen has opened or closed. */
        fun onSettingsShown(open: Boolean)

        /** The menu button at the top left was tapped. */
        fun onSettingsMenuAsked()
    }

    private val density = context.resources.displayMetrics.density
    private val bar = LinearLayout(context)
    private val menuButton = FrameLayout(context)
    private val menuIcon = ImageView(context)
    private val menuDot = View(context)
    private val closeButton = ImageView(context)
    private val heading = TextView(context)
    private val scroller = ScrollView(context)
    private val content = LinearLayout(context)
    private val changesScroller = ScrollView(context)
    private val changesContent = LinearLayout(context)
    private val themes = ThemePicker(context, theme, { listener.settingsState().decorations }) { listener.onThemeChosen(it) }

    /** What is on screen: the settings themselves, or one of the two pages that lie over them. */
    private enum class Page { SETTINGS, THEMES, CHANGES }

    private var page = Page.SETTINGS

    /** Are there unread messages? Then the menu button has a dot. */
    private var unread = false

    /** Did "What changed" open by itself, from the note after an update? Then there are no settings behind it. */
    private var changesAlone = false

    /** What the keys of a keyboard went to before the page on top opened. They go there again afterwards. */
    private var focusBefore: View? = null

    val isOpen: Boolean get() = root.isVisible

    init {
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT

        // The menu button, laid out exactly like the one on the main screen.
        menuIcon.setImageResource(R.drawable.ic_menu)
        menuIcon.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        menuButton.addView(menuIcon, FrameLayout.LayoutParams(dp(24), dp(24), Gravity.CENTER))
        menuDot.visibility = View.GONE
        menuButton.addView(
            menuDot,
            FrameLayout.LayoutParams(dp(10), dp(10), Gravity.TOP or Gravity.END).apply {
                topMargin = dp(10)
                marginEnd = dp(12)
            }
        )
        menuButton.isClickable = true
        menuButton.isFocusable = true
        menuButton.setBackgroundResource(attr(android.R.attr.selectableItemBackgroundBorderless))
        // (On the page with the themes it is the arrow back: see drawBar.)
        menuButton.setOnClickListener { if (page == Page.THEMES) stepBack() else listener.onSettingsMenuAsked() }

        closeButton.setImageResource(R.drawable.ic_viewer_close)
        closeButton.scaleType = ImageView.ScaleType.CENTER
        closeButton.contentDescription = context.getString(R.string.settings_back)
        closeButton.setBackgroundResource(attr(android.R.attr.selectableItemBackgroundBorderless))
        closeButton.setOnClickListener { stepBack() }

        heading.maxLines = 1
        heading.ellipsize = TextUtils.TruncateAt.END
        heading.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
        heading.typeface = Typeface.DEFAULT_BOLD
        heading.gravity = Gravity.CENTER_VERTICAL

        bar.orientation = LinearLayout.HORIZONTAL
        bar.gravity = Gravity.CENTER_VERTICAL
        bar.addView(menuButton, LinearLayout.LayoutParams(dp(56), dp(48)))
        bar.addView(heading, LinearLayout.LayoutParams(0, dp(48), 1f))
        bar.addView(closeButton, LinearLayout.LayoutParams(dp(48), dp(48)).apply { marginEnd = dp(4) })

        content.orientation = LinearLayout.VERTICAL
        content.setPadding(0, 0, 0, dp(24))
        scroller.isVerticalScrollBarEnabled = false
        scroller.addView(content, FrameLayout.LayoutParams(fill, wrap))

        // "What changed" and the themes have pages of their own in the same place.
        changesContent.orientation = LinearLayout.VERTICAL
        changesContent.setPadding(0, 0, 0, dp(24))
        changesScroller.addView(changesContent, FrameLayout.LayoutParams(fill, wrap))
        changesScroller.visibility = View.GONE
        changesScroller.isFocusableInTouchMode = true
        changesScroller.defaultFocusHighlightEnabled = false
        val pages = FrameLayout(context)
        pages.addView(scroller, FrameLayout.LayoutParams(fill, fill))
        pages.addView(changesScroller, FrameLayout.LayoutParams(fill, fill))
        themes.view.visibility = View.GONE
        pages.addView(themes.view, FrameLayout.LayoutParams(fill, fill))

        val column = LinearLayout(context)
        column.orientation = LinearLayout.VERTICAL
        column.addView(bar, LinearLayout.LayoutParams(fill, dp(48)))
        column.addView(pages, LinearLayout.LayoutParams(fill, 0, 1f))
        root.addView(column, FrameLayout.LayoutParams(fill, fill))
        root.visibility = View.GONE
    }

    // ------------------------------------------------------------- from the app

    fun open() {
        // (Settings chosen in the menu while one of the pages over them is showing: the settings themselves.)
        if (isOpen && page == Page.SETTINGS) return
        leavePage()
        drawBar()
        draw()
        scroller.scrollTo(0, 0)
        show()
    }

    fun close() {
        if (!isOpen) return
        leavePage()
        root.visibility = View.GONE
        content.removeAllViews()
        listener.onSettingsShown(false)
    }

    /**
     * Opens "What changed": over the settings, from its row there, or by itself from
     * the note after an update.
     */
    fun openChanges() {
        if (page == Page.CHANGES) return
        leavePage()
        changesAlone = !isOpen
        drawChanges()
        changesScroller.scrollTo(0, 0)
        showPage(Page.CHANGES, changesScroller)
    }

    /** Opens the page with the themes, from its row in the settings. */
    private fun openThemes() {
        if (page == Page.THEMES) return
        leavePage()
        themes.open(theme)
        showPage(Page.THEMES, themes.view)
    }

    /** Puts one of the two pages over the settings. */
    private fun showPage(which: Page, view: View) {
        page = which
        drawBar()
        // (Before the settings are hidden: whatever in them had the keys loses them then.)
        focusBefore = root.rootView.findFocus()
        // The settings stay as they are underneath, scrolled to where they were.
        scroller.visibility = View.INVISIBLE
        view.visibility = View.VISIBLE
        // A page of Reddit may have the keyboard out, for a comment being written: here it would only be in the way.
        val keyboard = context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        keyboard.hideSoftInputFromWindow(root.windowToken, 0)
        show()
        // The keys of a real keyboard scroll this list from now on, and not the page behind it.
        view.requestFocus()
    }

    private fun show() {
        if (isOpen) return
        root.visibility = View.VISIBLE
        listener.onSettingsShown(true)
    }

    /** Puts the page on top away. The settings are underneath it, unless "What changed" was opened by itself. */
    private fun leavePage() {
        if (page == Page.SETTINGS) return
        page = Page.SETTINGS
        changesAlone = false
        scroller.visibility = View.VISIBLE
        // (A theme may have been chosen meanwhile: the row it was on is then another one.)
        focusBefore?.let { if (it.isAttachedToWindow) it.requestFocus() else scroller.requestFocus() }
        focusBefore = null
        changesScroller.visibility = View.GONE
        changesContent.removeAllViews()
        themes.view.visibility = View.GONE
        themes.clear()
    }

    /** The cross, the arrow, and Back: from a page to the settings it was opened from, else out of the screen. */
    private fun stepBack() {
        if (page == Page.SETTINGS || changesAlone) {
            close()
        } else {
            leavePage()
            drawBar()
        }
    }

    /** Back closes the screen, or the page on top of it. False when it was not open. */
    fun onBackPressed(): Boolean {
        if (!isOpen) return false
        stepBack()
        return true
    }

    /** Recolours the screen. Called whenever the theme changes, also by a tap on a preview here. */
    fun applyTheme(theme: Theme) {
        this.theme = theme
        if (isOpen) redraw()
    }

    /** Something a row shows has changed (fast loading, the login): word the rows again. */
    fun refresh() {
        if (isOpen) redraw()
    }

    /** Shows or hides the dot on the menu button that says you have unread messages. */
    fun setUnread(unread: Boolean) {
        this.unread = unread
        menuDot.isVisible = unread && page != Page.THEMES
    }

    /** Keeps the screen clear of the status bar and the gesture bar. */
    fun applyInsets(left: Int, top: Int, right: Int, bottom: Int) {
        root.setPadding(left, top, right, bottom)
    }

    // ----------------------------------------------------------------- drawing

    private fun dp(value: Int): Int = (value * density).toInt()

    /** The id of a drawable the app's theme names, such as the ripple under a finger. */
    private fun attr(id: Int): Int {
        val value = TypedValue()
        context.theme.resolveAttribute(id, value, true)
        return value.resourceId
    }

    /** Draws everything again where it is, without the page jumping back to the top. */
    private fun redraw() {
        drawBar()
        when (page) {
            Page.SETTINGS -> Unit
            Page.THEMES -> themes.recolour(theme)
            Page.CHANGES -> {
                val y = changesScroller.scrollY
                drawChanges()
                changesScroller.post { changesScroller.scrollTo(0, y) }
            }
        }
        // (Opened by the note after an update, "What changed" has no settings under it.)
        if (!changesAlone) {
            val y = scroller.scrollY
            draw()
            scroller.post { scroller.scrollTo(0, y) }
        }
    }

    /** The bar at the top, and the colour behind everything. */
    private fun drawBar() {
        val state = listener.settingsState()
        root.setBackgroundColor(theme.bg)
        val themesOpen = page == Page.THEMES
        // The space the menu button takes is kept, so the heading does not jump.
        menuButton.visibility = if (state.loggedIn || themesOpen) View.VISIBLE else View.INVISIBLE
        menuButton.contentDescription = context.getString(if (themesOpen) R.string.changes_back else R.string.open_menu)
        menuIcon.setImageResource(if (themesOpen) R.drawable.ic_back else R.drawable.ic_menu)
        menuIcon.imageTintList = ColorStateList.valueOf(theme.text)
        menuDot.background = Dialogs.dot(theme, density)
        menuDot.isVisible = unread && !themesOpen
        closeButton.isVisible = !themesOpen
        closeButton.imageTintList = ColorStateList.valueOf(theme.text)
        closeButton.contentDescription = context.getString(
            when {
                page != Page.CHANGES -> R.string.settings_back
                changesAlone -> R.string.changes_close
                else -> R.string.changes_back
            }
        )
        // (As the name of what is on screen in the app's own title bar.)
        heading.setTextColor(theme.title)
        heading.setText(
            when (page) {
                Page.SETTINGS -> R.string.menu_settings
                Page.THEMES -> R.string.settings_theme
                Page.CHANGES -> R.string.settings_what_changed
            }
        )
    }

    /** "What changed": every version of Ember, newest first. */
    private fun drawChanges() {
        changesContent.removeAllViews()
        ChangesList(context, theme).fill(changesContent, listener.changesState())
    }

    /** The settings themselves. */
    private fun draw() {
        val state = listener.settingsState()
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        content.removeAllViews()

        if (state.betaBuild != null) content.addView(betaLine(state.version, state.betaBuild))
        content.addView(sectionTitle("Look"))
        content.addView(themeRow())
        content.addView(
            row(
                "Theme decorations",
                if (state.decorations) "On: some themes have their own arrows, favourite sign and background"
                else "Off: plain arrows, stars and backgrounds in every theme",
                Action.DECORATIONS,
                switchOn = state.decorations
            )
        )
        content.addView(
            choiceRow(
                "Feed layout", "How posts look in feeds. Compact fits more of them on the screen.",
                listOf(FeedLayout.CARDS.title to Action.LAYOUT_CARDS, FeedLayout.COMPACT.title to Action.LAYOUT_COMPACT),
                chosen = state.feedLayout.ordinal
            )
        )
        if (state.loggedIn) {
            // (The list belongs to an account, like the favourites.)
            content.addView(
                row(
                    "Hidden from All",
                    when (state.hiddenFromAll) {
                        0 -> "None. Press and hold a post in r/all or Popular to hide its subreddit, or tap here to add one."
                        1 -> "1 subreddit is kept out of r/all and Popular"
                        else -> "${state.hiddenFromAll} subreddits are kept out of r/all and Popular"
                    },
                    Action.HIDDEN_FROM_ALL
                )
            )
        }

        // ---- everything else
        content.addView(divider())
        content.addView(sectionTitle("App"))
        content.addView(row("Check for updates", "You have ${state.name} ${state.version}", Action.UPDATES))
        content.addView(row("What changed", "Every version of Ember and what was new in it", Action.WHAT_CHANGED))
        content.addView(row("Send feedback", "Tell Ember's maker what you think. It is sent without your name.", Action.FEEDBACK))
        if (state.loggedIn) {
            content.addView(row("Reload my subreddit list", "Fetches your subscriptions, multireddits and icons again", Action.RELOAD_SUBREDDITS))
        }
        content.addView(
            row(
                "Clear cache",
                if (state.loggedIn) "Saved feeds, posts and pictures. What you have read is remembered for good, until you clear it here. " +
                    "Your login and favourites stay."
                else "Saved feeds, posts and pictures. Your login and favourites stay.",
                Action.CLEAR_CACHE
            )
        )
        content.addView(
            row(
                "Fast loading",
                if (state.fastLoading) "On: feeds and posts open from a saved copy first" else "Off: every page loads the old way",
                Action.FAST_LOADING,
                switchOn = state.fastLoading
            )
        )
        content.addView(
            row(
                "Blur NSFW thumbnails",
                if (state.blurNsfw) "On: blurred in feeds and on the post. A tap still opens the picture unblurred."
                else "Off: NSFW thumbnails show as they are, with a small NSFW label",
                Action.BLUR_NSFW,
                switchOn = state.blurNsfw
            )
        )
        content.addView(
            choiceRow(
                "YouTube links", youTubeWords(state.youTube),
                listOf(YouTubeChoice.APP.title to Action.YOUTUBE_APP, YouTubeChoice.EMBER.title to Action.YOUTUBE_EMBER),
                chosen = state.youTube.ordinal
            )
        )
        content.addView(row("Diagnostics", "Timings and recent events, to copy when something misbehaves", Action.DIAGNOSTICS))
        content.addView(
            row(
                "Save a sample of this page",
                if (state.sampleAllowed) "What Reddit sent for the page behind Settings, to a file you can share. " +
                    "Your name and login keys are taken out. Nothing is uploaded."
                else "Not available on this page",
                Action.SAVE_SAMPLE
            )
        )

        content.addView(divider())
        content.addView(sectionTitle("My setup"))
        content.addView(
            row(
                "Export my setup",
                "Saves your favourites, hidden subreddits, theme and app choices to one file. Never passwords or login details.",
                Action.EXPORT_SETUP
            )
        )
        content.addView(row("Import my setup", "Reads such a file and shows what it will change before changing it", Action.IMPORT_SETUP))

        if (state.loggedIn) {
            content.addView(divider())
            content.addView(sectionTitle("Reddit"))
            content.addView(row("Reddit preferences", "Reddit's own settings page", Action.REDDIT_PREFERENCES))
            content.addView(row("Log out of Reddit", "Back to the login screen. Saved feeds and your subreddit list are cleared.", Action.LOG_OUT))
        }

        // ---- the app's own mark, at the foot
        content.addView(divider())
        content.addView(about(state.version, state.whatsNew))
    }

    /**
     * The foot of the screen: the app's icon, as the launcher shows it, with its
     * name and the version in use, and under that what is new in that version
     * (`whatsNew`, when there are words for it).
     */
    private fun about(version: String, whatsNew: String?): View {
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        val column = LinearLayout(context)
        column.orientation = LinearLayout.VERTICAL
        column.gravity = Gravity.CENTER_HORIZONTAL
        column.setPadding(dp(20), dp(28), dp(20), dp(12))
        column.addView(
            ImageView(context).apply {
                setImageResource(R.mipmap.ic_launcher)
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            },
            LinearLayout.LayoutParams(dp(56), dp(56))
        )
        column.addView(
            TextView(context).apply {
                setText(R.string.app_name)
                setTextColor(theme.text)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
                typeface = Typeface.DEFAULT_BOLD
                gravity = Gravity.CENTER_HORIZONTAL
                setPadding(0, dp(10), 0, 0)
            },
            LinearLayout.LayoutParams(wrap, wrap)
        )
        column.addView(
            TextView(context).apply {
                // A version reads "1.6"; a build from before versions were numbered reads "build 120".
                text = if (version.firstOrNull()?.isDigit() == true) "Version $version" else version.replaceFirstChar { it.uppercase() }
                setTextColor(theme.muted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                gravity = Gravity.CENTER_HORIZONTAL
                setPadding(0, dp(2), 0, 0)
            },
            LinearLayout.LayoutParams(wrap, wrap)
        )
        if (whatsNew != null) {
            // What is new in this version, in as many lines as it takes (never cut short).
            column.addView(
                TextView(context).apply {
                    text = "New in $version: $whatsNew"
                    setTextColor(theme.muted)
                    setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                    gravity = Gravity.CENTER_HORIZONTAL
                    setLineSpacing(0f, 1.15f)
                    setPadding(0, dp(8), 0, 0)
                },
                LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, wrap)
            )
        }
        return column
    }

    /** At the very top in Ember Beta, and never in Ember: which of the two apps this is. */
    private fun betaLine(version: String, build: Int): View {
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        val line = LinearLayout(context)
        line.orientation = LinearLayout.VERTICAL
        line.background = Dialogs.pill(theme.accent, 14 * density)
        line.setPadding(dp(16), dp(12), dp(16), dp(13))
        line.addView(
            TextView(context).apply {
                text = "Beta \u00b7 $version (build $build)"
                setTextColor(theme.onAccent)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
                typeface = Typeface.DEFAULT_BOLD
            },
            LinearLayout.LayoutParams(wrap, wrap)
        )
        line.addView(
            TextView(context).apply {
                text = "A test version that may be broken. Ember itself is a separate app and is not changed by this one. What you do on Reddit here is real."
                setTextColor(theme.onAccent)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setLineSpacing(0f, 1.15f)
                setPadding(0, dp(3), 0, 0)
            },
            LinearLayout.LayoutParams(wrap, wrap)
        )
        line.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, wrap).apply {
            setMargins(dp(16), dp(14), dp(16), 0)
        }
        // (Read out as one thing.)
        line.isFocusable = true
        return line
    }

    private fun sectionTitle(text: String): View = TextView(context).apply {
        this.text = text
        setTextColor(theme.accent)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        typeface = Typeface.DEFAULT_BOLD
        setPadding(dp(20), dp(18), dp(20), dp(8))
    }

    private fun divider(): View = View(context).apply {
        setBackgroundColor(theme.line)
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, maxOf(1, dp(1))).apply {
            topMargin = dp(10)
        }
    }

    /** The row that stands for the theme: "Theme", the name of the one in use, and a small arrow. It opens the themes. */
    private fun themeRow(): View {
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        val words = LinearLayout(context)
        words.orientation = LinearLayout.VERTICAL
        words.addView(TextView(context).apply {
            setText(R.string.settings_theme)
            setTextColor(theme.text)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        })
        words.addView(TextView(context).apply {
            text = theme.name
            setTextColor(theme.muted)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(0, dp(2), 0, 0)
        })
        val arrow = ImageView(context).apply {
            setImageResource(R.drawable.ic_expand)
            imageTintList = ColorStateList.valueOf(theme.muted)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            // (The sign points down by itself.)
            rotation = -90f
        }

        val line = LinearLayout(context)
        line.orientation = LinearLayout.HORIZONTAL
        line.gravity = Gravity.CENTER_VERTICAL
        line.minimumHeight = dp(60)
        line.setPadding(dp(20), dp(10), dp(20), dp(10))
        line.setBackgroundResource(attr(android.R.attr.selectableItemBackground))
        line.isClickable = true
        line.isFocusable = true
        line.contentDescription = "Theme, ${theme.name}. Tap to choose another."
        line.addView(words, LinearLayout.LayoutParams(0, wrap, 1f))
        line.addView(arrow, LinearLayout.LayoutParams(dp(24), dp(24)).apply { marginStart = dp(12) })
        line.setOnClickListener { openThemes() }
        return line
    }

    /** What the row for YouTube links says: what the choice in use means, and for YouTube's own player whose terms go with it. */
    private fun youTubeWords(inUse: YouTubeChoice): CharSequence = when (inUse) {
        YouTubeChoice.APP -> "Where a YouTube video opens when you tap a link to it."
        YouTubeChoice.EMBER -> Dialogs.withLinks(
            "Videos play here in YouTube's own player, with its buttons and adverts. " +
                "YouTube's Terms of Service and Google's Privacy Policy apply.",
            "Terms of Service" to { listener.onSettingsAction(Action.YOUTUBE_TERMS) },
            "Privacy Policy" to { listener.onSettingsAction(Action.GOOGLE_PRIVACY) }
        )
    }

    /**
     * A setting with two choices: its title, a line of explanation, and the choices
     * side by side with the one in use filled in. They lie under the words, not beside
     * them, so that nothing is squeezed on a narrow phone or with large text. A choice
     * is tapped directly; the rest of the row does nothing.
     */
    private fun choiceRow(title: String, detail: CharSequence, choices: List<Pair<String, Action>>, chosen: Int): View {
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        val column = LinearLayout(context)
        column.orientation = LinearLayout.VERTICAL
        column.setPadding(dp(20), dp(10), dp(20), dp(10))
        column.addView(TextView(context).apply {
            text = title
            setTextColor(theme.text)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        })
        column.addView(TextView(context).apply {
            text = detail
            setTextColor(theme.muted)
            setLinkTextColor(theme.link)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            setPadding(0, dp(2), 0, 0)
            if (detail is Spanned) movementMethod = LinkMovementMethod.getInstance()
        })

        val pill = LinearLayout(context)
        pill.orientation = LinearLayout.HORIZONTAL
        pill.background = Dialogs.pill(theme.raised, 24 * density).apply { setStroke(maxOf(1, dp(1)), theme.line) }
        for ((index, choice) in choices.withIndex()) {
            // (Both halves as high as the higher one, should large letters need two lines.)
            pill.addView(choiceHalf(title, choice.first, choice.second, index == chosen), LinearLayout.LayoutParams(0, fill, 1f))
        }
        column.addView(pill, LinearLayout.LayoutParams(fill, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(10) })
        return column
    }

    /** One of the two choices: its name, on the accent colour when it is the one in use. */
    private fun choiceHalf(setting: String, name: String, action: Action, chosen: Boolean): View = TextView(context).apply {
        text = name
        setTextColor(if (chosen) theme.onAccent else theme.text)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        if (chosen) typeface = Typeface.DEFAULT_BOLD
        gravity = Gravity.CENTER
        maxLines = 2
        ellipsize = TextUtils.TruncateAt.END
        // The colour stops a little short of the edge, but the whole half can be tapped.
        minimumHeight = dp(48)
        val shape = InsetDrawable(Dialogs.pill(theme.accent, 20 * density), dp(4))
        val ink = if (chosen) theme.onAccent else theme.accent
        // For the one not in use the shape is not drawn: it only keeps the flash under a finger inside it.
        background = RippleDrawable(
            ColorStateList.valueOf(Themes.withAlpha(ink, 0.2f)), if (chosen) shape else null, if (chosen) null else shape
        )
        setPadding(dp(12), dp(6), dp(12), dp(6))
        isClickable = true
        isFocusable = true
        contentDescription = "$setting: $name, " + if (chosen) "selected" else "not selected"
        setOnClickListener { listener.onSettingsAction(action) }
    }

    /** One setting: a title, a line of explanation, and for a setting that is on or off a switch. */
    private fun row(title: String, detail: String?, action: Action, switchOn: Boolean? = null): View {
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        val words = LinearLayout(context)
        words.orientation = LinearLayout.VERTICAL
        words.addView(TextView(context).apply {
            text = title
            setTextColor(theme.text)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        })
        if (detail != null) {
            words.addView(TextView(context).apply {
                text = detail
                setTextColor(theme.muted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setPadding(0, dp(2), 0, 0)
            })
        }

        val line = LinearLayout(context)
        line.orientation = LinearLayout.HORIZONTAL
        line.gravity = Gravity.CENTER_VERTICAL
        line.minimumHeight = dp(60)
        line.setPadding(dp(20), dp(10), dp(20), dp(10))
        line.setBackgroundResource(attr(android.R.attr.selectableItemBackground))
        line.isClickable = true
        line.isFocusable = true
        line.addView(words, LinearLayout.LayoutParams(0, wrap, 1f))
        if (switchOn != null) {
            // The switch only shows the setting; the whole row is what you tap.
            val switch = MaterialSwitch(context)
            switch.isChecked = switchOn
            switch.isClickable = false
            switch.isFocusable = false
            Dialogs.styleSwitch(switch, theme)
            line.addView(switch, LinearLayout.LayoutParams(wrap, wrap).apply { marginStart = dp(12) })
        }
        line.setOnClickListener { listener.onSettingsAction(action) }
        return line
    }
}
