package app.ember.reader

/**
 * The marks that stand for what you have opened. ReadList keeps them on the phone, and
 * ember.js works out which ones a post has and dims the titles (see "what you have
 * opened" there).
 *
 * Opening a thing puts all its marks on the list: one for the post, and one for each way
 * of recognising the same thing in another post (its picture, its video, the address it
 * leads to). A post looks read when any of its own marks is there.
 *
 * A mark is a pair of numbers worked out from a name or an address, never the name or
 * the address itself, so the list cannot be read back as what you looked at. ember.js
 * writes it as text ("1x3f-9k"); on the phone the pair is kept as one 64-bit number.
 */
object ReadMarks {

    /** The most marks one thing has. (A post, two or three it was copied from, and what it holds.) */
    const val MAX_MARKS = 12

    /** The most marks a page can ask about at once. (It asks about more in several goes.) */
    const val MAX_ASKED = 2000

    /** A mark as ember.js writes it (see markOf there): two numbers in small letters and digits. */
    val MARK = Regex("[0-9a-z]{1,7}-[0-9a-z]{1,7}")

    private const val MOST = 0xFFFFFFFFL

    /** A mark as one number, or null when the text is not a mark. */
    fun number(mark: String): Long? {
        if (!MARK.matches(mark)) return null
        val (first, second) = mark.split('-').map { it.toLong(36) }
        if (first > MOST || second > MOST) return null
        return (first shl 32) or second
    }

    /** The same mark as text again. */
    fun text(number: Long): String =
        (number ushr 32).toString(36) + "-" + (number and MOST).toString(36)

    /** One thing that was opened: its marks, the one that names it first. Null when none is usable. */
    fun thing(marks: List<String>): LongArray? =
        marks.mapNotNull { number(it) }.distinct().take(MAX_MARKS).takeIf { it.isNotEmpty() }?.toLongArray()

    /**
     * The things in a list written by Ember 1.29 or 1.30, which kept it as text for a day:
     * a first line that says what it is, then a line for each thing, with the time it was
     * opened and its marks. Everything in it counts, however long ago it was opened. A line
     * that makes no sense is passed over.
     */
    fun fromText(text: String): List<LongArray> {
        val lines = text.split('\n')
        if (lines.firstOrNull()?.trim() != OLD_HEADER) return emptyList()
        return lines.drop(1).mapNotNull { line ->
            val parts = line.trim().split(' ')
            if (parts[0].toLongOrNull() == null) null else thing(parts.drop(1))
        }
    }

    private const val OLD_HEADER = "ember-read-marks 1"
}
