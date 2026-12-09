package app.ember.reader

import android.content.Context
import android.view.MotionEvent
import android.view.ViewConfiguration
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import kotlin.math.abs

/**
 * Pull-to-refresh that leaves sideways swipes alone.
 *
 * The stock layout takes over a touch as soon as the finger has moved down a little,
 * however far it has also moved sideways. With the page scrolled to the very top
 * that stole swipes across a gallery in the first post: an almost level swipe that
 * dipped slightly was read as the start of a pull. Here a touch that sets off
 * sideways is never treated as a pull, for as long as the finger stays down.
 */
class PullRefreshLayout(context: Context) : SwipeRefreshLayout(context) {

    private val slop = ViewConfiguration.get(context).scaledTouchSlop
    private var downX = 0f
    private var downY = 0f
    private var sideways = false

    override fun onInterceptTouchEvent(ev: MotionEvent): Boolean {
        when (ev.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                downX = ev.x
                downY = ev.y
                sideways = false
            }
            MotionEvent.ACTION_MOVE -> if (!sideways) {
                val dx = abs(ev.x - downX)
                val dy = abs(ev.y - downY)
                if (dx > slop && dx > dy * 0.8f) sideways = true
            }
        }
        if (sideways) return false
        return super.onInterceptTouchEvent(ev)
    }
}
