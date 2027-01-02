package app.ember.reader

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.hypot

/**
 * What a theme may have of its own besides its colours: how the two vote arrows are drawn,
 * the sign for a favourite, and a still background behind posts and comments. All of it is
 * drawn for Ember, in the theme's own colours; nothing is a picture file.
 *
 * To give a theme its own touches, add one entry to [Touches.all] at the foot of this file.
 * Nothing else has to change: the Reddit pages get it with the colours (see
 * [Theme.pageJson] and "a theme's own touches" in ember.js), and the app's own screens draw
 * it with TouchDrawables.kt. Whatever an entry leaves out stays as in every other theme, and
 * a theme with no entry looks exactly as it did before there were any.
 *
 * tools/check_themes.py and the page tests read the entries out of this file as it is
 * written, so keep to the same way of writing. The checker refuses the build if words would
 * be hard to read anywhere on a background.
 */
class Touches(
    /** The upvote arrow. */
    val up: Mark? = null,
    /** The downvote arrow. Left out, it is the upvote arrow upside down. */
    val down: Mark? = null,
    /** The sign of a favourite subreddit, in place of the star. */
    val favourite: Mark? = null,
    /** What lies on the cards' colour behind everything, the first on top. Empty for a plain page. */
    val ground: List<Layer> = emptyList()
) {
    /**
     * A sign in its two states. They must differ in shape and not only in colour: an outline
     * when it is off, filled when it is on.
     */
    class Mark(val off: List<Stroke>, val on: List<Stroke>)

    /**
     * One piece of a sign, on a field of 24 by 24. `path` is written with M, L, C and Z only,
     * in capitals. `width` is how thick the line is; 0 means that the shape is filled.
     */
    class Stroke(val path: String, val width: Float)

    /** One layer of a background. It stands still: posts and comments scroll in front of it. */
    sealed class Layer

    /**
     * A patch of one colour that fades out to its edge, for a mist. Everything in hundredths of the
     * screen: the middle (`x`, `y`), how far it reaches (`wide`, `high`), then how much of
     * that is in full colour before the fading begins, and how strong the colour is.
     */
    class Glow(val colour: String, val x: Int, val y: Int, val wide: Int, val high: Int, val core: Int, val strength: Int) : Layer()

    /**
     * Rows of print dots, largest in a corner of the screen and smaller the further from it.
     * `corner` is "top right" or any other of the four; `wide` and `high` say how far they
     * reach, `inset` how far below (or above) the edge they begin, `step` how far apart they
     * are and `largest` half the width of the largest, all in dp; `strength` in hundredths.
     */
    class Dots(
        val colour: String, val corner: String, val wide: Int, val high: Int, val inset: Int,
        val step: Double, val largest: Double, val strength: Int
    ) : Layer() {
        val right: Boolean get() = corner.endsWith("right")
        val bottom: Boolean get() = corner.startsWith("bottom")

        /**
         * Every dot: how far from the corner it is to the side and up or down, and half its
         * width. The same sum as `dotsPicture` in ember.js; the host checks compare the two.
         */
        fun each(draw: (x: Double, y: Double, radius: Double) -> Unit) {
            var row = 0
            while (row * step * ROW < high) {
                val y = row * step * ROW
                var x = if (row % 2 == 1) step / 2 else 0.0
                while (x < wide) {
                    val near = 1 - hypot(x / wide, y / high)
                    if (near > 0.04) draw(x, y, largest * (0.16 + 0.84 * near))
                    x += step
                }
                row++
            }
        }
    }

    /** As the Reddit pages receive it. */
    fun pageJson(): JSONObject {
        fun strokes(list: List<Stroke>) = JSONArray().also { all ->
            for (one in list) all.put(JSONArray().put(one.path).put(one.width.toString().toDouble()))
        }
        fun mark(mark: Mark) = JSONObject().put("off", strokes(mark.off)).put("on", strokes(mark.on))
        val json = JSONObject()
        up?.let { json.put("up", mark(it)) }
        down?.let { json.put("down", mark(it)) }
        if (ground.isNotEmpty()) json.put("ground", JSONArray().also { all ->
            for (g in ground) all.put(
                when (g) {
                    is Glow -> JSONArray().put("glow").put(g.colour).put(g.x).put(g.y).put(g.wide).put(g.high).put(g.core).put(g.strength)
                    is Dots -> JSONArray().put("dots").put(g.colour).put(g.corner).put(g.wide).put(g.high).put(g.inset)
                        .put(g.step).put(g.largest).put(g.strength)
                }
            )
        })
        return json
    }

    companion object {
        /**
         * How far down the colour of the title bar fades into the background: two fades over
         * each other, so that the two meet without an edge. As in --ground-runs in ember.css
         * (where the strip under a page has the like; the menu has nothing under it).
         */
        val TOP_DP = intArrayOf(150, 90)

        /** How much nearer than its dots the rows stand to each other. */
        private const val ROW = 0.867

        private fun fill(path: String) = Stroke(path, 0f)
        private fun line(path: String, width: Double) = Stroke(path, width.toFloat())

        private const val RABBIT =
            "M7.3 9.3C6.5 6.7 6.7 3.6 7.9 1.7C9.4 3.1 10.1 5.2 10.1 7.2C10.9 5.1 12.2 3.3 14.1 2.7C14.4 5.1 13.2 7.6 11.4 9.2C12 9.8 12.3 10.5 12.4 11.2C16.4 11.3 19.4 13.9 19.6 17.5C20.8 17.2 21.9 18 21.9 19.2C21.9 20.4 20.7 21.3 19.5 20.9C19.2 21.4 18.7 21.7 18 21.7L8 21.7C6.9 21.7 6.7 20.3 7.7 20L9.4 19.4C8.9 18 8.8 16.7 9.1 15.3C6.6 15.7 3.8 14.9 3.6 13C3.5 11.3 5.2 9.8 7.3 9.3Z"

        /** The themes that have touches, by their id. */
        val all: Map<String, Touches> = mapOf(
            // [touches: start]
            // Open country and an old comic book: leaves, a rabbit, and dots as of cheap print.
            "utopia" to Touches(
                up = Mark(
                    off = listOf(
                        line("M12 3C9.2 6.5 5.3 10 3.5 14.7C8 14 11.3 11.8 12 8.2C12.7 11.8 16 14 20.5 14.7C18.7 10 14.8 6.5 12 3ZM12 9L12 21", 1.8)
                    ),
                    on = listOf(
                        fill("M11.4 1.8C8.4 5.4 4.2 9.6 2 15.8C6.8 15.3 10.2 13.1 11.4 9.4ZM12.6 1.8C15.6 5.4 19.8 9.6 22 15.8C17.2 15.3 13.8 13.1 12.6 9.4Z"),
                        line("M12 13L12 21", 2.8)
                    )
                ),
                favourite = Mark(
                    off = listOf(line(RABBIT, 1.6)),
                    on = listOf(fill(RABBIT))
                ),
                ground = listOf(
                    Dots("#0D1B21", "top right", wide = 260, high = 449, inset = 0, step = 10.8, largest = 3.85, strength = 75),
                    Dots("#083728", "bottom left", wide = 260, high = 409, inset = 0, step = 10.8, largest = 3.85, strength = 95)
                )
            ),
            // [touches: end]
        )
    }
}
