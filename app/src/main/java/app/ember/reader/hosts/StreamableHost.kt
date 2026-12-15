package app.ember.reader.hosts

import okhttp3.HttpUrl
import org.json.JSONObject

/**
 * Streamable: streamable.com/abc12 (and /e/abc12, the embedded form).
 *
 * One request to Streamable's public interface, api.streamable.com/videos/<code>,
 * which answers with the address of the video file. The address is signed and
 * runs out after a while, so it is asked for each time a video is opened.
 */
object StreamableHost : MediaHost {
    override val name = "Streamable"

    // The addresses this site hands out stop working after a while: always asked afresh.
    override val keeps = false

    private val CODE = Regex("[a-z0-9]{3,12}")

    private fun codeOf(url: HttpUrl): String? {
        if (!isSite(url.host, "streamable.com") || url.host.startsWith("api.")) return null
        val parts = url.pathSegments.filter { it.isNotEmpty() }
        val code = when {
            parts.size == 1 -> parts[0]
            parts.size == 2 && (parts[0] == "e" || parts[0] == "o" || parts[0] == "s") -> parts[1]
            else -> return null
        }.lowercase()
        return code.takeIf { CODE.matches(it) }
    }

    override fun handles(url: HttpUrl): Boolean = codeOf(url) != null

    override fun find(url: HttpUrl, web: HostWeb): Hosted {
        val code = codeOf(url) ?: throw changed(name, "no video code in the address")
        val answer = web.get(name, "https://api.streamable.com/videos/$code", mapOf("Accept" to "application/json"))
        if (answer.code == 404) throw removed(name, "video", "404 for $code")
        if (answer.code !in 200..299) throw refused(name, answer.code)
        val json = runCatching { JSONObject(answer.text) }.getOrNull() ?: throw changed(name, "not JSON")
        val files = json.optJSONObject("files") ?: throw changed(name, "no files in the answer")
        // The full-size file first, the lighter one as the second try.
        val main = secure(files.optJSONObject("mp4")?.optString("url"))
        val light = secure(files.optJSONObject("mp4-mobile")?.optString("url"))
        val first = main ?: light
        if (first == null) {
            // Status 2 is "ready". Anything else: still being prepared, or taken down.
            val status = json.optInt("status", -1)
            if (status == 0 || status == 1) {
                throw HostProblem("Streamable is still preparing this video. Try again in a minute.", "$name: status $status")
            }
            throw removed(name, "video", "no file address, status $status")
        }
        return Hosted(listOf(HostedClip(first, silent = false, repeats = false, other = light.takeIf { it != first })))
    }
}
