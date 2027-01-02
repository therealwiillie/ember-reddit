// Checks for what themes have of their own besides colours (Touches.kt): what is sent to
// the pages, where the dots of a background lie, and that the entries are whole. How they
// look is checked by the page tests (touches.js) and by tools/check_themes.py. Run by main
// in HostTest.kt.
import app.ember.reader.Elements
import app.ember.reader.Touches
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.abs

fun checkTouches() {
    // ---- what a page is sent
    val mark = Touches.Mark(listOf(Touches.Stroke("M1 2L3 4", 1.8f)), listOf(Touches.Stroke("M1 2L3 4Z", 0f)))
    val both = Touches(
        up = mark, favourite = mark, eye = mark,
        ground = listOf(Touches.Glow("#112233", 50, 104, 90, 40, 10, 80), Touches.Dots("#0D1B21", "top right", 260, 409, 40, 10.8, 3.85, 75), Touches.Row("#170406", "M0 9L5 0L9 9Z", 9, 9, 60), Touches.Rings("#16271D", 100, 7, 40, 90), Touches.Tile("#112233", "M0 9L5 0", 9, 8, 50, 1.3))
    )
    val json = JSONObject(both.pageJson().toString())
    val up = json.getJSONObject("up")
    check("an arrow as it is sent", up.getJSONArray("off").similar(JSONArray("""[["M1 2L3 4",1.8]]""")) && up.getJSONArray("on").similar(JSONArray("""[["M1 2L3 4Z",0]]""")), up)
    check("the width of a line is the number that was written", "1.8]" in json.toString(), json)
    check("no downvote arrow, none sent", !json.has("down"))
    check("the favourite sign stays in the app: no page shows it", !json.has("favourite") && !json.has("eye"))
    check("the layers as they are sent", json.getJSONArray("ground").similar(JSONArray("""[["glow","#112233",50,104,90,40,10,80],["dots","#0D1B21","top right",260,409,40,10.8,3.85,75],["row","#170406","M0 9L5 0L9 9Z",9,9,60],["rings","#16271D",100,7,40,90],["tile","#112233","M0 9L5 0",9,8,50,1.3]]""")), json.get("ground"))
    check("no touches, nothing to send", Touches().pageJson().length() == 0)

    // ---- the dots: the same numbers as in the page group "touches", where ember.js draws them
    var count = 0
    var widths = 0.0
    var first: Triple<Double, Double, Double>? = null
    Touches.Dots("#0D1B21", "top right", 260, 409, 0, 10.8, 3.85, 75).each { x, y, r ->
        if (first == null) first = Triple(x, y, r)
        check("a dot inside its field", x in 0.0..260.0 && y in 0.0..409.0 && r > 0 && r <= 3.85, listOf(x, y, r))
        count++
        widths += r
    }
    check("as many dots as the pages draw", count == DOTS, count)
    check("as large as the pages draw them", abs(widths - DOT_WIDTHS) < 1.0, widths)
    check("the largest is in the corner", first == Triple(0.0, 0.0, 3.85), first)

    // ---- the lines of a tracker's screen: the same numbers as in the page group "touches"
    var lines = 0
    var sum = 0.0
    Touches.Rings("#16271D", 100, 7, 40, 100).lines { x1, y1, x2, y2 ->
        check("a line above the point the rings go round", y1 <= 0.001 && y2 <= 0.001, listOf(y1, y2))
        lines++
        sum += abs(x1) + abs(y1) + abs(x2) + abs(y2)
    }
    check("the very lines the pages draw", lines == RING_LINES && abs(sum - RING_SUM) < 25, listOf(lines, sum))

    // ---- a background that follows the clock
    val day = Touches.Glow("#112233", 50, 50, 40, 40, 0, 50, from = 8, until = 18)
    val night = Touches.Glow("#000011", 50, 50, 40, 40, 0, 50, from = 21, until = 29)
    val always = Touches.Row("#170406", "M0 9L5 0L9 9Z", 9, 9, 60)
    val sky = Touches(ground = listOf(day, night, always))
    for ((hour, there) in listOf(0 to night, 4 to night, 5 to null, 7 to null, 8 to day, 17 to day, 18 to null, 20 to null, 21 to night, 23 to night)) {
        check("the sky at $hour", sky.groundAt(hour) == listOfNotNull(there, always), sky.groundAt(hour).size)
    }
    check("a page is sent the sky of the hour, and noon unless it is told", sky.pageJson(2).getJSONArray("ground").getJSONArray(0).getString(1) == "#000011" && sky.pageJson().getJSONArray("ground").getJSONArray(0).getString(1) == "#112233")
    check("only such a background follows the clock", sky.followsClock && !both.followsClock && !Touches().followsClock)
    check("one theme has a sky, with something in it at every hour, and it changes four times a day", Touches.all.filterValues { it.followsClock }.keys == setOf("your_name") && Touches.all.getValue("your_name").let { all -> (0..23).all { all.groundAt(it).size >= 2 } && (0..23).count { all.groundAt(it) != all.groundAt((it + 1) % 24) } == 4 })
    check("every other background is the same at any hour", Touches.all.filterKeys { it != "your_name" }.values.all { all -> (0..23).all { all.groundAt(it) == all.ground } })

    // ---- favourites that are counted
    val balls = Touches.all.getValue("dragon_ball_z")
    fun stars(place: Int) = balls.favouriteAt(place)!!.single().path.count { it == 'Z' } - 1
    check("the first favourite has one star, the seventh seven, and the eighth one again", (0..8).map { stars(it) } == listOf(1, 2, 3, 4, 5, 6, 7, 1, 2), (0..8).map { stars(it) })
    check("one that is not in the list has the usual sign", balls.favouriteAt(-1) === balls.favourite!!.on)
    check("where nothing is counted all have the same sign", both.favouriteAt(0) === mark.on && both.favouriteAt(5) === mark.on && Touches().favouriteAt(3) == null)
    check("the pages are not told: no page shows a favourite", "M1" !in Touches(counted = listOf("M1 1L2 2Z")).pageJson().toString())

    // ---- the corners
    for ((corner, right, bottom) in listOf(Triple("top left", false, false), Triple("top right", true, false), Triple("bottom left", false, true), Triple("bottom right", true, true))) {
        val dots = Touches.Dots("#000000", corner, 1, 1, 0, 1.0, 1.0, 1)
        check("the corner $corner", dots.right == right && dots.bottom == bottom)
    }

    // ---- the elements: the same names as in the page group "touches", where ember.js picks by the same rule
    val symbols = Elements.SYMBOLS.split(' ')
    check("118 elements, each once, each of a kind with a colour", symbols.size == 118 && symbols.toSet().size == 118 && Elements.KINDS.length == 118 && Elements.KINDS.all { it - '0' in Elements.COLOURS.indices })
    for ((symbol, number) in listOf("H" to 1, "Na" to 11, "Fe" to 26, "Ag" to 47, "I" to 53, "Ba" to 56, "Lu" to 71, "Hf" to 72, "Au" to 79, "U" to 92, "Og" to 118)) check("element $symbol", symbols[number - 1] == symbol)
    for ((number, kind) in listOf(1 to '0', 2 to '1', 11 to '2', 20 to '3', 26 to '4', 50 to '5', 14 to '6', 53 to '7', 71 to '8', 89 to '9', 118 to '1')) check("the kind of element $number", Elements.KINDS[number - 1] == kind)
    for ((name, symbol) in ELEMENT_OF) check("the element of $name", Elements.of(name).symbol == symbol, Elements.of(name))
    check("no element begins with J: the letter alone", Elements.of("jokes").number == 0)
    check("the elements are sent only where a theme has them", !json.has("elements") && Touches(elements = true).pageJson().getJSONArray("elements").length() == 3)

    // ---- the entries
    val ideas = Touches.all.values.mapNotNull { it.own }
    check("no two themes share an idea, and the pages are told of it", ideas.toSet().size == ideas.size && Touches(own = "trail").pageJson().getString("own") == "trail" && !json.has("own"), ideas)
    check("Utopia has its leaves, its rabbit and its dots", Touches.all["utopia"].let { it?.up != null && it.favourite != null && it.ground.size == 2 })
    check("AMOLED has none", "amoled" !in Touches.all)
    for ((id, touches) in Touches.all) {
        check("$id has something of its own", touches.up != null || touches.favourite != null || touches.ground.isNotEmpty() || touches.own != null)
        for (dots in touches.ground.filterIsInstance<Touches.Dots>()) check("$id: a corner of the screen", Regex("(top|bottom) (left|right)").matches(dots.corner), dots.corner)
    }
}

/** What dotsPicture in ember.js draws for the same field (see touches.js). */
private const val DOTS = 784
private const val DOT_WIDTHS = 1406.95

/** What ringsPicture in ember.js draws: how many lines, and how far their ends are to the side and up, all added. */
private const val RING_LINES = 175
private const val RING_SUM = 178173.2

/** Names and the elements that stand for them (the same list is in touches.js). */
private val ELEMENT_OF = listOf(
    "patientgamers" to "Pa", "photography" to "P", "OLED" to "O", "ostranauts" to "Os", "todayilearned" to "Ta", "ireland" to "Ir",
    "memes" to "Mg", "zelda" to "Zn", "3Dprinting" to "Dy", "jokes" to "J", "QuantumComputing" to "Q", "1234" to "1", "xbox" to "Xe", "dataisbeautiful" to "Ds"
)
