package app.ember.reader

import android.content.Context
import android.content.SharedPreferences
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.text.Editable
import android.text.TextWatcher
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.BaseAdapter
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.view.isVisible
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * The slide-out menu on the left, the app's only navigation.
 *
 * From the top: three buttons (Inbox, Profile, Settings), a box that filters the
 * list and jumps to any subreddit by name, then the list itself: Defaults (All,
 * Home, Popular), Multireddits (only when you have some), Favourites (filled star)
 * and Subscriptions (hollow star, A to Z). Tapping one of those four titles folds
 * its section away, and tapping it again opens it; a small arrow shows which.
 * Pressing and holding a star moves a subreddit between the last two; a quick tap
 * on a star does nothing. Each subreddit shows its own icon when it has one (see
 * IconStore), and otherwise its first letter on a coloured disc.
 *
 * Favourites, multireddits, the subscription list and which sections you left
 * folded are kept in the app's own settings on the phone, so they are still there
 * after an update. Favourites are kept for each Reddit account separately (see
 * setAccount), so one account's stars never show under another.
 *
 * While your subreddits are being fetched (SubsLoader), a line with a turning
 * circle says so under "Subscriptions"; if that fails, the same line says why in
 * plain words and a tap on it tries again (see setStatus).
 */
class SideMenu(
    private val context: Context,
    private val panel: View,
    private val prefs: SharedPreferences,
    private var theme: Theme,
    private val listener: Listener
) {

    enum class Action { INBOX, PROFILE, SETTINGS }

    /** One of your multireddits: the name to show and its address on Reddit. */
    data class Multi(val name: String, val path: String)

    interface Listener {
        /** A feed was chosen. `key` is "all", "home", "popular" or "r/name" in small letters. */
        fun onFeedChosen(key: String, subreddit: String?)

        /** A multireddit was chosen. `path` is its address, such as /user/you/m/name/. */
        fun onMultiChosen(key: String, path: String)
        fun onActionChosen(action: Action)

        /** You pulled down inside the menu to reload your subscriptions. */
        fun onRefreshAsked()
    }

    /** What the line about loading your subreddits says. */
    enum class StatusKind { NONE, LOADING, FAILED, EMPTY }

    data class Status(val kind: StatusKind, val text: String = "")

    private sealed class Row {
        /** The line about loading your subreddits: a turning circle, or why it failed (tap to retry). */
        data class Loading(val text: String, val turning: Boolean) : Row()

        /** A section's title. `section` is its fixed name, for remembering that it is folded. */
        data class Header(val title: String, val section: String, val folded: Boolean) : Row()
        data class Hint(val text: String) : Row()

        /** `star`: null for none, true for a favourite, false for a plain subscription. */
        data class Feed(
            val key: String,
            val label: String,
            val subreddit: String?,
            val icon: Int,
            val star: Boolean?,
            val multiPath: String? = null,
            /** Which of your favourites it is, from 0, in the order you made them; -1 for none. */
            val place: Int = -1
        ) : Row()
    }

    private val inflater = LayoutInflater.from(context)
    private val search: EditText = panel.findViewById(R.id.menu_search)
    private val refresh: SwipeRefreshLayout = panel.findViewById(R.id.menu_refresh)
    private val list: ListView = panel.findViewById(R.id.menu_list)
    private var inboxDot: View? = null
    private val actionIcons = ArrayList<ImageView>()
    private val actionLabels = ArrayList<TextView>()
    private val density = context.resources.displayMetrics.density

    /** The sections you have folded away, by their fixed names. */
    private var folded: Set<String> =
        (prefs.getStringSet(PREF_FOLDED, null) ?: emptySet()).filter { it in SECTIONS }.toSet()

    /** Subreddit names as Reddit spells them. */
    private var subscriptions: List<String> = readNames(PREF_SUBSCRIPTIONS)
    private var account: String? = null
    private var favourites: List<String> = emptyList()
    private var status = Status(StatusKind.NONE)
    private var multis: List<Multi> = readMultis()

    private var currentKey: String? = null
    private var loggedIn = false
    private var rows: List<Row> = emptyList()
    private val adapter = RowAdapter()

    // ---- keeping the list's place
    //
    // The list keeps its place while the app is open: when the menu is pulled out
    // again it is where you left it. Only in memory: after the app has been closed
    // altogether it starts at the top again.
    //
    // Android's list, when its rows change, keeps the same row NUMBER at the top.
    // That is not good enough here: starring a subreddit adds a row to Favourites,
    // above, and every row below moves one down, so the list would seem to jump.
    // So each row has a lasting name (its section and its own key, such as
    // "subscriptions/r/pics", see keyOf), and whenever the rows are built again the
    // row that was at the top is found again by that name and put back at the
    // same height on the screen. If that row is gone (it was just starred, or it is
    // no longer in your subscriptions) the nearest row that is still there takes
    // its place.

    /**
     * Where the list was: the lasting names of the rows at the time (`keys`), the
     * number of the row at the top of what showed (`first`), and how far down from
     * the list's top edge each row on screen began, from that one on (`tops`).
     */
    private class Place(val keys: List<String>, val first: Int, val tops: IntArray)

    /** The lasting name of each row in [rows], in the same order. */
    private var rowKeys: List<String> = emptyList()

    /** What the search box held when the rows were last built ("" for the full list). */
    private var shownQuery = ""

    /** The place in the full list before you began typing in the box, to go back to when it is emptied. */
    private var placeBeforeSearch: Place? = null

    /**
     * The place the list has been asked to go to and has not drawn yet. Asked for
     * again in the meantime (the rows are often built twice in a row, say the
     * account and then its subscriptions), this is the place that counts, because
     * the rows on screen still belong to the list before.
     */
    private var placeAsked: Place? = null

    /** The subreddits' own icons, kept on the phone. */
    private val icons = IconStore(context, prefs) { redrawRows() }

    init {
        addActions(panel.findViewById(R.id.menu_actions))
        list.adapter = adapter
        // Once the list has been laid out again, the place it was asked to go to is
        // where it is: from then on the rows on screen tell where it is.
        list.viewTreeObserver.addOnGlobalLayoutListener {
            if (!list.isLayoutRequested) placeAsked = null
        }
        applyTheme(theme)

        refresh.setOnRefreshListener { listener.onRefreshAsked() }

        search.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) = rebuild()
        })
        // The keyboard's Go key opens the subreddit you typed.
        search.setOnEditorActionListener { _, actionId, _ ->
            val name = typedName()
            if (actionId == EditorInfo.IME_ACTION_GO && name != null) {
                listener.onFeedChosen("r/" + name.lowercase(Locale.ROOT), name)
                true
            } else {
                false
            }
        }
        rebuild()
    }

    // ------------------------------------------------------------- from the app

    /** Recolours the whole menu. Called once at the start and again whenever the theme changes. */
    fun applyTheme(theme: Theme) {
        this.theme = theme
        panel.background = Dialogs.panelBackground(theme, hairlineOnRight = true, density = density, ground = true)
        search.background = Dialogs.pill(theme.raised, 22 * density)
        Dialogs.styleInput(search, theme)
        // The box has a shape of its own, so it needs no underline.
        search.backgroundTintList = null
        refresh.setColorSchemeColors(theme.accent)
        refresh.setProgressBackgroundColorSchemeColor(theme.bar)
        for (icon in actionIcons) icon.imageTintList = ColorStateList.valueOf(theme.text)
        for (label in actionLabels) label.setTextColor(theme.muted)
        inboxDot?.background = Dialogs.dot(theme, density)
        redrawRows()
    }

    fun subscriptionCount(): Int = subscriptions.size

    fun setSubscriptions(names: List<String>) {
        subscriptions = names.distinctBy { it.lowercase(Locale.ROOT) }
        writeNames(PREF_SUBSCRIPTIONS, subscriptions)
        rebuild()
    }

    fun subscriptionNames(): List<String> = subscriptions

    fun multiCount(): Int = multis.size

    fun iconCount(): Int = icons.count()

    /** Icon addresses that came with the subscription list: subreddit name to address. */
    fun setIcons(addresses: Map<String, String>) = icons.update(addresses)

    /** Forgets every icon (the account changed, or the cache was cleared). */
    fun clearIcons() = icons.clear()

    fun shutDown() = icons.shutDown()

    fun setMultis(list: List<Multi>) {
        multis = list.filter { MULTI_PATH.matches(it.path) && it.name.isNotBlank() }
            .distinctBy { it.path.lowercase(Locale.ROOT) }
        val array = JSONArray()
        for (multi in multis) array.put(JSONObject().put("name", multi.name).put("path", multi.path))
        prefs.edit().putString(PREF_MULTIS, array.toString()).apply()
        rebuild()
    }

    /** Which feed is on screen, so its row can be shown in orange. */
    fun setCurrent(key: String?) {
        if (key == currentKey) return
        currentKey = key
        redrawRows()
    }

    fun setLoggedIn(value: Boolean) {
        if (value == loggedIn) return
        loggedIn = value
        rebuild()
    }

    /**
     * Whose menu this is. Favourites are kept under the account's name, so each
     * account has its own. The stars kept by versions of Ember from before that
     * (one list for everyone) are handed to the first account that logs in.
     */
    fun setAccount(name: String?) {
        val key = name?.lowercase(Locale.ROOT)
        if (key == account) return
        account = key
        if (key == null) {
            favourites = emptyList()
        } else {
            if (!prefs.contains(favouritesPref(key)) && prefs.contains(PREF_FAVOURITES)) {
                prefs.edit()
                    .putString(favouritesPref(key), prefs.getString(PREF_FAVOURITES, null))
                    .remove(PREF_FAVOURITES)
                    .apply()
            }
            favourites = readNames(favouritesPref(key))
        }
        rebuild()
    }

    /** The line under "Subscriptions" about loading your subreddits. */
    fun setStatus(value: Status) {
        if (value == status) return
        status = value
        rebuild()
    }

    /** Every account's favourites, by account name in small letters (for "Export my setup"). */
    fun favouritesByAccount(): Map<String, List<String>> {
        val out = LinkedHashMap<String, List<String>>()
        for (name in prefs.all.keys.sorted()) {
            if (!name.startsWith(FAVOURITES_PREFIX)) continue
            val who = name.removePrefix(FAVOURITES_PREFIX)
            if (ACCOUNT_NAME.matches(who)) out[who] = readNames(name)
        }
        return out
    }

    /** Replaces one account's favourites (from "Import my setup"). */
    fun setFavouritesFor(who: String, names: List<String>) {
        val key = who.lowercase(Locale.ROOT)
        if (!ACCOUNT_NAME.matches(key)) return
        val clean = names.filter { SUBREDDIT_NAME.matches(it) }.distinctBy { it.lowercase(Locale.ROOT) }.take(MAX_FAVOURITES)
        writeNames(favouritesPref(key), clean)
        if (key == account) {
            favourites = clean
            rebuild()
        }
    }

    /** Is this subreddit starred? (For the star in the subreddit panel.) */
    fun isFavourite(name: String): Boolean = favourites.any { it.equals(name, ignoreCase = true) }

    /** Which of your favourites it is, from 0, in the order you made them; -1 when it is none. */
    fun favouritePlace(name: String): Int = favourites.indexOfFirst { it.equals(name, ignoreCase = true) }

    /** Stars or unstars a subreddit from the subreddit panel: the very same stars as here. */
    fun setFavourite(name: String, on: Boolean) {
        if (account == null || !SUBREDDIT_NAME.matches(name) || on == isFavourite(name)) return
        toggleFavourite(name)
    }

    /** The menu's own picture for a subreddit, when it has one ready (for the subreddit panel). */
    fun savedIcon(name: String): android.graphics.Bitmap? = icons.icon(name)

    fun foldedSections(): Set<String> = folded

    fun setFoldedSections(names: Set<String>) {
        folded = names.filter { it in SECTIONS }.toSet()
        prefs.edit().putStringSet(PREF_FOLDED, HashSet(folded)).apply()
        rebuild()
    }

    fun setUnread(unread: Boolean) {
        inboxDot?.isVisible = unread
    }

    fun setRefreshing(value: Boolean) {
        refresh.isRefreshing = value
    }

    /**
     * Called when the menu slides shut: empty the search box and put the keyboard away.
     *
     * The list is left where it was, so the menu opens again at the same place.
     * (It used to be sent back to its top here, with list.setSelection(0). The menu
     * slides shut each time a subreddit is chosen in it, so every time you pulled it
     * out again it was back at the top, however far down you had scrolled.) Emptying
     * the box brings back the place you were at before you typed (see rebuild).
     */
    fun onClosed() {
        if (search.text.isNotEmpty()) search.setText("")
        search.clearFocus()
        val keyboard = context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        keyboard.hideSoftInputFromWindow(search.windowToken, 0)
    }

    // ------------------------------------------------------------ the buttons

    private fun addActions(row: ViewGroup) {
        val actions = listOf(
            Triple(Action.INBOX, R.drawable.ic_nav_inbox, R.string.menu_inbox),
            Triple(Action.PROFILE, R.drawable.ic_nav_profile, R.string.menu_profile),
            Triple(Action.SETTINGS, R.drawable.ic_settings, R.string.menu_settings)
        )
        for ((action, icon, label) in actions) {
            val button = inflater.inflate(R.layout.menu_action, row, false)
            val picture = button.findViewById<ImageView>(R.id.action_icon)
            val words = button.findViewById<TextView>(R.id.action_label)
            picture.setImageResource(icon)
            words.setText(label)
            actionIcons += picture
            actionLabels += words
            button.contentDescription = context.getString(label)
            button.setOnClickListener { listener.onActionChosen(action) }
            if (action == Action.INBOX) inboxDot = button.findViewById(R.id.action_dot)
            row.addView(button)
        }
    }

    // --------------------------------------------------------------- the list

    /** The subreddit name typed into the box, or null if it could not be one. */
    private fun typedName(): String? {
        val text = search.text.toString().trim().removePrefix("/").removePrefix("r/")
        return if (SUBREDDIT_NAME.matches(text)) text else null
    }

    private fun subredditRow(name: String, favourite: Boolean) =
        Row.Feed("r/" + name.lowercase(Locale.ROOT), name, name, 0, favourite, place = if (favourite) favouritePlace(name) else -1)

    private fun rebuild() {
        val favouriteKeys = favourites.map { it.lowercase(Locale.ROOT) }.toSet()
        val byName = compareBy<String> { it.lowercase(Locale.ROOT) }
        val favouriteRows = favourites.sortedWith(byName).map { subredditRow(it, true) }
        val otherRows = subscriptions
            .filter { it.lowercase(Locale.ROOT) !in favouriteKeys }
            .sortedWith(byName)
            .map { subredditRow(it, false) }
        val defaults = listOf(
            Row.Feed("all", "All", null, R.drawable.ic_nav_all, null),
            Row.Feed("home", "Home", null, R.drawable.ic_nav_home, null),
            Row.Feed("popular", "Popular", null, R.drawable.ic_popular, null)
        )

        val multiRows = multis.sortedBy { it.name.lowercase(Locale.ROOT) }.map {
            Row.Feed(multiKey(it.path), it.name, null, 0, null, it.path)
        }

        val query = search.text.toString().trim().removePrefix("/").removePrefix("r/")
        // Where the list is now, before its rows change: in the full list, the row at
        // the top of what shows; while search results show, the place from before you typed.
        val before = if (shownQuery.isEmpty()) currentPlace() else placeBeforeSearch
        val result = ArrayList<Row>()
        val keys = ArrayList<String>()
        if (query.isEmpty()) {
            // A section's title is always there; its rows only while it is not folded away.
            fun section(name: String, title: String, content: List<Row>) {
                val isFolded = name in folded
                val header = Row.Header(title, name, isFolded)
                result += header
                keys += keyOf(header, name)
                if (!isFolded) {
                    result += content
                    for (row in content) keys += keyOf(row, name)
                }
            }
            section(SECTION_DEFAULTS, "Defaults", defaults)
            if (multiRows.isNotEmpty()) section(SECTION_MULTIS, "Multireddits", multiRows)
            if (favouriteRows.isNotEmpty()) section(SECTION_FAVOURITES, "Favourites", favouriteRows)
            // The line about loading comes first, so it is seen without scrolling.
            val loading: List<Row> = when (status.kind) {
                StatusKind.LOADING -> listOf(Row.Loading(status.text.ifBlank { "Loading your subreddits…" }, true))
                StatusKind.FAILED -> listOf(Row.Loading(status.text + " Tap here to try again.", false))
                else -> emptyList()
            }
            val hint = if (otherRows.isNotEmpty() || status.kind == StatusKind.LOADING) {
                emptyList()
            } else {
                listOf(
                    Row.Hint(
                        when {
                            !loggedIn -> "Log in to see your subreddits here."
                            subscriptions.isNotEmpty() -> "Every subreddit you follow is a favourite."
                            status.kind == StatusKind.EMPTY -> "You haven't joined any subreddits yet."
                            status.kind == StatusKind.FAILED -> "Your subreddits are not loaded yet."
                            else -> "Pull down to load your subreddits."
                        }
                    )
                )
            }
            section(SECTION_SUBSCRIPTIONS, "Subscriptions", loading + otherRows + hint)
        } else {
            // Typing in the box: a row to jump straight there, then whatever matches.
            val typed = typedName()
            if (typed != null) {
                result += Row.Feed("r/" + typed.lowercase(Locale.ROOT), "Go to r/$typed", typed, R.drawable.ic_go, null)
            }
            val matches = (defaults + multiRows + favouriteRows + otherRows)
                .filter { it.label.contains(query, ignoreCase = true) }
            result += matches
            if (typed == null && matches.isEmpty()) result += Row.Hint("Nothing matches.")
            // (Search results are never found again by name, so they share one made-up section.)
            for (row in result) keys += keyOf(row, SECTION_SEARCH)
        }
        rows = result
        rowKeys = keys
        // (Any place asked for before is in `before` now, if it still counts.)
        placeAsked = null
        adapter.notifyDataSetChanged()

        val wasSearching = shownQuery.isNotEmpty()
        val queryChanged = query != shownQuery
        shownQuery = query
        if (query.isEmpty()) {
            // The full list: back to where it was (also when the search box has just
            // been emptied: then that is the place from before you typed).
            placeBeforeSearch = null
            if (before != null) goBackTo(before)
        } else {
            // You began typing: the place in the full list is kept for later.
            if (!wasSearching) placeBeforeSearch = before
            // New words in the box: the results are shown from their top.
            if (queryChanged) {
                placeAsked = null
                list.setSelection(0)
            }
        }
    }

    /** The lasting name of a row: its section and what it is ("favourites/r/pics", "header/defaults"). */
    private fun keyOf(row: Row, section: String): String = when (row) {
        is Row.Header -> "header/" + row.section
        is Row.Hint -> "$section/hint"
        is Row.Loading -> "$section/loading"
        is Row.Feed -> section + "/" + row.key
    }

    /**
     * Draws the same rows again (a new colour, an icon that has arrived, another
     * feed in orange). Android's list keeps its place by itself for that, except in
     * one moment: if the rows have just been built again and the list has been
     * sent to its place but has not drawn it yet, it would forget that place and
     * go back to the row number it showed before. So the place is asked for again.
     */
    private fun redrawRows() {
        adapter.notifyDataSetChanged()
        val asked = placeAsked ?: return
        if (list.isLayoutRequested && asked.tops.isNotEmpty()) {
            list.setSelectionFromTop(asked.first, asked.tops[0] - list.paddingTop)
        }
    }

    /**
     * Where the list is right now, or null when it has no rows on screen (it has
     * never been laid out). If it has been sent somewhere and has not drawn that yet,
     * that is where it is.
     */
    private fun currentPlace(): Place? {
        placeAsked?.let { if (list.isLayoutRequested) return it }
        val count = list.childCount
        val first = list.firstVisiblePosition
        if (count == 0 || first < 0 || first >= rowKeys.size) return null
        val tops = IntArray(count) { list.getChildAt(it)?.top ?: 0 }
        return Place(rowKeys, first, tops)
    }

    /**
     * Puts the list back at a place it was: the row that was at the top of what
     * showed goes back to the same height on the screen, wherever it is in the
     * rows now. If it is gone, the nearest row that is still there is used: first
     * the one just below it, then the one just above, then two below, and so on.
     * That one goes back to the height it had, if it was on screen; if not, to the
     * height of the row at the top.
     */
    private fun goBackTo(place: Place) {
        if (place.tops.isEmpty() || rowKeys.isEmpty()) return
        val now = HashMap<String, Int>(rowKeys.size * 2)
        for ((index, key) in rowKeys.withIndex()) if (key !in now) now[key] = index
        val old = place.keys
        var distance = 0
        while (place.first + distance < old.size || place.first - distance >= 0) {
            val tries = if (distance == 0) listOf(place.first) else listOf(place.first + distance, place.first - distance)
            for (was in tries) {
                if (was < 0 || was >= old.size) continue
                val position = now[old[was]] ?: continue
                val onScreen = was - place.first
                val top = if (onScreen in place.tops.indices) place.tops[onScreen] else place.tops[0]
                // (The height is counted from inside the list's padding.)
                list.setSelectionFromTop(position, top - list.paddingTop)
                placeAsked = Place(rowKeys, position, intArrayOf(top))
                return
            }
            distance++
        }
    }

    /** Folds a section away, or opens it again, and remembers which. */
    private fun toggleSection(name: String) {
        folded = if (name in folded) folded - name else folded + name
        // A fresh set each time: Android must not be handed back the one it gave out.
        prefs.edit().putStringSet(PREF_FOLDED, HashSet(folded)).apply()
        rebuild()
    }

    private fun toggleFavourite(name: String) {
        val key = name.lowercase(Locale.ROOT)
        favourites = if (favourites.any { it.lowercase(Locale.ROOT) == key }) {
            favourites.filter { it.lowercase(Locale.ROOT) != key }
        } else {
            favourites + name
        }
        // (With nobody logged in there is no menu to star anything in.)
        account?.let { writeNames(favouritesPref(it), favourites) }
        rebuild()
    }

    private inner class RowAdapter : BaseAdapter() {
        override fun getCount(): Int = rows.size
        override fun getItem(position: Int): Any = rows[position]
        override fun getItemId(position: Int): Long = position.toLong()
        override fun getViewTypeCount(): Int = 3
        override fun getItemViewType(position: Int): Int = when (rows[position]) {
            is Row.Feed -> 1
            is Row.Loading -> 2
            else -> 0
        }
        override fun areAllItemsEnabled(): Boolean = false
        override fun isEnabled(position: Int): Boolean = false   // rows handle their own taps

        override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
            return when (val row = rows[position]) {
                is Row.Header -> title(convertView, parent, row.title, row)
                is Row.Hint -> title(convertView, parent, row.text, null)
                is Row.Feed -> feed(convertView, parent, row)
                is Row.Loading -> loading(convertView, row)
            }
        }

        /** The line about loading your subreddits: a small turning circle and a few words, or why it failed. */
        private fun loading(convertView: View?, row: Row.Loading): View {
            val view = (convertView as? LinearLayout) ?: LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                minimumHeight = (44 * density).toInt()
                setPadding((20 * density).toInt(), (6 * density).toInt(), (16 * density).toInt(), (6 * density).toInt())
                val circle = ProgressBar(context).apply { isIndeterminate = true }
                addView(circle, LinearLayout.LayoutParams((18 * density).toInt(), (18 * density).toInt()).apply {
                    marginEnd = (12 * density).toInt()
                })
                val words = TextView(context).apply {
                    textSize = 13f
                    setLineSpacing(0f, 1.15f)
                }
                addView(words, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            }
            val circle = view.getChildAt(0) as ProgressBar
            val words = view.getChildAt(1) as TextView
            circle.isVisible = row.turning
            circle.indeterminateTintList = ColorStateList.valueOf(theme.accent)
            words.text = row.text
            words.setTextColor(if (row.turning) theme.muted else theme.text)
            if (row.turning) {
                view.setOnClickListener(null)
                view.isClickable = false
                view.background = null
            } else {
                // A failure: the whole line is a button that tries again.
                view.background = Dialogs.pill(theme.raised, 12 * density)
                view.setOnClickListener { listener.onRefreshAsked() }
            }
            return view
        }

        /** A section's title with its arrow, or (with no `header`) a plain line of advice. */
        private fun title(convertView: View?, parent: ViewGroup, text: String, header: Row.Header?): View {
            val view = convertView ?: inflater.inflate(R.layout.menu_header, parent, false)
            val words = view.findViewById<TextView>(R.id.header_title)
            val arrow = view.findViewById<ImageView>(R.id.header_arrow)
            words.text = text
            words.setTextColor(theme.muted)
            if (header == null) {
                arrow.isVisible = false
                view.setOnClickListener(null)
                view.isClickable = false
                view.contentDescription = null
            } else {
                arrow.isVisible = true
                arrow.imageTintList = ColorStateList.valueOf(theme.muted)
                // The arrow points down over an open section and sideways at a folded one.
                arrow.rotation = if (header.folded) -90f else 0f
                view.contentDescription = text + if (header.folded) ", folded. Tap to open." else ", open. Tap to fold."
                view.setOnClickListener { toggleSection(header.section) }
            }
            return view
        }

        private fun feed(convertView: View?, parent: ViewGroup, row: Row.Feed): View {
            val view = convertView ?: inflater.inflate(R.layout.menu_row, parent, false)
            val body = view.findViewById<View>(R.id.row_body)
            val icon = view.findViewById<ImageView>(R.id.row_icon)
            val picture = view.findViewById<ImageView>(R.id.row_picture)
            val letter = view.findViewById<TextView>(R.id.row_letter)
            val name = view.findViewById<TextView>(R.id.row_name)
            val star = view.findViewById<ImageView>(R.id.row_star)
            val isCurrent = row.key == currentKey

            name.text = row.label
            name.setTextColor(if (isCurrent) theme.accent else theme.text)
            body.background = if (isCurrent) Dialogs.pill(theme.accentDim, 12 * density) else null
            body.setOnClickListener {
                val path = row.multiPath
                if (path != null) listener.onMultiChosen(row.key, path) else listener.onFeedChosen(row.key, row.subreddit)
            }

            if (row.icon != 0) {
                // All, Home, Popular and "Go to": a drawn icon.
                icon.isVisible = true
                letter.isVisible = false
                picture.isVisible = false
                picture.setImageDrawable(null)
                icon.setImageResource(row.icon)
                icon.setColorFilter(if (isCurrent) theme.accent else theme.text)
            } else {
                // A subreddit: its own icon, or its first letter on a coloured disc
                // (in some themes an element's tile). Multireddits never have an icon.
                icon.isVisible = false
                val own = row.subreddit?.let { icons.icon(it) }
                picture.setImageBitmap(own)
                picture.isVisible = own != null
                letter.isVisible = own == null
                if (theme.touches?.elements == true) {
                    letter.text = ""
                    letter.background = TileDrawable(Elements.of(row.label), density)
                } else {
                    letter.text = row.label.take(1).uppercase(Locale.ROOT)
                    letter.background = GradientDrawable().apply {
                        shape = GradientDrawable.OVAL
                        setColor(discColour(row.key))
                    }
                }
            }

            val subreddit = row.subreddit
            if (row.star == null || subreddit == null) {
                star.visibility = View.INVISIBLE
                star.setOnClickListener(null)
                star.setOnLongClickListener(null)
                star.isClickable = false
                star.isLongClickable = false
            } else {
                star.visibility = View.VISIBLE
                star.setImageDrawable(Dialogs.favourite(star.context, theme, row.star, row.place))
                star.setColorFilter(if (row.star) theme.accent else theme.muted)
                // A quick tap is swallowed here, so that brushing a star neither changes
                // it nor opens the subreddit behind it. Only press-and-hold changes it;
                // Android gives its usual small buzz for a long press that did something.
                star.setOnClickListener { }
                star.setOnLongClickListener {
                    toggleFavourite(subreddit)
                    true
                }
            }
            return view
        }
    }

    /** A steady, muted colour for each subreddit, worked out from its name. */
    private fun discColour(key: String): Int {
        val hue = ((key.hashCode() % 360) + 360) % 360
        return Color.HSVToColor(floatArrayOf(hue.toFloat(), 0.55f, 0.55f))
    }

    // ---------------------------------------------------------------- storage

    private fun readNames(pref: String): List<String> {
        val saved = prefs.getString(pref, null) ?: return emptyList()
        return try {
            val array = JSONArray(saved)
            (0 until array.length()).map { array.getString(it) }.filter { SUBREDDIT_NAME.matches(it) }
        } catch (e: Exception) {
            emptyList()
        }
    }

    private fun writeNames(pref: String, names: List<String>) {
        prefs.edit().putString(pref, JSONArray(names).toString()).apply()
    }

    private fun readMultis(): List<Multi> {
        val saved = prefs.getString(PREF_MULTIS, null) ?: return emptyList()
        return try {
            val array = JSONArray(saved)
            (0 until array.length())
                .map { array.getJSONObject(it) }
                .map { Multi(it.getString("name"), it.getString("path")) }
                .filter { MULTI_PATH.matches(it.path) && it.name.isNotBlank() }
        } catch (e: Exception) {
            emptyList()
        }
    }

    companion object {
        const val PREF_SUBSCRIPTIONS = "subscriptions"
        /** Favourites from before they were kept for each account. Handed to the first account that logs in. */
        const val PREF_FAVOURITES = "favourites"

        /** Favourites are kept under this plus the account's name in small letters. */
        const val FAVOURITES_PREFIX = "favourites:"
        const val MAX_FAVOURITES = 2000
        val ACCOUNT_NAME = Regex("[a-z0-9_-]{2,24}")
        fun favouritesPref(account: String) = FAVOURITES_PREFIX + account.lowercase(Locale.ROOT)
        const val PREF_MULTIS = "multireddits"
        const val PREF_FOLDED = "foldedSections"

        const val SECTION_DEFAULTS = "defaults"
        const val SECTION_MULTIS = "multireddits"
        const val SECTION_FAVOURITES = "favourites"
        const val SECTION_SUBSCRIPTIONS = "subscriptions"
        val SECTIONS = setOf(SECTION_DEFAULTS, SECTION_MULTIS, SECTION_FAVOURITES, SECTION_SUBSCRIPTIONS)

        /** Not a real section: the made-up one search results are named under (see keyOf). Never folded. */
        const val SECTION_SEARCH = "search"
        val SUBREDDIT_NAME = Regex("[A-Za-z0-9_]{2,24}")

        /** The address of a multireddit: /user/someone/m/name/ */
        val MULTI_PATH = Regex("/user/[A-Za-z0-9_-]{3,20}/m/[A-Za-z0-9_]{1,50}/")

        /**
         * The menu's name for a multireddit row, from its address: "m/owner/name" in
         * small letters. The owner is part of it so that two multireddits with the same
         * name (one of yours and one you copied, say) stay two separate rows.
         */
        fun multiKey(path: String): String {
            val parts = path.trim('/').split('/')
            return "m/" + parts.getOrElse(1) { "" }.lowercase(Locale.ROOT) + "/" + parts.last().lowercase(Locale.ROOT)
        }
    }
}
