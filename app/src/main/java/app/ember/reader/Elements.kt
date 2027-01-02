package app.ember.reader

import org.json.JSONArray

/**
 * The chemical elements, for a theme that shows a subreddit without an icon as a tile from
 * the periodic table (see [Touches.elements]). Which element a subreddit gets depends on
 * its name alone, so it is always the same one. The app's left menu draws the tiles itself
 * (TileDrawable); the search page picks by the same rule in ember.js ("elementFor").
 */
object Elements {
    /** What a tile shows. `number` is 0 where no element fits, and then `symbol` is just a letter. */
    data class Tile(val symbol: String, val number: Int, val colour: String)

    /** All of them in order, so that the first is number 1. */
    const val SYMBOLS =
        "H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr " +
            "Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu " +
            "Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr " +
            "Rf Db Sg Bh Hs Mt Ds Rg Cn Nh Fl Mc Lv Ts Og"

    /** The kind of each, as on a chart: a figure that is a place in [COLOURS]. */
    const val KINDS =
        "01236000712356007123444444444456607123444444444455667123888" +
            "88888888888844444444455557123999999999999999444444444555571"

    /**
     * A quiet colour for each kind: non-metals, noble gases, alkali metals, alkaline earths,
     * transition metals, other metals, metalloids, halogens, lanthanides, actinides. White
     * words read well on all of them.
     */
    val COLOURS = listOf(
        "#3F6C88", "#6A5592", "#96493F", "#8A5F30", "#3B7050", "#2D706C", "#75692C", "#4F5E9E", "#864C75", "#8E4D5B"
    )

    private val symbols = SYMBOLS.split(' ')
    private val numbers = symbols.withIndex().associate { (i, symbol) -> symbol.lowercase() to i + 1 }

    /**
     * The tile for a name, looked for in this order: its first two letters ("patientgamers"
     * is Pa), its first letter ("photography" is P), its first letter with a later one
     * ("todayilearned" is Ta), the first element with that letter. No element begins with J
     * or Q: those keep the letter.
     */
    fun of(name: String): Tile {
        val letters = name.lowercase().filter { it in 'a'..'z' }
        if (letters.isEmpty()) return Tile(name.take(1).uppercase(), 0, COLOURS[0])
        val first = letters.take(1)
        val number = numbers[letters.take(2)]
            ?: numbers[first]
            ?: letters.drop(1).firstNotNullOfOrNull { numbers[first + it] }
            ?: (symbols.indexOfFirst { it.lowercase().startsWith(first) } + 1)
        if (number == 0) return Tile(first.uppercase(), 0, COLOURS[0])
        return Tile(symbols[number - 1], number, COLOURS[KINDS[number - 1] - '0'])
    }

    /** As the Reddit pages receive it. */
    fun pageJson(): JSONArray = JSONArray().put(SYMBOLS).put(KINDS).put(COLOURS.joinToString(" "))
}
