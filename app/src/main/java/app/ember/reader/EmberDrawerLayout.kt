package app.ember.reader

import android.content.Context
import android.util.AttributeSet
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import androidx.core.view.GravityCompat
import androidx.drawerlayout.widget.DrawerLayout
import kotlin.math.abs

/**
 * The layout that holds the page, the menu on the left and the subreddit panel on
 * the right.
 *
 * The stock layout starts dragging an open panel as soon as a finger on it has
 * moved a few pixels sideways, whichever way the finger is mostly going. The menu
 * never suffered from that, because its list claims the touch once it scrolls. The
 * panel on the right shows a web page, which does not, so scrolling its text with a
 * slightly slanted finger dragged the panel shut.
 *
 * Here a touch that starts on the open right-hand panel is only handed to the
 * dragging code once it is clearly a sideways swipe: a good way across, and at least
 * twice as far across as up or down. A touch that sets off up or down stays a scroll
 * for as long as the finger is down. Tapping outside the panel and the back button
 * close it as before.
 */
class EmberDrawerLayout @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : DrawerLayout(context, attrs) {

    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private var downX = 0f
    private var downY = 0f
    private var onPanel = false
    private var decided = UNDECIDED

    override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = ev.x
                downY = ev.y
                decided = UNDECIDED
                onPanel = startsOnOpenPanel(ev.x, ev.y)
            }
            MotionEvent.ACTION_MOVE -> if (onPanel && decided != SIDEWAYS) {
                if (decided == UNDECIDED) {
                    val dx = abs(ev.x - downX)
                    val dy = abs(ev.y - downY)
                    if (dy > slop && dy > dx * 0.5f) {
                        decided = VERTICAL
                    } else if (dx > slop * 3 && dx > dy * 2) {
                        decided = SIDEWAYS
                    }
                }
                // Not (yet) a deliberate sideways swipe: the panel keeps the touch.
                if (decided != SIDEWAYS) return false
            }
        }
        return super.onInterceptTouchEvent(ev)
    }

    /** Did the finger come down on the right-hand panel while it is out? */
    private fun startsOnOpenPanel(x: Float, y: Float): Boolean {
        val end = GravityCompat.getAbsoluteGravity(GravityCompat.END, layoutDirection) and
            Gravity.HORIZONTAL_GRAVITY_MASK
        for (i in 0 until childCount) {
            val child = getChildAt(i)
            val params = child.layoutParams as? LayoutParams ?: continue
            val side = GravityCompat.getAbsoluteGravity(params.gravity, layoutDirection) and
                Gravity.HORIZONTAL_GRAVITY_MASK
            if (side != end) continue
            if (child.visibility != View.VISIBLE || !isDrawerVisible(child)) continue
            return x >= child.left && x < child.right && y >= child.top && y < child.bottom
        }
        return false
    }

    private companion object {
        const val UNDECIDED = 0
        const val SIDEWAYS = 1
        const val VERTICAL = 2
    }
}
