
// Checks for the list of what you have opened: the marks (ReadMarks.kt), how the list is
// kept on the phone for each account (ReadStore.kt and ReadList.kt), and what a page is
// answered (ReadAnswers), on real SQLite databases in a folder made for the test. Run by
// main in HostTest.kt.
import android.database.sqlite.SQLiteDatabase
import android.os.Build
import app.ember.reader.ReadAnswers
import app.ember.reader.ReadList
import app.ember.reader.ReadMarks
import app.ember.reader.ReadStore
import app.ember.reader.Setup
import java.io.File
import java.io.RandomAccessFile
import java.nio.file.Files
import java.util.Random
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

private const val HOUR = 60L * 60 * 1000
private val atOnce = Executor { it.run() }

/** Runs `work` with a folder of its own, which is gone afterwards. */
private fun inFolder(work: (File) -> Unit) {
    val folder = Files.createTempDirectory("ember-read").toFile()
    try { work(File(folder, "read")) } finally { folder.deleteRecursively() }
}

/** What a page is answered about these marks: "101". */
private fun ReadList.looks(vararg marks: String) = ReadAnswers("key", this).ask("key", marks.joinToString(" "))

/** Made-up thing number `n`: a post and what it links to, and now and then a third mark. All different. */
private fun made(n: Int): List<String> {
    fun mark(seed: Long) = Random(seed).let { ReadMarks.text(it.nextLong()) }
    return listOfNotNull(mark(n * 4L), mark(n * 4L + 1), if (n % 4 == 0) mark(n * 4L + 2) else null)
}

fun checkReadMarks() {
    // ---- a mark as a number and back
    for (mark in listOf("a-1", "0-0", "1x3f-9k", "1z141z3-1z141z3", "zzzzzz-0", "0-1z141z3")) {
        check("the mark $mark comes back from its number", ReadMarks.number(mark)?.let { ReadMarks.text(it) } == mark, ReadMarks.number(mark))
    }
    check("the order of the two numbers counts", ReadMarks.number("a-1") != ReadMarks.number("1-a"))
    for (not in listOf("", "no", "https://example.com/a-b", "A-1", "a-b-c", "a'-1", "toolongg-1", "1z141z4-0", "zzzzzzz-1", "-1", "1-", " a-1")) {
        check("\"$not\" is no mark", ReadMarks.number(not) == null)
    }
    check("nothing usable is no thing", ReadMarks.thing(emptyList()) == null && ReadMarks.thing(listOf("", "</script>")) == null)
    check("the usable marks count, each once", ReadMarks.thing(listOf("</script>", "z9-0", "z9-0", "b-1"))?.map { ReadMarks.text(it) } == listOf("z9-0", "b-1"))
    check("one thing has only so many marks", ReadMarks.thing((1..40).map { "a$it-1" })?.size == ReadMarks.MAX_MARKS)

    // ---- a list as 1.29 and 1.30 wrote it
    val old = "ember-read-marks 1\n1800000000000 good-1 v-1\nnonsense\n 12 ok-1 \nabc no-1\n5\n-3 minus-1\n99999999999999999 soon-1\n"
    check("the old list is read, whatever its times; lines that make no sense are passed over",
        ReadMarks.fromText(old).map { thing -> thing.map { ReadMarks.text(it) } } == listOf(listOf("good-1", "v-1"), listOf("ok-1"), listOf("minus-1"), listOf("soon-1")),
        ReadMarks.fromText(old).size)
    check("another kind of file is not read at all", ReadMarks.fromText("something else\n12 a-1").isEmpty() && ReadMarks.fromText("").isEmpty())

    checkReadList()
    checkReadUpdate()
    checkReadTrouble()
    checkReadOpening()
    checkReadLate()
    checkReadStopped()
    checkReadDamage()
    checkReadHuge()
    checkReadPrivate()
}

