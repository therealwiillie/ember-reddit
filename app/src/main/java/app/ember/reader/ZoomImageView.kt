package app.ember.reader

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Matrix
import android.graphics.drawable.Animatable
import android.graphics.drawable.Drawable
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.animation.DecelerateInterpolator
import android.widget.OverScroller
import androidx.appcompat.widget.AppCompatImageView
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * A picture you can pinch, double tap and drag.
 *
 * The picture always starts fitted to the screen. From there three numbers describe
 * what you see: how far it is zoomed in beyond that fit (1 = fitted), and how far
 * its centre has been dragged sideways and up or down. Because the numbers are
 * relative to the fitted picture, a sharper copy of the same picture can be swapped
 * in while you are zoomed without anything on screen moving.
 */
@SuppressLint("ClickableViewAccessibility")
class ZoomImageView(context: Context) : AppCompatImageView(context) {

    /** A single tap that was not the start of a double tap. */
    var onTap: (() -> Unit)? = null

    /** Called when the picture goes from fitted to zoomed in, or back. */
    var onZoomedChanged: ((Boolean) -> Unit)? = null

    /** Called whenever the zoom changes, with the new zoom (1 = fitted). */
    var onZoom: ((Float) -> Unit)? = null

    private var zoom = 1f
    private var shiftX = 0f
    private var shiftY = 0f
    private var wasZoomed = false
    private val drawMatrix = Matrix()
    private var animator: ValueAnimator? = null
    private val scroller = OverScroller(context)

    /** True while the picture is bigger than its fitted size. */
    val isZoomed: Boolean get() = zoom > 1.02f

