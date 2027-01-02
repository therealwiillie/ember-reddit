package com.google.android.material.dialog

import androidx.appcompat.app.AppCompatActivity
import fakes.Question

/** The box of the versions from before Ember had its own (1.6 to 1.12). */
class MaterialAlertDialogBuilder(activity: AppCompatActivity) {
    private var title = ""
    private var message = ""
    private var positive: String? = null
    private var yes: () -> Unit = {}
    fun setTitle(text: String) = apply { title = text }
    fun setMessage(text: String) = apply { message = text }
    fun setPositiveButton(text: String, press: (Any?, Int) -> Unit) = apply { positive = text; yes = { press(null, 0) } }
    fun setNegativeButton(text: String, press: ((Any?, Int) -> Unit)?) = this
    fun show() = Question(title, message, positive, yes).show()
}