private fun checkReadList() = inFolder { home ->
    fun app(name: String?) = ReadList(home, atOnce).also { it.setAccount(name) }
    fun files() = home.list().orEmpty().filter { !it.endsWith("-wal") && !it.endsWith("-shm") }.toSet()

    var app = ReadList(home, atOnce)
    check("a first start", app.setAccount("Someone") && app.count == 0 && app.looks("a-1") == "0")
    check("something is opened", app.open(listOf("a-1", "b-1")) && app.open(listOf("c-1")) && !app.open(listOf("?")) && app.count == 2)
    check("each of its marks is on the list, and no other", app.looks("a-1", "b-1", "x-1", "c-1", "1-a") == "11010", app.looks("a-1", "b-1", "x-1", "c-1", "1-a"))
    check("the same account again changes nothing", !app.setAccount("sOmeOne") && app.count == 2)
    app.open(listOf("a-1", "d-1"))
    check("opened again it is one thing, and what is new about it counts too", app.count == 2 && app.looks("a-1", "b-1", "d-1") == "111", app.count)
    app.open(listOf("e-1", "b-1"))
    check("another post of the same video is a thing of its own", app.count == 3, app.count)
    app.open(listOf("b-1"))
    check("...and so is the video itself, once it is opened by itself", app.count == 4, app.count)
    app.open(listOf("b-1"))
    check("...once", app.count == 4, app.count)

    // the app is closed and started again (or the phone is, or the app is updated)
    app = app("someone")
    check("closed and started again: still there, and still four things", app.count == 4 && app.looks("a-1", "b-1", "c-1", "d-1", "e-1", "f-1") == "111110", app.count)
    check("...in one database under the account's name", files() == setOf("someone.db"), files())

    // another account, and back
    check("logging out shows nothing", app.setAccount(null) && app.count == 0 && app.looks("a-1") == "0")
    check("...and logged out stays logged out", !app.setAccount(null))
    app.setAccount("other")
    check("another account does not see the first one's", app.count == 0 && app.looks("a-1", "c-1") == "00")
    app.open(listOf("z-1"))
    check("switching straight over shows only the other's own", app.setAccount("someone") && app.looks("a-1", "z-1") == "10")
    app.setAccount("other")
    check("...both ways", app.looks("a-1", "z-1") == "01" && app.count == 1)

    // logged in, but whose account it is not known yet
    app = app(null)
    app.open(listOf("early-1"))
    check("before the name is known it counts, and is not written under any name", app.count == 1 && app.looks("early-1") == "1" && files() == setOf("someone.db", "other.db"), files())
    check("once it is known it goes on that account's list, with what was there", app.setAccount("someone") && app.looks("a-1", "early-1") == "11" && app.count == 5, app.count)
    check("...and is written down with it", app("someone").looks("early-1") == "1")
    app = app(null)
    app.open(listOf("hers-1"))
    app.setAccount(null)
    app.setAccount("someone")
    check("...but not when somebody has logged out in between", app.looks("hers-1", "a-1") == "01")

    // names that are not names
    app = ReadList(home, atOnce)
    for (name in listOf("", "x", "../someone", "a/b", "some one", "y".repeat(40))) { app.setAccount(name); app.open(listOf("n-1")) }
    check("a name that is none names no file", files() == setOf("someone.db", "other.db"), files())

    // nothing runs out
    val before = app("someone").count
    home.listFiles()!!.forEach { it.setLastModified(System.currentTimeMillis() - 4000 * HOUR) }
    check("months later it is all still there", app("someone").let { it.count == before && it.looks("a-1", "early-1") == "11" })

    // forget
    app = app("someone")
    app.forget()
    check("forgotten at once", app.count == 0 && app.looks("a-1", "b-1", "early-1") == "000")
    val left = home.listFiles()!!.filter { it.name.startsWith("someone") }.sumOf { it.length() }
    check("...and nothing of it is left on the phone", left < 80_000 && home.listFiles()!!.filter { it.name.startsWith("someone") }.none { holds(it, ReadMarks.number("early-1")!!) }, left)
    app.open(listOf("new-1"))
    check("what is opened from then on counts", app.count == 1 && app.looks("a-1", "new-1") == "01")
    check("...and still after a restart", app("someone").let { it.count == 1 && it.looks("a-1", "new-1") == "01" })
    check("...the other account's list is its own", app("other").looks("z-1") == "1")

    // ---- what a page is answered
    val answers = ReadAnswers("key", app)
    check("without the key there is no answer", answers.ask("", "new-1") == "" && answers.ask(null, "new-1") == "" && answers.ask("Key", "new-1") == "")
    check("one answer for each mark asked about, nonsense too", answers.ask("key", "new-1  x new-1 ' -") == "100100", answers.ask("key", "new-1  x new-1 ' -"))
    check("nothing asked, nothing answered", answers.ask("key", "") == "" && answers.ask("key", null) == "")
    check("far too much at once is not answered", answers.ask("key", List(ReadMarks.MAX_ASKED + 1) { "a-1" }.joinToString(" ")) == "" && answers.ask("key", "x".repeat(200_000)) == "")
    check("as much as is allowed is", answers.ask("key", (1..ReadMarks.MAX_ASKED - 1).joinToString(" ") { it.toString(36) + "-2" } + " new-1").let { it.length == ReadMarks.MAX_ASKED && it.endsWith("01") && it.count { c -> c == '1' } == 1 })

    // ---- with its own thread, as in the app: what was just opened never looks unread in between
    val writer = Executors.newSingleThreadExecutor()
    app = ReadList(home, writer)
    app.setAccount("busy")
    var missed = 0
    var last = 0
    val asking = thread { while (last < 400) { val n = last; if (n > 0 && app.looks(made(n)[0], made(n)[1]) != "11") missed++ } }
    for (n in 1..400) { app.open(made(n)); last = n; if (app.looks(made(n)[0]) != "1") missed++ }
    asking.join()
    writer.shutdown()
    writer.awaitTermination(20, TimeUnit.SECONDS)
    check("what was just opened is on the list at every moment, while it is being written and after", missed == 0 && app.count == 400, "$missed missed, ${app.count} things")
}

