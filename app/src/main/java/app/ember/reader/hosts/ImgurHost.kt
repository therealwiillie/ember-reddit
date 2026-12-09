package app.ember.reader.hosts

import okhttp3.HttpUrl
import org.json.JSONObject

/**
 * Imgur: single pictures and clips (imgur.com/abc1234), albums (imgur.com/a/…)
 * and gallery posts (imgur.com/gallery/…), which open as a gallery to swipe
 * through, and links straight to a clip's file (i.imgur.com/abc1234.gifv or .mp4).
 *
 * A link straight to a clip's file needs no request at all. Everything else takes
 * one request to the interface Imgur's own website uses, which lists what the
 * link holds:
 *
 *   api.imgur.com/post/v1/albums/<id>?include=media   an album or gallery post
 *   api.imgur.com/post/v1/media/<id>?include=media    a single picture or clip
 *
 * A "gallery" link can be either, so if the first answer is "no such album" the
 * other is asked. Both need the public key Imgur's website sends with every such
 * request (CLIENT below). If Imgur ever retires that key, this file is the one to
 * change.
 *
 * (Links straight to a picture, i.imgur.com/abc1234.jpg, never come here: the
 * viewer has always shown those as they are.)
 *
 * Imgur has not been reachable from the United Kingdom since late 2025. From there
 * every request here is refused, and the viewer says so.
 */
object ImgurHost : MediaHost {
    override val name = "Imgur"

    private const val API = "https://api.imgur.com/post/v1"
    private const val CLIENT = "546c25a59c58ad7"

    private val ID = Regex("[A-Za-z0-9]{5,10}")
    private val CLIP_FILE = Regex("^([A-Za-z0-9]{5,10})\\.(gifv|mp4|webm)$", RegexOption.IGNORE_CASE)
    private val PICTURE_FILE = Regex("\\.(jpe?g|png|webp|gif)$", RegexOption.IGNORE_CASE)

    /** Pages on imgur.com that are not a picture, whatever their name looks like. */
    private val NOT_MEDIA = setOf(
        "user", "upload", "search", "signin", "register", "account", "about", "rules", "privacy", "tos",
        "apps", "emerald", "memegen", "vidgif", "random", "hot", "new", "top", "best", "tag", "tags",
        "gallery", "search", "topics", "signout", "download", "removalrequest", "upgrade", "arcade"
    )

    private sealed class Link {
        /** The file itself: nothing to ask. */
        class File(val id: String, val ending: String) : Link()
        class Single(val id: String) : Link()
        class Album(val id: String) : Link()
    }

    private fun read(url: HttpUrl): Link? {
        val host = url.host
        if (!isSite(host, "imgur.com") || host.startsWith("api.")) return null
        val parts = url.pathSegments.filter { it.isNotEmpty() }
        if (parts.isEmpty()) return null
        val last = parts.last()
        // "Some-title-words-abc1234": the id is what follows the last dash.
        fun idOf(text: String) = text.substringAfterLast('-').takeIf { ID.matches(it) }

        CLIP_FILE.matchEntire(last)?.let { return Link.File(it.groupValues[1], it.groupValues[2].lowercase()) }
        if (PICTURE_FILE.containsMatchIn(last)) return null            // a picture's own address
        return when {
            parts.size == 2 && (parts[0] == "a" || parts[0] == "gallery") -> idOf(last)?.let { Link.Album(it) }
            parts.size == 3 && parts[0] == "t" -> idOf(last)?.let { Link.Album(it) }
            parts.size == 3 && parts[0] == "r" -> last.takeIf { ID.matches(it) }?.let { Link.Single(it) }
            parts.size == 1 && last.lowercase() !in NOT_MEDIA -> last.takeIf { ID.matches(it) }?.let { Link.Single(it) }
            else -> null
        }
    }

    override fun handles(url: HttpUrl): Boolean = read(url) != null

    override fun find(url: HttpUrl, web: HostWeb): Hosted {
        return when (val link = read(url) ?: throw changed(name, "not a picture, clip or album address")) {
            is Link.File -> {
                val file = "https://i.imgur.com/${link.id}.mp4"
                // ".gifv" is Imgur's name for a GIF kept as a silent video. An ".mp4"
                // may be a real video with sound.
                val gifLike = link.ending == "gifv"
                Hosted(listOf(HostedClip(file, silent = gifLike, repeats = true)))
            }
            is Link.Single -> fromAnswer(ask(web, "media", link.id) ?: throw removed(name, "picture", "no media ${link.id}"))
            is Link.Album -> {
                val answer = ask(web, "albums", link.id)
                    ?: ask(web, "media", link.id)
                    ?: throw removed(name, "album", "no album or media ${link.id}")
                fromAnswer(answer)
            }
        }
    }

    /** One question to Imgur. Null when Imgur says there is no such thing. */
    private fun ask(web: HostWeb, kind: String, id: String): JSONObject? {
        val answer = web.get(
            name, "$API/$kind/$id?client_id=$CLIENT&include=media",
            mapOf("Accept" to "application/json", "Origin" to "https://imgur.com", "Referer" to "https://imgur.com/")
        )
        if (answer.code == 404) return null
        if (answer.code == 451) {
            throw HostProblem("Imgur is not available in your country, so this cannot be shown.", "$name: http 451")
        }
        if (answer.code !in 200..299) throw refused(name, answer.code)
        return runCatching { JSONObject(answer.text) }.getOrNull() ?: throw changed(name, "not JSON")
    }

    /** Reads Imgur's list of what an album, gallery post or single item holds. Separate so it can be tried on a saved answer. */
    internal fun fromAnswer(json: JSONObject): Hosted {
        val media = json.optJSONArray("media") ?: throw changed(name, "no media list in the answer")
        val items = ArrayList<HostedItem>()
        for (i in 0 until minOf(media.length(), 60)) {
            val one = media.optJSONObject(i) ?: continue
            val address = secure(one.optString("url")) ?: continue
            val id = one.optString("id").takeIf { ID.matches(it) }
            val type = one.optString("type")
            val mime = one.optString("mime_type")
            val meta = one.optJSONObject("metadata")
            val isVideo = type == "video" || mime.startsWith("video/") || address.endsWith(".mp4", true)
            val isGif = mime == "image/gif" || address.endsWith(".gif", true)
            items += when {
                isVideo -> HostedClip(
                    address,
                    // Imgur says whether a video has sound. Where it does not say, assume it may.
                    silent = meta != null && meta.has("has_sound") && !meta.optBoolean("has_sound", true),
                    repeats = true
                )
                // A GIF is also kept as a small silent video, which is far lighter.
                isGif && id != null -> HostedClip("https://i.imgur.com/$id.mp4", silent = true, repeats = true, gif = address)
                // A still picture: the "h" copy (about 1000 dots wide) first, the original when you zoom in.
                id != null && address.endsWith(".jpg", true) -> HostedPicture("https://i.imgur.com/${id}h.jpg", address)
                else -> HostedPicture(address, address)
            }
        }
        if (items.isEmpty()) throw removed(name, "picture", "the media list is empty")
        return Hosted(items)
    }
}
