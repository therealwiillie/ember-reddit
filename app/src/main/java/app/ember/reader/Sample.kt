package app.ember.reader

import android.net.Uri
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Settings > Diagnostics > "Save a sample of this page": the parts that need no
 * screen. MainActivity asks the page for the sample, then saves what this makes of
 * it in a file you choose, which you may share yourself. Nothing is ever uploaded.
 *
 * ember.js has already taken out everything that could identify you or log in as
 * you (see "a sample of this page" there). Your user name is taken out here once
 * more, as a second safety net, and so is anything in the page's address.
 */
object Sample {
    const val MIME = "text/plain"

    /** What your user name is replaced with. */
    const val PLACEHOLDER = "SAMPLE_USER"

    /**
     * Addresses that are never sampled: the inbox and messages (and writing one),
     * Reddit's preferences, the login pages. ember.js refuses them as well.
     */
    private val REFUSED = Regex(
        "^/(?:message|prefs|settings|account[\\w-]*|login|register|password|logout|api/(?:v1/)?me|ember-worker)(?:[/.?]|$)",
        RegexOption.IGNORE_CASE
    )
    private val KIND = Regex("[a-z][a-z-]{0,30}")
    private val NAME = Regex("[A-Za-z0-9_-]{3,24}")

    /** Can a sample be taken of the page at this address? */
    fun allowed(url: String?): Boolean {
        val uri = runCatching { Uri.parse(url ?: "") }.getOrNull() ?: return false
        if (uri.scheme != "https" || uri.host?.lowercase(Locale.ROOT) != "old.reddit.com") return false
        return !REFUSED.containsMatchIn(uri.path ?: "/")
    }

    /** One of the things in a sample: Reddit's answer to one request, or the page itself. */
    class Part(val what: String, val address: String, val status: Int, val type: String, val cut: Boolean, val text: String)

    /** A sample as the page gave it. */
    class Answer(val kind: String, val address: String, val parts: List<Part>, val removed: Map<String, Int>)

    /** What the page said: a sample, or why there is none ("refused", "empty", "not ready", "error"). */
    class Reply(val answer: Answer?, val why: String)

    /** Reads the page's answer (the JSON that evaluateJavascript gives back). Not on the main thread: it can be large. */
    fun read(raw: String?): Reply {
        if (raw == null || raw == "null" || raw.isBlank()) return Reply(null, "not ready")
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return Reply(null, "error")
        if (!json.optBoolean("ok")) {
            val why = json.optString("why")
            return Reply(null, if (why == "refused" || why == "empty") why else "error")
        }
        val list = json.optJSONArray("parts") ?: return Reply(null, "error")
        val parts = ArrayList<Part>()
        for (i in 0 until list.length()) {
            val part = list.optJSONObject(i) ?: continue
            parts += Part(
                what = part.optString("what").take(20),
                address = part.optString("address").take(2000),
                status = part.optInt("status"),
                type = part.optString("type").take(80),
                cut = part.optBoolean("cut"),
                text = part.optString("text")
            )
        }
        if (parts.isEmpty()) return Reply(null, "empty")
        val removed = LinkedHashMap<String, Int>()
        json.optJSONObject("removed")?.let { counts ->
            for (key in counts.keys()) {
                val n = counts.optInt(key)
                if (n > 0 && key.length <= 20) removed[key] = n
            }
        }
        val kind = json.optString("kind").takeIf { KIND.matches(it) } ?: "page"
        return Reply(Answer(kind, json.optString("address").take(2000), parts, removed), "")
    }

    /**
     * Replaces your user name with SAMPLE_USER wherever it stands as a whole name, in
     * any mix of capitals (also after "%2F", a "/" in an address, and after the marks
     * data is written with, such as "\n" and a "u003E" with its backslash). Gives the
     * new text and how many were replaced.
     */
    fun scrubName(text: String, name: String?): Pair<String, Int> {
        if (name == null || !NAME.matches(name) || name.equals(PLACEHOLDER, ignoreCase = true)) return text to 0
        val whole = Regex(
            "(?:(?<=%[0-9A-Fa-f]{2}|\\\\[nrtbf]|\\\\u[0-9A-Fa-f]{4})|(?<![A-Za-z0-9_-]))" + Regex.escape(name) + "(?![A-Za-z0-9_-])",
            RegexOption.IGNORE_CASE
        )
        var count = 0
        val out = whole.replace(text) {
            count++
            PLACEHOLDER
        }
        return out to count
    }

