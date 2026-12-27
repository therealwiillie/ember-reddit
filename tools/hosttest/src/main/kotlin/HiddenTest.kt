// Checks for the "Hidden from All" list: how a name is read (HiddenNames.kt), and its
// place in the setup file (Setup.kt). Run by main in HostTest.kt.
import app.ember.reader.HiddenNames
import app.ember.reader.Setup
import org.json.JSONObject

fun checkHidden() {
    // ---- what can be typed or pasted
    val typed = mapOf(
        "pics" to "pics", " r/Pics " to "Pics", "/r/pics/" to "pics", "R/pics" to "pics", "u_some-one" to "u_some-one",
        "https://www.reddit.com/r/AskReddit/" to "AskReddit", "https://old.reddit.com/r/aww/comments/abc/x/" to "aww",
        "reddit.com/r/aww?x=1" to "aww", "HTTPS://Reddit.com/R/aww" to "aww",
        "" to null, "r/" to null, "a" to null, "two words" to null, "pics,aww" to null, "all" to null, "r/Popular" to null,
        "https://www.reddit.com/user/someone" to null, "https://example.com/r/pics" to null, "some-one" to null, "x".repeat(25) to null
    )
    for ((text, want) in typed) check("typed '$text'", HiddenNames.typed(text) == want, HiddenNames.typed(text))

    // ---- on and off the list, whatever the capitals
    val list = HiddenNames.clean(listOf("pics", "Aww", "PICS", "not a name", "all"))
    check("clean: each once, in order, only names", list == listOf("Aww", "pics"), list)
    check("has, whatever the capitals", HiddenNames.has(list, "aWW") && !HiddenNames.has(list, "news"))
    check("with", HiddenNames.with(list, "News") == listOf("Aww", "News", "pics"), HiddenNames.with(list, "News"))
    check("with one already there changes nothing", HiddenNames.with(list, "PICS") == list)
    check("with something that is no name", HiddenNames.with(list, "no good") == null)
    check("without, whatever the capitals", HiddenNames.without(list, "PICS") == listOf("Aww"))
    val full = HiddenNames.clean((1..HiddenNames.MAX).map { "zz_$it" })
    check("a full list takes no more, and loses nothing", full.size == HiddenNames.MAX && HiddenNames.with(full, "aaa") == null)
    check("...but one can come off", HiddenNames.without(full, "ZZ_7").size == HiddenNames.MAX - 1)

    // ---- in the setup file
    val now = Setup.Data(theme = "dune", hiddenFromAll = mapOf("someone" to listOf("Aww", "pics"), "other" to emptyList()))
    val out = Setup.write(now, "1.27")
    check("setup holds the lists", JSONObject(out).getJSONObject("hidden_from_all").getJSONArray("someone").length() == 2, out)
    check("setup comes back with them", Setup.read(out).data == now, Setup.read(out).data)
    check("an older file leaves the lists alone", Setup.read("""{"ember_setup":1,"theme":"dune"}""").data!!.hiddenFromAll.isEmpty())
    val only = Setup.read("""{"ember_setup":1,"hidden_from_all":{"SomeOne":["news","NEWS","bad name",3],"no good!":["aww"],"x1":"aww"}}""")
    check("only what is well-formed is taken", only.data == Setup.Data(hiddenFromAll = mapOf("someone" to listOf("news"))), only.data)
    check(
        "the change in words", Setup.changes(only.data!!, now) ==
            listOf("Hidden from All for u/someone: 1 from the file replace the 2 here"), Setup.changes(only.data!!, now)
    )
    check(
        "the same names in other capitals are no change",
        Setup.changes(Setup.Data(hiddenFromAll = mapOf("someone" to listOf("PICS", "aww"))), now).isEmpty()
    )
}
