package app.ember.reader

import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * "Export my setup" and "Import my setup": your choices in Ember as one small file.
 *
 * The file is plain text (JSON) that can be opened and read. It holds exactly
 * what is listed in Data below and nothing else: favourites and the
 * subreddits hidden from All for each account (by the account's name), the theme, whether themes show their decorations, the
 * feed layout, the side the thumbnails are on, whether feeds leave out read posts, which
 * menu sections are folded, and the on/off choices in Settings and the viewer. It never holds a password, a
 * cookie, or anything else to do with being logged in; those live inside the
 * WebView, and this code has no way to read them. It also leaves out everything
 * Ember can fetch again by itself: your subscriptions, multireddits, icons and
 * saved pages.
 *
 * Reading a file is strict: only the known entries are taken, each is checked
 * (a theme must be one Ember has, a subreddit name must look like one), and
 * anything else in the file is ignored. Nothing is applied by this code; it only
 * says what would change, so the app can show that first.
 */
object Setup {

    /** Everything a setup file holds. A null entry means "not in the file": it is left as it is. */
    data class Data(
        val theme: String? = null,
        /** Do themes show what they have of their own besides colours? (See Touches.kt.) */
        val decorations: Boolean? = null,
        val fastLoading: Boolean? = null,
        val blurNsfw: Boolean? = null,
        val feedLayout: FeedLayout? = null,
        val thumbSide: ThumbSide? = null,
        /** The eye in the title bar. (Only the switch: what you have read is never in the file.) */
        val hideRead: Boolean? = null,
        val videoMuted: Boolean? = null,
        val folded: Set<String>? = null,
        /** Account name (small letters) to that account's favourite subreddits. */
        val favourites: Map<String, List<String>> = emptyMap(),
        /** The same for the subreddits each account keeps out of r/all and Popular. */
        val hiddenFromAll: Map<String, List<String>> = emptyMap()
    )

    /** What reading a file gave: the setup, or why it could not be used. */
    class Read(val data: Data?, val problem: String)

    const val MIME = "application/json"
    const val MAX_BYTES = 1_000_000

    /** The name suggested for the file. Ember and Ember Beta read each other's files; the name only says whose it was. */
    fun fileName(beta: Boolean): String {
        val day = SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).format(Date())
        return if (beta) "ember-beta-setup-$day.json" else "ember-setup-$day.json"
    }

    /** The file's contents for this setup. */
    fun write(data: Data, version: String): String {
        val stamp = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.ROOT)
            .apply { timeZone = TimeZone.getTimeZone("UTC") }
            .format(Date())
        val favourites = JSONObject()
        for ((account, names) in data.favourites.toSortedMap()) favourites.put(account, JSONArray(names))
        val hidden = JSONObject()
        for ((account, names) in data.hiddenFromAll.toSortedMap()) hidden.put(account, JSONArray(names))
        val json = JSONObject()
            .put(MARK, FORMAT)
            .put("about", "Ember setup. Holds app choices, favourites and hidden subreddits only: no passwords, cookies or login details.")
            .put("exported", stamp)
            .put("ember_version", version)
        data.theme?.let { json.put("theme", it) }
        data.decorations?.let { json.put("theme_decorations", it) }
        data.fastLoading?.let { json.put("fast_loading", it) }
        data.blurNsfw?.let { json.put("blur_nsfw_thumbnails", it) }
        data.feedLayout?.let { json.put("feed_layout", it.id) }
        data.thumbSide?.let { json.put("thumbnail_side", it.id) }
        data.hideRead?.let { json.put("hide_read_posts", it) }
        data.videoMuted?.let { json.put("videos_start_muted", it) }
        data.folded?.let { json.put("folded_menu_sections", JSONArray(it.sorted())) }
        json.put("favourites", favourites)
        json.put("hidden_from_all", hidden)
        return json.toString(2) + "\n"
    }

    /** Reads a file's contents. Only what is known and well-formed is taken. */
    fun read(text: String): Read {
        val json = runCatching { JSONObject(text) }.getOrNull()
            ?: return Read(null, "This file is not an Ember setup file.")
        val format = json.optInt(MARK, 0)
        if (format < 1) return Read(null, "This file is not an Ember setup file.")
        if (format > FORMAT) return Read(null, "This file was made by a newer version of Ember. It can be imported once this app has that version too.")

        fun flag(name: String): Boolean? = (json.opt(name) as? Boolean)
        val theme = (json.opt("theme") as? String)?.takeIf { id -> Themes.all.any { it.id == id } }
        val folded = json.optJSONArray("folded_menu_sections")?.let { array ->
            (0 until minOf(array.length(), 20)).mapNotNull { array.opt(it) as? String }.filter { it in SideMenu.SECTIONS }.toSet()
        }
        /** Lists of names, one for each account, with `clean` picking out the names that will do. */
        fun byAccount(entry: String, most: Int, clean: (List<String>) -> List<String>): Map<String, List<String>> {
            val out = LinkedHashMap<String, List<String>>()
            val listed = json.optJSONObject(entry) ?: return out
            for (account in listed.keys()) {
                val key = account.lowercase(Locale.ROOT)
                if (!SideMenu.ACCOUNT_NAME.matches(key) || out.size >= 50) continue
                val array = listed.optJSONArray(account) ?: continue
                out[key] = clean((0 until minOf(array.length(), most)).mapNotNull { array.opt(it) as? String })
            }
            return out
        }
        val favourites = byAccount("favourites", SideMenu.MAX_FAVOURITES) { names ->
            names.filter { SideMenu.SUBREDDIT_NAME.matches(it) }.distinctBy { it.lowercase(Locale.ROOT) }
        }
        val hidden = byAccount("hidden_from_all", HiddenNames.MAX, HiddenNames::clean)
        val data = Data(
            theme = theme,
            decorations = flag("theme_decorations"),
            fastLoading = flag("fast_loading"),
            blurNsfw = flag("blur_nsfw_thumbnails"),
            feedLayout = FeedLayout.byId(json.opt("feed_layout") as? String),
            thumbSide = ThumbSide.byId(json.opt("thumbnail_side") as? String),
            hideRead = flag("hide_read_posts"),
            videoMuted = flag("videos_start_muted"),
            folded = folded,
            favourites = favourites,
            hiddenFromAll = hidden
        )
        val empty = data.theme == null && data.decorations == null && data.fastLoading == null && data.blurNsfw == null &&
            data.feedLayout == null && data.thumbSide == null && data.hideRead == null && data.videoMuted == null && data.folded == null && data.favourites.isEmpty() &&
            data.hiddenFromAll.isEmpty()
        if (empty) return Read(null, "This setup file has nothing in it that Ember can use.")
        return Read(data, "")
    }

    /**
     * What importing `next` would change, compared with how things are `now`, as
     * lines to show before anything is changed. Empty when nothing would change.
     */
    fun changes(next: Data, now: Data): List<String> {
        val lines = ArrayList<String>()
        fun onOff(value: Boolean) = if (value) "on" else "off"
        fun themeName(id: String?) = Themes.all.firstOrNull { it.id == id }?.name ?: "?"
        if (next.theme != null && next.theme != now.theme) {
            lines += "Theme: ${themeName(now.theme)} becomes ${themeName(next.theme)}"
        }
        if (next.decorations != null && next.decorations != now.decorations) {
            lines += "Theme decorations: turned ${onOff(next.decorations)}"
        }
        if (next.fastLoading != null && next.fastLoading != now.fastLoading) {
            lines += "Fast loading: turned ${onOff(next.fastLoading)}"
        }
        if (next.blurNsfw != null && next.blurNsfw != now.blurNsfw) {
            lines += "Blur NSFW thumbnails: turned ${onOff(next.blurNsfw)}"
        }
        if (next.feedLayout != null && next.feedLayout != now.feedLayout) {
            lines += "Feed layout: ${now.feedLayout?.title ?: "?"} becomes ${next.feedLayout.title}"
        }
        if (next.thumbSide != null && next.thumbSide != now.thumbSide) {
            lines += "Thumbnails: ${next.thumbSide.words}"
        }
        if (next.hideRead != null && next.hideRead != now.hideRead) {
            lines += "Read posts in feeds: " + if (next.hideRead) "hidden" else "shown"
        }
        if (next.videoMuted != null && next.videoMuted != now.videoMuted) {
            lines += "Videos start " + if (next.videoMuted) "muted" else "with sound"
        }
        if (next.folded != null && next.folded != now.folded) {
            lines += "Folded menu sections: " + if (next.folded.isEmpty()) "none" else next.folded.sorted().joinToString(", ")
        }
        fun lists(what: String, theirs: Map<String, List<String>>, ours: Map<String, List<String>>) {
            for ((account, names) in theirs) {
                val have = ours[account].orEmpty()
                val same = have.map { it.lowercase(Locale.ROOT) }.toSet() == names.map { it.lowercase(Locale.ROOT) }.toSet()
                if (!same) lines += "$what for u/$account: ${names.size} from the file replace the ${have.size} here"
            }
        }
        lists("Favourites", next.favourites, now.favourites)
        lists("Hidden from All", next.hiddenFromAll, now.hiddenFromAll)
        return lines
    }

    private const val MARK = "ember_setup"
    private const val FORMAT = 1
}