/** Is this number anywhere in the file, as SQLite writes it? */
private fun holds(file: File, number: Long): Boolean {
    val bytes = java.nio.ByteBuffer.allocate(8).putLong(number).array()
    val all = file.readBytes()
    return (0..all.size - 8).any { at -> (0..7).all { all[at + it] == bytes[it] } }
}

/** The list Ember 1.30 left behind comes along. */
private fun checkReadUpdate() = inFolder { home ->
    home.mkdirs()
    val now = System.currentTimeMillis()
    val things = (1..2000).map { made(it) }
    fun text(list: List<List<String>>) = "ember-read-marks 1\n" + list.mapIndexed { i, marks -> "${now - i * 60_000L} ${marks.joinToString(" ")}\n" }.joinToString("")
    val mine = File(home, "someone.marks").apply { writeText(text(things)) }
    val hers = File(home, "other.marks").apply { writeText(text(listOf(listOf("hers-1", "hers-2")))) }
    mine.setLastModified(now - 90 * HOUR)

    fun app(name: String?) = ReadList(home, atOnce).also { it.setAccount(name) }
    var app = app("someone")
    val all = things.flatten()
    check("updated from 1.30: everything on the full list still looks read, older than a day too",
        app.count == 2000 && all.chunked(1000).all { piece -> app.looks(*piece.toTypedArray()).all { it == '1' } }, app.count)
    check("...and the old file is gone once it is safely over", !mine.exists() && File(home, "someone.db").exists())
    check("...and it is still there after the next start", app("someone").let { it.count == 2000 && it.looks(all.first(), all.last()) == "11" })
    check("another account's old list waits until that account is back", hers.exists() && app("other").looks("hers-1", "hers-2") == "11" && !hers.exists())

    // the phone died in the middle of the update: some of it is in the database, and the file is still there
    mine.writeText(text(things.take(1500) + listOf(listOf("late-1"))))
    app = app("someone")
    check("an update that was cut short is finished at the next start, with nothing twice", app.count == 2001 && app.looks("late-1") == "1" && !mine.exists(), app.count)

    // the database cannot be made: nothing is thrown away
    val third = File(home, "third.marks").apply { writeText(text(listOf(listOf("t-1")))) }
    File(home, "third.db").mkdirs()
    File(home, "third.db/x").writeText("in the way")
    app = app("third")
    check("when it cannot be written, the old list still counts and its file stays", app.looks("t-1") == "1" && third.exists() && app.trouble != null, app.trouble)
    check("...what it cannot say it does not say", app.looks("t-1", "x-1") == "1?", app.looks("t-1", "x-1"))
    check("...and Diagnostics name neither the account nor the file", app.trouble.orEmpty().let { "third" !in it && "/" !in it }, app.trouble)
    File(home, "third.db").deleteRecursively()
    check("...and comes over as soon as it can", app("third").let { it.looks("t-1") == "1" && it.trouble == null } && !third.exists())

    // a list from before that cannot be read (here: one that is far too long) is not thrown away for that
    val fifth = File(home, "fifth.marks")
    RandomAccessFile(fifth, "rw").use { it.setLength(3_000_000_000L) }
    app = app("fifth")
    check("an old list that cannot be read stays where it is, and Diagnostics say so", fifth.exists() && app.open(listOf("v-1")) && app.looks("v-1") == "1" && app.trouble == "the list from before could not be read", app.trouble)
    fifth.writeText(text(listOf(listOf("v-9"))))
    check("...and comes over when it can be read", app("fifth").let { it.looks("v-1", "v-9") == "11" && it.trouble == null } && !fifth.exists())

    // forgetting takes an old file with it, whatever it was still there for
    third.writeText(text(listOf(listOf("t-9"))))
    app = ReadList(home, atOnce).also { it.setAccount("third") }
    third.writeText(text(listOf(listOf("t-9"))))
    app.forget()
    check("forgetting forgets the old file as well", !third.exists() && app("third").let { it.count == 0 && it.looks("t-1", "t-9") == "00" })

    // and a file with nothing usable in it does no harm
    File(home, "fourth.marks").writeText("ember-read-marks 1\n" + "x".repeat(3_000_000))
    check("an old file with nonsense in it does no harm", app("fourth").let { it.count == 0 && it.open(listOf("f-1")) && it.looks("f-1") == "1" })
}

