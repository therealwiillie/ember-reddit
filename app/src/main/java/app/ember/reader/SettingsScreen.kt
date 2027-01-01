package app.ember.reader

import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.RippleDrawable
import android.text.Spanned
import android.text.TextUtils
import android.text.method.LinkMovementMethod
import android.transition.AutoTransition
import android.transition.TransitionManager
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
 * From the top: the theme, as one row that names the theme in use; tapping it
 * drops open the picker (a small drawn preview of each theme: the one in use on
 * its own at the top, then the others in two groups, dark and light; tapping one
 * re-colours the whole app at once, this screen included, and folds the picker
 * away again). Under it is the feed layout, with its two choices side by side (as
 * further down for YouTube links), and
 * the list of subreddits kept out of r/all and Popular. Then
 * the app's other settings as plain rows, and at the foot the
 * version in use with a few words on what is new in it. The top bar matches every other screen: the menu button
 * on the left (the menu opens over Settings, by the button or by a swipe from the
 * left, and choosing anything in it leaves Settings), then the heading, and a cross
 * on the right that closes the screen. The phone's Back closes it too.
 *
 * "What changed" is a second page of the same screen (drawn by ChangesList). The
 * cross and Back lead from there to the settings again, or, when it was opened by
 * the note after an update, back to the page that note was on.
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
        LAYOUT_CARDS, LAYOUT_COMPACT, HIDDEN_FROM_ALL,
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
        val version: String,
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

    /** Is the theme picker dropped open? It is folded away each time Settings opens. */
    private var themesOpen = false

    /** Is "What changed" showing, in place of the settings themselves? */
    private var changesOpen = false

    /** Did "What changed" open by itself, from the note after an update? Then there are no settings behind it. */
    private var changesAlone = false

    /** What the keys of a keyboard went to before "What changed" opened. They go there again afterwards. */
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
        menuButton.contentDescription = context.getString(R.string.open_menu)
        menuButton.isClickable = true
        menuButton.isFocusable = true
        menuButton.setBackgroundResource(attr(android.R.attr.selectableItemBackgroundBorderless))
        menuButton.setOnClickListener { listener.onSettingsMenuAsked() }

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

        // "What changed" has a page of its own in the same place.
        changesContent.orientation = LinearLayout.VERTICAL
        changesContent.setPadding(0, 0, 0, dp(24))
        changesScroller.addView(changesContent, FrameLayout.LayoutParams(fill, wrap))
        changesScroller.visibility = View.GONE
        changesScroller.isFocusableInTouchMode = true
        changesScroller.defaultFocusHighlightEnabled = false
        val pages = FrameLayout(context)
        pages.addView(scroller, FrameLayout.LayoutParams(fill, fill))
        pages.addView(changesScroller, FrameLayout.LayoutParams(fill, fill))

        val column = LinearLayout(context)
        column.orientation = LinearLayout.VERTICAL
        column.addView(bar, LinearLayout.LayoutParams(fill, dp(48)))
        column.addView(pages, LinearLayout.LayoutParams(fill, 0, 1f))
        root.addView(column, FrameLayout.LayoutParams(fill, fill))
        root.visibility = View.GONE
    }

    // ------------------------------------------------------------- from the app

    fun open() {
        // (Settings chosen in the menu while "What changed" is showing: the settings themselves.)
        if (isOpen && !changesOpen) return
        leaveChanges()
        themesOpen = false
        drawBar()
        draw()
        scroller.scrollTo(0, 0)
        show()
    }

    fun close() {
        if (!isOpen) return
        leaveChanges()
        root.visibility = View.GONE
        content.removeAllViews()
        listener.onSettingsShown(false)
    }

    /**
     * Opens "What changed": over the settings, from its row there, or by itself from
     * the note after an update.
     */
    fun openChanges() {
        if (changesOpen) return
        changesAlone = !isOpen
        changesOpen = true
        drawBar()
        drawChanges()
        changesScroller.scrollTo(0, 0)
        // The settings stay as they are underneath, scrolled to where they were.
        scroller.visibility = View.INVISIBLE
        changesScroller.visibility = View.VISIBLE
        // A page may have the keyboard out, for a comment being written: here it would only be in the way.
        val keyboard = context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        keyboard.hideSoftInputFromWindow(root.windowToken, 0)
        show()
        // The keys of a real keyboard scroll this list from now on, and not the page behind it.
        focusBefore = root.rootView.findFocus()
        changesScroller.requestFocus()
    }

    private fun show() {
        if (isOpen) return
        root.visibility = View.VISIBLE
        listener.onSettingsShown(true)
    }

    /** Puts "What changed" away. The settings are underneath it, unless it was opened by itself. */
    private fun leaveChanges() {
        if (!changesOpen) return
        changesOpen = false
        changesAlone = false
        scroller.visibility = View.VISIBLE
        focusBefore?.takeIf { it.isAttachedToWindow }?.requestFocus()
        focusBefore = null
        changesScroller.visibility = View.GONE
        changesContent.removeAllViews()
    }

    /** The cross, and Back: from "What changed" to the settings it was opened from, else out of the screen. */
    private fun stepBack() {
        if (!changesOpen || changesAlone) {
            close()
        } else {
            leaveChanges()
            drawBar()
        }
    }

    /** Back closes the screen, or "What changed" on top of it. False when it was not open. */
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
        menuDot.isVisible = unread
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
        if (changesOpen) {
            val y = changesScroller.scrollY
            drawChanges()
            changesScroller.post { changesScroller.scrollTo(0, y) }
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
        // The space the menu button takes is kept, so the heading does not jump.
        menuButton.visibility = if (state.loggedIn) View.VISIBLE else View.INVISIBLE
        menuIcon.imageTintList = ColorStateList.valueOf(theme.text)
        closeButton.imageTintList = ColorStateList.valueOf(theme.text)
        menuDot.background = Dialogs.dot(theme, density)
        heading.setTextColor(theme.text)
        heading.setText(if (changesOpen) R.string.settings_what_changed else R.string.menu_settings)
        closeButton.contentDescription = context.getString(
            when {
                !changesOpen -> R.string.settings_back
                changesAlone -> R.string.changes_close
                else -> R.string.changes_back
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

        // ---- the theme: one row, with the previews folded away under it
        content.addView(sectionTitle("Look"))
        val picker = LinearLayout(context)
        picker.orientation = LinearLayout.VERTICAL
        picker.setPadding(0, dp(4), 0, dp(4))
        // First the theme in use, on its own; then the others, the dark ones and
        // the light ones each under a small heading of their own. (The one in use is
        // not shown a second time in its group.)
        val others = Themes.all.filter { it.id != theme.id }
        val groups = listOf(
            "In use" to listOf(theme),
            "Dark" to others.filter { !it.light },
            "Light" to others.filter { it.light }
        )
        for ((title, items) in groups) {
            if (items.isEmpty()) continue
            picker.addView(pickerHeading(title), LinearLayout.LayoutParams(fill, wrap))
            addThemeCells(picker, items)
        }
        picker.isVisible = themesOpen
        content.addView(themeRow(picker))
        content.addView(picker, LinearLayout.LayoutParams(fill, wrap))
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
        content.addView(row("Check for updates", "You have Ember ${state.version}", Action.UPDATES))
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

    /** The small arrow at the end of the Theme row. It points down while the picker is folded, up while it is open. */
    private var themeArrow: ImageView? = null

    /**
     * The row that stands for the theme: "Theme", the name of the one in use, and a
     * small arrow. Tapping it drops the previews open underneath, or folds them away.
     */
    private fun themeRow(picker: View): View {
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        val words = LinearLayout(context)
        words.orientation = LinearLayout.VERTICAL
        words.addView(TextView(context).apply {
            text = "Theme"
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
            rotation = if (themesOpen) 180f else 0f
        }
        themeArrow = arrow

        val line = LinearLayout(context)
        line.orientation = LinearLayout.HORIZONTAL
        line.gravity = Gravity.CENTER_VERTICAL
        line.minimumHeight = dp(60)
        line.setPadding(dp(20), dp(10), dp(20), dp(10))
        line.setBackgroundResource(attr(android.R.attr.selectableItemBackground))
        line.isClickable = true
        line.isFocusable = true
        line.contentDescription = "Theme, ${theme.name}. " + if (themesOpen) "Tap to fold the list away." else "Tap to choose another."
        line.addView(words, LinearLayout.LayoutParams(0, wrap, 1f))
        line.addView(arrow, LinearLayout.LayoutParams(dp(24), dp(24)).apply { marginStart = dp(12) })
        line.setOnClickListener {
            themesOpen = !themesOpen
            line.contentDescription = "Theme, ${theme.name}. " + if (themesOpen) "Tap to fold the list away." else "Tap to choose another."
            slideThemes(picker)
        }
        return line
    }

    /** Folds the picker away (after the theme already in use was tapped in it). */
    private fun foldThemes(picker: View) {
        themesOpen = false
        slideThemes(picker)
    }

    /** Shows or hides the picker to match [themesOpen], with the rows below it sliding to make room. */
    private fun slideThemes(picker: View) {
        TransitionManager.beginDelayedTransition(content, AutoTransition().setDuration(180))
        picker.isVisible = themesOpen
        themeArrow?.animate()?.rotation(if (themesOpen) 180f else 0f)?.setDuration(180)?.start()
    }

    /**
     * A small heading inside the picker ("In use", "Dark", "Light"): like the
     * screen's other headings, but a little smaller and in the quieter colour, so
     * the previews stay what catches the eye. Lined up with the previews' edges.
     */
    private fun pickerHeading(text: String): View = TextView(context).apply {
        this.text = text
        setTextColor(theme.muted)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
        typeface = Typeface.DEFAULT_BOLD
        setPadding(dp(20), dp(10), dp(20), dp(2))
    }

    /**
     * Adds previews of these themes to the picker, two to a row, every preview the
     * same width whatever the group. An odd number leaves the last row half empty,
     * not stretched, so the one theme in use is as big as all the others.
     */
    private fun addThemeCells(picker: LinearLayout, items: List<Theme>) {
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        var pair: LinearLayout? = null
        for ((index, item) in items.withIndex()) {
            if (index % 2 == 0) {
                val started = LinearLayout(context)
                started.orientation = LinearLayout.HORIZONTAL
                started.setPadding(dp(14), 0, dp(14), 0)
                picker.addView(started, LinearLayout.LayoutParams(fill, wrap))
                pair = started
            }
            pair?.addView(themeCell(item) { foldThemes(picker) }, LinearLayout.LayoutParams(0, wrap, 1f))
        }
        if (items.size % 2 == 1) pair?.addView(View(context), LinearLayout.LayoutParams(0, 1, 1f))
    }

    /** One theme in the picker: its drawn preview with its name underneath. `onSame` runs when the theme in use is tapped. */
    private fun themeCell(item: Theme, onSame: () -> Unit): View {
        val chosen = item.id == theme.id
        val cell = LinearLayout(context)
        cell.orientation = LinearLayout.VERTICAL
        cell.setPadding(dp(6), dp(6), dp(6), dp(8))
        cell.isClickable = true
        cell.isFocusable = true
        cell.contentDescription = item.name + if (chosen) ", chosen" else ""
        cell.setOnClickListener {
            if (item.id != theme.id) {
                // The new theme is put on, and the screen is drawn again with the picker folded.
                themesOpen = false
                listener.onThemeChosen(item)
            } else {
                onSame()
            }
        }

        cell.addView(
            ThemePreview(context, item, chosen, outline = theme.accent, tick = theme.onAccent, edge = theme.line),
            LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(96))
        )
        val name = TextView(context).apply {
            text = item.name
            setTextColor(if (chosen) theme.accent else theme.text)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f)
            if (chosen) typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER_HORIZONTAL
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            setPadding(0, dp(6), 0, 0)
        }
        cell.addView(name, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
        return cell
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

    /**
     * A small drawing of a post card in one theme's colours: the page, a card on it,
     * a label in the accent, lines standing for the title, the secondary text and a
     * link, a divider, and the two vote arrows in the upvote and downvote colours.
     * The chosen theme is ringed in the accent of the theme in use and ticked.
     */
    private class ThemePreview(
        context: Context,
        private val item: Theme,
        private val chosen: Boolean,
        private val outline: Int,
        private val tick: Int,
        private val edge: Int
    ) : View(context) {

        private val d = context.resources.displayMetrics.density
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val box = RectF()
        private val path = Path()

        private fun fill(color: Int) {
            paint.style = Paint.Style.FILL
            paint.color = color
        }

        private fun stroke(color: Int, width: Float) {
            paint.style = Paint.Style.STROKE
            paint.strokeWidth = width
            paint.color = color
        }

        /** A line with rounded ends, standing for a line of text. */
        private fun bar(canvas: Canvas, left: Float, top: Float, width: Float, height: Float, color: Int) {
            fill(color)
            box.set(left, top, left + width, top + height)
            canvas.drawRoundRect(box, height / 2, height / 2, paint)
        }

        /** A vote arrow: a triangle on a short stem, pointing up or down. */
        private fun arrow(canvas: Canvas, centreX: Float, centreY: Float, up: Boolean, color: Int) {
            val s = 5f * d
            val way = if (up) -1f else 1f
            path.reset()
            path.moveTo(centreX, centreY + way * s)
            path.lineTo(centreX - s, centreY)
            path.lineTo(centreX - s * 0.4f, centreY)
            path.lineTo(centreX - s * 0.4f, centreY - way * s * 0.8f)
            path.lineTo(centreX + s * 0.4f, centreY - way * s * 0.8f)
            path.lineTo(centreX + s * 0.4f, centreY)
            path.lineTo(centreX + s, centreY)
            path.close()
            fill(color)
            canvas.drawPath(path, paint)
        }

        override fun onDraw(canvas: Canvas) {
            val w = width.toFloat()
            val h = height.toFloat()
            if (w <= 0f || h <= 0f) return
            val ring = 2.5f * d
            val radius = 12f * d

            // The page.
            fill(item.bg)
            box.set(ring, ring, w - ring, h - ring)
            canvas.drawRoundRect(box, radius, radius, paint)

            // The card on it.
            val cardLeft = ring + 8f * d
            val cardRight = w - ring - 8f * d
            val cardTop = ring + 9f * d
            val cardBottom = h - ring - 9f * d
            box.set(cardLeft, cardTop, cardRight, cardBottom)
            fill(item.card)
            canvas.drawRoundRect(box, 7f * d, 7f * d, paint)
            stroke(item.line, d)
            canvas.drawRoundRect(box, 7f * d, 7f * d, paint)

            val left = cardLeft + 9f * d
            val inner = cardRight - cardLeft - 18f * d
            var y = cardTop + 8f * d
            // A label in the accent, then the small print beside it.
            bar(canvas, left, y, 26f * d, 7f * d, item.accent)
            bar(canvas, left + 32f * d, y + 1.5f * d, inner * 0.32f, 4f * d, item.muted)
            // The title, in two lines.
            y += 14f * d
            bar(canvas, left, y, inner, 5f * d, item.text)
            y += 9f * d
            bar(canvas, left, y, inner * 0.62f, 5f * d, item.text)
            // A link.
            y += 10f * d
            bar(canvas, left, y, inner * 0.44f, 4f * d, item.link)
            // A divider, then the votes: up, the score, down.
            y += 9f * d
            fill(item.line)
            canvas.drawRect(cardLeft + d, y, cardRight - d, y + maxOf(1f, d), paint)
            val votesY = (y + cardBottom) / 2f + 0.5f * d
            arrow(canvas, left + 5f * d, votesY, true, item.up)
            bar(canvas, left + 15f * d, votesY - 2f * d, 14f * d, 4f * d, item.muted)
            arrow(canvas, left + 39f * d, votesY, false, item.down)

            // The edge: a hairline, so that a black theme shows up on a black screen,
            // or a ring in the accent with a tick when this is the theme in use.
            box.set(ring / 2, ring / 2, w - ring / 2, h - ring / 2)
            if (chosen) {
                stroke(outline, ring)
                canvas.drawRoundRect(box, radius + ring / 2, radius + ring / 2, paint)
                val cx = w - ring - 13f * d
                val cy = ring + 13f * d
                fill(outline)
                canvas.drawCircle(cx, cy, 9f * d, paint)
                stroke(tick, 2f * d)
                paint.strokeCap = Paint.Cap.ROUND
                paint.strokeJoin = Paint.Join.ROUND
                path.reset()
                path.moveTo(cx - 4f * d, cy + 0.3f * d)
                path.lineTo(cx - 1.2f * d, cy + 3f * d)
                path.lineTo(cx + 4.2f * d, cy - 2.8f * d)
                canvas.drawPath(path, paint)
            } else {
                box.set(ring, ring, w - ring, h - ring)
                stroke(edge, d)
                canvas.drawRoundRect(box, radius, radius, paint)
            }
        }
    }
}
