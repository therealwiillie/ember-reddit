package app.ember.reader

import android.content.Context
import android.content.DialogInterface
import android.content.res.ColorStateList
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.LayerDrawable
import android.os.Build
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.method.LinkMovementMethod
import android.text.style.ClickableSpan
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AlertDialog
import com.google.android.material.button.MaterialButton
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.materialswitch.MaterialSwitch

/**
 * Every pop-up question and message in the app is built here, so that each one is
 * drawn in the chosen theme's colours: its background, title, words and buttons,
 * and any box or switch placed inside it.
 */
object Dialogs {

    /**
     * Builds a dialog in the theme's colours. It is not shown yet: call `show()` on
     * what comes back.
     *
     * `message` is plain words under the title; `content` is a view of your own
     * instead. A button with an action closes the dialog and then runs the action.
     * `onShown` runs once the dialog is on screen, for anything that needs its
     * buttons (a button that must not close the dialog, say).
     */
    fun build(
        context: Context,
        theme: Theme,
        title: String,
        message: CharSequence? = null,
        content: View? = null,
        positive: String? = null,
        onPositive: (() -> Unit)? = null,
        negative: String? = null,
        onNegative: (() -> Unit)? = null,
        selectable: Boolean = false,
        onShown: ((AlertDialog) -> Unit)? = null
    ): AlertDialog {
        val density = context.resources.displayMetrics.density
        fun dp(value: Int) = (value * density).toInt()

        val titleView = TextView(context).apply {
            text = title
            setTextColor(theme.text)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 20f)
            setPadding(dp(24), dp(22), dp(24), dp(6))
        }
        val builder = MaterialAlertDialogBuilder(context)
            .setBackground(GradientDrawable().apply {
                setColor(theme.bar)
                cornerRadius = 24 * density
                setStroke(dp(1), theme.line)
            })
            .setCustomTitle(titleView)

        if (message != null) {
            val words = TextView(context).apply {
                text = message
                setTextColor(theme.text)
                setLinkTextColor(theme.link)
                setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
                setLineSpacing(0f, 1.25f)
                setPadding(dp(24), dp(10), dp(24), dp(8))
                setTextIsSelectable(selectable)
                // Words in it that lead somewhere can be tapped.
                if (message is Spanned && message.getSpans(0, message.length, ClickableSpan::class.java).isNotEmpty()) {
                    movementMethod = LinkMovementMethod.getInstance()
                }
                if (selectable) highlightColor = Themes.withAlpha(theme.accent, 0.35f)
            }
            // Long messages (Diagnostics) scroll inside the dialog.
            val scroller = ScrollView(context).apply {
                isVerticalScrollBarEnabled = false
                addView(words, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
            }
            builder.setView(scroller)
        } else if (content != null) {
            builder.setView(content)
        }
        if (positive != null) builder.setPositiveButton(positive) { _, _ -> onPositive?.invoke() }
        if (negative != null) builder.setNegativeButton(negative) { _, _ -> onNegative?.invoke() }

        val dialog = builder.create()
        dialog.setOnShowListener {
            for (which in intArrayOf(DialogInterface.BUTTON_POSITIVE, DialogInterface.BUTTON_NEGATIVE, DialogInterface.BUTTON_NEUTRAL)) {
                val button = dialog.getButton(which) ?: continue
                // The one that does the thing is in the accent; the way out is quieter.
                button.setTextColor(if (which == DialogInterface.BUTTON_POSITIVE) theme.accent else theme.muted)
                (button as? MaterialButton)?.rippleColor = ColorStateList.valueOf(Themes.withAlpha(theme.accent, 0.2f))
            }
            onShown?.invoke(dialog)
        }
        return dialog
    }

