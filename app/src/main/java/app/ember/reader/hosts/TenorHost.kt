package app.ember.reader.hosts

import okhttp3.HttpUrl

/**
 * Tenor: tenor.com/view/some-words-gif-<number>.
 *
 * The number in the link is not the name of the file, and Tenor's interface for
 * other programs is being closed down, so the GIF's own page is read instead (one
 * request) and the address of its video file is picked out of it. Tenor names
 * every size of a GIF with a code whose last two letters say what it is; "Po" is
 * the full video and "AC" the full GIF, which is what is looked for here.
 */
object TenorHost : MediaHost {
    override val name = "Tenor"

    private val VIEW_PATH = Regex("^/(?:[a-z]{2}(?:-[A-Za-z]{2})?/)?view/[^/]{3,300}$")

    /** An address of one of Tenor's files inside the page: the code, then the file's name. */
    private val FILE = Regex(
        "https://(?:media\\d*|c)\\.tenor\\.com/(?:m/)?([A-Za-z0-9_-]{10,24})/[A-Za-z0-9._%-]{1,200}\\.(mp4|gif)"
    )

    override fun handles(url: HttpUrl): Boolean =
        (url.host == "tenor.com" || url.host == "www.tenor.com") && VIEW_PATH.matches(url.encodedPath)

    override fun find(url: HttpUrl, web: HostWeb): Hosted {
        val answer = web.get(name, url.toString(), mapOf("Accept" to "text/html,*/*;q=0.8"))
        if (answer.code == 404 || answer.code == 410) throw removed(name, "GIF", "${answer.code} for the page")
        if (answer.code !in 200..299) throw refused(name, answer.code)
        return fromPage(answer.text)
    }

    /** Picks the files out of the text of a GIF's page. Separate so it can be tried on a saved page. */
    internal fun fromPage(page: String): Hosted {
        // Inside the page's data the slashes are written "\/" or "/".
        val text = page.replace("\\u002F", "/").replace("\\u002f", "/").replace("\\/", "/")
        var video: String? = null
        var anyVideo: String? = null
        var gif: String? = null
        var anyGif: String? = null
        // The first file on the page belongs to the GIF the page is about; the ones
        // further down are other GIFs it suggests. So the first of each kind wins.
        for (match in FILE.findAll(text)) {
            val code = match.groupValues[1]
            val address = match.value
            if (match.groupValues[2] == "mp4") {
                if (anyVideo == null) anyVideo = address
                if (video == null && code.endsWith("Po")) video = address
            } else {
                if (anyGif == null) anyGif = address
                if (gif == null && code.endsWith("AC")) gif = address
            }
            if (video != null && gif != null) break
        }
        val clip = video ?: anyVideo
        val still = gif ?: anyGif
        return when {
            clip != null -> Hosted(listOf(HostedClip(clip, silent = true, repeats = true, gif = still)))
            still != null -> Hosted(listOf(HostedPicture(still, still)))
            else -> throw changed(name, "no file address in the page (${page.length} characters)")
        }
    }
}
