package app.ember.reader.hosts

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException

/*
 * Pictures and videos kept on other sites (Redgifs, Imgur, Streamable, Giphy,
 * Tenor, or a plain video file anywhere), found so that Ember's own viewer can
 * show them.
 *
 * Each site has one small file of its own in this folder. A site is free to change
 * how it hands out its files; when one does, only that site's file needs mending
 * and none of the others is touched. MediaHosts.kt holds the list of them.
 *
 * Nothing here is asked for in advance. A site is asked once, when you open one of
 * its links, and at most once more where that site needs it (a visitor's pass for
 * Redgifs, kept for hours afterwards).
 */

/** One thing a site handed back: a picture, or a video. */
sealed class HostedItem

/**
 * A picture, or a GIF shown as a picture. `src` is shown first; `full` is the
 * original, fetched when you zoom in and when you download.
 */
data class HostedPicture(val src: String, val full: String) : HostedItem()

/**
 * A video file.
 *
 * `silent` says it never has sound (a GIF by another name), so other sound on the
 * phone is left alone and there is no mute button to show. `repeats` says it should
 * start again when it ends. `other` is a second address for the same video, tried
 * if the first will not play. `gif` is the same clip as a GIF, shown as a picture
 * if no video address plays at all.
 */
data class HostedClip(
    val mp4: String,
    val silent: Boolean,
    val repeats: Boolean,
    val other: String? = null,
    val gif: String? = null
) : HostedItem()

/**
 * What a link turned out to hold: one item, or several to swipe through. `notes`
 * are lines for the diagnostics diary: what was asked of the site and what came back.
 * `keep` is false for an answer made without the site's help when that help was
 * wanted (it could not be reached just then), which is not worth remembering.
 */
class Hosted(val items: List<HostedItem>, val notes: List<String> = emptyList(), val keep: Boolean = true)

/**
 * A site could not give the file. `words` is the sentence shown in the viewer,
 * above the "Open in browser" button; `detail` goes in the diagnostics diary.
 */
class HostProblem(val words: String, val detail: String, val lasting: Boolean = true) : Exception(detail)

/** One site whose links the viewer can show. */
interface MediaHost {
    /** The site's name as it is shown in messages: "Redgifs". */
    val name: String

    /** Is this address one of this site's pictures or videos? No request is made to decide. */
    fun handles(url: HttpUrl): Boolean

    /**
     * Finds the files behind an address this site [handles]. May ask the site (it
     * blocks while it does, so it is called away from the main thread). Throws
     * [HostProblem] when the site refuses, has removed the item or answers in a way
     * this code does not understand.
     */
    fun find(url: HttpUrl, web: HostWeb): Hosted

    /**
     * May an answer be remembered for a while (see [HostCache])? Not for a site whose
     * file addresses stop working after a short time.
     */
    val keeps: Boolean get() = true
}

/** The answer to one request: the status code and the text that came with it. */
class HostAnswer(val code: Int, val text: String)

/** A small memory for a site that needs one (the Redgifs visitor's pass). Kept on the phone. */
interface HostMemory {
    fun read(key: String): String?
    fun write(key: String, value: String?)
}

/** Makes the requests for the sites, with the same network client as the rest of the viewer. */
class HostWeb(private val client: OkHttpClient, val memory: HostMemory) {

    /**
     * Fetches an address and returns whatever came back, also when the site said
     * no (the caller reads the code). Throws [HostProblem] only when the site could
     * not be reached at all.
     */
    fun get(site: String, address: String, headers: Map<String, String> = emptyMap()): HostAnswer {
        val url = address.toHttpUrlOrNull()?.takeIf { it.isHttps }
            ?: throw HostProblem("This link cannot be shown here.", "$site: not a secure address")
        val request = Request.Builder().url(url).apply {
            for ((name, value) in headers) header(name, value)
        }.build()
        try {
            client.newCall(request).execute().use { response ->
                // Never more than a few megabytes of text, whatever the site sends.
                val source = response.body?.source()
                val text = if (source == null) "" else {
                    source.request(MAX_BYTES)
                    val size = minOf(source.buffer.size, MAX_BYTES)
                    source.buffer.readString(size, Charsets.UTF_8)
                }
                return HostAnswer(response.code, text)
            }
        } catch (e: IOException) {
            throw HostProblem(
                "$site could not be reached. Check your connection and try again.",
                "$site: ${e.javaClass.simpleName}",
                lasting = false
            )
        }
    }

    private companion object {
        const val MAX_BYTES = 4L * 1024 * 1024
    }
}

// ------------------------------------------------- shared by the site files

/** Is `host` the site `site` itself or one of its subdomains ("i.imgur.com" for "imgur.com")? */
internal fun isSite(host: String, site: String): Boolean = host == site || host.endsWith(".$site")

/** An address as https, whether it came as "https://…", "http://…" or "//…". Null for anything else. */
internal fun secure(address: String?): String? {
    val text = address?.trim().orEmpty()
    val full = when {
        text.startsWith("https://") -> text
        text.startsWith("http://") -> "https://" + text.substring(7)
        text.startsWith("//") -> "https:$text"
        else -> return null
    }
    return full.toHttpUrlOrNull()?.toString()
}

/** The usual sentences, so every site words its troubles the same way. */
internal fun removed(site: String, what: String, detail: String) =
    HostProblem("$site no longer has this $what. It may have been removed.", "$site: $detail")

internal fun refused(site: String, code: Int) = HostProblem(
    if (code == 429) "$site asked Ember to slow down. Try again in a little while."
    else "$site would not hand this over to Ember (code $code).",
    "$site: http $code",
    // "Slow down" and a site's own breakdowns pass; they are not remembered as the answer.
    lasting = code != 429 && code !in 500..599
)

internal fun changed(site: String, detail: String) = HostProblem(
    "$site answered in a way Ember did not understand. The site may have changed.",
    "$site: $detail"
)
