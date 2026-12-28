// Checks for the list of what you have opened: the list itself (ReadMarks.kt) with a
// pretend clock, and how it is kept on the phone for each account (ReadList.kt), in a
// folder made for the test. Run by main in HostTest.kt.
import app.ember.reader.ReadList
import app.ember.reader.ReadMarks
import app.ember.reader.Setup
import java.io.File
import java.nio.file.Files
import java.util.concurrent.Executor

private const val HOUR = 60L * 60 * 1000

fun checkReadMarks() {
    var time = 1_800_000_000_000L
    val list = ReadMarks { time }
    fun has(mark: String) = mark in list.marks().split(' ')

    // ---- each thing for a day from the last time it was opened
    check("it lasts 24 hours", ReadMarks.KEEP_MS == 24 * HOUR && ReadMarks.KEEP_HOURS == 24)
    check("an empty list", list.count == 0 && list.marks() == "" && list.untilNextDrop() == null && !list.tidy())
    list.open(listOf("post1-1", "vid1-1"))
    time += 10 * HOUR
    list.open(listOf("post2-2"))
    check("two things, three marks", list.count == 2 && list.marks() == "post1-1 vid1-1 post2-2", list.marks())
    check("the first runs out in 14 hours", list.untilNextDrop() == 14 * HOUR, list.untilNextDrop())
    time += 14 * HOUR - 1
    check("a moment before its day is over it is still there", !list.tidy() && has("post1-1") && has("vid1-1"))
    time += 1
    check("...and when it is over it is gone, with all its marks", list.tidy() && !has("post1-1") && !has("vid1-1") && has("post2-2") && list.count == 1, list.marks())
    check("nothing is dropped twice", !list.tidy())
    time += 9 * HOUR
    list.open(listOf("post2-2"))
    time += 23 * HOUR
    check("opened again, its day starts again", !list.tidy() && has("post2-2") && list.untilNextDrop() == HOUR, list.untilNextDrop())
    check("...and it is one thing, not two", list.count == 1)
    time += HOUR
    check("...until that day is over", list.tidy() && list.count == 0)

    // ---- the phone's clock put back, and forward
    list.open(listOf("a-1"))
    time -= 5 * HOUR
    check("the clock put back: it stays, and does not last for more than a day from now", !list.tidy() && list.untilNextDrop() == 24 * HOUR, list.untilNextDrop())
    time += 24 * HOUR
    check("...and then goes", list.tidy() && list.count == 0)

    // ---- what is a mark, and what is not
    check("nothing usable is no thing", !list.open(emptyList()) && !list.open(listOf("", "no", "https://example.com/a-b", "A-1", "a-b-c", "a'-1", "toolongg-1")) && list.count == 0, list.marks())
    check("the usable ones count", list.open(listOf("</script>", "z9-0", "z9-0")) && list.marks() == "z9-0", list.marks())
    list.open((1..40).map { "m$it-1" })
    check("one thing has only so many marks", list.marks().split(' ').size == 1 + ReadMarks.MAX_MARKS, list.marks())
    list.clear()

    // ---- more learnt about a thing, or less known the next time
    list.open(listOf("p-1", "v-1"))
    list.open(listOf("p-1", "x-1"))
    check("everything known about a thing stays known", list.count == 1 && has("p-1") && has("v-1") && has("x-1"), list.marks())
    list.open(listOf("q-1", "v-1"))
    check("another post of the same video is a thing of its own", list.count == 2 && list.marks().split(' ').count { it == "v-1" } == 1, list.marks())
    list.clear()

    // ---- no more than fit: the ones opened longest ago go first
    for (i in 1..ReadMarks.MAX_ENTRIES + 5) { time += 1000; list.open(listOf("n$i-1", "w$i-1")) }
    check("no more than fit", list.count == ReadMarks.MAX_ENTRIES, list.count)
    check("...the oldest go first", !has("n5-1") && has("n6-1") && has("n${ReadMarks.MAX_ENTRIES + 5}-1"))
    list.open(listOf("n6-1"))
    time += 1000
    list.open(listOf("new-1"))
    check("...and one opened again just now is not among them", has("n6-1") && !has("n7-1"))
    val began = System.nanoTime()
    repeat(200) { list.open(listOf("n${it + 100}-1", "w${it + 100}-1")); list.tidy(); list.marks(); list.write() }
    val each = (System.nanoTime() - began) / 200 / 1_000_000.0
    check("a full list costs next to nothing each time something is opened", each < 10, each)

    // ---- written down and read back
    val again = ReadMarks { time }
    again.read(list.write())
    check("written and read back it is the same list", again.write() == list.write() && again.count == list.count)
    val small = ReadMarks { time }
    small.open(listOf("k-1", "l-1"))
    val text = small.write()
    time += 25 * HOUR
    val late = ReadMarks { time }
    late.read(text)
    check("read back a day later there is nothing left of it", late.count == 0)
    val odd = ReadMarks { time }
    odd.read("ember-read-marks 1\n$time good-1\nrubbish\n\n-5 b-1\n$time\n$time <b>-1 ok-1\n${time + 99} soon-1\n")
    check("lines that make no sense are passed over", odd.marks() == "good-1 ok-1 soon-1", odd.marks())
    check("...and a time still to come is now", odd.untilNextDrop() == 24 * HOUR, odd.untilNextDrop())
    val other = ReadMarks { time }
    other.read("something else entirely\n$time good-1")
    other.read("")
    check("another kind of file is not read at all", other.count == 0)
    val both = ReadMarks { time }
    both.open(listOf("s-1", "t-1"))
    both.read("ember-read-marks 1\n${time - 3 * HOUR} s-1 u-1\n${time - 2 * HOUR} old-1\n")
    check("read into a list that has something on it, both are kept and the later time counts", both.count == 2 && both.marks() == "old-1 s-1 t-1 u-1" && both.untilNextDrop() == 22 * HOUR, both.write())

    checkReadList()
}

