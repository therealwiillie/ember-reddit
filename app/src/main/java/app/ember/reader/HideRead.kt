package app.ember.reader

/**
 * The eye in the title bar: feeds without the posts you have read, or with them. One
 * switch for every feed, remembered. The app shows the eye, keeps the switch and tells the
 * pages (see optionsJson in MainActivity); which posts are left out is ember.js's work
 * (see "read posts, hidden" there), and it is ember.js that knows what you have read from
 * the app's own list (ReadList).
 */
object HideRead {
    /**
     * The addresses on old Reddit that are feeds: Home, a subreddit (r/all and Popular
     * too, and several joined by +) and a multireddit, in any order. Nowhere else are read
     * posts left out, so nowhere else is there an eye. The same as FEED_ADDRESS in
     * ember.js; the host checks compare the two.
     */
    private val FEED = Regex(
        "^/(r/[^/]+|user/[^/]+/m/[^/]+)?(?:/?(hot|new|rising|top|controversial|best))?/?$"
    )

    fun worksAt(path: String): Boolean = FEED.matches(path)

    /** What a tap on the eye does, for a screen reader. */
    fun tapDoes(hidden: Boolean): String = if (hidden) "Show read posts" else "Hide read posts"
}
