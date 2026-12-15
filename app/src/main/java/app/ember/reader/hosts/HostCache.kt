package app.ember.reader.hosts

/**
 * A short memory of what the sites answered, so the same link is not asked for
 * twice: once for the small picture inside a comment and again when you tap it,
 * or each time the same GIF comes round in a thread.
 *
 * Kept only while the app is open, and only for sites whose file addresses stay
 * good ([MediaHost.keeps]). A found file is remembered for half an hour, a "no"
 * for five minutes; "could not be reached" is not remembered at all, so the next
 * try is a fresh one.
 */
class HostCache(private val clock: () -> Long, private val most: Int = 200) {

    class Answer(val found: Hosted?, val problem: HostProblem?)

    private class Kept(val answer: Answer, val until: Long)

    // In order of use: the one not used for longest is the first to go.
    private val kept = object : LinkedHashMap<String, Kept>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Kept>?): Boolean = size > most
    }

    @Synchronized
    fun get(address: String): Answer? {
        val entry = kept[address] ?: return null
        if (clock() >= entry.until) {
            kept.remove(address)
            return null
        }
        return entry.answer
    }

    @Synchronized
    fun put(host: MediaHost, address: String, found: Hosted?, problem: HostProblem?) {
        if (!host.keeps) return
        val lasts = when {
            found != null -> if (found.keep) FOUND_MS else return
            problem != null && problem.lasting -> PROBLEM_MS
            else -> return
        }
        kept[address] = Kept(Answer(found, problem), clock() + lasts)
    }

    @Synchronized
    fun clear() = kept.clear()

    companion object {
        const val FOUND_MS = 30L * 60 * 1000
        const val PROBLEM_MS = 5L * 60 * 1000
    }
}
