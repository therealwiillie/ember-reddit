package app.ember.reader

import java.util.Locale

/**
 * The names on a "Hidden from All" list: the subreddits an account keeps out of the
 * r/all and Popular feeds. This is only the handling of the names; HiddenList keeps
 * the lists, and ember.js leaves the posts out (see "subreddits hidden from All" there).
 *
 * Names are kept as Reddit spells them, and compared without regard to capitals.
 */
object HiddenNames {

    /** The most names one list holds. (The same number as HIDDEN_MAX in ember.js.) */
    const val MAX = 2000

    /**
     * A subreddit's name, or "u_" and a person's name: posts on someone's own profile
     * turn up in r/all under that. (The same as HIDDEN_NAME in ember.js.)
     */
    val NAME = Regex("[A-Za-z0-9_]{2,24}|u_[A-Za-z0-9_-]{2,24}")

    /** These are the feeds the list works on, not subreddits with posts of their own. */
    private val FEEDS = setOf("all", "popular")

    private val ADDRESS = Regex("^(?:https?://)?(?:[a-z]+\\.)?reddit\\.com(?=/)", RegexOption.IGNORE_CASE)
    private val PREFIX = Regex("^/?r/", RegexOption.IGNORE_CASE)

    fun has(list: List<String>, name: String): Boolean = list.any { it.equals(name, ignoreCase = true) }

    /** Only well-formed names, each once, in alphabetical order, and no more than fit. */
    fun clean(names: List<String>): List<String> =
        names.filter { NAME.matches(it) && it.lowercase(Locale.ROOT) !in FEEDS }
            .distinctBy { it.lowercase(Locale.ROOT) }
            .take(MAX)
            .sortedBy { it.lowercase(Locale.ROOT) }

    /** The list with this name on it, or null when it cannot go on: not a name, or no room. */
    fun with(list: List<String>, name: String): List<String>? {
        if (has(list, name)) return list
        val next = clean(list + name)
        return if (has(next, name)) next else null
    }

    fun without(list: List<String>, name: String): List<String> = list.filterNot { it.equals(name, ignoreCase = true) }

    /**
     * The subreddit meant by something typed or pasted: "pics", "r/pics", "/r/pics/" or
     * the address of the subreddit or of anything in it. Null when it is none of those.
     */
    fun typed(text: String): String? {
        var words = text.trim()
        val address = ADDRESS.find(words)
        if (address != null) {
            words = words.substring(address.range.last + 1)
            if (!PREFIX.containsMatchIn(words)) return null
            words = words.replaceFirst(PREFIX, "").substringBefore('/').substringBefore('?').substringBefore('#')
        } else {
            words = words.replaceFirst(PREFIX, "").removeSuffix("/")
        }
        return words.takeIf { NAME.matches(it) && it.lowercase(Locale.ROOT) !in FEEDS }
    }
}
