package app.ember.reader

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.content.Context
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.View
import android.view.ViewConfiguration
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import kotlin.math.abs

/**
 * The media viewer's frame, which lets you close the viewer by swiping up or down.
 *
 * A touch that clearly sets off upwards or downwards is taken over here: the picture
 * or video follows the finger and the frosted glass behind it fades. Letting go far enough
 * away, or with a flick, closes the viewer; otherwise everything springs back. Sideways
 * swipes (the gallery) and touches on the buttons and video controls are left alone.
 *
 * A zoomed-in picture follows one rule, decided here because this frame sees every
 * touch before the gallery and the picture do (see [Gate]):
 *
 *  - When a finger comes down, the picture says which edges it already rests against.
 *  - As soon as the finger has clearly set off (half the usual distance, so before
 *    the gallery or this frame would take a touch by themselves), the way it is going
 *    is looked at. Toward an edge the picture was resting against when the finger came
 *    down, the touch leaves the picture: up or down, the viewer starts to close just as
 *    it does for a picture that is not zoomed (the picture follows the finger, the
 *    glass fades, and let go early it springs back, still zoomed as it was); sideways,
 *    the gallery takes it and the next picture follows the finger.
 *  - Any other way, the touch stays with the picture for good and moves it. A drag
 *    that reaches an edge during that same touch stops there; only a new touch from
 *    that edge goes on. So you never close the viewer by accident while looking round.
 *  - Two fingers are a pinch, which always stays with the picture.
 */
class ViewerDragLayout @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : FrameLayout(context, attrs) {

    /** The view that follows the finger. */
    var content: View? = null

    /** May a swipe up or down that starts at this point close the viewer? (Not on the buttons, for one.) */
    var canStartAt: ((x: Float, y: Float) -> Boolean)? = null

    /** How far the swipe has gone, 0 (not at all) to 1 (far enough to be nearly see-through). */
    var onProgress: ((Float) -> Unit)? = null

    /** The swipe finished and the content has slid away. */
    var onDismissed: (() -> Unit)? = null

    /** A finger has come down anywhere in the viewer, buttons included. */
    var onDown: (() -> Unit)? = null

    /** What a zoomed-in picture on screen says about each touch. */
    var gate: Gate? = null

    /** The zoomed-in picture's side of the rule described above. */
    interface Gate {
        /**
         * Asked as a finger comes down at (x, y). Null when no picture on screen is
         * zoomed in, or the finger is not on it (on a button, say): every touch then
         * goes by the usual rules. Otherwise the ways the finger may move to take this
         * touch off the picture: [UP], [DOWN], [LEFT] and [RIGHT] (the way the finger
         * moves) added together, or 0 for none. Up or down also needs [canStartAt].
         */
        fun waysOut(x: Float, y: Float): Int?

        /** This touch stays with the picture: it moves it, and nothing else may take it. */
        fun keep()

        /** This touch leaves the picture: the picture must not move with it any more. */
        fun letGo()
    }

    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private val flick = 600 * resources.displayMetrics.density
    private var downX = 0f
    private var downY = 0f
    private var allowed = false
    private var dragging = false

    /** This touch's ways off a zoomed-in picture (see [Gate]), or null when there is no such picture. */
    private var ways: Int? = null

    /** False while a touch on a zoomed-in picture has not yet been sent its way. */
    private var decided = true

    private var settling: ValueAnimator? = null
    private var velocity: VelocityTracker? = null

