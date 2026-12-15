package app.ember.reader.hosts

import okhttp3.HttpUrl
import org.json.JSONObject

/**
 * Redgifs: redgifs.com/watch/<name>, /ifr/<name> (the embedded form) and the
 * addresses of its files (i.redgifs.com/i/<name>.jpg, media.redgifs.com/<Name>.mp4).
 *
 * Redgifs hands out file addresses only through its interface, and only to a
 * caller holding a visitor's pass:
 *
 *   1. api.redgifs.com/v2/auth/temporary gives the pass. It is the same one the
 *      Redgifs website gives every visitor. Redgifs asks that it be kept and used
 *      again, not fetched for every video, so it is kept on the phone and only
 *      asked for again when it is half a day old or Redgifs stops accepting it.
 *   2. api.redgifs.com/v2/gifs/<name>, with the pass, gives the file's addresses.
 *
 * So opening a video costs one request, plus one more now and then for a new pass.
 *
 * The file addresses only work for the phone that asked, for under an hour, and
 * only for a program that calls itself by the same name (User-Agent) as the one
 * that asked. The viewer's player and its downloader both use the same name as
 * these requests, which is what makes that work. They are never kept.
 */
object RedgifsHost : MediaHost {
    override val name = "Redgifs"

    // The addresses this site hands out stop working after a while: always asked afresh.
    override val keeps = false

    private const val API = "https://api.redgifs.com/v2"
    private const val PASS_KEY = "redgifs.pass"
    private const val PASS_TIME_KEY = "redgifs.passAt"
    private const val PASS_MAX_AGE_MS = 12L * 60 * 60 * 1000

    private val NAME = Regex("[A-Za-z]{6,80}")
    private val PAGE_KINDS = setOf("watch", "ifr")

    /** The clip's name, in small letters as the interface wants it. */
    private fun nameOf(url: HttpUrl): String? {
        if (!isSite(url.host, "redgifs.com") || url.host.startsWith("api.")) return null
        val parts = url.pathSegments.filter { it.isNotEmpty() }
        val raw = when {
            // redgifs.com/watch/<name>, redgifs.com/ifr/<name>
            parts.size == 2 && parts[0] in PAGE_KINDS -> parts[1]
            // i.redgifs.com/i/<name>.jpg
            parts.size == 2 && parts[0] == "i" -> parts[1].substringBefore('.')
            // media.redgifs.com/<Name>-mobile.mp4 and the like
            parts.size == 1 && url.host != "redgifs.com" && url.host != "www.redgifs.com" ->
                parts[0].substringBefore('.').substringBefore('-')
            else -> return null
        }
        return raw.takeIf { NAME.matches(it) }?.lowercase()
    }

    override fun handles(url: HttpUrl): Boolean = nameOf(url) != null

    override fun find(url: HttpUrl, web: HostWeb): Hosted {
        val clip = nameOf(url) ?: throw changed(name, "no clip name in the address")
        val json = ask(web, "$API/gifs/$clip", "https://www.redgifs.com/watch/$clip", "video")
        val gif = json.optJSONObject("gif") ?: throw changed(name, "no clip in the answer")

        // A "gallery" is several pictures or clips posted together. They are fetched
        // with one more request; if that fails, the one item asked for is shown.
        val gallery = gif.optString("gallery").takeIf { it.isNotEmpty() && it != "null" && NAME_OR_ID.matches(it) }
        if (gallery != null) {
            val items = runCatching {
                val all = ask(web, "$API/gallery/$gallery", "https://www.redgifs.com/watch/$clip", "gallery")
                val list = all.optJSONArray("gifs")
                val found = ArrayList<HostedItem>()
                if (list != null) {
                    for (i in 0 until minOf(list.length(), 60)) {
                        list.optJSONObject(i)?.let { itemFrom(it) }?.let { found += it }
                    }
                }
                found
            }.getOrDefault(ArrayList())
            if (items.isNotEmpty()) return Hosted(items)
        }

        val item = itemFrom(gif) ?: throw changed(name, "no file address in the answer")
        return Hosted(listOf(item))
    }

    private val NAME_OR_ID = Regex("[A-Za-z0-9_-]{4,80}")
    private val PICTURE_FILE = Regex("\\.(jpe?g|png|webp)(\\?|$)", RegexOption.IGNORE_CASE)

    /** One clip or picture from Redgifs' description of it. */
    private fun itemFrom(gif: JSONObject): HostedItem? {
        val urls = gif.optJSONObject("urls") ?: return null
        val hd = secure(urls.optString("hd"))
        val sd = secure(urls.optString("sd"))
        val best = hd ?: sd ?: return null
        // Type 2 is a still picture; its "hd" address is the picture itself.
        if (gif.optInt("type", 1) == 2 || PICTURE_FILE.containsMatchIn(best)) {
            return HostedPicture(sd?.takeIf { PICTURE_FILE.containsMatchIn(it) } ?: best, best)
        }
        // Redgifs says whether a clip has sound. Where it does not say, assume it may.
        val silent = gif.has("hasAudio") && !gif.optBoolean("hasAudio", true)
        return HostedClip(best, silent = silent, repeats = true, other = sd.takeIf { it != best })
    }

    /** One question to the interface, with the visitor's pass; a refused pass is replaced once. */
    private fun ask(web: HostWeb, address: String, page: String, what: String): JSONObject {
        var pass = pass(web, fresh = false)
        var answer = web.get(name, address, headers(pass, page))
        if (answer.code == 401 || answer.code == 403) {
            // The pass is tied to the network the phone was on when it was issued.
            pass = pass(web, fresh = true)
            answer = web.get(name, address, headers(pass, page))
        }
        if (answer.code == 404 || answer.code == 410) throw removed(name, what, "${answer.code} for $address")
        if (answer.code !in 200..299) throw refused(name, answer.code)
        return runCatching { JSONObject(answer.text) }.getOrNull() ?: throw changed(name, "not JSON")
    }

    private fun headers(pass: String, page: String) = mapOf(
        "Authorization" to "Bearer $pass",
        "Accept" to "application/json",
        "Origin" to "https://www.redgifs.com",
        "Referer" to "https://www.redgifs.com/",
        "X-CustomHeader" to page
    )

    /** The visitor's pass: the one kept on the phone, or a new one. */
    @Synchronized
    private fun pass(web: HostWeb, fresh: Boolean): String {
        if (!fresh) {
            val kept = web.memory.read(PASS_KEY)
            val at = web.memory.read(PASS_TIME_KEY)?.toLongOrNull() ?: 0L
            val age = System.currentTimeMillis() - at
            if (!kept.isNullOrEmpty() && age in 0..PASS_MAX_AGE_MS) return kept
        }
        val answer = web.get(
            name, "$API/auth/temporary",
            mapOf("Accept" to "application/json", "Origin" to "https://www.redgifs.com", "Referer" to "https://www.redgifs.com/")
        )
        if (answer.code !in 200..299) throw refused(name, answer.code)
        val token = runCatching { JSONObject(answer.text).optString("token") }.getOrNull()
        if (token.isNullOrEmpty() || token.length > 4000) throw changed(name, "no pass in the answer")
        web.memory.write(PASS_KEY, token)
        web.memory.write(PASS_TIME_KEY, System.currentTimeMillis().toString())
        return token
    }
}