/** The phone is full, or the database is busy: nothing is lost. */
private fun checkReadTrouble() = inFolder { home ->
    val app = ReadList(home, atOnce)
    app.setAccount("someone")
    app.open(listOf("a-1"))
    SQLiteDatabase.failNext = "database or disk is full"
    app.open(listOf("b-1"))
    check("what could not be written still looks read", app.looks("a-1", "b-1") == "11" && app.count == 2)
    check("...Diagnostics can say so", app.trouble == "1 not saved yet, SQLiteFullException", app.trouble)
    check("...without naming anything that was opened", "b-1" !in app.trouble.orEmpty())
    app.open(listOf("c-1"))
    check("...and it is written with the next thing", app.trouble == null && ReadList(home, atOnce).also { it.setAccount("someone") }.let { it.count == 3 && it.looks("a-1", "b-1", "c-1") == "111" })
}

/** What the checks below rest on: each change is safely down before it counts as written, on an older Android as well. */
private fun checkReadOpening() {
    for (android in listOf(26, 28, 35)) inFolder { home ->
        Build.VERSION.SDK_INT = android
        try {
            val app = ReadList(home, atOnce).also { it.setAccount("someone") }
            check("Android's level $android: a log beside the database, and full syncing", SQLiteDatabase.last?.how() == "wal 2", SQLiteDatabase.last?.how())
            check("...and the list works", app.open(listOf("a-1")) && app.looks("a-1", "b-1") == "10" && ReadList(home, atOnce).also { it.setAccount("someone") }.looks("a-1") == "1")
        } finally {
            Build.VERSION.SDK_INT = 35
        }
    }
}

/** A page asks before the list can be read: it is not told that nothing was read, and hears when it can ask again. */
private fun checkReadLate() = inFolder { home ->
    ReadList(home, atOnce).also { it.setAccount("someone") }.open(listOf("a-1"))
    val writer = Executors.newSingleThreadExecutor()
    val busy = java.util.concurrent.CountDownLatch(1)
    writer.execute { busy.await() }
    val app = ReadList(home, writer)
    var told = 0
    app.onReadable = { told++ }
    app.setAccount("someone")
    app.open(listOf("b-1"))
    val first = app.looks("a-1", "b-1", "c-1")
    check("asked long before the list is there: what is known is said, and of the rest that it is not", first == "?1?" && told == 0, first)
    busy.countDown()
    writer.submit {}.get()
    writer.submit {}.get()
    check("...then the pages hear that they can ask again, once", told == 1, told)
    check("...and have the answer", app.looks("a-1", "b-1", "c-1") == "110" && told == 1, app.looks("a-1", "b-1", "c-1"))
    writer.shutdown()

    // nobody's name yet
    val nameless = ReadList(home, atOnce)
    nameless.setAccount(null)
    check("nobody's name known, nothing opened: nothing to say about it", nameless.trouble == null)
    nameless.open(listOf("n-1"))
    check("...opened without a name: Diagnostics say that it is not saved yet", nameless.trouble == "not saved yet, because the account's name is not known", nameless.trouble)
    nameless.setAccount("someone")
    check("...until the name is there", nameless.trouble == null && nameless.looks("n-1") == "1")
}

