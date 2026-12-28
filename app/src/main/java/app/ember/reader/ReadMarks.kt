package app.ember.reader

/**
 * What one account has opened in the last day: the one list that decides which posts
 * look read. This is only the list itself; ReadList keeps it on the phone, and
 * ember.js works out what goes on it and dims the titles (see "what you have opened"
 * there).
 *
 * Each entry stands for one thing you opened and lasts [KEEP_MS] from the last time
 * you opened it. It holds that thing's marks: one for the post, and one for each way
 * of recognising the same thing in another post (its picture, its video, the address
 * it leads to). A post looks read while any of its own marks is on the list.
 *
 * A mark is a pair of numbers worked out from a name or an address, never the name or
 * the address itself, so the list cannot be read back as what you looked at.
 *
 * `now` is the time in milliseconds. (The tests bring a clock of their own.)
 */
class ReadMarks(private val now: () -> Long) {

    private class Entry(var at: Long, val marks: LinkedHashSet<String>)

    /** The entries by their first mark, the one opened longest ago first. */
    private val entries = LinkedHashMap<String, Entry>()

    /** How many things are on the list. */
    val count: Int get() = entries.size

    /**
     * Something was opened: `marks` are its marks, the one that names it first. Opened
     * before, it moves to the end of the list and its day starts again; whatever was
     * known about it then still counts. False when there is no usable mark.
     */
    fun open(marks: List<String>): Boolean {
        val good = marks.filter { MARK.matches(it) }.distinct().take(MAX_MARKS)
        if (good.isEmpty()) return false
        val before = entries.remove(good[0])
        val all = LinkedHashSet(good)
        before?.marks?.forEach { if (all.size < MAX_MARKS) all.add(it) }
        entries[good[0]] = Entry(now(), all)
        shorten()
        return true
    }

    /** Drops every entry whose day is over. True when there was one. */
    fun tidy(): Boolean {
        val time = now()
        var dropped = false
        val all = entries.values.iterator()
        while (all.hasNext()) {
            val entry = all.next()
            // (Opened "in the future": the phone's clock has been put back since. Its day starts now.)
            if (entry.at > time) entry.at = time
            if (time - entry.at >= KEEP_MS) {
                all.remove()
                dropped = true
            }
        }
        return dropped
    }

    /** How long until the next entry's day is over, or null when the list is empty. */
    fun untilNextDrop(): Long? = entries.values.minOfOrNull { it.at }?.let { (it + KEEP_MS - now()).coerceIn(0L, KEEP_MS) }

    fun clear() = entries.clear()

    /** Every mark on the list, each once, with a space between them: what a page is given. */
    fun marks(): String {
        val all = LinkedHashSet<String>()
        for (entry in entries.values) all.addAll(entry.marks)
        return all.joinToString(" ")
    }

    /** The list as text, one line for each entry: when it was last opened, then its marks. */
    fun write(): String = buildString {
        append(HEADER).append('\n')
        for (entry in entries.values) {
            append(entry.at)
            for (mark in entry.marks) append(' ').append(mark)
            append('\n')
        }
    }

    /**
     * Adds what write() once wrote to what is on the list now, and drops whatever is
     * too old by this time. A line that makes no sense is passed over. Where a thing is
     * on both, the later time counts.
     */
    fun read(text: String) {
        val lines = text.split('\n')
        if (lines.firstOrNull()?.trim() != HEADER) return
        val all = ArrayList<Entry>()
        for (line in lines.drop(1)) {
            val parts = line.trim().split(' ')
            val at = parts[0].toLongOrNull() ?: continue
            val marks = parts.drop(1).filter { MARK.matches(it) }.take(MAX_MARKS)
            if (at > 0 && marks.isNotEmpty()) all += Entry(at, LinkedHashSet(marks))
        }
        all += entries.values
        entries.clear()
        for (entry in all.sortedBy { it.at }) {
            val name = entry.marks.first()
            entries.remove(name)?.marks?.forEach { if (entry.marks.size < MAX_MARKS) entry.marks.add(it) }
            entries[name] = entry
        }
        tidy()
        shorten()
    }

    /** No more than fit: the ones opened longest ago go first. */
    private fun shorten() {
        val all = entries.values.iterator()
        while (entries.size > MAX_ENTRIES && all.hasNext()) {
            all.next()
            all.remove()
        }
    }

    companion object {
        /** How long something you opened looks read, in hours. This is the one place that says so. */
        const val KEEP_HOURS = 24

        const val KEEP_MS = KEEP_HOURS * 60L * 60L * 1000L

        /** The most things the list holds. (A long day of browsing is a few hundred.) */
        const val MAX_ENTRIES = 2000

        /** The most marks one of them has. (A post, two or three it was copied from, and what it holds.) */
        const val MAX_MARKS = 12

        /** A mark as ember.js writes it (see markOf there): two numbers in small letters and digits. */
        val MARK = Regex("[0-9a-z]{1,7}-[0-9a-z]{1,7}")

        private const val HEADER = "ember-read-marks 1"
    }
}
