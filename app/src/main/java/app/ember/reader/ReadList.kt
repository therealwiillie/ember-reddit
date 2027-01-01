package app.ember.reader

import android.webkit.JavascriptInterface
import java.io.File
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.TimeUnit

/**
 * What each account has opened, for good: the one list that decides which posts look
 * read (see ReadMarks). Nothing ever runs out; only "What I have read" in Settings >
 * Clear cache empties it. It has no limit, so nobody is ever handed the whole of it: a
 * page asks about the posts it is about to draw (see ReadAnswers), and is answered
 * before it draws them.
 *
 * Every account has a database of its own (ReadStore), under the account's name, the way
 * favourites are kept. It stays when you log out, and no other account is ever shown it.
 *
 * It is a record of what you looked at, so it goes nowhere: `folder` is one that Android
 * leaves out of every backup and every move to a new phone, and nothing in the app that
 * writes a file for you (the setup, a page sample, Diagnostics) reads it.
 *
 * What is opened counts from that moment: it is kept in memory until `writer` has it
 * safely in the database, which is a few thousandths of a second later. If the database
 * cannot be written (the phone is full, say) it stays in memory, and goes in with the
 * next thing that is opened.
 *
 * When the list cannot be read at the moment a page asks (it is being mended, say), the
 * page is told so, not that nothing was read; and when it can be read again, `onReadable`
 * says that it is time to ask.
 */
class ReadList(private val folder: File, private val writer: Executor) {

    /** One account's list, from when it becomes the account in use until another does. */
    private inner class Shelf(val name: String?) {

        /** What has been opened and is not in the database yet. Used under its own lock. */
        private val waiting = ArrayList<LongArray>()
        private val store = name?.let { ReadStore(File(folder, it + ENDING)) }

        /** Up when the database can be asked. (At once for nobody: there is none.) */
        private val ready = CountDownLatch(if (store == null) 0 else 1)

        /** Just emptied: what may still be in the file does not count any more. */
        @Volatile
        private var emptied = false

        /** Why the last thing opened could not be written, if it could not. */
        @Volatile
        var trouble: String? = null

        /** An old list that could not be read stays where it is, for the next start to try again. */
        @Volatile
        var oldTrouble: String? = null

        /** Somebody asked while the list could not be read, and was told so. */
        @Volatile
        private var missed = false

        val unwritten: Int get() = synchronized(waiting) { waiting.size }
        val count: Int get() = (if (emptied) 0 else store?.things ?: 0) + unwritten

        fun take(things: List<LongArray>) = synchronized(waiting) { waiting.addAll(things) }
        fun allWaiting(): List<LongArray> = synchronized(waiting) { waiting.toList() }

        fun among(marks: Set<Long>): Found {
            // (First what is not written yet, then the database: a thing that is being written
            // in between is found in one or the other.)
            val found = HashSet<Long>()
            synchronized(waiting) { for (thing in waiting) for (mark in thing) if (mark in marks) found += mark }
            if (store == null || emptied) return Found(found, true)
            // The very first page of a start can be quicker than the database.
            runCatching { ready.await(PATIENCE_SECONDS, TimeUnit.SECONDS) }
            val kept = store.among(marks - found)
            if (kept == null) {
                missed = true
                writer.execute { write() }   // (which opens or mends it first, and then tells them)
                return Found(found, false)
            }
            return Found(found + kept, true)
        }

        // ---- on the writer thread

        fun open() {
            val store = store ?: return
            // A list from Ember 1.29 or 1.30 is a file of text. Everything on it comes along, and the
            // file goes when that is safely in the database.
            val (old, unread) = oldFiles().partition { file -> runCatching { take(ReadMarks.fromText(file.readText())) }.isSuccess }
            if (unread.isNotEmpty()) oldTrouble = "the list from before could not be read"
            try {
                store.open()
            } catch (e: RuntimeException) {
                trouble = e.javaClass.simpleName
            }
            ready.countDown()
            if (write()) old.forEach { it.delete() }
        }

        /** Puts everything that is waiting into the database. True when nothing waits any more. */
        fun write(): Boolean {
            val store = store ?: return false
            val now: List<LongArray>
            try {
                if (emptied) {
                    store.erase()
                    emptied = false
                }
                now = allWaiting()
                if (now.isNotEmpty() || store.damaged || !store.isOpen) store.add(now)
            } catch (e: RuntimeException) {
                // (Only what kind of trouble: the words that come with it can hold the account's name.)
                trouble = e.javaClass.simpleName
                return false
            }
            trouble = null
            synchronized(waiting) { waiting.subList(0, now.size).clear() }
            if (missed) {
                missed = false
                if (shelf === this) onReadable?.invoke()
            }
            return true
        }

        fun close() {
            missed = false
            write()
            store?.close()
            ready.countDown()
        }

        /** This list starts as an empty one, whatever the files of this account hold. */
        fun startEmpty() {
            emptied = true
        }

        fun openEmpty() {
            oldFiles().forEach { it.delete() }
            write()
            ready.countDown()
        }

        /** This account's list as Ember 1.29 and 1.30 kept it. (The second is one they were still writing.) */
        private fun oldFiles() = listOf(OLD_ENDING, "$OLD_ENDING.new").map { File(folder, name + it) }.filter { it.isFile }
    }

