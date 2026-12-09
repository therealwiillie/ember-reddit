package app.ember.reader.hosts

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/**
 * The list of sites whose pictures and videos open in Ember's own viewer.
 *
 * To add a site, write its file beside this one and add it to [all]. To take one
 * out (so its links go to the browser again), remove its line. The plain-file
 * entry stays last: it takes any address that simply ends in ".mp4" or the like,
 * and the named sites should get the first look.
 *
 * YouTube is deliberately not here: its links always go to the YouTube app.
 */
object MediaHosts {

    val all: List<MediaHost> = listOf(
        RedgifsHost,
        ImgurHost,
        StreamableHost,
        GiphyHost,
        TenorHost,
        DirectFileHost
    )

    /** The site that can show this address, or null when it belongs in another app or the browser. */
    fun forAddress(address: String): Pair<MediaHost, HttpUrl>? {
        if (address.length > 2000) return null
        val url = address.toHttpUrlOrNull()?.takeIf { it.isHttps } ?: return null
        val host = all.firstOrNull { runCatching { it.handles(url) }.getOrDefault(false) } ?: return null
        return host to url
    }
}
