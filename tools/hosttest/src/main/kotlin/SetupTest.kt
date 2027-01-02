// Checks for the setup file (Setup.kt): what is exported is what is read back, and
// anything a file should not hold is left alone. Run by main in HostTest.kt.
import app.ember.reader.FeedLayout
import app.ember.reader.HideRead
import app.ember.reader.Setup
import app.ember.reader.ThumbSide
import org.json.JSONObject
import java.io.File

fun checkSetup() {
    val now = Setup.Data(
        theme = "dune", fastLoading = true, blurNsfw = false, feedLayout = FeedLayout.CARDS,
        thumbSide = ThumbSide.RIGHT, hideRead = false, videoMuted = false,
        folded = setOf("defaults"), favourites = mapOf("someone" to listOf("aww", "pics"))
    )

    // ---- the feed layout by itself
    check("layout names", FeedLayout.entries.map { it.id } == listOf("cards", "compact"))
    check("layout found by name", FeedLayout.byId("compact") == FeedLayout.COMPACT && FeedLayout.byId("cards") == FeedLayout.CARDS)
    check("layout unknown or missing", FeedLayout.byId("Compact") == null && FeedLayout.byId("") == null && FeedLayout.byId(null) == null)

    // ---- out to a file and back
    for (layout in FeedLayout.entries) {
        val out = Setup.write(now.copy(feedLayout = layout), "1.26")
        check("layout written ${layout.id}", JSONObject(out).get("feed_layout") == layout.id, out)
        check("setup comes back ${layout.id}", Setup.read(out).data == now.copy(feedLayout = layout), Setup.read(out).data)
    }
    check("no layout, no entry", !JSONObject(Setup.write(now.copy(feedLayout = null), "1.26")).has("feed_layout"))
    check("file format is still 1", JSONObject(Setup.write(now, "1.26")).getInt("ember_setup") == 1)

    // ---- a file from before there was a layout
    val older = Setup.read("""{"ember_setup":1,"theme":"dune","fast_loading":false}""")
    check("older file is read", older.data == Setup.Data(theme = "dune", fastLoading = false), older.data)
    check("older file leaves the layout alone", Setup.changes(older.data!!, now.copy(feedLayout = FeedLayout.COMPACT)) == listOf("Fast loading: turned off"))

    // ---- an entry this Ember does not know is passed over (as older Embers pass over the layout)
    val newer = Setup.read("""{"ember_setup":1,"theme":"dune","something_new":"yes"}""")
    check("unknown entry is ignored", newer.data == Setup.Data(theme = "dune") && newer.problem.isEmpty(), newer.problem)

    // ---- only the two names are taken, written exactly so
    for (bad in listOf("\"Compact\"", "\"compact \"", "\"list\"", "\"\"", "true", "1", "null", "[\"compact\"]", "{}")) {
        val read = Setup.read("""{"ember_setup":1,"theme":"dune","feed_layout":$bad}""")
        check("layout $bad is ignored", read.data == Setup.Data(theme = "dune"), read.data)
        check("nothing but layout $bad", Setup.read("""{"ember_setup":1,"feed_layout":$bad}""").data == null)
    }

    // ---- a file that holds only the layout, and the words shown before importing
    val only = Setup.read("""{"ember_setup":1,"feed_layout":"compact"}""")
    check("only the layout", only.data == Setup.Data(feedLayout = FeedLayout.COMPACT) && only.problem.isEmpty(), only.problem)
    check("layout change in words", Setup.changes(only.data!!, now) == listOf("Feed layout: Cards becomes Compact"), Setup.changes(only.data!!, now))
    check(
        "layout change back in words",
        Setup.changes(now, now.copy(feedLayout = FeedLayout.COMPACT)) == listOf("Feed layout: Compact becomes Cards")
    )
    check("same layout, nothing to change", Setup.changes(only.data!!, now.copy(feedLayout = FeedLayout.COMPACT)).isEmpty())
    check("same setup, nothing to change", Setup.changes(now, now).isEmpty())

    // ---- the side of the thumbnails, and the eye
    check("the two sides", ThumbSide.entries.map { it.id } == listOf("right", "left") && ThumbSide.byId("left") == ThumbSide.LEFT && ThumbSide.byId("Left") == null && ThumbSide.byId(null) == null)
    for (side in ThumbSide.entries) for (hide in listOf(true, false)) {
        val mine = now.copy(thumbSide = side, hideRead = hide)
        val out = JSONObject(Setup.write(mine, "1.31"))
        check("${side.id}, $hide: written", out.get("thumbnail_side") == side.id && out.get("hide_read_posts") == hide, out)
        check("${side.id}, $hide: comes back", Setup.read(out.toString()).data == mine, Setup.read(out.toString()).data)
    }
    val from130 = Setup.read(JSONObject(Setup.write(now.copy(thumbSide = null, hideRead = null), "1.30")).toString())
    check("a file from 1.30 leaves both alone", from130.data == now.copy(thumbSide = null, hideRead = null) &&
        Setup.changes(from130.data!!, now.copy(thumbSide = ThumbSide.LEFT, hideRead = true)).isEmpty(), from130.data)
    for (bad in listOf("\"Left\"", "\"middle\"", "true", "0", "null", "[\"left\"]")) {
        check("side $bad is ignored", Setup.read("""{"ember_setup":1,"theme":"dune","thumbnail_side":$bad}""").data == Setup.Data(theme = "dune"))
    }
    for (bad in listOf("\"true\"", "1", "null", "{}")) {
        check("eye $bad is ignored", Setup.read("""{"ember_setup":1,"theme":"dune","hide_read_posts":$bad}""").data == Setup.Data(theme = "dune"))
    }
    val both = Setup.read("""{"ember_setup":1,"thumbnail_side":"left","hide_read_posts":true}""")
    check("a file with only those two", both.data == Setup.Data(thumbSide = ThumbSide.LEFT, hideRead = true), both.data)
    check("in words", Setup.changes(both.data!!, now) == listOf("Thumbnails: on the left", "Read posts in feeds: hidden"), Setup.changes(both.data!!, now))
    check("and back", Setup.changes(now, now.copy(thumbSide = ThumbSide.LEFT, hideRead = true)) == listOf("Thumbnails: on the right", "Read posts in feeds: shown"))

    // ---- theme decorations
    for (on in listOf(true, false)) {
        val out = JSONObject(Setup.write(now.copy(decorations = on), "1.34"))
        check("decorations $on: written", out.get("theme_decorations") == on, out)
        check("decorations $on: comes back", Setup.read(out.toString()).data == now.copy(decorations = on))
    }
    check("a file from before leaves decorations alone", !JSONObject(Setup.write(now, "1.33")).has("theme_decorations") && Setup.changes(now, now.copy(decorations = false)).isEmpty())
    for (bad in listOf("\"true\"", "1", "null", "{}")) {
        check("decorations $bad is ignored", Setup.read("""{"ember_setup":1,"theme":"dune","theme_decorations":$bad}""").data == Setup.Data(theme = "dune"))
    }
    val dressed = Setup.read("""{"ember_setup":1,"theme_decorations":false}""")
    check("a file with only decorations", dressed.data == Setup.Data(decorations = false), dressed.problem)
    check("decorations in words", Setup.changes(dressed.data!!, now.copy(decorations = true)) == listOf("Theme decorations: turned off"))

    // ---- from Ember to Ember Beta and back: one kind of file, with everything in it
    val full = Setup.Data(
        theme = "dune", fastLoading = false, blurNsfw = true, feedLayout = FeedLayout.COMPACT, thumbSide = ThumbSide.LEFT, hideRead = true,
        videoMuted = true, folded = setOf("defaults"), favourites = mapOf("someone" to listOf("aww", "pics")), hiddenFromAll = mapOf("someone" to listOf("cats"))
    )
    for ((from, version) in listOf("Ember" to "1.32", "Ember Beta" to "1.33 beta 2")) {
        val file = Setup.write(full, version)
        check("a file from $from says which version wrote it", JSONObject(file).getString("ember_version") == version)
        check("...and is read whole by the other one", Setup.read(file).data == full && Setup.read(file).problem.isEmpty(), Setup.read(file).data)
    }
    check("the file's name says which app it came from", Setup.fileName(beta = false).matches(Regex("ember-setup-\\d{4}-\\d\\d-\\d\\d\\.json")) && Setup.fileName(beta = true).matches(Regex("ember-beta-setup-\\d{4}-\\d\\d-\\d\\d\\.json")), Setup.fileName(true))

    // ---- where there is an eye: the feeds, and the same ones ember.js leaves read posts out of
    for (path in listOf("/", "/r/all", "/r/all/", "/r/popular/new/", "/r/cats/top", "/r/one+two/", "/r/u_some-one/", "/user/someone/m/things/", "/user/someone/m/things/rising", "/new/", "/best")) {
        check("an eye at $path", HideRead.worksAt(path))
    }
    for (path in listOf("", "/r/cats/comments/abc/title/", "/comments/abc", "/user/someone/", "/user/someone/saved/", "/u/someone", "/search", "/r/cats/search", "/message/inbox/", "/r/cats/submit", "/r/cats/wiki/index", "/prefs/", "/login", "/subreddits/mine/")) {
        check("no eye at $path", !HideRead.worksAt(path))
    }
    val app = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "app/src/main") }.first { it.isDirectory }
    val page = Regex("var FEED_ADDRESS = /(.*)/;").find(File(app, "assets/ember.js").readText())!!.groupValues[1].replace("\\/", "/")
    val mine = Regex("\"(\\^/.*)\"").find(File(app, "java/app/ember/reader/HideRead.kt").readText())!!.groupValues[1]
    check("the eye and ember.js mean the same feeds", page == mine, "$page against $mine")
}
