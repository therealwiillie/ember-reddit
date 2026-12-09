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
 * swipes (the gallery) and touches on the buttons and video controls are left alone,
 * and a zoomed picture keeps its touches because it asks its parents not to
 * interfere.
 */
class ViewerDragLayout @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : FrameLayout(context, attrs) {

    /** The view that follows the finger. */
    var content: View? = null

    /** May a swipe up or down that starts at this point close the viewer? */
    var canStartAt: ((x: Float, y: Float) -> Boolean)? = null

    /** How far the swipe has gone, 0 (not at all) to 1 (far enough to be nearly see-through). */
    var onProgress: ((Float) -> Unit)? = null

    /** The swipe finished and the content has slid away. */
    var onDismissed: (() -> Unit)? = null

    /** A finger has come down anywhere in the viewer, buttons included. */
    var onDown: (() -> Unit)? = null

    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private val flick = 600 * resources.displayMetrics.density
    private var downX = 0f
    private var downY = 0f
    private var allowed = false
    private var dragging = false
    private var settling: ValueAnimator? = null
    private var velocity: VelocityTracker? = null

    override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = ev.x
                downY = ev.y
                dragging = false
                allowed = settling == null && canStartAt?.invoke(ev.x, ev.y) != false
                velocity?.recycle()
                velocity = VelocityTracker.obtain().also { it.addMovement(ev) }
                onDown?.invoke()
            }
            MotionEvent.ACTION_POINTER_DOWN -> allowed = false      // a pinch, not a swipe
            MotionEvent.ACTION_MOVE -> {
                velocity?.addMovement(ev)
                watchForSwipe(ev)
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                velocity?.recycle()
                velocity = null
            }
        }
        return dragging
    }

    /** Decides, as the finger moves, whether this touch is a swipe up or down. */
    private fun watchForSwipe(ev: MotionEvent) {
        if (!allowed || dragging || ev.pointerCount != 1) return
        val dx = abs(ev.x - downX)
        val dy = ev.y - downY
        // More up-or-down than sideways is enough. A thumb never moves in a straight
        // line, so asking for a nearly vertical swipe made this miss most real ones.
        if (abs(dy) > slop && abs(dy) > dx) {
            dragging = true
            // Start from here, so the content does not jump by the slop.
            downY = ev.y
            parent?.requestDisallowInterceptTouchEvent(true)
        } else if (dx > slop * 3 && dx > abs(dy) * 2f) {
            allowed = false                                         // clearly sideways
        }
    }

    /** A plain tap where nothing else took the touch (while something is still loading, say). */
    var onTap: (() -> Unit)? = null

    override fun onTouchEvent(ev: MotionEvent): Boolean {
        if (!dragging) {
            // Nothing below wanted the touch (the dark edge around a picture, say). It is
            // kept here so nothing behind the viewer gets it, and it can still become a
            // swipe up or down.
            when (ev.actionMasked) {
                MotionEvent.ACTION_POINTER_DOWN -> allowed = false
                MotionEvent.ACTION_MOVE -> {
                    velocity?.addMovement(ev)
                    watchForSwipe(ev)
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
        content?.let {
            it.translationY = 0f
            it.scaleX = 1f
            it.scaleY = 1f
        }
    }
}