/** The app is stopped, or the phone dies, in the middle of writing. */
private fun checkReadStopped() {
    // Another program that does nothing but open things is stopped the hard way, in the middle.
    val java = File(System.getProperty("java.home"), "bin/java").path
    var lost = 0
    var halves = 0
    var written = 0
    val rounds = (1..4).map { round ->
        thread {
            inFolder { home ->
                val one = ProcessBuilder(java, "-cp", System.getProperty("java.class.path"), "ReadTestKt", home.path)
                    .redirectError(ProcessBuilder.Redirect.DISCARD).start()
                val said = ArrayList<Int>()
                val reader = one.inputStream.bufferedReader()
                while (true) {
                    val line = reader.readLine() ?: break
                    line.toIntOrNull()?.let { said += it }
                    if (said.size >= 150 * round) { one.destroyForcibly(); break }
                }
                one.waitFor()
                generateSequence { runCatching { reader.readLine() }.getOrNull() }.forEach { line -> line.toIntOrNull()?.let { said += it } }
                val app = ReadList(home, atOnce).also { it.setAccount("someone") }
                val sure = said.dropLast(1)   // (the last number may have been cut short itself)
                synchronized(java) {
                    written += sure.size
                    lost += sure.count { n -> app.looks(*made(n).toTypedArray()).any { it == '0' } }
                    halves += (1..said.size + 50).count { n -> app.looks(*made(n).toTypedArray()).toSet().size > 1 }
                }
            }
        }
    }
    rounds.forEach { it.join() }
    check("stopped the hard way in the middle of writing, four times: nothing that was written is lost", written > 1000 && lost == 0, "$written written, $lost lost")
    check("...and no thing is there by half", halves == 0, halves)

    // The power goes: the last thing being written to the log ends anywhere at all.
    inFolder { home ->
        val app = ReadList(home, atOnce)
        app.setAccount("someone")
        for (n in 1..60) app.open(made(n))
        val whole = File(home, "someone.db")
        val log = File(home, "someone.db-wal")
        check("(what is written goes to the log first)", log.length() > 100_000, log.length())
        var bad = 0
        var least = 61
        var most = -1
        val random = Random(7)
        for (i in 0 until 40) {
            val cut = if (i == 0) log.length() else (random.nextDouble() * log.length()).toLong()
            val copy = File(home.parentFile, "copy$i").apply { mkdirs() }
            whole.copyTo(File(copy, "someone.db"))
            log.copyTo(File(copy, "someone.db-wal"))
            RandomAccessFile(File(copy, "someone.db-wal"), "rw").use { it.setLength(cut) }
            val after = ReadList(copy, atOnce).also { it.setAccount("someone") }
            val there = (1..60).map { n -> after.looks(*made(n).toTypedArray()) }
            val upTo = there.takeWhile { '0' !in it }.size
            // (whole things only, the first so many of them, and a count that agrees)
            if (there.drop(upTo).any { '1' in it } || after.count != upTo || after.trouble != null || !after.open(listOf("n-1"))) bad++
            least = minOf(least, upTo)
            most = maxOf(most, upTo)
        }
        check("power lost at 40 different moments: always a whole list, up to some moment, that goes on working", bad == 0 && most == 60 && least < 30, "$bad bad, $least to $most things")
    }
}

/** The program that is stopped the hard way: opens one thing after another, and says so once each is written. */
fun main(args: Array<String>) {
    val app = ReadList(File(args[0]), atOnce)
    app.setAccount("someone")
    for (n in 1..100_000) {
        app.open(made(n))
        if (app.trouble != null) break
        println(n)
        System.out.flush()
    }
}

