package app.ember.reader

/** What a theme is named after, which is also how the picker sorts them. */
enum class ThemeGroup { PLAIN, FILM, TV, ANIME, GAME }

/**
 * How the themes are laid out in the picker: which are on which tab, how many go side
 * by side, and what stays on the screen while the list is scrolled. Only sums, no
 * Android, so that tools/hosttest can check them for every size of screen and of text.
 * ThemePicker does the drawing.
 */
object ThemeShelf {

    /** The four tabs, from left to right. AMOLED is named after nothing, and has a place of its own beside the theme in use. */
    val tabs: List<ThemeGroup> = listOf(ThemeGroup.FILM, ThemeGroup.TV, ThemeGroup.ANIME, ThemeGroup.GAME)

    /** What a tab is called. */
    fun title(group: ThemeGroup): String = when (group) {
        ThemeGroup.PLAIN -> "True black"
        ThemeGroup.FILM -> "Films"
        ThemeGroup.TV -> "TV series"
        ThemeGroup.ANIME -> "Anime"
        ThemeGroup.GAME -> "Video games"
    }

    /** What is said of one theme, under its name at the top: "TV series", or "Film, light". */
    fun kind(group: ThemeGroup, light: Boolean): String = when (group) {
        ThemeGroup.PLAIN -> title(group)
        ThemeGroup.FILM -> "Film"
        ThemeGroup.TV -> "TV series"
        ThemeGroup.ANIME -> "Anime"
        ThemeGroup.GAME -> "Video game"
    } + if (light) ", light" else ""

    /** The narrowest a preview may be with letters of the normal size, in dp, its margins included. */
    private const val CELL_DP = 100f

    /**
     * How many previews go side by side: three on a phone; two where the letters are so
     * large, or the screen so narrow, that the names would have no room; more on a
     * screen on its side. `width` in dp.
     */
    fun columns(width: Float, fontScale: Float): Int =
        (width / (CELL_DP * maxOf(1f, fontScale))).toInt().coerceIn(2, 6)

    /**
     * The places of the tabs, each as where it starts, its width and its row. All four
     * stand in one row when their words fit (`needed`: what each takes with its margins),
     * and share out what is left over. Otherwise they go two by two, so that every one of
     * them stays in sight and whole.
     */
    fun tabPlaces(needed: List<Int>, width: Int): List<Place> {
        val spare = width - needed.sum()
        if (spare < 0) {
            val half = width / 2
            return needed.indices.map { Place(if (it % 2 == 0) 0 else half, if (it % 2 == 0) half else width - half, it / 2) }
        }
        var left = 0
        return needed.mapIndexed { index, own ->
            // (The last one takes what the division left over.)
            val wide = if (index == needed.lastIndex) width - left else own + spare / needed.size
            Place(left, wide, 0).also { left += wide }
        }
    }

    /**
     * How much smaller the words on the tabs are written, all four alike: 1 as long as the
     * longest has room, less only where even two by two it would not (letters twice as
     * large, on a small phone). `margins` is the part of each in `needed` that is no words.
     */
    fun tabLetters(needed: List<Int>, margins: Int, width: Int): Float {
        if (needed.sum() <= width) return 1f
        val longest = needed.max() - margins
        return minOf(1f, (width / 2 - margins) / longest.toFloat())
    }

    data class Place(val left: Int, val width: Int, val row: Int)

    /**
     * Do the theme in use and the tabs both stay on the screen while the previews are
     * scrolled under them? Only where that leaves the previews most of the screen. If not
     * (a phone on its side, very large letters) the theme in use scrolls away with the
     * list and the tabs alone stay.
     */
    fun keepsTop(top: Int, tabs: Int, screen: Int): Boolean = (top + tabs) * 100L <= screen * 45L

    /**
     * Where the list stands after a tap on another tab. Each tab is found as it was left
     * (`before`), at its start the first time. While the theme in use is still in sight
     * over the tabs, nothing moves (`now`): the tabs would otherwise jump from under the
     * finger.
     */
    fun afterTab(now: Int, before: Int?, top: Int, keepsTop: Boolean): Int = when {
        keepsTop -> before ?: 0
        now < top -> now
        else -> maxOf(top, before ?: 0)
    }

    /**
     * How far to scroll so that a preview can be seen when the picker opens: not at all
     * when it is in sight anyway, else until it is in the middle of what the tabs leave
     * free. `from` and `to` are where it starts and ends with nothing scrolled, `covered`
     * what stays over the top of the list once it is scrolled.
     */
    fun toShow(from: Int, to: Int, covered: Int, screen: Int): Int =
        if (to <= screen) 0 else maxOf(0, (from + to) / 2 - (covered + screen) / 2)
}
