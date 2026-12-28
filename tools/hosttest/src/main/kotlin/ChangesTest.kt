// Checks for the list behind Settings > What changed (Changes.kt): how it is read from
// ember.js, and that pages are given ember.js without it. Run by main in HostTest.kt.
import app.ember.reader.Change
import app.ember.reader.Changes
import java.io.File

fun checkChanges() {
    val script = """
        (function () { var WHATS_NEW = ['1.30', 'a few words']; })();

        /* What changed in every version: a copy of CHANGELOG.md.
        [what changed: start]
        ## Ember 1.30 (3 January 2027)
        - One thing.
        - Another "thing", with a dash - and more.
        ## Ember 1.29 (28 December 2026, build 66)
        - A third.

        ## Ember build 5 (8 December 2026)
        - A fourth.
        [what changed: end] */
    """.trimIndent()
    val list = Changes.read(script)
    check("changes: every version, in order", list.map { it.version ?: "b${it.build}" } == listOf("1.30", "1.29", "b5"), list)
    check("...the newest without a build number", list[0] == Change("1.30", null, "3 January 2027", listOf("One thing.", "Another \"thing\", with a dash - and more.")), list[0])
    check("...an older one with its own", list[1] == Change("1.29", 66, "28 December 2026", listOf("A third.")), list[1])
    check("...a build from before versions", list[2] == Change(null, 5, "8 December 2026", listOf("A fourth.")), list[2])
    check("...the same from a file with Windows line ends", Changes.read(script.replace("\n", "\r\n")) == list)

    // ---- which one is in use
    check("the version in use is marked by its version", list.filter { it.isInUse("1.30", 70) } == listOf(list[0]))
    check("...whatever build it is", list.filter { it.isInUse("1.29", 66) } == listOf(list[1]))
    check("...a build without a version by its number", list.filter { it.isInUse("build 5", 5) } == listOf(list[2]))
    check("...and none when it is not on the list", list.none { it.isInUse("1.3", 66) })

    // ---- a page is given everything but the list
    val rest = Changes.without(script)
    check("without the list the script is all still there", rest.startsWith("(function () { var WHATS_NEW = ['1.30', 'a few words']; })();"), rest)
    check("...the list is not", "One thing" !in rest && "## Ember" !in rest && Changes.read(rest).isEmpty(), rest)
    check("...and the comment it was in is still closed", rest.trimEnd().endsWith("[what changed: end] */"), rest)

    // ---- an ember.js without a list, or with a broken one, does no harm
    for (broken in listOf(
        "", "var a = 1;", script.replace("[what changed: end]", ""), script.replace("[what changed: start]", ""),
        "[what changed: end] [what changed: start]"
    )) {
        check("no list to be read", Changes.read(broken).isEmpty())
        check("...then the script is left as it is", Changes.without(broken) == broken)
    }
    val odd = Changes.read(script.replace("## Ember 1.29 (28 December 2026, build 66)", "## Ember 1.29 some day"))
    check("a heading that cannot be read takes its own lines with it, no others'", odd.map { it.version } == listOf("1.30", null) && odd[0].lines.size == 2, odd)

    // ---- the real one
    val folder = generateSequence(File("").absoluteFile) { it.parentFile }.first { File(it, "version.txt").exists() }
    val real = File(folder, "app/src/main/assets/ember.js").readText()
    val version = File(folder, "version.txt").readText().trim()
    val all = Changes.read(real)
    check("ember.js: the newest is the version being built", all.firstOrNull()?.version == version, all.firstOrNull())
    check("...and the list goes back to the first build", all.size >= 28 && all.last() == Change(null, 1, "8 December 2026", listOf("The first version of Ember.")), all.lastOrNull())
    check("...with a build number for every version but this one", all.drop(1).all { it.build != null }, all.filter { it.build == null })
    check("...every entry in CHANGELOG.md is on it", all.size == File(folder, "CHANGELOG.md").readLines().count { it.startsWith("## ") }, all.size)
    val page = Changes.without(real)
    check("a page is given ember.js without the list", page.length < real.length - 4000 && "## Ember" !in page && page.count { it == '\n' } > 10_000, real.length - page.length)
}
