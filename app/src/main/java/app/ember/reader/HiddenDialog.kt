package app.ember.reader

import android.content.Context
import android.content.res.ColorStateList
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.BaseAdapter
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.TextView
import androidx.core.view.isVisible

/**
 * "Hidden from All" in Settings: the subreddits kept out of r/all and Popular, in
 * alphabetical order. A box at the top adds a name; the cross beside a name takes it
 * off. Each change counts at once, so there is nothing to save.
 */
class HiddenDialog(
    private val context: Context,
    private val theme: Theme,
    /** The list as it is now. */
    private val names: () -> List<String>,
    /** Puts a name on the list or takes it off. False when that was not possible. */
    private val change: (name: String, on: Boolean) -> Boolean
) {

    private val density = context.resources.displayMetrics.density
    private val box = EditText(context)
    private val problem = TextView(context)
    private val empty = TextView(context)
    private val list = ListView(context)
    private var rows: List<String> = names()
    private val adapter = Rows()

    fun show() {
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT

        box.hint = "Subreddit name"
        box.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        box.imeOptions = EditorInfo.IME_ACTION_DONE
        box.maxLines = 1
        Dialogs.styleInput(box, theme)
        box.setOnEditorActionListener { _, action, _ ->
            if (action == EditorInfo.IME_ACTION_DONE) add()
            action == EditorInfo.IME_ACTION_DONE
        }
        val add = TextView(context).apply {
            text = "Add"
            setTextColor(theme.accent)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            gravity = Gravity.CENTER
            setPadding(dp(16), 0, dp(16), 0)
            setBackgroundResource(ripple(android.R.attr.selectableItemBackgroundBorderless))
            isClickable = true
            isFocusable = true
            setOnClickListener { add() }
        }
        val line = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(20), dp(4), dp(8), 0)
            addView(box, LinearLayout.LayoutParams(0, wrap, 1f))
            addView(add, LinearLayout.LayoutParams(wrap, dp(48)))
        }

        problem.setTextColor(theme.danger)
        problem.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        problem.setPadding(dp(24), dp(2), dp(24), dp(4))
        problem.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        problem.isVisible = false

        empty.text = "Nothing is hidden. Type a name above, or press and hold a post in r/all or Popular."
        empty.setTextColor(theme.muted)
        empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        empty.setLineSpacing(0f, 1.2f)
        empty.setPadding(dp(24), dp(10), dp(24), dp(12))

        list.adapter = adapter
        list.divider = null
        list.selector = android.graphics.drawable.ColorDrawable(android.graphics.Color.TRANSPARENT)
        list.isVerticalScrollBarEnabled = false

        val content = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            addView(line, LinearLayout.LayoutParams(fill, wrap))
            addView(problem, LinearLayout.LayoutParams(fill, wrap))
            addView(empty, LinearLayout.LayoutParams(fill, wrap))
            // The list takes the room its rows need. When there is less (a long list, or
            // the keyboard is out) it is what gives way, and scrolls.
            addView(list, LinearLayout.LayoutParams(fill, wrap, 1f))
        }
        showRows()
        Dialogs.build(context, theme, title = "Hidden from All", content = content, positive = "Done").show()
    }

    private fun add() {
        val text = box.text.toString()
        if (text.isBlank()) return
        val name = HiddenNames.typed(text)
        when {
            name == null -> say("That is not a subreddit's name. It is the part after r/, such as pics.")
            HiddenNames.has(rows, name) -> say("r/$name is already on the list.")
            !change(name, true) -> say("The list is full (${HiddenNames.MAX} names).")
            else -> {
                say("")
                box.setText("")
                showRows()
                list.setSelection(rows.indexOfFirst { it.equals(name, ignoreCase = true) }.coerceAtLeast(0))
            }
        }
    }

    private fun remove(name: String) {
        change(name, false)
        say("")
        showRows()
    }

    private fun say(words: String) {
        problem.text = words
        problem.isVisible = words.isNotEmpty()
    }

    private fun showRows() {
        rows = names()
        empty.isVisible = rows.isEmpty()
        list.isVisible = rows.isNotEmpty()
        adapter.notifyDataSetChanged()
    }

    private fun dp(value: Int): Int = (value * density).toInt()

    private fun ripple(attribute: Int): Int {
        val value = TypedValue()
        context.theme.resolveAttribute(attribute, value, true)
        return value.resourceId
    }

    private class Holder(val name: TextView, val cross: ImageView)

    private inner class Rows : BaseAdapter() {
        override fun getCount(): Int = rows.size
        override fun getItem(position: Int): Any = rows[position]
        override fun getItemId(position: Int): Long = position.toLong()
        override fun areAllItemsEnabled(): Boolean = false
        override fun isEnabled(position: Int): Boolean = false   // only the cross can be tapped

        override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
            val row = convertView ?: make()
            val holder = row.tag as Holder
            val name = rows[position]
            holder.name.text = "r/$name"
            holder.cross.contentDescription = "Show r/$name in All again"
            holder.cross.setOnClickListener { remove(name) }
            return row
        }

        private fun make(): View {
            val name = TextView(context).apply {
                setTextColor(theme.text)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            }
            val cross = ImageView(context).apply {
                setImageResource(R.drawable.ic_viewer_close)
                scaleType = ImageView.ScaleType.CENTER
                imageTintList = ColorStateList.valueOf(theme.muted)
                setBackgroundResource(ripple(android.R.attr.selectableItemBackgroundBorderless))
                isClickable = true
                isFocusable = true
            }
            return LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                setPadding(dp(24), 0, dp(8), 0)
                addView(name, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
                addView(cross, LinearLayout.LayoutParams(dp(48), dp(48)))
                tag = Holder(name, cross)
            }
        }
    }
}