/** The file itself is damaged (a worn-out phone): what can still be read is kept. */
private fun checkReadDamage() = inFolder { home ->
    val many = 20_000
    fun fill(name: String): ReadList {
        home.mkdirs()
        File(home, "$name.marks").writeText("ember-read-marks 1\n" + (1..many).joinToString("") { "1 ${made(it).joinToString(" ")}\n" })
        return ReadList(home, atOnce).also { it.setAccount(name); it.setAccount(null) }
    }
    fun here(app: ReadList) = (1..many).chunked(500).sumOf { piece -> app.looks(*piece.map { made(it)[0] }.toTypedArray()).count { it == '1' } }

    fill("worn")
    val file = File(home, "worn.db")
    RandomAccessFile(file, "rw").use { it.seek(file.length() / 2 / 4096 * 4096); it.write(ByteArray(4096) { 0x5A }) }
    var app = ReadList(home, atOnce).also { it.setAccount("worn") }
    here(app)   // (comes across the damage, which is mended there and then)
    app.open(listOf("after-1"))
    val kept = here(app)
    check("a damaged list is mended with nearly everything still on it", kept > many * 0.98 && kept < many, "$kept of $many")
    check("...goes on working", app.looks("after-1") == "1" && app.trouble == null, app.trouble)
    check("...leaves nothing lying about", home.list()!!.none { "damaged" in it }, home.list()?.toList())
    check("...and is whole at the next start", ReadList(home, atOnce).also { it.setAccount("worn") }.let { here(it) == kept && it.looks("after-1") == "1" && it.count == app.count })

    // damaged, and the phone is full just when it is being mended
    fill("full")
    val other = File(home, "full.db")
    RandomAccessFile(other, "rw").use { it.seek(other.length() / 2 / 4096 * 4096); it.write(ByteArray(4096) { 0x5A }) }
    app = ReadList(home, atOnce).also { it.setAccount("full") }
    var told = 0
    app.onReadable = { told++ }
    SQLiteDatabase.failNext = "database or disk is full"
    var unsure = 0
    for (piece in (1..many).chunked(500)) { unsure += app.looks(*piece.map { made(it)[0] }.toTypedArray()).count { it == '?' }; if (unsure > 0) break }
    check("where the damage is, a page is told that the app cannot say", unsure == 500, unsure)
    check("(the phone was full as it was being mended)", app.trouble != null && SQLiteDatabase.failNext == null, app.trouble)
    check("...the damaged one is still there, with everything in it", File(home, "full.db.damaged").exists())
    app.open(listOf("after-1"))
    val saved = here(app)
    check("...and mended with the next thing that is opened: nearly everything is there", saved > many * 0.98 && app.looks("after-1") == "1" && app.trouble == null, "$saved of $many")
    check("...the pages have heard that they can ask again", told == 1, told)
    check("...nothing is left lying about, and it is whole at the next start", home.list()!!.none { "damaged" in it } && here(ReadList(home, atOnce).also { it.setAccount("full") }) == saved, home.list()?.toList())

    // the same, with the app closed in between
    fill("shut")
    val third = File(home, "shut.db")
    RandomAccessFile(third, "rw").use { it.seek(third.length() / 2 / 4096 * 4096); it.write(ByteArray(4096) { 0x5A }) }
    app = ReadList(home, atOnce).also { it.setAccount("shut") }
    SQLiteDatabase.failNext = "database or disk is full"
    here(app)
    SQLiteDatabase.failNext = null
    app = ReadList(home, atOnce).also { it.setAccount("shut") }
    check("...also when the app is started again first", here(app) > many * 0.98 && home.list()!!.none { "damaged" in it }, here(app))

    // not a database at all any more
    File(home, "gone.db").writeText("this is not a database ".repeat(1000))
    app = ReadList(home, atOnce).also { it.setAccount("gone") }
    check("a file that is no database any more is started afresh", app.open(listOf("g-1")) && app.looks("g-1") == "1" && app.trouble == null && ReadList(home, atOnce).also { it.setAccount("gone") }.looks("g-1") == "1", app.trouble)
}

