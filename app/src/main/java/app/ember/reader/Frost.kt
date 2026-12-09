package app.ember.reader

import android.app.Activity
import android.graphics.Bitmap
import android.os.Handler
import android.view.PixelCopy

/**
 * The frosted glass behind the full-screen viewer: a small, heavily blurred picture
 * of whatever was on screen when the viewer opened.
 *
 * It is made once, when the viewer opens, and then simply shown: nothing is blurred
 * while a video plays or a gallery is swiped, so it costs nothing after that and can
 * never flicker. To keep the making quick, the screen is copied at an eighth of its
 * size (the phone's graphics chip does the copying and the shrinking, off the main
 * thread), and it is that small copy which is blurred. Blurring a picture that small
 * takes a few thousandths of a second on any phone, and stretched back over the
 * screen it looks the same as a blur of the full-size screen would.
 *
 * The blur is done here in plain arithmetic, not with Android's own blur effect
 * (which only exists from Android 12), so it is the same real blur on every version
 * of Android that Ember runs on.
 */
object Frost {

    /** The copy of the screen is this many times smaller than the screen, each way. */
    private const val SHRINK = 8

    /** How far the blur reaches, in dots of the small copy (so eight times this on screen). */
    private const val REACH = 7

    /**
     * Takes a blurred picture of the activity's window as it is on screen now.
     * `done` is called on the main thread, with null if the screen could not be copied.
     */
    fun capture(activity: Activity, handler: Handler, done: (Bitmap?) -> Unit) {
        val view = activity.window?.decorView
        val width = view?.width ?: 0
        val height = view?.height ?: 0
        if (view == null || width < SHRINK * 4 || height < SHRINK * 4 || !view.isAttachedToWindow) {
            done(null)
            return
        }
        val small = try {
            Bitmap.createBitmap(width / SHRINK, height / SHRINK, Bitmap.Config.ARGB_8888)
        } catch (e: OutOfMemoryError) {
            done(null)
            return
        }
        try {
            PixelCopy.request(activity.window, null, small, { result ->
                if (result != PixelCopy.SUCCESS) {
                    small.recycle()
                    done(null)
                } else {
                    done(runCatching { blur(small) }.getOrNull())
                }
            }, handler)
        } catch (e: IllegalArgumentException) {
            // The window has nothing drawn in it yet (or no longer).
            small.recycle()
            done(null)
        }
    }

    /** Blurs a small picture in place and returns it. */
    private fun blur(picture: Bitmap): Bitmap {
        val w = picture.width
        val h = picture.height
        val dots = IntArray(w * h)
        picture.getPixels(dots, 0, w, 0, 0, w, h)
        soften(dots, w, h, REACH, 3)
        picture.setPixels(dots, 0, w, 0, 0, w, h)
        return picture
    }

    /**
     * A soft blur of a picture held as one number per dot (0xAARRGGBB). Each pass
     * replaces every dot by the average of its neighbours up to `reach` away, first
     * along the rows and then down the columns; three passes of that are as smooth
     * as the bell-shaped blur a camera lens gives. The result is fully opaque.
     */
    fun soften(dots: IntArray, w: Int, h: Int, reach: Int, passes: Int) {
        if (w <= 0 || h <= 0 || dots.size < w * h || reach <= 0) return
        val other = IntArray(w * h)
        repeat(passes) {
            average(dots, other, w, h, reach, 1, w)       // along each row
            average(other, dots, h, w, reach, w, 1)       // down each column
        }
    }

    /**
     * One direction of one pass. `length` dots lie along each of `lines` lines; a
     * step of `step` moves along a line, and `lineStep` from one line to the next.
     * Past either end of a line the last dot is repeated.
     */
    private fun average(from: IntArray, to: IntArray, length: Int, lines: Int, reach: Int, step: Int, lineStep: Int) {
        val span = reach * 2 + 1
        for (line in 0 until lines) {
            val start = line * lineStep
            var r = 0
            var g = 0
            var b = 0
            // The sum for the first dot: itself, its neighbours ahead, and the first
            // dot again for each neighbour it lacks behind.
            for (i in -reach..reach) {
                val c = from[start + i.coerceIn(0, length - 1) * step]
                r += (c shr 16) and 0xFF
                g += (c shr 8) and 0xFF
                b += c and 0xFF
            }
            for (i in 0 until length) {
                to[start + i * step] = (0xFF shl 24) or ((r / span) shl 16) or ((g / span) shl 8) or (b / span)
                // Slide along: the dot coming into reach is added, the one left behind taken off.
                val incoming = from[start + (i + reach + 1).coerceAtMost(length - 1) * step]
                val outgoing = from[start + (i - reach).coerceAtLeast(0) * step]
                r += ((incoming shr 16) and 0xFF) - ((outgoing shr 16) and 0xFF)
                g += ((incoming shr 8) and 0xFF) - ((outgoing shr 8) and 0xFF)
                b += (incoming and 0xFF) - (outgoing and 0xFF)
            }
        }
    }
}
