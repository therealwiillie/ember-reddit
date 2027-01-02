package app.ember.reader

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.text.Layout
import android.text.SpannableString
import android.text.Spanned
import android.text.style.LeadingMarginSpan
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ViewCompat

/**
 * "What changed" in Settings: every version of Ember, newest first, each with its
 * number, its build number and date, and a few lines on what was new in it. The one
 * in use wears a small label. Drawn by SettingsScreen as one of its own pages; what
 * it shows comes from Changes.kt.
 *
 * All sizes are in the phone's own text size, and every line may take as many lines
 * as it needs, so nothing is cut short with large text.
 */
class ChangesList(private val context: Context, private val theme: Theme) {

    /**
     * What the list shows, and which version (and build) is in use. `version` is as
     * people read it: in Ember Beta "1.33 beta 2", which is found on the list under 1.33.
     */
    data class State(val changes: List<Change>, val version: String, val build: Int)

    private val density = context.resources.displayMetrics.density

    fun fill(column: LinearLayout, state: State) {
        if (state.changes.isEmpty()) {
            column.addView(words("There is no list in this copy of Ember.", theme.muted, 15f).apply {
                setPadding(dp(20), dp(20), dp(20), dp(20))
            })
            return
        }
        for ((index, change) in state.changes.withIndex()) {
            if (index > 0) column.addView(line())
            column.addView(entry(change, state))
        }
    }

    private fun entry(change: Change, state: State): View {
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        val inUse = change.isInUse(Edition.number(state.version), state.build)
        val column = LinearLayout(context)
        column.orientation = LinearLayout.VERTICAL
        column.setPadding(dp(20), dp(16), dp(20), dp(16))

        val top = LinearLayout(context)
        top.orientation = LinearLayout.HORIZONTAL
        top.gravity = Gravity.CENTER_VERTICAL
        // (A test version says so here too: it is not what everyone else has under that number.)
        val version = if (inUse && change.version != null) state.version else change.version
        val title = words(if (version != null) "Ember $version" else "Build ${change.build}", theme.text, 18f)
        title.typeface = Typeface.DEFAULT_BOLD
        // A reader of the screen can jump from version to version, and hears which one is in use.
        ViewCompat.setAccessibilityHeading(title, true)
        if (inUse) title.contentDescription = "${title.text}, the version you have"
        top.addView(title, LinearLayout.LayoutParams(wrap, wrap))
        if (inUse) {
            top.addView(
                words("Installed", theme.onAccent, 12f).apply {
                    typeface = Typeface.DEFAULT_BOLD
                    background = Dialogs.pill(theme.accent, 100 * density)
                    setPadding(dp(9), dp(2), dp(9), dp(3))
                    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
                },
                LinearLayout.LayoutParams(wrap, wrap).apply { marginStart = dp(10) }
            )
        }
        column.addView(top, LinearLayout.LayoutParams(fill, wrap))

        // The version in use knows its build number by itself: the list cannot hold it yet.
        val build = if (change.version == null) null else change.build ?: state.build.takeIf { inUse }
        column.addView(
            words(if (build != null) "Build $build \u00b7 ${change.date}" else change.date, theme.muted, 13f),
            LinearLayout.LayoutParams(fill, wrap).apply { topMargin = dp(1) }
        )
        for (text in change.lines) {
            val dotted = SpannableString(text)
            dotted.setSpan(Dot(theme.muted, sp(15f)), 0, dotted.length, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
            column.addView(
                words(dotted, theme.text, 15f).apply { setLineSpacing(0f, 1.15f) },
                LinearLayout.LayoutParams(fill, wrap).apply { topMargin = dp(7) }
            )
        }
        return column
    }

    private fun words(text: CharSequence, color: Int, size: Float): TextView = TextView(context).apply {
        this.text = text
        setTextColor(color)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
    }

    private fun line(): View = View(context).apply {
        setBackgroundColor(theme.line)
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, maxOf(1, dp(1)))
    }

    private fun dp(value: Int): Int = (value * density).toInt()

    private fun sp(value: Float): Int =
        TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, value, context.resources.displayMetrics).toInt()

    /** A dot before the first line, with every line starting at the same place. It grows with the text. */
    private class Dot(private val color: Int, private val room: Int) : LeadingMarginSpan {
        override fun getLeadingMargin(first: Boolean): Int = room

        override fun drawLeadingMargin(
            canvas: Canvas, paint: Paint, x: Int, dir: Int, top: Int, baseline: Int, bottom: Int,
            text: CharSequence, start: Int, end: Int, first: Boolean, layout: Layout?
        ) {
            if (!first) return
            val before = paint.color
            paint.color = color
            val radius = paint.textSize * 0.13f
            canvas.drawCircle(x + dir * (radius + room * 0.12f), baseline - paint.textSize * 0.28f, radius, paint)
            paint.color = before
        }
    }
}