    @Volatile
    private var shelf = Shelf(null)

    /** How many things are on the list, for Settings and Diagnostics. */
    val count: Int get() = shelf.count

    /** Called on the writer's thread: a page that asked in vain can ask again. */
    @Volatile
    var onReadable: (() -> Unit)? = null

    /** For Diagnostics: what went wrong the last time something was written, or null. Never a name or an address. */
    val trouble: String? get() = shelf.let { now ->
        when {
            now.trouble != null -> "${now.unwritten} not saved yet, ${now.trouble}"
            now.name == null && now.unwritten > 0 -> "not saved yet, because the account's name is not known"
            else -> now.oldTrouble
        }
    }

    /**
     * Whose list this is from now on; null when nobody is logged in, or the name is not
     * known yet. In that last case what you open is kept in memory, and goes on the
     * account's list as soon as its name is known. True when the list is another one
     * than before, so that the pages have to ask again.
     */
    fun setAccount(name: String?): Boolean {
        val next = name?.lowercase(Locale.ROOT)?.takeIf { ACCOUNT.matches(it) }
        val before = shelf
        if (next == before.name && (next != null || before.count == 0)) return false
        val now = Shelf(next)
        // What was opened under no name yet is this account's; somebody else's list stays theirs.
        if (before.name == null && next != null) now.take(before.allWaiting())
        shelf = now
        writer.execute {
            before.close()
            now.open()
        }
        return true
    }

    /** Something was opened: `marks` are its marks, the one that names it first. False when there is no usable mark. */
    fun open(marks: List<String>): Boolean {
        val thing = ReadMarks.thing(marks) ?: return false
        val now = shelf
        now.take(listOf(thing))
        if (now.name != null) writer.execute { now.write() }
        return true
    }

    /** "What I have read" in Settings > Clear cache: this account's list is emptied, from this moment on. */
    fun forget() {
        val before = shelf
        val now = Shelf(before.name)
        now.startEmpty()
        shelf = now
        if (now.name != null) writer.execute {
            before.close()
            now.openEmpty()
        }
    }

    /** Which of these marks are on the list. Any thread may ask. */
    fun among(marks: Set<Long>): Found = shelf.among(marks)

    /** `marks` are on the list. The others are not if `whole`; otherwise the list cannot be read just now, and nobody knows. */
    class Found(val marks: Set<Long>, val whole: Boolean)

    private companion object {
        /** What a Reddit account's name can be, in small letters. (It names the file.) */
        val ACCOUNT = Regex("[a-z0-9_-]{2,24}")
        const val ENDING = ".db"

        /** What the file was called in Ember 1.29 and 1.30. */
        const val OLD_ENDING = ".marks"
        const val PATIENCE_SECONDS = 4L
    }
}

/**
 * How a page asks which of its posts have been opened: `window.EmberReads.ask(key, marks)`
 * in the page's own script, answered at once, so that every title is drawn right the first
 * time. `marks` are marks with a space between them (see ReadMarks); the answer has a 1 for
 * each that is on the list and a 0 for each that is not, in the same order, or a ? where
 * that cannot be said just now (the pages are told when it can).
 *
 * Every script in a page can see that `EmberReads` is there, so it answers only to `key`:
 * a word made up afresh each time the app starts, which is handed to ember.js alone, on
 * old Reddit's own pages alone (see MainActivity.attachReads). Without it the answer is
 * empty, whatever is asked.
 */
class ReadAnswers(private val key: String, private val list: ReadList) {

    @JavascriptInterface
    fun ask(key: String?, marks: String?): String {
        if (key != this.key || marks.isNullOrEmpty() || marks.length > MAX_LENGTH) return ""
        val asked = marks.split(' ')
        if (asked.size > ReadMarks.MAX_ASKED) return ""
        val numbers = asked.map { ReadMarks.number(it) }
        val found = list.among(numbers.filterNotNull().toSet())
        return buildString(asked.size) {
            for (number in numbers) append(if (number == null) '0' else if (number in found.marks) '1' else if (found.whole) '0' else '?')
        }
    }

    private companion object {
        const val MAX_LENGTH = ReadMarks.MAX_ASKED * 16
    }
}
