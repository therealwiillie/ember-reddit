package app.ember.reader

import java.net.URLEncoder

/**
 * "Send feedback" in Settings: what is sent, and where to. Pure, so that it can be
 * checked that nothing else ever goes along.
 *
 * The comment goes to a form on Google Forms that belongs to Ember's maker, who reads
 * it there. Two things are sent, both of which you see and can change before you press
 * Send: what you wrote, and one line about the app ("Ember 1.30, Android 15, theme
 * Utopia"; from the test app "Ember Beta 1.33 beta 2, ..."), which may be emptied. No name,
 * no address, no subreddit, nothing about what you read, and no cookie, so that Google is
 * not told who you are by anything Ember keeps either. Nothing is ever sent by itself.
 */
object Feedback {

    private const val FORM = "https://docs.google.com/forms/d/e/1FAIpQLSdaq1Qovo-zIObzSKV7NWeojV0FkfNKwU4YiE_dKkAEL2IJUA"

    /** The form's own names for its two questions. */
    private const val WORDS = "entry.1790394968"
    private const val ABOUT = "entry.761449653"

    /** Where a filled-in form goes. */
    const val ADDRESS = "$FORM/formResponse"

    /** Longer than this is not a comment any more. */
    const val LONGEST = 4000
    const val LONGEST_ABOUT = 120

    /** An address longer than this is refused by some browsers and sites. */
    private const val LONGEST_ADDRESS = 6000

    /** The line about the app as it is first suggested. `app` is its name: "Ember" or "Ember Beta". */
    fun about(app: String, version: String, android: String, theme: String): String =
        "$app $version, Android $android, theme $theme"

    /** What is sent: the two answers and nothing else. */
    fun body(words: String, about: String): String = answers(words, about)

    /**
     * The form's own page with both answers filled in, to open in the browser when
     * sending from the app does not work. Very long words are cut there to what an
     * address can hold (they are copied for pasting as well).
     */
    fun page(words: String, about: String): String {
        var said = words
        while (true) {
            val address = "$FORM/viewform?usp=pp_url&" + answers(said, about)
            if (address.length <= LONGEST_ADDRESS || said.isEmpty()) return address
            said = said.dropLast(maxOf(1, said.length / 10)).trimEnd('\uD800'..'\uDBFF')
        }
    }

    private fun answers(words: String, about: String): String {
        val line = about.trim().take(LONGEST_ABOUT)
        return "$WORDS=${plain(words.trim().take(LONGEST))}" + if (line.isEmpty()) "" else "&$ABOUT=${plain(line)}"
    }

    private fun plain(text: String): String = URLEncoder.encode(text, "UTF-8")

    private fun String.trimEnd(signs: CharRange): String = this.trimEnd { it in signs }

    /** How sending went. `words` is for the person, `detail` for the diary. */
    class Outcome(val sent: Boolean, val words: String, val detail: String)

    /**
     * What the page that thanks you has, and no other: its words (which the form's owner
     * can change) and its link to send another (which the owner can switch off). Either
     * will do. Seen on the real form on 1 January 2027.
     */
    private val THANKS = listOf("Your response has been recorded", "usp=form_confirm")

    /**
     * Did it arrive? It is only called sent when Google says so, with its page that thanks
     * you. A form that was not taken comes back with the code 400, a closed one or one that
     * asks for a login sends you to another page. `ended` is the address the answer came
     * from in the end.
     */
    fun outcome(code: Int, ended: String, page: String): Outcome {
        val place = ended.substringBefore('?')
        val thanked = place.endsWith("/formResponse") && THANKS.any { page.contains(it) }
        return when {
            code == 429 -> Outcome(false, "Google says: too many at once. Try again in a few minutes.", "google answered 429")
            place.endsWith("/closedform") -> Outcome(false, "Feedback is closed at the moment.", "the form is closed")
            code in 200..299 && thanked -> Outcome(true, "Thank you. It has been sent.", "taken")
            code in 200..299 -> Outcome(false, "The form did not say that it took it.", "google answered with another page (${page.length} letters)")
            else -> Outcome(false, "The form did not take it.", "google answered $code")
        }
    }
}
