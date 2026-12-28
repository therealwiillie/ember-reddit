package app.ember.reader

import java.io.File
import java.io.FileOutputStream
import java.util.Locale
import java.util.concurrent.Executor

/**
 * Keeps the read marks (see ReadMarks) on the phone: a small file for each account,
 * under the account's name, the way favourites are kept. A list stays when you log
 * out, so that it is there again if the same account logs back in within the day, and
 * no other account is ever shown it.
 *
 * It is a record of what you looked at, so it goes nowhere: `folder` is one that
 * Android leaves out of every backup and every move to a new phone, and nothing in the
 * app that writes a file for you (the setup, a page sample, Diagnostics) reads it.
 *
 * The file is written by `writer`, off the main thread, straight after each change.
 */
class ReadList(
    private val folder: File,
    private val writer: Executor,
    private val now: () -> Long = System::currentTimeMillis
) {

    private val marks = ReadMarks(now)
    private var account: String? = null

    /** How many things the list holds, for Settings and Diagnostics. */
    val count: Int get() = marks.count

    /**
     * Whose list this is from now on; null when nobody is logged in, or the name is not
     * known yet. In that last case what you open is kept in memory, and goes on the
     * account's list as soon as its name is known. True when the list is another one
     * than before, so that the pages have to be told.
     */
    fun setAccount(name: String?): Boolean {
        val next = name?.lowercase(Locale.ROOT)?.takeIf { ACCOUNT.matches(it) }
        if (next == null) {
            val had = marks.count > 0
            account = null
            marks.clear()
            return had
        }
        if (next == account) return false
        // Somebody else's list goes; what was opened under no name yet is this account's.
        if (account != null) marks.clear()
        val carried = marks.count > 0
        account = next
        runCatching { fileOf(next).takeIf { it.isFile && it.length() <= MAX_BYTES }?.readText() }.getOrNull()?.let { marks.read(it) }
        if (carried) save()
        return true
    }

    /** Something was opened (see ReadMarks.open). */
    fun open(opened: List<String>): Boolean {
        if (!marks.open(opened)) return false
        save()
        return true
    }

    /** Drops what is over a day old. True when something was. */
    fun tidy(): Boolean {
        if (!marks.tidy()) return false
        save()
        return true
    }

    /** "Forget what I have read" in Settings: this account's list is emptied now. */
    fun forget() {
        marks.clear()
        save()
    }

    /** What a page is given. */
    fun marks(): String = marks.marks()

    fun untilNextDrop(): Long? = marks.untilNextDrop()

    /**
     * Removes the files of accounts that have opened nothing for a day: everything in
     * them has run out. (A file is written each time something is opened.)
     */
    fun sweep() {
        val mine = account
        writer.execute {
            runCatching {
                folder.listFiles()?.forEach { file ->
                    if (file.name != mine + ENDING && now() - file.lastModified() >= ReadMarks.KEEP_MS) file.delete()
                }
            }
        }
    }

    private fun fileOf(who: String) = File(folder, who + ENDING)

    private fun save() {
        val file = fileOf(account ?: return)
        val text = if (marks.count == 0) null else marks.write()
        writer.execute {
            runCatching {
                if (text == null) {
                    file.delete()
                    return@runCatching
                }
                folder.mkdirs()
                // Written beside the old one and then put in its place, so that there is
                // always a whole list, whenever the phone stops the app or runs out of power.
                val fresh = File(folder, file.name + ".new")
                FileOutputStream(fresh).use { out ->
                    out.write(text.toByteArray())
                    out.fd.sync()
                }
                if (!fresh.renameTo(file)) {
                    file.delete()
                    fresh.renameTo(file)
                }
            }
        }
    }

    private companion object {
        /** What a Reddit account's name can be, in small letters. (It names the file.) */
        val ACCOUNT = Regex("[a-z0-9_-]{2,24}")
        const val ENDING = ".marks"
        const val MAX_BYTES = 1024L * 1024
    }
}
