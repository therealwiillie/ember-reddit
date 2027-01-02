package app.ember.reader

import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

/**
 * What a theme may have of its own besides its colours: how the two vote arrows are drawn,
 * the sign for a favourite, the eye in the title bar, and a still background behind posts
 * and comments. All of it is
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
    /** The eye in the title bar: `off` while read posts show, `on` while they are hidden. */
    val eye: Mark? = null,
    /** A subreddit without an icon is a tile from the periodic table and not a letter on a disc (see [Elements]). */
    val elements: Boolean = false,
    /** What lies on the cards' colour behind everything, the first on top. Empty for a plain page. */
    val ground: List<Layer> = emptyList()
) {
    /**
     * A sign in its two states. They must differ in shape and not only in colour: an outline
     * when it is off, filled when it is on. (Or, for the eye, open and closed.)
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

    /**
     * One filled shape, side by side all along the foot of the screen: a row of trees, a
     * skyline. `picture` is a path as in [Stroke], on a field `wide` by `high` in dp, whose
     * left and right edges fit each other; `strength` in hundredths. With a `line` it is not
     * filled but drawn in lines that thick.
     */
    class Row(
        val colour: String, val picture: String, val wide: Int, val high: Int, val strength: Int, val line: Double = 0.0
    ) : Layer()

    /** As [Row], but side by side and one below the other from the top of the screen on: clouds, rain, a wall. */
    class Tile(
        val colour: String, val picture: String, val wide: Int, val high: Int, val strength: Int, val line: Double = 0.0
    ) : Layer()

    /**
     * The screen of a tracker, in thin lines: `count` rings, `step` dp apart, round a point
     * in the middle of the screen's foot and `below` dp under it, a spoke for every 30
     * degrees and short ticks across the rings between them. `strength` in hundredths.
     */
    class Rings(val colour: String, val step: Int, val count: Int, val below: Int, val strength: Int) : Layer() {
        /**
         * Every spoke and tick, from the point the rings go round (up is less than 0). The
         * same lines as `ringsPicture` in ember.js; the host checks compare the two.
         */
        fun lines(draw: (x1: Double, y1: Double, x2: Double, y2: Double) -> Unit) {
            fun line(degrees: Int, from: Double, to: Double) {
                val x = cos(Math.toRadians(degrees.toDouble()))
                val y = -sin(Math.toRadians(degrees.toDouble()))
                draw(x * from, y * from, x * to, y * to)
            }
            for (degrees in 0..180 step 30) line(degrees, step * 0.4, step * count.toDouble())
            for (ring in 1..count) for (degrees in 6..174 step 6) {
                if (degrees % 30 != 0) line(degrees, step * ring - 5.0, step * ring + 5.0)
            }
        }
    }

    /** As the Reddit pages receive it. */
    fun pageJson(): JSONObject {
        fun strokes(list: List<Stroke>) = JSONArray().also { all ->
            for (one in list) all.put(JSONArray().put(one.path).put(one.width.toString().toDouble()))
        }
        fun mark(mark: Mark) = JSONObject().put("off", strokes(mark.off)).put("on", strokes(mark.on))
        fun picture(kind: String, colour: String, path: String, wide: Int, high: Int, strength: Int, line: Double) =
            JSONArray().put(kind).put(colour).put(path).put(wide).put(high).put(strength).also { if (line > 0) it.put(line) }
        val json = JSONObject()
        up?.let { json.put("up", mark(it)) }
        down?.let { json.put("down", mark(it)) }
        if (elements) json.put("elements", Elements.pageJson())
        if (ground.isNotEmpty()) json.put("ground", JSONArray().also { all ->
            for (g in ground) all.put(
                when (g) {
                    is Glow -> JSONArray().put("glow").put(g.colour).put(g.x).put(g.y).put(g.wide).put(g.high).put(g.core).put(g.strength)
                    is Dots -> JSONArray().put("dots").put(g.colour).put(g.corner).put(g.wide).put(g.high).put(g.inset)
                        .put(g.step).put(g.largest).put(g.strength)
                    is Rings -> JSONArray().put("rings").put(g.colour).put(g.step).put(g.count).put(g.below).put(g.strength)
                    is Row -> picture("row", g.colour, g.picture, g.wide, g.high, g.strength, g.line)
                    is Tile -> picture("tile", g.colour, g.picture, g.wide, g.high, g.strength, g.line)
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

        /** Two rows of firs, standing one behind the other. */
        private const val FIRS_NEAR =
            "M0 170L0 142L420 142L420 170ZM21 76L27 94L24 94L33 111L27 111L39 129L30 129L45 146L33 146L51 164L36 164L6 164L-9 164L9 146L-3 146L12 129L3 129L15 111L9 111L18 94L15 94ZM441 76L447 94L444 94L453 111L447 111L459 129L450 129L465 146L453 146L471 164L456 164L426 164L411 164L429 146L417 146L432 129L423 129L435 111L429 111L438 94L435 94ZM63 44L71 68L67 68L79 92L71 92L87 116L75 116L96 140L79 140L104 164L83 164L43 164L22 164L47 140L30 140L51 116L39 116L55 92L47 92L59 68L55 68ZM105 94L110 108L107 108L115 122L110 122L119 136L112 136L124 150L115 150L129 164L117 164L93 164L81 164L95 150L86 150L98 136L91 136L100 122L95 122L103 108L100 108ZM147 26L156 54L152 54L166 81L156 81L175 109L161 109L185 136L166 136L194 164L170 164L124 164L100 164L128 136L109 136L133 109L119 109L138 81L128 81L142 54L138 54ZM189 68L196 87L192 87L202 106L196 106L209 126L199 126L215 145L202 145L222 164L205 164L173 164L156 164L176 145L163 145L179 126L169 126L182 106L176 106L186 87L182 87ZM231 14L241 44L236 44L251 74L241 74L262 104L246 104L272 134L251 134L282 164L257 164L206 164L180 164L211 134L190 134L216 104L200 104L221 74L211 74L226 44L221 44ZM273 86L278 102L276 102L284 117L278 117L289 133L281 133L294 148L284 148L300 164L286 164L260 164L246 164L262 148L252 148L265 133L257 133L268 117L262 117L270 102L268 102ZM315 52L323 74L319 74L330 97L323 97L338 119L326 119L345 142L330 142L353 164L334 164L296 164L277 164L300 142L285 142L304 119L292 119L307 97L300 97L311 74L307 74ZM357 34L366 60L361 60L375 86L366 86L384 112L370 112L392 138L375 138L401 164L379 164L335 164L313 164L339 138L322 138L344 112L330 112L348 86L339 86L353 60L348 60ZM399 80L405 97L402 97L410 114L405 114L416 130L408 130L422 147L410 147L428 164L413 164L385 164L370 164L388 147L376 147L390 130L382 130L393 114L388 114L396 97L393 97ZM-21 80L-15 97L-18 97L-10 114L-15 114L-4 130L-12 130L2 147L-10 147L8 164L-7 164L-35 164L-50 164L-32 147L-44 147L-30 130L-38 130L-27 114L-32 114L-24 97L-27 97Z"
        private const val FIRS_FAR =
            "M0 248L0 164L360 164L360 248ZM15 90L22 109L18 109L28 128L22 128L35 148L25 148L41 167L28 167L48 186L31 186L-1 186L-18 186L2 167L-11 167L5 148L-5 148L8 128L2 128L12 109L8 109ZM375 90L382 109L378 109L388 128L382 128L395 148L385 148L401 167L388 167L408 186L391 186L359 186L342 186L362 167L349 167L365 148L355 148L368 128L362 128L372 109L368 109ZM45 58L54 84L49 84L62 109L54 109L71 135L58 135L80 160L62 160L89 186L67 186L23 186L1 186L28 160L10 160L32 135L19 135L36 109L28 109L41 84L36 84ZM75 102L81 119L78 119L86 136L81 136L92 152L84 152L98 169L86 169L104 186L89 186L61 186L46 186L64 169L52 169L66 152L58 152L69 136L64 136L72 119L69 119ZM105 36L115 66L110 66L125 96L115 96L136 126L120 126L146 156L125 156L156 186L131 186L80 186L54 186L85 156L64 156L90 126L74 126L95 96L85 96L100 66L95 66ZM135 76L142 98L139 98L150 120L142 120L157 142L146 142L165 164L150 164L172 186L154 186L116 186L98 186L120 164L105 164L124 142L113 142L128 120L120 120L131 98L128 98ZM165 48L174 76L170 76L184 103L174 103L193 131L179 131L203 158L184 158L212 186L188 186L142 186L118 186L146 158L127 158L151 131L137 131L156 103L146 103L160 76L156 76ZM195 94L201 112L198 112L208 131L201 131L214 149L204 149L220 168L208 168L226 186L211 186L179 186L164 186L182 168L170 168L186 149L176 149L189 131L182 131L192 112L189 112ZM225 26L236 58L230 58L247 90L236 90L258 122L241 122L269 154L247 154L279 186L252 186L198 186L171 186L203 154L181 154L209 122L192 122L214 90L203 90L220 58L214 58ZM255 68L263 92L259 92L271 115L263 115L279 139L267 139L287 162L271 162L295 186L275 186L235 186L215 186L239 162L223 162L243 139L231 139L247 115L239 115L251 92L247 92ZM285 98L291 116L288 116L297 133L291 133L303 151L294 151L309 168L297 168L315 186L300 186L270 186L255 186L273 168L261 168L276 151L267 151L279 133L273 133L282 116L279 116ZM315 44L325 72L320 72L334 101L325 101L344 129L329 129L354 158L334 158L363 186L339 186L291 186L267 186L296 158L276 158L301 129L286 129L305 101L296 101L310 72L305 72ZM-45 44L-35 72L-40 72L-26 101L-35 101L-16 129L-31 129L-6 158L-26 158L3 186L-21 186L-69 186L-93 186L-64 158L-84 158L-59 129L-74 129L-55 101L-64 101L-50 72L-55 72ZM345 82L352 103L349 103L359 124L352 124L366 144L356 144L373 165L359 165L380 186L363 186L327 186L310 186L331 165L317 165L334 144L324 144L338 124L331 124L341 103L338 103ZM-15 82L-8 103L-11 103L-1 124L-8 124L6 144L-4 144L13 165L-1 165L20 186L3 186L-33 186L-50 186L-29 165L-43 165L-26 144L-36 144L-22 124L-29 124L-19 103L-22 103Z"

        /** A desert road with poles, cactus and a camper, and the hills behind it. */
        private const val DESERT_ROAD =
            "M-126 156L-126 112C-66 104 -36 112 4 111C54 109 94 109 144 110C204 113 294 102 354 112L354 156ZM72.5 28L75.5 28L75.5 112L72.5 112ZM61 35L87 35L87 38L61 38ZM65 43L83 43L83 45.5L65 45.5ZM232.5 28L235.5 28L235.5 112L232.5 112ZM221 35L247 35L247 38L221 38ZM225 43L243 43L243 45.5L225 45.5ZM-86 35C-36 51 24 51 74 35L74 36.3C24 52.3 -36 52.3 -86 36.3ZM74 35C124 51 184 51 234 35L234 36.3C184 52.3 124 52.3 74 36.3ZM234 35C284 51 344 51 394 35L394 36.3C344 52.3 284 52.3 234 36.3ZM-27.6 52C-27.6 48.9 -25.1 46.4 -22 46.4C-18.9 46.4 -16.4 48.9 -16.4 52C-16.4 55.1 -18.9 57.6 -22 57.6C-25.1 57.6 -27.6 55.1 -27.6 52ZM-27.6 52L-16.4 52L-16.4 114L-27.6 114ZM-43.8 70.6C-43.8 67.8 -41.5 65.6 -38.7 65.6C-36 65.6 -33.7 67.8 -33.7 70.6C-33.7 73.4 -36 75.6 -38.7 75.6C-41.5 75.6 -43.8 73.4 -43.8 70.6ZM-43.8 70.6L-33.7 70.6L-33.7 90.4L-43.8 90.4ZM-43.8 90.4C-43.8 87.7 -41.5 85.4 -38.7 85.4C-36 85.4 -33.7 87.7 -33.7 90.4C-33.7 93.2 -36 95.5 -38.7 95.5C-41.5 95.5 -43.8 93.2 -43.8 90.4ZM-38.7 85.4L-22 85.4L-22 95.5L-38.7 95.5ZM-11.5 63.2C-11.5 60.4 -9.3 58.1 -6.5 58.1C-3.7 58.1 -1.5 60.4 -1.5 63.2C-1.5 65.9 -3.7 68.2 -6.5 68.2C-9.3 68.2 -11.5 65.9 -11.5 63.2ZM-11.5 63.2L-1.5 63.2L-1.5 84.2L-11.5 84.2ZM-11.5 84.2C-11.5 81.5 -9.3 79.2 -6.5 79.2C-3.7 79.2 -1.5 81.5 -1.5 84.2C-1.5 87 -3.7 89.3 -6.5 89.3C-9.3 89.3 -11.5 87 -11.5 84.2ZM-22 79.2L-6.5 79.2L-6.5 89.3L-22 89.3ZM310 70C310 67.8 311.8 66 314 66C316.2 66 318 67.8 318 70C318 72.2 316.2 74 314 74C311.8 74 310 72.2 310 70ZM310 70L318 70L318 114L310 114ZM298.6 83.2C298.6 81.2 300.2 79.6 302.1 79.6C304.1 79.6 305.7 81.2 305.7 83.2C305.7 85.2 304.1 86.8 302.1 86.8C300.2 86.8 298.6 85.2 298.6 83.2ZM298.6 83.2L305.7 83.2L305.7 97.3L298.6 97.3ZM298.6 97.3C298.6 95.3 300.2 93.7 302.1 93.7C304.1 93.7 305.7 95.3 305.7 97.3C305.7 99.2 304.1 100.8 302.1 100.8C300.2 100.8 298.6 99.2 298.6 97.3ZM302.1 93.7L314 93.7L314 100.8L302.1 100.8ZM321.4 77.9C321.4 76 323 74.4 325 74.4C327 74.4 328.6 76 328.6 77.9C328.6 79.9 327 81.5 325 81.5C323 81.5 321.4 79.9 321.4 77.9ZM321.4 77.9L328.6 77.9L328.6 92.9L321.4 92.9ZM321.4 92.9C321.4 90.9 323 89.3 325 89.3C327 89.3 328.6 90.9 328.6 92.9C328.6 94.8 327 96.4 325 96.4C323 96.4 321.4 94.8 321.4 92.9ZM314 89.3L325 89.3L325 96.4L314 96.4ZM255.1 82C255.1 80.4 256.4 79.1 258 79.1C259.6 79.1 260.9 80.4 260.9 82C260.9 83.6 259.6 84.9 258 84.9C256.4 84.9 255.1 83.6 255.1 82ZM255.1 82L260.9 82L260.9 114L255.1 114ZM246.8 91.6C246.8 90.2 247.9 89 249.4 89C250.8 89 252 90.2 252 91.6C252 93 250.8 94.2 249.4 94.2C247.9 94.2 246.8 93 246.8 91.6ZM246.8 91.6L252 91.6L252 101.8L246.8 101.8ZM246.8 101.8C246.8 100.4 247.9 99.2 249.4 99.2C250.8 99.2 252 100.4 252 101.8C252 103.3 250.8 104.4 249.4 104.4C247.9 104.4 246.8 103.3 246.8 101.8ZM249.4 99.2L258 99.2L258 104.4L249.4 104.4ZM263.4 87.8C263.4 86.3 264.6 85.2 266 85.2C267.4 85.2 268.6 86.3 268.6 87.8C268.6 89.2 267.4 90.4 266 90.4C264.6 90.4 263.4 89.2 263.4 87.8ZM263.4 87.8L268.6 87.8L268.6 98.6L263.4 98.6ZM263.4 98.6C263.4 97.2 264.6 96 266 96C267.4 96 268.6 97.2 268.6 98.6C268.6 100.1 267.4 101.2 266 101.2C264.6 101.2 263.4 100.1 263.4 98.6ZM258 96L266 96L266 101.2L258 101.2ZM100 67L103 64L194 64L197 67L190 82L202 88L206 93L206 105L100 105ZM110 74L110 86L130 86L130 74ZM138 74L138 86L152 86L152 74ZM172 74L172 86L182 86L187 74ZM114 106C114 101.6 117.6 98 122 98C126.4 98 130 101.6 130 106C130 110.4 126.4 114 122 114C117.6 114 114 110.4 114 106ZM176 106C176 101.6 179.6 98 184 98C188.4 98 192 101.6 192 106C192 110.4 188.4 114 184 114C179.6 114 176 110.4 176 106ZM354 156L354 112C414 104 444 112 484 111C534 109 574 109 624 110C684 113 774 102 834 112L834 156ZM392.5 28L395.5 28L395.5 112L392.5 112ZM381 35L407 35L407 38L381 38ZM385 43L403 43L403 45.5L385 45.5ZM394 35C444 51 504 51 554 35L554 36.3C504 52.3 444 52.3 394 36.3ZM452.4 52C452.4 48.9 454.9 46.4 458 46.4C461.1 46.4 463.6 48.9 463.6 52C463.6 55.1 461.1 57.6 458 57.6C454.9 57.6 452.4 55.1 452.4 52ZM452.4 52L463.6 52L463.6 114L452.4 114ZM436.2 70.6C436.2 67.8 438.5 65.6 441.3 65.6C444 65.6 446.3 67.8 446.3 70.6C446.3 73.4 444 75.6 441.3 75.6C438.5 75.6 436.2 73.4 436.2 70.6ZM436.2 70.6L446.3 70.6L446.3 90.4L436.2 90.4ZM436.2 90.4C436.2 87.7 438.5 85.4 441.3 85.4C444 85.4 446.3 87.7 446.3 90.4C446.3 93.2 444 95.5 441.3 95.5C438.5 95.5 436.2 93.2 436.2 90.4ZM441.3 85.4L458 85.4L458 95.5L441.3 95.5ZM468.5 63.2C468.5 60.4 470.7 58.1 473.5 58.1C476.3 58.1 478.5 60.4 478.5 63.2C478.5 65.9 476.3 68.2 473.5 68.2C470.7 68.2 468.5 65.9 468.5 63.2ZM468.5 63.2L478.5 63.2L478.5 84.2L468.5 84.2ZM468.5 84.2C468.5 81.5 470.7 79.2 473.5 79.2C476.3 79.2 478.5 81.5 478.5 84.2C478.5 87 476.3 89.3 473.5 89.3C470.7 89.3 468.5 87 468.5 84.2ZM458 79.2L473.5 79.2L473.5 89.3L458 89.3Z"
        private const val DESERT_HILLS =
            "M0 200L0 96L20 96L34 62L44 58L50 40L132 40L138 58L150 64L166 92L250 96L262 76L270 74L274 60L308 60L312 74L322 78L338 96L380 90L396 66L404 52L452 52L460 70L480 96L480 200Z"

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
            // The woods at night: pines, an owl, its eyes for the eye in the title bar, and two rows of firs in the mist.
            "twin_peaks" to Touches(
                up = Mark(
                    off = listOf(line("M12 3.2L15 7.4L13.7 7.4L17.2 12L15.4 12L18.8 16L5.2 16L8.6 12L6.8 12L10.3 7.4L9 7.4Z", 1.7), line("M12 16.5L12 21.6", 2.0)),
                    on = listOf(fill("M12 1.6L15.9 6.8L14.3 6.8L18.1 11.5L16.2 11.5L20.6 16.4L3.4 16.4L7.8 11.5L5.9 11.5L9.7 6.8L8.1 6.8Z"), line("M12 16L12 21.4", 3.2))
                ),
                favourite = Mark(
                    off = listOf(line("M4.8 2.5C7 4.3 9.2 4.7 12 4.7C14.8 4.7 17 4.3 19.2 2.5C20 5.2 20.3 8 20.3 11.2C20.3 17.4 16.8 21.7 12 21.7C7.2 21.7 3.7 17.4 3.7 11.2C3.7 8 4 5.2 4.8 2.5Z", 1.7), line("M6.8 10C6.8 11.05 7.65 11.9 8.7 11.9C9.75 11.9 10.6 11.05 10.6 10C10.6 8.95 9.75 8.1 8.7 8.1C7.65 8.1 6.8 8.95 6.8 10ZM13.4 10C13.4 11.05 14.25 11.9 15.3 11.9C16.35 11.9 17.2 11.05 17.2 10C17.2 8.95 16.35 8.1 15.3 8.1C14.25 8.1 13.4 8.95 13.4 10Z", 1.5), line("M12 12.3L12 14", 1.7)),
                    on = listOf(fill("M4.8 2.5C7 4.3 9.2 4.7 12 4.7C14.8 4.7 17 4.3 19.2 2.5C20 5.2 20.3 8 20.3 11.2C20.3 17.4 16.8 21.7 12 21.7C7.2 21.7 3.7 17.4 3.7 11.2C3.7 8 4 5.2 4.8 2.5ZM6.1 10C6.1 11.38 7.22 12.5 8.6 12.5C9.98 12.5 11.1 11.38 11.1 10C11.1 8.62 9.98 7.5 8.6 7.5C7.22 7.5 6.1 8.62 6.1 10ZM12.9 10C12.9 11.38 14.02 12.5 15.4 12.5C16.78 12.5 17.9 11.38 17.9 10C17.9 8.62 16.78 7.5 15.4 7.5C14.02 7.5 12.9 8.62 12.9 10ZM12 15.6L13.2 13L10.8 13Z"), fill("M7.6 10C7.6 10.55 8.05 11 8.6 11C9.15 11 9.6 10.55 9.6 10C9.6 9.45 9.15 9 8.6 9C8.05 9 7.6 9.45 7.6 10ZM14.4 10C14.4 10.55 14.85 11 15.4 11C15.95 11 16.4 10.55 16.4 10C16.4 9.45 15.95 9 15.4 9C14.85 9 14.4 9.45 14.4 10Z"))
                ),
                eye = Mark(
                    off = listOf(line("M2.7 13.3C2.7 15.67 4.63 17.6 7 17.6C9.37 17.6 11.3 15.67 11.3 13.3C11.3 10.93 9.37 9 7 9C4.63 9 2.7 10.93 2.7 13.3ZM12.7 13.3C12.7 15.67 14.63 17.6 17 17.6C19.37 17.6 21.3 15.67 21.3 13.3C21.3 10.93 19.37 9 17 9C14.63 9 12.7 10.93 12.7 13.3Z", 1.9), fill("M5.5 13.3C5.5 14.13 6.17 14.8 7 14.8C7.83 14.8 8.5 14.13 8.5 13.3C8.5 12.47 7.83 11.8 7 11.8C6.17 11.8 5.5 12.47 5.5 13.3ZM15.5 13.3C15.5 14.13 16.17 14.8 17 14.8C17.83 14.8 18.5 14.13 18.5 13.3C18.5 12.47 17.83 11.8 17 11.8C16.17 11.8 15.5 12.47 15.5 13.3Z"), line("M2.8 5.6L12 9.6L21.2 5.6", 1.9)),
                    on = listOf(line("M2.8 12.8C4 16.8 10 16.8 11.2 12.8M12.8 12.8C14 16.8 20 16.8 21.2 12.8", 1.9), line("M2.8 5.6L12 9.6L21.2 5.6", 1.9))
                ),
                ground = listOf(
                    Row("#170406", FIRS_NEAR, wide = 420, high = 170, strength = 100),
                    Glow("#5C2628", x = 40, y = 83, wide = 120, high = 16, core = 0, strength = 35),
                    Row("#290709", FIRS_FAR, wide = 360, high = 248, strength = 100),
                    Glow("#5C2628", x = 70, y = 66, wide = 140, high = 20, core = 0, strength = 30)
                )
            ),
            // Out in the desert: arrowheads, a flask that fills, a sun that sets, and a camper by the road before flat hills.
            "breaking_bad" to Touches(
                up = Mark(
                    off = listOf(line("M12 2.4C15 6 18 10.6 19.4 16L14 14.8L14.5 21.4L12 20.2L9.5 21.4L10 14.8L4.6 16C6 10.6 9 6 12 2.4Z", 1.7), line("M12 7.4L10.6 10L13.2 11.8", 1.3)),
                    on = listOf(fill("M12 1C15.6 5.2 19.4 11 21 18L14.6 16.4L15.2 23L12 21.4L8.8 23L9.4 16.4L3 18C4.6 11 8.4 5.2 12 1Z"))
                ),
                favourite = Mark(
                    off = listOf(line("M9 3.2L15 3.2M10 3.2L10 9L4.4 18.4C3.6 19.9 4.5 21.4 6.2 21.4L17.8 21.4C19.5 21.4 20.4 19.9 19.6 18.4L14 9L14 3.2", 1.8)),
                    on = listOf(line("M9 3.2L15 3.2M10 3.2L10 9L4.4 18.4C3.6 19.9 4.5 21.4 6.2 21.4L17.8 21.4C19.5 21.4 20.4 19.9 19.6 18.4L14 9L14 3.2", 1.8), fill("M8 13.6L16 13.6L19 18.6C19.6 19.8 18.9 21 17.7 21L6.3 21C5.1 21 4.4 19.8 5 18.6Z"), fill("M11.3 9.8C11.3 10.41 11.79 10.9 12.4 10.9C13.01 10.9 13.5 10.41 13.5 9.8C13.5 9.19 13.01 8.7 12.4 8.7C11.79 8.7 11.3 9.19 11.3 9.8Z"))
                ),
                eye = Mark(
                    off = listOf(line("M6.4 16.6C6.4 13.51 8.91 11 12 11C15.09 11 17.6 13.51 17.6 16.6Z", 1.9), line("M2 19.8L22 19.8", 1.9), line("M12 4.2L12 7M4.4 7.4L6.4 9.4M19.6 7.4L17.6 9.4M2.2 14L4 14M20 14L21.8 14", 1.9)),
                    on = listOf(line("M8 13C8.56 11.26 10.17 10.08 12 10.08C13.83 10.08 15.44 11.26 16 13", 1.9), line("M2 13L22 13M6 17L18 17M10 21L14 21", 1.9))
                ),
                elements = true,
                ground = listOf(
                    Row("#122717", DESERT_ROAD, wide = 480, high = 156, strength = 100),
                    Row("#1A3720", DESERT_HILLS, wide = 480, high = 200, strength = 100)
                )
            ),
            // The motion tracker: signal arrows, the ship's cat, a small screen with an echo on it, and the rings of the large one.
            "alien" to Touches(
                up = Mark(
                    off = listOf(line("M12 2.8L20.4 12.4L3.6 12.4Z", 1.8), line("M9 16.4L15 16.4M10 20.6L14 20.6", 2.0)),
                    on = listOf(fill("M12 1.4L22.4 13.2L1.6 13.2Z"), line("M8.4 16.8L15.6 16.8M9.6 21L14.4 21", 2.8))
                ),
                favourite = Mark(
                    off = listOf(line("M4 2.6L9 6.4C11 5.8 13 5.8 15 6.4L20 2.6C21 6.4 21.2 9.6 20.8 12.6C20.2 17.6 16.6 21 12 21C7.4 21 3.8 17.6 3.2 12.6C2.8 9.6 3 6.4 4 2.6Z", 1.7), line("M8 11.4L8 13M16 11.4L16 13M12 15.6L12 17", 1.7)),
                    on = listOf(fill("M4 2.6L9 6.4C11 5.8 13 5.8 15 6.4L20 2.6C21 6.4 21.2 9.6 20.8 12.6C20.2 17.6 16.6 21 12 21C7.4 21 3.8 17.6 3.2 12.6C2.8 9.6 3 6.4 4 2.6ZM6.8 12C6.8 12.83 7.47 13.5 8.3 13.5C9.13 13.5 9.8 12.83 9.8 12C9.8 11.17 9.13 10.5 8.3 10.5C7.47 10.5 6.8 11.17 6.8 12ZM14.2 12C14.2 12.83 14.87 13.5 15.7 13.5C16.53 13.5 17.2 12.83 17.2 12C17.2 11.17 16.53 10.5 15.7 10.5C14.87 10.5 14.2 11.17 14.2 12ZM12 17.4L13.3 15.4L10.7 15.4Z"), line("M1.2 15L5 15.4M22.8 15L19 15.4", 1.4))
                ),
                eye = Mark(
                    off = listOf(line("M12 20.8L2.6 8.4C8.16 4.2 15.84 4.2 21.4 8.4Z", 1.9), line("M8 15.4C10.36 13.6 13.64 13.6 16 15.4", 1.7), fill("M10.9 9.3C10.9 7.92 12.02 6.8 13.4 6.8C14.78 6.8 15.9 7.92 15.9 9.3C15.9 10.68 14.78 11.8 13.4 11.8C12.02 11.8 10.9 10.68 10.9 9.3Z")),
                    on = listOf(line("M12 20.8L2.6 8.4C8.16 4.2 15.84 4.2 21.4 8.4Z", 1.7))
                ),
                ground = listOf(
                    Glow("#1F5233", x = 26, y = 63, wide = 9, high = 5, core = 15, strength = 22),
                    Glow("#1F5233", x = 74, y = 37, wide = 7, high = 4, core = 15, strength = 20),
                    Rings("#142319", step = 100, count = 7, below = 40, strength = 100)
                )
            ),
            // [touches: end]
        )
    }
}
