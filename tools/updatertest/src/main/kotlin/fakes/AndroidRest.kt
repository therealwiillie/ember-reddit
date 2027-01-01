package android.widget

import android.content.Context
import fakes.Screen

class Toast(private val text: String) {
    fun show() { Screen.toasts += text }
    companion object {
        const val LENGTH_SHORT = 0
        const val LENGTH_LONG = 1
        fun makeText(context: Context, text: String, length: Int) = Toast(text)
    }
}