    override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = ev.x
                downY = ev.y
                dragging = false
                allowed = settling == null && canStartAt?.invoke(ev.x, ev.y) != false
                ways = gate?.waysOut(ev.x, ev.y)
                decided = ways == null
                velocity?.recycle()
                velocity = VelocityTracker.obtain().also { it.addMovement(ev) }
                onDown?.invoke()
            }
            MotionEvent.ACTION_POINTER_DOWN -> pinchStarted()
            MotionEvent.ACTION_MOVE -> {
                velocity?.addMovement(ev)
                follow(ev)
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                velocity?.recycle()
                velocity = null
            }
        }
        return dragging
    }

    /** A second finger: a pinch, never a swipe. On a zoomed-in picture the pinch is the picture's. */
    private fun pinchStarted() {
        allowed = false
        if (!decided) {
            decided = true
            gate?.keep()
        }
    }

    /** Watches a finger that is moving and has not been taken over yet. */
    private fun follow(ev: MotionEvent) {
        if (!decided) decide(ev) else watchForSwipe(ev)
    }

    /**
     * The rule for a zoomed-in picture (see the top of this file): once the finger has
     * clearly set off, the touch either leaves the picture the way it is going, or
     * stays with it to the end.
     */
    private fun decide(ev: MotionEvent) {
        val open = ways ?: return
        if (ev.pointerCount != 1) {
            pinchStarted()
            return
        }
        val dx = ev.x - downX
        val dy = ev.y - downY
        if (abs(dx) <= slop / 2f && abs(dy) <= slop / 2f) return
        decided = true
        val upOrDown = abs(dy) >= abs(dx)
        val going = if (upOrDown) (if (dy > 0) DOWN else UP) else (if (dx > 0) RIGHT else LEFT)
        // Up or down also needs the frame to be free (not still springing back).
        if ((open and going) == 0 || (upOrDown && !allowed)) {
            allowed = false
            gate?.keep()
            return
        }
        gate?.letGo()
        if (upOrDown) startDrag(ev) else allowed = false            // the gallery takes it from here
    }

    /** Decides, as the finger moves, whether this touch is a swipe up or down. */
    private fun watchForSwipe(ev: MotionEvent) {
        if (!allowed || dragging || ev.pointerCount != 1) return
        val dx = abs(ev.x - downX)
        val dy = ev.y - downY
        // More up-or-down than sideways is enough. A thumb never moves in a straight
        // line, so asking for a nearly vertical swipe made this miss most real ones.
        if (abs(dy) > slop && abs(dy) > dx) {
            startDrag(ev)
        } else if (dx > slop * 3 && dx > abs(dy) * 2f) {
            allowed = false                                         // clearly sideways
        }
    }

    /** From here on the content follows the finger up or down. */
    private fun startDrag(ev: MotionEvent) {
        dragging = true
        // Start from here, so the content does not jump by the distance already moved.
        downY = ev.y
        parent?.requestDisallowInterceptTouchEvent(true)
    }

    /** A plain tap where nothing else took the touch (while something is still loading, say). */
    var onTap: (() -> Unit)? = null

    override fun onTouchEvent(ev: MotionEvent): Boolean {
        if (!dragging) {
            // Nothing below wanted the touch (the dark edge around a picture, say). It is
            // kept here so nothing behind the viewer gets it, and it can still become a
            // swipe up or down.
            when (ev.actionMasked) {
                MotionEvent.ACTION_POINTER_DOWN -> pinchStarted()
                MotionEvent.ACTION_MOVE -> {
                    velocity?.addMovement(ev)
                    follow(ev)
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    velocity?.recycle()
                    velocity = null
                    val still = abs(ev.x - downX) < slop && abs(ev.y - downY) < slop
                    if (ev.actionMasked == MotionEvent.ACTION_UP && allowed && still &&
                        ev.eventTime - ev.downTime < 400
                    ) {
                        onTap?.invoke()
                    }
                }
            }
            return true
        }
        velocity?.addMovement(ev)
        when (ev.actionMasked) {
            MotionEvent.ACTION_MOVE -> moveTo(ev.y - downY)
            MotionEvent.ACTION_UP -> {
                val tracker = velocity
                tracker?.computeCurrentVelocity(1000)
                val speed = tracker?.yVelocity ?: 0f
                val moved = content?.translationY ?: 0f
                dragging = false
                // Far enough either way, or flicked the way it was already going.
                val flicked = abs(speed) > flick && abs(moved) > slop && (speed > 0) == (moved > 0)
                if (abs(moved) > height * 0.1f || flicked) settle(away = true) else settle(away = false)
                velocity?.recycle()
                velocity = null
            }
            MotionEvent.ACTION_CANCEL -> {
                dragging = false
                settle(away = false)
                velocity?.recycle()
                velocity = null
            }
        }
        return true
    }

    private fun moveTo(y: Float) {
        val view = content ?: return
        view.translationY = y
        val progress = if (height > 0) (abs(y) / (height * 0.6f)).coerceIn(0f, 1f) else 0f
        val scale = 1f - 0.12f * progress
        view.scaleX = scale
        view.scaleY = scale
        onProgress?.invoke(progress)
    }

    private fun settle(away: Boolean) {
        val view = content ?: return
        val from = view.translationY
        // Away means off the edge it was heading for: the top for a swipe up.
        val to = if (!away) 0f else if (from < 0f) -height.toFloat() else height.toFloat()
        settling?.cancel()
        settling = ValueAnimator.ofFloat(from, to).apply {
            duration = if (away) 160 else 200
            interpolator = DecelerateInterpolator()
            addUpdateListener { moveTo(it.animatedValue as Float) }
            addListener(object : AnimatorListenerAdapter() {
                private var cancelled = false
                override fun onAnimationCancel(animation: Animator) {
                    cancelled = true
                }

                override fun onAnimationEnd(animation: Animator) {
                    settling = null
                    if (away && !cancelled) onDismissed?.invoke()
                }
            })
            start()
        }
    }

    /** Puts everything back where it belongs, at once. */
    fun reset() {
        settling?.cancel()
        settling = null
        dragging = false
        ways = null
        decided = true
        content?.let {
            it.translationY = 0f
            it.scaleX = 1f
            it.scaleY = 1f
        }
    }

    companion object {
        /** The ways a finger can move, for [Gate.waysOut]. */
        const val UP = 1
        const val DOWN = 2
        const val LEFT = 4
        const val RIGHT = 8
        const val ALL_WAYS = UP or DOWN or LEFT or RIGHT
    }
}
