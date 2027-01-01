// Checks for how the themes are laid out in their picker (ThemeShelf.kt), for every size
// of screen and of letters, and that Themes.kt fills every tab. Run by main in HostTest.kt.
import app.ember.reader.ThemeGroup
import app.ember.reader.ThemeShelf
import java.io.File

fun checkShelf() {
    // ---- what is on the tabs
    check("there are four tabs, in this order", ThemeShelf.tabs.map { ThemeShelf.title(it) } == listOf("Films", "TV series", "Anime", "Video games"))
    val source = File("../../app/src/main/java/app/ember/reader/Themes.kt").takeIf { it.exists() } ?: File("app/src/main/java/app/ember/reader/Themes.kt")
    val groups = Regex("group = ThemeGroup\\.(\\w+), light = (true|false)").findAll(source.readText()).map { ThemeGroup.valueOf(it.groupValues[1]) to (it.groupValues[2] == "true") }.toList()
    for (group in ThemeShelf.tabs) check("${ThemeShelf.title(group)}: fifteen themes", groups.count { it.first == group } == 15, groups.count { it.first == group })
    check("only one theme is on no tab", groups.count { it.first !in ThemeShelf.tabs } == 1 && groups.size == 61, groups.size)
    for (group in ThemeShelf.tabs) check("${ThemeShelf.title(group)}: light themes as well as dark ones", groups.filter { it.first == group }.map { it.second }.toSet().size == 2)
    check("what is said of a theme", ThemeShelf.kind(ThemeGroup.TV, false) == "TV series" && ThemeShelf.kind(ThemeGroup.FILM, true) == "Film, light" && ThemeShelf.kind(ThemeGroup.PLAIN, false) == "True black")

    // ---- how many side by side (the width without the margins of the page)
    for ((screen, scale, columns) in listOf(
        Triple(390f, 1f, 3), Triple(360f, 1f, 3), Triple(320f, 1f, 3), Triple(412f, 1.15f, 3), Triple(412f, 1.3f, 3),
        Triple(360f, 1.3f, 2), Triple(320f, 1.3f, 2), Triple(412f, 2f, 2), Triple(320f, 2f, 2), Triple(390f, 0.85f, 3),
        Triple(800f, 1f, 6), Triple(1280f, 1f, 6), Triple(800f, 2f, 3)
    )) check("a screen $screen wide with letters of $scale: $columns to a row", ThemeShelf.columns(screen - 14, scale) == columns, ThemeShelf.columns(screen - 14, scale))

    // ---- the tabs
    for (width in listOf(280, 306, 346, 398, 786)) for (scale in listOf(0.85, 1.0, 1.3, 1.6, 2.0)) {
        val needed = listOf(38, 66, 46, 90).map { (it * scale).toInt() + 16 }
        val places = ThemeShelf.tabPlaces(needed, width)
        val name = "tabs on $width with letters of $scale"
        check("$name: all four are there", places.size == 4)
        for ((row, here) in places.groupBy { it.row }) {
            check("$name: row $row is filled from edge to edge, with nothing on top of anything", here.first().left == 0 && here.zipWithNext().all { (a, b) -> a.left + a.width == b.left } && here.last().let { it.left + it.width } == width, here)
        }
        if (needed.sum() <= width) check("$name: one row, each with room for its words", places.all { it.row == 0 } && places.zip(needed).all { (p, n) -> p.width >= n }, places)
        else check("$name: two by two", places.map { it.row } == listOf(0, 0, 1, 1), places)
        val smaller = ThemeShelf.tabLetters(needed, 16, width)
        check("$name: no word is cut off", places.zip(needed).all { (p, n) -> (n - 16) * smaller <= p.width - 16 + 0.01 }, smaller)
        check("$name: the letters are made smaller only where they must be", smaller == 1f || (places.any { it.row == 1 } && needed.max() > width / 2 && smaller > 0.65f), smaller)
    }

    // ---- what stays in sight
    check("on a phone held upright the theme in use stays in sight", ThemeShelf.keepsTop(top = 118, tabs = 48, screen = 760))
    check("...on a small one too", ThemeShelf.keepsTop(top = 118, tabs = 48, screen = 500))
    check("on a phone on its side only the tabs do", !ThemeShelf.keepsTop(top = 118, tabs = 48, screen = 290))
    check("...and with very large letters on a small one", !ThemeShelf.keepsTop(top = 230, tabs = 120, screen = 540))

    // ---- a tap on another tab
    check("a tab is found at its start the first time", ThemeShelf.afterTab(now = 300, before = null, top = 118, keepsTop = true) == 0)
    check("...and as it was left after that", ThemeShelf.afterTab(now = 300, before = 220, top = 118, keepsTop = true) == 220)
    check("with the theme in use half scrolled away the tabs stay under the finger", ThemeShelf.afterTab(now = 60, before = 400, top = 118, keepsTop = false) == 60)
    check("...with it gone they stay at the edge", ThemeShelf.afterTab(now = 300, before = null, top = 118, keepsTop = false) == 118)
    check("...and the tab is as it was left", ThemeShelf.afterTab(now = 300, before = 220, top = 118, keepsTop = false) == 220)
    check("...or at its start, if it was left higher up", ThemeShelf.afterTab(now = 300, before = 20, top = 118, keepsTop = false) == 118)

    // ---- the theme in use is in sight when the picker opens
    for (covered in listOf(48, 166)) for (from in 166..1400 step 7) {
        val y = ThemeShelf.toShow(from, from + 104, covered, screen = 560)
        if (y < 0 || (y == 0 && from + 104 > 560) || (y > 0 && (from - y < covered || from + 104 - y > 560)))
            check("a theme at $from is in sight when the picker opens ($covered covered)", false, y)
    }
    check("nothing is scrolled for a theme that is in sight anyway", ThemeShelf.toShow(from = 300, to = 404, covered = 166, screen = 560) == 0)
}