private fun checkReadList() {
    val folder = Files.createTempDirectory("ember-read").toFile()
    val home = File(folder, "read")
    var time = System.currentTimeMillis()
    val atOnce = Executor { it.run() }
    fun app() = ReadList(home, atOnce) { time }
    val marks = { list: ReadList -> list.marks().split(' ').filter { it.isNotEmpty() }.toSet() }
    try {
        var app = app()
        check("a first start", app.setAccount("Someone") && app.count == 0 && !home.exists())
        app.open(listOf("a-1", "b-1"))
        app.open(listOf("c-1"))
        check("the same account again changes nothing", !app.setAccount("sOmeOne") && app.count == 2)

        // the app is closed and started again (or the phone is, or the app is updated)
        app = app()
        app.setAccount("someone")
        check("closed and started again: still there", marks(app) == setOf("a-1", "b-1", "c-1"), app.marks())
        check("...in one small file under the account's name, and nothing half-written beside it", home.list()?.toList() == listOf("someone.marks"), home.list()?.toList())
        val kept = File(home, "someone.marks").readText()
        check("...that holds times and marks, and nothing to read back", kept.lines().drop(1).filter { it.isNotEmpty() }.all { Regex("\\d+( [0-9a-z]+-[0-9a-z]+)+").matches(it) }, kept)

        // another account, and back
        check("logging out shows nothing", app.setAccount(null) && app.count == 0 && app.marks() == "")
        app.setAccount("other")
        check("another account does not see the first one's", app.count == 0 && app.marks() == "")
        app.open(listOf("z-1"))
        check("switching straight over shows only the other's own", app.setAccount("someone") && marks(app) == setOf("a-1", "b-1", "c-1"), app.marks())
        app.setAccount("other")
        check("...both ways", marks(app) == setOf("z-1"), app.marks())

        // logged in, but whose account it is not known yet
        app = app()
        app.setAccount(null)
        app.open(listOf("early-1"))
        check("before the name is known it counts, and is not written under any name", app.count == 1 && home.list()!!.size == 2, home.list()?.toList())
        check("once it is known it goes on that account's list, with what was there", app.setAccount("someone") && marks(app) == setOf("a-1", "b-1", "c-1", "early-1"), app.marks())
        app = app()
        app.setAccount("someone")
        check("...and is written down with it", "early-1" in marks(app), app.marks())
        app = app()
        app.setAccount(null)
        app.open(listOf("hers-1"))
        app.setAccount(null)
        app.setAccount("someone")
        check("...but not when somebody has logged out in between", "hers-1" !in marks(app), app.marks())

        // names that are not names
        app = app()
        for (name in listOf("", "x", "../someone", "a/b", "some one", "y".repeat(40))) { app.setAccount(name); app.open(listOf("n-1")) }
        check("a name that is none names no file", home.list()!!.toSet() == setOf("someone.marks", "other.marks"), home.list()?.toList())

        // forget
        app = app()
        app.setAccount("someone")
        app.forget()
        check("forgotten at once, here and on the phone", app.count == 0 && home.list()?.toList() == listOf("other.marks"), home.list()?.toList())
        app = app()
        app.setAccount("someone")
        check("...and still after a restart", app.count == 0)
        app.setAccount("other")
        check("...the other account's list is its own", marks(app) == setOf("z-1"), app.marks())

        // a day later
        time += 24 * HOUR
        check("a day later it has run out, and its file with it", app.tidy() && app.count == 0 && home.list()!!.isEmpty(), home.list()?.toList())
        app.open(listOf("today-1"))
        app.setAccount("someone")
        app.open(listOf("mine-1"))
        File(home, "other.marks").setLastModified(time - 25 * HOUR)
        File(home, "someone.marks").setLastModified(time - 25 * HOUR)
        app.sweep()
        check("the file of an account not used for a day is removed, never the one in use", home.list()?.toList() == listOf("someone.marks"), home.list()?.toList())

        // a file that is not what it should be
        File(home, "someone.marks").writeText("ember-read-marks 1\n" + "x".repeat(3_000_000))
        app = app()
        check("a file far too big is left alone", app.setAccount("someone") && app.count == 0)
        app.open(listOf("fresh-1"))
        app = app()
        app.setAccount("someone")
        check("...and replaced by the next thing opened", marks(app) == setOf("fresh-1"), app.marks())
    } finally {
        folder.deleteRecursively()
    }

    // ---- never in the setup file, and nothing that makes a file for you knows the list
    val fields = Setup.Data::class.java.declaredFields.map { it.name }
    check("the setup file has no place for it", fields.isNotEmpty() && fields.none { Regex("read|mark|open|visit", RegexOption.IGNORE_CASE).containsMatchIn(it) }, fields)
    val source = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "app/src/main/java/app/ember/reader") }.first { it.isDirectory }
    for (name in listOf("Setup.kt", "Sample.kt")) {
        check("$name does not know the list", !Regex("ReadList|ReadMarks|\\breads\\b").containsMatchIn(File(source, name).readText()))
    }
    val app = File(source, "MainActivity.kt").readText()
    val uses = Regex("reads\\.marks\\(\\)").findAll(app).count()
    check("the app hands the list to its pages in one place only", uses == 1, uses)
    check("...and those are old Reddit's alone", Regex("addDocumentStartJavaScript\\(page\\.web, readsScript\\(\\), setOf\\(\"https://\\\$OLD_HOST\"\\)\\)").containsMatchIn(app))
}
