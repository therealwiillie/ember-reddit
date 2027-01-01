package app.ember.reader

import kotlin.math.abs

/**
 * When a video in the viewer may be seen, and in what shape. Pure rules, so that they
 * can be checked without a phone ([Door] is the player's picture on the screen).
 *
 * **Why this is needed.** The player puts a video's first frame on the screen a moment
 * *before* it says what shape the video has. Until it says so, the picture is as large
 * as the whole viewer, so that first frame was drawn stretched over the whole screen
 * and snapped into its own shape a frame or two later. The player's own answer to that
 * is a black cover that stays on until then; Ember's viewer has a see-through one,
 * because the frosted glass is meant to show there, and so the stretch was seen.
 *
 * **The rule.** Nothing of a video is seen until two things are true: the player has
 * said what shape the file really has, and its first frame has been drawn. The picture
 * is given the shape before it is shown, in the same step, so that not even one frame
 * is drawn in another. Where the shape is known beforehand (Reddit usually says it)
 * the picture takes it from the start; it is still not shown before the file itself
 * has been measured, as what was said beforehand may be wrong.
 */
class VideoShape(private val door: Door) {

    interface Door {
        /** Makes the picture this shape (width over height), as large as fits. 0: no shape known, all of the room. */
        fun fit(ratio: Float)

        /** Shows the picture, or hides it. Hidden, it still receives its frames. */
        fun show(visible: Boolean)

        /** A line for the diagnostics diary. */
        fun note(text: String)
    }

    private var promised = 0f
    private var measured = 0f
    private var drawn = false

    /** The video can be seen now. */
    var shown = false
        private set

    /** A new video, in a new picture: unseen, in the shape it is said to have (0 by 0 when nothing is said). */
    fun opened(width: Int, height: Int) {
        promised = ratio(width, height, 1f)
        again()
        door.fit(promised)
    }

    /** The same video from its start once more, from another address: unseen until measured anew. */
    fun again() {
        measured = 0f
        drawn = false
        shown = false
        door.show(false)
    }

    /** The player says what shape the file has. `dot` is the shape of one dot: 1 for nearly every video. */
    fun measured(width: Int, height: Int, dot: Float) {
        val found = ratio(width, height, dot)
        if (found <= 0f) return
        if (measured <= 0f && promised > 0f && !alike(promised, found)) {
            door.note("the video's shape is ${say(found)}, not ${say(promised)} as said beforehand")
        }
        measured = found
        door.fit(found)
        reveal()
    }

    /** The first frame has been drawn (unseen, unless it is already shown). */
    fun firstFrame() {
        drawn = true
        reveal()
    }

    private fun reveal() {
        if (shown || !drawn || measured <= 0f) return
        shown = true
        door.show(true)
    }

    private fun ratio(width: Int, height: Int, dot: Float): Float {
        if (width <= 0 || height <= 0) return 0f
        val one = if (dot.isNaN() || dot.isInfinite() || dot <= 0f) 1f else dot
        return width * one / height
    }

    private fun alike(a: Float, b: Float): Boolean = abs(a - b) <= a * 0.02f

    private fun say(ratio: Float): String = (Math.round(ratio * 100) / 100f).toString()
}