/** Half a million things. */
private fun checkReadHuge() = inFolder { home ->
    val many = 500_000
    home.mkdirs()
    fun time(work: () -> Unit): Double {
        val each = (1..60).map { System.nanoTime().let { at -> work(); (System.nanoTime() - at) / 1e6 } }.sorted()
        return each[each.size / 2]
    }
    // (What a page asks about when it draws: 25 posts, two or three marks each, a few of them opened.)
    var go = 0
    val page = { go++; (0 until 25).flatMap { made(if (it % 5 == 0) 1 + (go * 31 + it) * 97 % many else many * 2 + go * 25 + it) }.toTypedArray() }

    val small = ReadList(home, atOnce).also { it.setAccount("empty") }
    repeat(200) { small.looks(*page()) }
    val askSmall = time { small.looks(*page()) }
    var next = many * 3
    val openSmall = time { small.open(made(next++)) }

    // (By way of the store itself, many at a time: one by one would take a quarter of an hour.)
    ReadStore(File(home, "full.db")).run {
        open()
        for (piece in 0 until 10) add((piece * many / 10 + 1..(piece + 1) * many / 10).map { n -> ReadMarks.thing(made(n))!! })
        close()
    }
    val size = File(home, "full.db").length() / 1e6
    val startAt = System.nanoTime()
    val full = ReadList(home, atOnce).also { it.setAccount("full") }
    val start = (System.nanoTime() - startAt) / 1e6
    check("half a million things are on the list", full.count == many && full.looks(*made(1).toTypedArray()).all { it == '1' } && full.looks(*made(many).toTypedArray()).all { it == '1' }, full.count)
    repeat(200) { full.looks(*page()) }
    val askFull = time { full.looks(*page()) }
    val openFull = time { full.open(made(next++)) }
    println("  half a million things: %.1f MB; starting with it %.1f ms; asking about 25 posts %.2f ms (empty list %.2f ms); opening one %.2f ms (empty list %.2f ms)"
        .format(size, start, askFull, askSmall, openFull, openSmall))
    check("they take 20 to 40 MB", size in 15.0..40.0, size)
    check("starting the app with them is as quick as ever", start < 100, start)
    check("a page is answered in no time at all", askFull < 5, askFull)
    check("opening something is written just as quickly", openFull < openSmall + 15, "$openFull against $openSmall")
}

private fun checkReadPrivate() {
    // ---- never in the setup file, and nothing that makes a file for you knows the list
    val fields = Setup.Data::class.java.declaredFields.map { it.name }
    check("the setup file has no place for it", fields.isNotEmpty() && (fields - "hideRead").none { Regex("read|mark|open|visit", RegexOption.IGNORE_CASE).containsMatchIn(it) }, fields)
    check("...the eye in it is a switch and no more", Setup.Data::class.java.getDeclaredField("hideRead").type == java.lang.Boolean::class.java)
    val source = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "app/src/main/java/app/ember/reader") }.first { it.isDirectory }
    for (name in listOf("Setup.kt", "Sample.kt", "Feedback.kt", "FeedbackDialog.kt")) {
        check("$name does not know the list", !Regex("ReadList|ReadMarks|ReadStore|\\breads\\.").containsMatchIn(File(source, name).readText()))
    }
    val app = File(source, "MainActivity.kt").readText()
    check("the list is kept where Android makes no backups", "ReadList(File(noBackupFilesDir, \"read\")" in app)
    check("the key is handed out in one script only", Regex("\\bREADS_KEY\\b").findAll(app).count() == 4 && "private fun readKeyScript()" in app, Regex("\\bREADS_KEY\\b").findAll(app).count())
    check("...that runs on old Reddit's pages alone", Regex("addDocumentStartJavaScript\\(page\\.web, readKeyScript\\(\\), setOf\\(\"https://\\\$OLD_HOST\"\\)\\)").containsMatchIn(app))
    val report = app.substringAfter("val report = buildString").substringBefore("\n    /**")
    check("(those are the lines of Diagnostics)", "Read marks: " in report && report.length < 20_000, report.length)
    check("Diagnostics have the number of things, and no more", Regex("reads\\.\\w+").findAll(report).map { it.value }.toSet() == setOf("reads.count", "reads.trouble"),
        Regex("reads\\.\\w+").findAll(report).map { it.value }.toSet())
}