    private val pinch = ScaleGestureDetector(context, object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
        override fun onScaleBegin(detector: ScaleGestureDetector): Boolean {
            stopMoving()
            return drawable != null
        }

        override fun onScale(detector: ScaleGestureDetector): Boolean {
            zoomAround(zoom * detector.scaleFactor, detector.focusX, detector.focusY, allowUnder = true)
            return true
        }

        override fun onScaleEnd(detector: ScaleGestureDetector) {
            // Pinched smaller than the screen: settle back to fitted.
            if (zoom < 1f) animateTo(1f, width / 2f, height / 2f)
        }
    })

    private val taps = GestureDetector(context, object : GestureDetector.SimpleOnGestureListener() {
        override fun onDown(e: MotionEvent): Boolean {
            stopMoving()
            return true
        }

        override fun onSingleTapConfirmed(e: MotionEvent): Boolean {
            onTap?.invoke()
            return true
        }

        override fun onDoubleTap(e: MotionEvent): Boolean {
            if (drawable == null) return true
            if (isZoomed) animateTo(1f, e.x, e.y) else animateTo(min(DOUBLE_TAP_ZOOM, maxZoom()), e.x, e.y)
            return true
        }

        override fun onScroll(e1: MotionEvent?, e2: MotionEvent, distanceX: Float, distanceY: Float): Boolean {
            if (!isZoomed || pinch.isInProgress) return false
            shiftX -= distanceX
            shiftY -= distanceY
            apply()
            return true
        }

        override fun onFling(e1: MotionEvent?, e2: MotionEvent, velocityX: Float, velocityY: Float): Boolean {
            if (!isZoomed) return false
            val limitX = limitX().toInt()
            val limitY = limitY().toInt()
            scroller.fling(
                shiftX.toInt(), shiftY.toInt(), velocityX.toInt(), velocityY.toInt(),
                -limitX, limitX, -limitY, limitY
            )
            postOnAnimation(flingStep)
            return true
        }
    })

    private val flingStep = object : Runnable {
        override fun run() {
            if (scroller.isFinished || !scroller.computeScrollOffset()) return
            shiftX = scroller.currX.toFloat()
            shiftY = scroller.currY.toFloat()
            apply()
            postOnAnimation(this)
        }
    }

    init {
        scaleType = ScaleType.MATRIX
    }

    /** Shows a picture. `keepView` keeps the zoom and position (for a sharper copy of the same picture). */
    fun setPicture(picture: Drawable?, keepView: Boolean) {
        (drawable as? Animatable)?.stop()
        if (!keepView) {
            stopMoving()
            zoom = 1f
            shiftX = 0f
            shiftY = 0f
        }
        setImageDrawable(picture)
        (picture as? Animatable)?.start()
        apply()
    }

    /** Back to fitted, at once. */
    fun reset() {
        stopMoving()
        zoom = 1f
        shiftX = 0f
        shiftY = 0f
        apply()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        apply()
    }

    override fun onDetachedFromWindow() {
        stopMoving()
        super.onDetachedFromWindow()
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        // Two fingers, or a picture that is zoomed in: the touch is ours, and neither
        // the gallery nor swipe-down-to-close may take it.
        if (event.pointerCount > 1 || isZoomed) parent?.requestDisallowInterceptTouchEvent(true)
        pinch.onTouchEvent(event)
        taps.onTouchEvent(event)
        return true
    }

    // ------------------------------------------------------------ the sums

    /** The scale that fits the whole picture on screen. */
    private fun fitScale(): Float {
        val picture = drawable ?: return 1f
        val pw = picture.intrinsicWidth
        val ph = picture.intrinsicHeight
        if (pw <= 0 || ph <= 0 || width == 0 || height == 0) return 1f
        return min(width / pw.toFloat(), height / ph.toFloat())
    }

    /** At least 4x, and always far enough to see a big picture dot for dot (and a little past). */
    private fun maxZoom(): Float {
        val fit = fitScale()
        val dotForDot = if (fit > 0f) 1f / fit else 1f
        return max(MIN_MAX_ZOOM, dotForDot * 1.5f)
    }

    private fun shownWidth(): Float = (drawable?.intrinsicWidth ?: 0) * fitScale() * zoom
    private fun shownHeight(): Float = (drawable?.intrinsicHeight ?: 0) * fitScale() * zoom
    private fun limitX(): Float = max(0f, (shownWidth() - width) / 2f)
    private fun limitY(): Float = max(0f, (shownHeight() - height) / 2f)

    /** Zooms so that the point of the picture under (x, y) stays under it. */
    private fun zoomAround(wanted: Float, x: Float, y: Float, allowUnder: Boolean) {
        val lowest = if (allowUnder) 0.7f else 1f
        val target = wanted.coerceIn(lowest, maxZoom())
        if (zoom <= 0f) zoom = 1f
        val ratio = target / zoom
        val fromCentreX = x - width / 2f
        val fromCentreY = y - height / 2f
        shiftX = fromCentreX - (fromCentreX - shiftX) * ratio
        shiftY = fromCentreY - (fromCentreY - shiftY) * ratio
        zoom = target
        apply()
    }

    private fun animateTo(target: Float, x: Float, y: Float) {
        stopMoving()
        val from = zoom
        if (abs(from - target) < 0.001f) return
        animator = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 220
            interpolator = DecelerateInterpolator()
            addUpdateListener {
                val t = it.animatedValue as Float
                zoomAround(from + (target - from) * t, x, y, allowUnder = true)
            }
            start()
        }
    }

    private fun stopMoving() {
        animator?.cancel()
        animator = null
        scroller.forceFinished(true)
        removeCallbacks(flingStep)
    }

    /** Keeps the picture's edges from leaving the screen, then draws it. */
    private fun apply() {
        val picture = drawable
        if (picture == null || width == 0 || height == 0) return
        val limitX = limitX()
        val limitY = limitY()
        shiftX = shiftX.coerceIn(-limitX, limitX)
        shiftY = shiftY.coerceIn(-limitY, limitY)
        val scale = fitScale() * zoom
        val w = picture.intrinsicWidth * scale
        val h = picture.intrinsicHeight * scale
        drawMatrix.reset()
        drawMatrix.postScale(scale, scale)
        drawMatrix.postTranslate((width - w) / 2f + shiftX, (height - h) / 2f + shiftY)
        imageMatrix = drawMatrix

        val zoomed = isZoomed
        if (zoomed != wasZoomed) {
            wasZoomed = zoomed
            onZoomedChanged?.invoke(zoomed)
        }
        onZoom?.invoke(zoom)
    }

    private companion object {
        const val MIN_MAX_ZOOM = 4f
        const val DOUBLE_TAP_ZOOM = 2.5f
    }
}