    /** The suggested name of the file: ember-sample-feed-20261215-1031.txt */
    fun fileName(kind: String, at: Date): String {
        val stamp = SimpleDateFormat("yyyyMMdd-HHmm", Locale.ROOT).format(at)
        return "ember-sample-" + (kind.takeIf { KIND.matches(it) } ?: "page") + "-" + stamp + ".txt"
    }

    /** What ember.js's counts are called in the file. */
    private val REMOVED_WORDS = linkedMapOf(
        "modhash" to "Reddit's key for your requests (modhash, uh)",
        "token" to "other keys, tokens or session values",
        "jwt" to "bearer or JWT tokens",
        "email" to "email addresses",
        "userid" to "your account's number",
        "username" to "your user name (now $PLACEHOLDER)"
    )

    /**
     * The file: a short header (the address with your name taken out, what kind of
     * page, when, which Ember, and what was taken out), then each part. Your name is
     * taken out of everything once more on the way.
     */
    fun write(answer: Answer, name: String?, version: String, at: Date): String {
        var extra = 0
        fun clean(text: String): String {
            val (out, n) = scrubName(text, name)
            extra += n
            return out
        }
        val address = clean(answer.address)
        val parts = answer.parts.map {
            Part(it.what, clean(it.address), it.status, it.type, it.cut, clean(it.text))
        }
        val removed = LinkedHashMap(answer.removed)
        if (extra > 0) removed["username"] = (removed["username"] ?: 0) + extra
        val removedWords = removed.entries
            .sortedBy { entry -> REMOVED_WORDS.keys.indexOf(entry.key).let { if (it < 0) 99 else it } }
            .joinToString(", ") { "${it.value} × ${REMOVED_WORDS[it.key] ?: it.key}" }
            .ifEmpty { "nothing was found to take out" }
        val total = parts.sumOf { it.text.length }

        val out = StringBuilder(total + 4096)
        out.append("Ember page sample\n")
        out.append("=================\n")
        out.append("Address:  ").append(address).append('\n')
        out.append("Kind:     ").append(answer.kind).append('\n')
        out.append("Saved:    ").append(SimpleDateFormat("yyyy-MM-dd HH:mm Z", Locale.ROOT).format(at)).append('\n')
        out.append("Ember:    ").append(version).append('\n')
        out.append("Taken out before saving: ").append(removedWords).append('\n')
        out.append("Contents: ").append(parts.size).append(if (parts.size == 1) " part, " else " parts, ")
            .append(String.format(Locale.ROOT, "%,d", total)).append(" characters\n")
        out.append('\n')
        out.append("Made on the phone by Settings > Diagnostics > \"Save a sample of this page\", for testing\n")
        out.append("Ember against pages like this one. Ember did not send it anywhere. Cookies were never read;\n")
        out.append("keys, tokens, email addresses and the user's name were replaced as listed above.\n")
        for ((index, part) in parts.withIndex()) {
            out.append("\n\n===== part ").append(index + 1).append(" of ").append(parts.size).append(" =====\n")
            out.append("What:     ").append(
                if (part.what == "page") "the page as it stood on the phone (Reddit's own page, after Ember restyled it)"
                else "Reddit's answer to a request Ember made for this page"
            ).append('\n')
            out.append("Address:  ").append(part.address).append('\n')
            if (part.status > 0) out.append("Status:   ").append(part.status).append('\n')
            if (part.type.isNotBlank()) out.append("Type:     ").append(part.type).append('\n')
            if (part.cut) out.append("(Cut short at 2 MB.)\n")
            out.append("=====\n")
            out.append(part.text)
            if (!part.text.endsWith("\n")) out.append('\n')
        }
        return out.toString()
    }
}
