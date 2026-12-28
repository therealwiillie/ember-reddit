package app.ember.reader

/**
 * One version of Ember, and what was new in it.
 *
 * `version` is null for the few builds from before versions had numbers. `build` is
 * null when it was not known yet as the words were written: a version gets its build
 * number only by being published, so its own copy of the list cannot hold it.
 */
data class Change(val version: String?, val build: Int?, val date: String, val lines: List<String>) {

    /** Is this the version in use? `version` and `build` are what Updater says is in use. */
    fun isInUse(version: String, build: Int): Boolean =
        if (this.version != null) this.version == version else this.build == build
}

/**
 * What changed in every version, newest first, as ember.js carries it: a comment at
 * its very end that tools/changelog.py copies there from CHANGELOG.md. It travels
 * with ember.js, so it arrives with updates of either kind and belongs to the version
 * in use, and nothing is loaded to show it.
 *
 *     [what changed: start]
 *     ## Ember 1.29 (28 December 2026)
 *     - What changed, one line for each thing.
 *     ## Ember 1.28 (27 December 2026, build 64)
 *     - ...
 *     ## Ember build 5 (8 December 2026)
 *     - ...
 *     [what changed: end]
 */
object Changes {
    private const val START = "[what changed: start]"
    private const val END = "[what changed: end]"
    private val HEADING = Regex(
        "^## Ember (?:([0-9]+(?:\\.[0-9]+){1,2})|build ([0-9]{1,9})) \\(([^(),]+)(?:, build ([0-9]{1,9}))?\\)$"
    )

    /** The list in this ember.js. Empty when it has none; a part that cannot be read is left out. */
    fun read(script: String): List<Change> {
        val start = script.indexOf(START)
        val end = script.indexOf(END)
        if (start < 0 || end < start) return emptyList()

        val found = ArrayList<Change>()
        var heading: MatchResult? = null
        var lines = ArrayList<String>()
        fun finish() {
            val (version, alone, date, build) = (heading ?: return).destructured
            if (lines.isEmpty()) return
            found += Change(version.ifEmpty { null }, alone.ifEmpty { build }.toIntOrNull(), date.trim(), lines)
        }
        for (raw in script.substring(start + START.length, end).lineSequence()) {
            val line = raw.trim()
            if (line.startsWith("## ")) {
                finish()
                heading = HEADING.find(line)
                lines = ArrayList()
            } else if (line.startsWith("- ")) {
                line.substring(2).trim().takeIf { it.isNotEmpty() }?.let { lines += it }
            }
        }
        finish()
        return found
    }

    /** The same ember.js without the list, which is of no use to a page. */
    fun without(script: String): String {
        val start = script.indexOf(START)
        val end = script.indexOf(END)
        if (start < 0 || end < start) return script
        return script.substring(0, start + START.length) + " " + script.substring(end)
    }
}