    /**
     * Words in which some lead somewhere: every piece of `links` that stands in `text`
     * becomes a link that runs its action when tapped. The view that shows them needs
     * LinkMovementMethod (the dialogs built here see to that themselves).
     */
    fun withLinks(text: String, vararg links: Pair<String, () -> Unit>): CharSequence {
        val words = SpannableStringBuilder(text)
        for ((piece, action) in links) {
            val from = text.indexOf(piece)
            if (from < 0) continue
            words.setSpan(object : ClickableSpan() {
                override fun onClick(widget: View) = action()
            }, from, from + piece.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
        }
        return words
    }

    /** A box to type in, in the theme's colours: words, hint, underline, cursor and selection. */
    fun styleInput(box: EditText, theme: Theme) {
        box.setTextColor(theme.text)
        box.setHintTextColor(theme.muted)
        box.backgroundTintList = ColorStateList.valueOf(theme.accent)
        box.highlightColor = Themes.withAlpha(theme.accent, 0.35f)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val density = box.resources.displayMetrics.density
            box.textCursorDrawable = GradientDrawable().apply {
                setColor(theme.accent)
                setSize((2 * density).toInt(), 0)
            }
            fun tinted(handle: Drawable?): Drawable? = handle?.mutate()?.apply { setTint(theme.accent) }
            tinted(box.textSelectHandle)?.let { box.setTextSelectHandle(it) }
            tinted(box.textSelectHandleLeft)?.let { box.setTextSelectHandleLeft(it) }
            tinted(box.textSelectHandleRight)?.let { box.setTextSelectHandleRight(it) }
        }
    }

    /** An on/off switch in the theme's colours. */
    fun styleSwitch(switch: MaterialSwitch, theme: Theme) {
        val checked = intArrayOf(android.R.attr.state_checked)
        val otherwise = intArrayOf()
        switch.setTextColor(theme.text)
        switch.thumbTintList = ColorStateList(arrayOf(checked, otherwise), intArrayOf(theme.onAccent, theme.muted))
        switch.trackTintList = ColorStateList(arrayOf(checked, otherwise), intArrayOf(theme.accent, theme.raised))
        switch.trackDecorationTintList = ColorStateList(arrayOf(checked, otherwise), intArrayOf(theme.accent, theme.muted))
    }

    /** A filled, rounded button background in one colour. */
    fun pill(color: Int, radiusPx: Float): GradientDrawable = GradientDrawable().apply {
        setColor(color)
        cornerRadius = radiusPx
    }

    /**
     * The background of a slide-out panel: the page colour, with a hairline in the
     * divider colour down the edge that faces the page, so the panel has an edge
     * even where panel and page are the same colour.
     *
     * With `ground`, a theme that has a background of its own shows it here too. The left
     * menu does; the subreddit panel, which is mostly words, stays plain.
     */
    fun panelBackground(theme: Theme, hairlineOnRight: Boolean, density: Float, ground: Boolean = false): Drawable {
        val hairline = maxOf(1, density.toInt())
        val page = if (ground && theme.touches?.ground?.isNotEmpty() == true) GroundDrawable(theme, density)
        else GradientDrawable().apply { setColor(theme.bg) }
        val layers = LayerDrawable(arrayOf(GradientDrawable().apply { setColor(theme.line) }, page))
        if (hairlineOnRight) layers.setLayerInset(1, 0, 0, hairline, 0) else layers.setLayerInset(1, hairline, 0, 0, 0)
        return layers
    }

    /**
     * The sign of a favourite (`on`), or of a subreddit that is none: a star, or the theme's own. Still to be
     * tinted. `place` is which of your favourites it is, from 0: in one theme the sign tells.
     */
    fun favourite(context: Context, theme: Theme, on: Boolean, place: Int): Drawable? {
        val touches = theme.touches
        val mark = touches?.favourite
            ?: return context.getDrawable(if (on) R.drawable.ic_star else R.drawable.ic_star_outline)?.mutate()
        return MarkDrawable(if (on) touches.favouriteAt(place) ?: mark.on else mark.off, context.resources.displayMetrics.density)
    }

    /** The small dot for unread messages: the accent, ringed in the page colour. */
    fun dot(theme: Theme, density: Float): Drawable = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(theme.accent)
        setStroke((1.5f * density).toInt().coerceAtLeast(1), theme.bg)
    }
}
