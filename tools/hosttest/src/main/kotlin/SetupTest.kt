// Checks for the setup file (Setup.kt): what is exported is what is read back, and
// anything a file should not hold is left alone. Run by main in HostTest.kt.
import app.ember.reader.FeedLayout
import app.ember.reader.Setup
import org.json.JSONObject

fun checkSetup() {
    val now = Setup.Data(
        theme = "dune", fastLoading = true, blurNsfw = false, feedLayout = FeedLayout.CARDS, videoMuted = false,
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
}
