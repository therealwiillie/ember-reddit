package app.ember.reader

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.DialogInterface
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.InputFilter
import android.text.InputType
import android.text.TextWatcher
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.core.view.isVisible
import okhttp3.CookieJar
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.TimeUnit

/**
 * The box behind "Send feedback" in Settings. You write, you see everything that will
 * be sent (your words and one line about the app, which you may empty), and you press
 * Send. While it is being sent the box stays; only when Google has said that it took it
 * does the box go. If it did not work the reason is shown, what you wrote stays where
 * it is, and the form's own page can be opened in the browser instead. What you wrote
 * is also still there when you close the box without sending and open it again.
 *
 * See [Feedback] for what is sent and where to.
 */
class FeedbackDialog(
    private val activity: Activity,
    private val theme: Theme,
    /** The line about the app as it is suggested. */
    private val about: String,
    private val listener: Listener
) {

    interface Listener {
        /** What was written the last time and not sent. */
        fun feedbackDraft(): String

        fun keepFeedbackDraft(text: String)

        /** Opens the form's own page in the browser. */
        fun openFeedbackPage(address: String)

        fun onFeedbackNote(text: String)
    }

    private val main = Handler(Looper.getMainLooper())

    /** For the short message when the box itself is gone by then. */
    private val app = activity.applicationContext
    private val density = activity.resources.displayMetrics.density
    private val words = EditText(activity)
    private val line = EditText(activity)
    private val problem = TextView(activity)
    private var dialog: AlertDialog? = null

    private var sending = false
    private var gone = false

    private fun dp(value: Int) = (value * density).toInt()

    fun show() {
        val built = build()
        built.show()
        words.requestFocus()
    }

    fun build(): AlertDialog {
        val content = LinearLayout(activity)
        content.orientation = LinearLayout.VERTICAL
        content.setPadding(dp(24), dp(8), dp(24), dp(4))
        content.addView(small("Write what you like, what is wrong or what you miss. It is sent without your name, so you will not get an answer."))

        words.hint = "Your feedback"
        words.setText(listener.feedbackDraft())
        words.setSelection(words.text.length)
        words.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
        words.gravity = Gravity.TOP or Gravity.START
        words.minLines = 4
        words.maxLines = 10
        words.filters = arrayOf(InputFilter.LengthFilter(Feedback.LONGEST))
        words.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        words.contentDescription = "Your feedback"
        Dialogs.styleInput(words, theme)
        content.addView(words, full(dp(10)))

        content.addView(small("Sent with it. Change or clear it if you like."), full(dp(14)))
        line.setText(about)
        line.inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        // (All of it is to be seen: with large letters it goes on on a second line.)
        line.setHorizontallyScrolling(false)
        line.maxLines = 4
        line.filters = arrayOf(InputFilter.LengthFilter(Feedback.LONGEST_ABOUT))
        line.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        line.contentDescription = "About the app. Sent with your feedback."
        Dialogs.styleInput(line, theme)
        content.addView(line, full(0))

        problem.setTextColor(theme.text)
        problem.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
        problem.setLinkTextColor(theme.link)
        problem.movementMethod = android.text.method.LinkMovementMethod.getInstance()
        problem.accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
        problem.visibility = View.GONE
        content.addView(problem, full(dp(10)))

        val built = Dialogs.build(
            activity, theme,
            title = "Send feedback",
            content = ScrollView(activity).apply { addView(content) },
            positive = "Send",
            negative = "Cancel",
            onShown = { shown ->
                // (Send must not close the box: that happens once it has arrived.)
                shown.getButton(DialogInterface.BUTTON_POSITIVE).setOnClickListener { send() }
                match()
            }
        )
        words.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) = Unit
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) = Unit
            override fun afterTextChanged(s: Editable?) {
                // (Kept as it is written: the phone may put Ember away at any moment.)
                listener.keepFeedbackDraft(words.text.toString())
                match()
            }
        })
        built.setOnDismissListener { gone = true }
        built.window?.setSoftInputMode(
            WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE or WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
        )
        dialog = built
        return built
    }

    private fun small(text: String) = TextView(activity).apply {
        this.text = text
        setTextColor(theme.muted)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
        setLineSpacing(0f, 1.15f)
    }

    private fun full(top: Int) =
        LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = top }

    /** The Send button: only with something to send, and saying so while it is on its way. */
    private fun match() {
        val button = dialog?.getButton(DialogInterface.BUTTON_POSITIVE) ?: return
        button.text = if (sending) "Sending…" else "Send"
        val can = !sending && words.text.isNotBlank()
        button.isEnabled = can
        button.alpha = if (can) 1f else 0.45f
        words.isEnabled = !sending
        line.isEnabled = !sending
    }

    private fun send() {
        if (sending || gone) return
        val said = words.text.toString()
        val about = line.text.toString()
        if (said.isBlank()) return
        // (Closed while an earlier one was still going, opened again and sent at once.)
        if (onItsWay) {
            tellProblem("The one before is still on its way.")
            return
        }
        sending = true
        problem.isVisible = false
        match()
        onItsWay = true
        Thread {
            val outcome = post(Feedback.body(said, about))
            main.post {
                onItsWay = false
                listener.onFeedbackNote("feedback: ${outcome.detail}")
                sending = false
                if (outcome.sent) {
                    // It arrived: it is not to be sent twice, also if the box was closed
                    // meanwhile. (Something else written since then is not touched.)
                    if (listener.feedbackDraft() == said) listener.keepFeedbackDraft("")
                    close()
                    Toast.makeText(app, outcome.words, Toast.LENGTH_LONG).show()
                } else if (gone) {
                    Toast.makeText(app, "Your feedback was not sent. ${outcome.words} It is still there under Send feedback.", Toast.LENGTH_LONG).show()
                } else {
                    match()
                    tellProblem(outcome.words)
                }
            }
        }.start()
    }

    /** Takes the box away. Also for when the app's screen goes: a box may not outlive it. */
    fun close() {
        if (gone) return
        gone = true
        runCatching { dialog?.dismiss() }
    }

    /** One try. Blocks. */
    private fun post(body: String): Feedback.Outcome = try {
        val request = Request.Builder()
            .url(Feedback.ADDRESS)
            // (The usual words here would name the make of this phone.)
            .header("User-Agent", "Ember")
            .header("Accept-Language", "en")
            .post(body.toRequestBody("application/x-www-form-urlencoded".toMediaType()))
            .build()
        CLIENT.newCall(request).execute().use { answer ->
            Feedback.outcome(answer.code, answer.request.url.toString(), answer.body?.string().orEmpty())
        }
    } catch (e: InterruptedIOException) {
        // (It may have arrived all the same: only the answer did not come.)
        Feedback.Outcome(false, "Google took too long to answer, so it may or may not have arrived.", "no answer in time")
    } catch (e: IOException) {
        Feedback.Outcome(false, "There is no connection right now.", "no connection (${e.javaClass.simpleName})")
    }

    private fun tellProblem(why: String) {
        problem.text = Dialogs.withLinks(
            "Not sent. $why What you wrote is still here. Press Send to try again, or open the form in your browser.",
            "open the form in your browser" to {
                val said = words.text.toString()
                // (Also copied, should the browser not fill it in.)
                activity.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("Feedback", said))
                listener.openFeedbackPage(Feedback.page(said, line.text.toString()))
            }
        )
        problem.isVisible = true
        problem.post { problem.requestRectangleOnScreen(android.graphics.Rect(0, 0, problem.width, problem.height)) }
    }

    private companion object {
        /** Something is being sent at this moment, by this box or by one that was closed since. */
        private var onItsWay = false

        /** Keeps no cookies and remembers nothing from one time to the next. */
        private val CLIENT: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .cookieJar(CookieJar.NO_COOKIES)
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(20, TimeUnit.SECONDS)
                .callTimeout(40, TimeUnit.SECONDS)
                .build()
        }
    }
}
