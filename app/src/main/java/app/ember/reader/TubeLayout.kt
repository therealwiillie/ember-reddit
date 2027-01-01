package app.ember.reader

import kotlin.math.max
import kotlin.math.min

/**
 * Where YouTube's player, the cross and the button "Open in YouTube app" go on the
 * screen. Pure arithmetic in dp, so that it can be checked for every kind of screen.
 *
 * YouTube's rules decide most of it: nothing may lie over any part of the player, and
 * the player is never smaller than 200 by 200. So the viewer's cross cannot float over
 * the corner of the video as it does for Reddit's own, and the player gives way to it.
 * There are three ways to set them out, and the one that leaves the most room for the
 * video is used:
 *
 *  - [Way.STACK]: the cross above, the player in the middle, the button under it. This
 *    is what a phone held upright gets, and it is preferred where it costs little.
 *  - [Way.ROW]: the cross and the button side by side above the player.
 *  - [Way.SIDES]: the cross to the left of the player and the button to the right. This
 *    is what a phone on its side gets.
 *
 * The room of the phone's own bars is always kept free, also while they are hidden, so
 * that they do not cover the player when they come back and nothing moves when they do.
 */
object TubeLayout {

    enum class Way { STACK, ROW, SIDES }

    /** In dp, from the top left corner of the screen. */
    data class Box(val left: Float, val top: Float, val width: Float, val height: Float) {
        val right get() = left + width
        val bottom get() = top + height
        fun touches(other: Box): Boolean =
            left < other.right && other.left < right && top < other.bottom && other.top < bottom
    }

    /** `button` is the room the button may take; it is centred in it ([Way.ROW]: at its right end). */
    data class Plan(val way: Way, val player: Box, val cross: Box, val button: Box)

    /** The cross is as large as everywhere else in the viewer. */
    const val CROSS = 56f
    const val BUTTON = 48f
    const val SIDE_BUTTON = 92f
    private const val GAP = 10f

    /** YouTube's own smallest size, either way. */
    const val LEAST = 200f

    /** The upright way is kept as long as another would not make the video much larger. */
    private const val WORTH = 1.2f

    /**
     * The plan for a screen of this size with these bars, or null when there is not even
     * room for the smallest player YouTube allows (a tiny split-screen window, say).
     */
    fun plan(width: Float, height: Float, left: Float, top: Float, right: Float, bottom: Float, tall: Boolean): Plan? {
        val shape = if (tall) 9f / 16f else 16f / 9f
        val cross = Box(left, top, CROSS, CROSS)
        val inner = width - left - right

        fun fit(maxWidth: Float, maxHeight: Float): Pair<Float, Float>? {
            if (maxWidth < LEAST || maxHeight < LEAST) return null
            val w = min(maxWidth, maxHeight * shape)
            // (On a very narrow screen the player is a little higher than the video in it.)
            return max(w, LEAST) to max(w / shape, LEAST)
        }

        val stack = run {
            val from = top + CROSS
            val room = height - bottom - from - (BUTTON + 2 * GAP)
            fit(inner, room)?.let { (w, h) ->
                val y = from + (room - h) / 2
                Plan(Way.STACK, Box(left + (inner - w) / 2, y, w, h), cross, Box(left, y + h + GAP, inner, BUTTON))
            }
        }
        val row = run {
            val from = top + CROSS
            val room = height - bottom - from
            fit(inner, room)?.let { (w, h) ->
                Plan(
                    Way.ROW, Box(left + (inner - w) / 2, from + (room - h) / 2, w, h), cross,
                    Box(left + CROSS + GAP, top + (CROSS - BUTTON) / 2, inner - CROSS - 2 * GAP, BUTTON)
                )
            }
        }
        val sides = run {
            val from = left + CROSS
            val to = width - right - SIDE_BUTTON
            val room = height - top - bottom
            fit(to - from, room)?.let { (w, h) ->
                // In the middle of the screen where that is possible, else of the room there is.
                val x = ((width - w) / 2).coerceIn(from, to - w)
                Plan(
                    Way.SIDES, Box(x, top + (room - h) / 2, w, h), cross,
                    Box(max(to, x + w), top, width - right - max(to, x + w), room)
                )
            }
        }

        fun area(plan: Plan?) = plan?.player?.let { it.width * it.height } ?: 0f
        val best = listOfNotNull(stack, row, sides).maxByOrNull { area(it) } ?: return null
        return if (stack != null && area(best) <= area(stack) * WORTH) stack else best
    }
}
