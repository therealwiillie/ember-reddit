package app.ember.reader

import android.content.Context
import android.content.DialogInterface
import android.content.res.ColorStateList
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.CheckBox
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AlertDialog

/**
 * "Clear cache" in Settings: what should be cleared? Two things can be ticked, each by
 * itself: what Ember keeps only to be quick (ticked to begin with), and what you have
 * read (not ticked), which is the only way to make Ember forget it.
 */
object ClearDialog {

    /**
     * `read` is how many things look read now, or null with nobody logged in: that list
     * belongs to an account, and is not offered then.
     */
    fun build(context: Context, theme: Theme, read: Int?, onClear: (saved: Boolean, read: Boolean) -> Unit): AlertDialog {
        val density = context.resources.displayMetrics.density
        fun dp(value: Int) = (value * density).toInt()
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        var button: View? = null

        fun tickRow(title: String, detail: String, ticked: Boolean, possible: Boolean, onChange: () -> Unit): Pair<View, CheckBox> {
            val box = CheckBox(context).apply {
                isChecked = ticked
                isEnabled = possible
                // (The whole row is what you tap.)
                isClickable = false
                isFocusable = false
                importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
                buttonTintList = ColorStateList(
                    arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()), intArrayOf(theme.accent, theme.muted)
                )
            }
            val words = LinearLayout(context)
            words.orientation = LinearLayout.VERTICAL
            words.addView(TextView(context).apply {
                text = title
                setTextColor(if (possible) theme.text else theme.muted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            })
            words.addView(TextView(context).apply {
                text = detail
                setTextColor(theme.muted)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
                setPadding(0, dp(2), 0, 0)
            })
            val row = LinearLayout(context)
            row.orientation = LinearLayout.HORIZONTAL
            row.gravity = Gravity.CENTER_VERTICAL
            row.minimumHeight = dp(60)
            row.setPadding(dp(16), dp(10), dp(24), dp(10))
            row.addView(box, LinearLayout.LayoutParams(dp(40), dp(40)))
            row.addView(words, LinearLayout.LayoutParams(0, wrap, 1f).apply { marginStart = dp(4) })
            row.isFocusable = possible
            fun say() {
                row.contentDescription = "$title. $detail. " + when {
                    !possible -> ""
                    box.isChecked -> "Ticked."
                    else -> "Not ticked."
                }
            }
            say()
            if (possible) {
                val ripple = TypedValue()
                context.theme.resolveAttribute(android.R.attr.selectableItemBackground, ripple, true)
                row.setBackgroundResource(ripple.resourceId)
                row.setOnClickListener {
                    box.isChecked = !box.isChecked
                    say()
                    onChange()
                }
            }
            return row to box
        }

        val boxes = ArrayList<CheckBox>()
        val somethingTicked = {
            val can = boxes.any { it.isChecked }
            button?.isEnabled = can
            button?.alpha = if (can) 1f else 0.45f
        }
        val column = LinearLayout(context)
        column.orientation = LinearLayout.VERTICAL
        column.setPadding(0, dp(6), 0, dp(4))
        val saved = tickRow(
            "Saved pages and pictures", "They load again when you need them. Your login, favourites and choices stay.",
            ticked = true, possible = true, onChange = { somethingTicked() }
        )
        column.addView(saved.first, LinearLayout.LayoutParams(fill, wrap))
        boxes += saved.second
        var reads: CheckBox? = null
        if (read != null) {
            val row = tickRow(
                "What I have read",
                when (read) {
                    0 -> "Nothing looks read. What you open from now on is remembered until you clear it here."
                    1 -> "1 thing you opened looks read, and is remembered until you clear it here. Only this phone knows."
                    else -> "${"%,d".format(read)} things you opened look read, and are remembered until you clear them here. Only this phone knows."
                },
                ticked = false, possible = read > 0, onChange = { somethingTicked() }
            )
            column.addView(row.first, LinearLayout.LayoutParams(fill, wrap))
            boxes += row.second
            reads = row.second
        }
        return Dialogs.build(
            context, theme,
            title = "What should be cleared?",
            content = ScrollView(context).apply { addView(column) },
            positive = "Clear",
            onPositive = { onClear(saved.second.isChecked, reads?.isChecked == true) },
            negative = "Cancel",
            onShown = { button = it.getButton(DialogInterface.BUTTON_POSITIVE) }
        )
    }
}
