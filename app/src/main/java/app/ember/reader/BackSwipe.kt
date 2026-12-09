package app.ember.reader

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.view.PixelCopy
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.ImageView

/**
 * The swipe to the right that goes back from a page that was opened as a page of
 * its own (a profile reached from a comment, say): the page follows the finger off
 * to the right and the screen you came from shows underneath.
 *
 * (A post opened over a feed is not a page of its own. It lives inside the feed's
 * page, and ember.js slides it away there, with the real feed underneath.)
 *
 * What shows underneath is a picture of the screen you came from, taken at the
 * moment you left it ([shoot]). Going back really means loading that page again
 * from the phone's saved copy, which takes a moment; so when the swipe is finished
 * the picture stays on top until the real page has drawn itself, and then gives way
 * to it. Where there is no picture (none was taken, or it was for another page),
 * the theme's plain background colour stands in.
 *
 * ember.js recognises the swipe, because only the page knows what is under the
 * finger (a wide table, the row of sort tabs). It then sends a note, and from that
 * moment the rest of the touch is handled here: [begin], [onTouch].
 */
class BackSwipe(
    private val activity: Activity,
    private val container: FrameLayout,
    private var background: Int,
    private val goBack: () -> Unit
) {

    /** A picture of a page as it was left, and the address it was showing. */
    class Shot(val picture: Bitmap, val address: String)

    private val handler = Handler(Looper.getMainLooper())
    private val density = activity.resources.displayMetrics.density
    private val slop = ViewConfiguration.get(activity).scaledTouchSlop
    private val flick = 700 * density

    /** The picture of where you came from (or a plain colour), with a shade over it that lifts as the page leaves. */
    private val under = ImageView(activity)
    private val shade = View(activity)
    private val underBox = FrameLayout(activity)

    /** A soft shadow along the left edge of the page being dragged. */
    private val edge = View(activity)
    private val edgeWidth = (14 * density).toInt()

    private var target: View? = null
    private var originX = 0f
    private var velocity: VelocityTracker? = null
    private var settling: ValueAnimator? = null
    private var state = IDLE
    private var run = 0

    /** A finger is dragging the page right now: the rest of this touch belongs here. */
    val dragging: Boolean get() = state == DRAGGING

    /** Anything at all is going on: a drag, the slide that follows it, or the wait for the page underneath. */
    val busy: Boolean get() = state != IDLE

    /** The picture of the page before lies over the page, waiting for it to draw. */
    val covering: Boolean get() = state == COVERING

    /** Changes with every swipe, so that something set off by one is not mistaken for the next. */
    val runId: Int get() = run

    /** The picture underneath turned out to be of the wrong page: plain colour instead. */
    fun dropPicture() {
        under.setImageDrawable(null)
    }

    init {
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        under.scaleType = ImageView.ScaleType.FIT_XY
        under.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
        shade.setBackgroundColor(Color.BLACK)
        underBox.addView(under, FrameLayout.LayoutParams(fill, fill))
        underBox.addView(shade, FrameLayout.LayoutParams(fill, fill))
        underBox.setBackgroundColor(background)
        underBox.visibility = View.GONE
        edge.background = GradientDrawable(
            GradientDrawable.Orientation.RIGHT_LEFT, intArrayOf(0x40000000, 0x00000000)
        )
        edge.visibility = View.GONE
        // Under the pages, which are added after these.
        container.addView(underBox, 0, FrameLayout.LayoutParams(fill, fill))
        container.addView(edge, 1, FrameLayout.LayoutParams(edgeWidth, fill))
    }

    fun applyTheme(background: Int) {
        this.background = background
        underBox.setBackgroundColor(background)
    }

    // ---------------------------------------------------------- the pictures

    /**
     * Takes a picture of the page area as it is on screen now, at half size (it is
     * only ever seen for a moment, under a page sliding away). The phone's graphics
     * chip does the copying (in a few thousandths of a second). `done` gets null if it could not.
     */
    fun shoot(address: String, done: (Shot?) -> Unit) {
        val w = container.width
        val h = container.height
        if (w < 16 || h < 16 || !container.isAttachedToWindow || state != IDLE) {
            done(null)
            return
        }
        val place = IntArray(2)
        container.getLocationInWindow(place)
        val picture = try {
            Bitmap.createBitmap(w / 2, h / 2, Bitmap.Config.ARGB_8888)
        } catch (e: OutOfMemoryError) {
            done(null)
            return
        }
        try {
            PixelCopy.request(
                activity.window, Rect(place[0], place[1], place[0] + w, place[1] + h), picture,
                { result ->
                    if (result == PixelCopy.SUCCESS) {
                        done(Shot(picture, address))
                    } else {
                        picture.recycle()
                        done(null)
                    }
                },
                handler
            )
        } catch (e: IllegalArgumentException) {
            picture.recycle()
            done(null)
        }
    }

    // -------------------------------------------------------------- the swipe

    /**
     * Starts the swipe on `page` (the view that slides). `fingerX` is where the
     * finger is now, or null when it has already lifted (a quick flick): then the
     * page simply slides away by itself.
     */
    fun begin(page: View, shot: Shot?, fingerX: Float?): Boolean {
        if (state != IDLE || container.width == 0) return false
        run++
        target = page
        under.setImageBitmap(shot?.picture)
        shade.alpha = SHADE
        underBox.alpha = 1f
        underBox.visibility = View.VISIBLE
        edge.visibility = View.VISIBLE
        place(0f)
        if (fingerX == null) {
            state = SETTLING
            settle(away = true)
        } else {
            state = DRAGGING
            originX = fingerX
            velocity?.recycle()
            velocity = VelocityTracker.obtain()
        }
        return true
    }

    /** The rest of the touch, while [dragging]. */
    fun onTouch(ev: MotionEvent) {
        if (state != DRAGGING) return
        velocity?.addMovement(ev)
        when (ev.actionMasked) {
            MotionEvent.ACTION_MOVE -> place((ev.x - originX).coerceAtLeast(0f))
            MotionEvent.ACTION_UP -> {
                val tracker = velocity
                tracker?.computeCurrentVelocity(1000)
                val speed = tracker?.xVelocity ?: 0f
                val moved = target?.translationX ?: 0f
                // Far enough across, or flicked to the right. Letting go early, or
                // moving back to the left, cancels.
                val away = (moved > container.width * 0.33f && speed > -flick) || (speed > flick && moved > slop)
                finishTouch()
                settle(away)
            }
            MotionEvent.ACTION_CANCEL -> {
                finishTouch()
                settle(away = false)
            }
        }
    }

    private fun finishTouch() {
        state = SETTLING
        velocity?.recycle()
        velocity = null
    }

    private fun place(x: Float) {
        val page = target ?: return
        val width = container.width.coerceAtLeast(1)
        page.translationX = x
        edge.translationX = x - edgeWidth
        shade.alpha = SHADE * (1f - (x / width).coerceIn(0f, 1f))
    }

    private fun settle(away: Boolean) {
        val page = target ?: return reset()
        val from = page.translationX
        val to = if (away) container.width.toFloat() else 0f
        val mine = run
        settling?.cancel()
        settling = ValueAnimator.ofFloat(from, to).apply {
            duration = if (away) 190 else 170
            interpolator = DecelerateInterpolator()
            addUpdateListener { place(it.animatedValue as Float) }
            addListener(object : AnimatorListenerAdapter() {
                override fun onAnimationEnd(animation: Animator) {
                    settling = null
                    if (mine != run) return
                    if (away) cover() else reset()
                }
            })
            start()
        }
    }

    /**
     * The page has slid away. The picture of where you came from now lies on top,
     * the page is put back in its place underneath it and told to go back; the
     * picture gives way when [uncover] is called, or after a short while regardless.
     */
    private fun cover() {
        val page = target
        state = COVERING
        shade.alpha = 0f
        edge.visibility = View.GONE
        underBox.bringToFront()
        page?.translationX = 0f
        val mine = run
        goBack()
        handler.postDelayed({ if (mine == run) uncover() }, COVER_MAX_MS)
    }

    /** The page underneath has drawn itself: the picture fades away. */
    fun uncover() {
        if (state != COVERING) return
        state = UNCOVERING
        val mine = run
        underBox.animate().alpha(0f).setDuration(140).withEndAction { if (mine == run) reset() }.start()
    }

    /** Puts everything back at once: no swipe, nothing covered. */
    fun reset() {
        run++
        settling?.cancel()
        settling = null
        velocity?.recycle()
        velocity = null
        underBox.animate().cancel()
        target?.translationX = 0f
        target = null
        under.setImageDrawable(null)
        underBox.visibility = View.GONE
        underBox.alpha = 1f
        edge.visibility = View.GONE
        // Back under the pages.
        if (container.indexOfChild(underBox) != 0) {
            container.removeView(underBox)
            container.addView(underBox, 0)
        }
        state = IDLE
    }

    private companion object {
        const val IDLE = 0
        const val DRAGGING = 1
        const val SETTLING = 2
        const val COVERING = 3
        const val UNCOVERING = 4

        /** How dark the screen underneath is when the swipe starts. It lightens as the page leaves. */
        const val SHADE = 0.3f

        /** The picture never stays over the page for longer than this. */
        const val COVER_MAX_MS = 1500L
    }
}
