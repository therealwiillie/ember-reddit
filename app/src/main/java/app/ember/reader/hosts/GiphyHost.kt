package app.ember.reader.hosts

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/**
 * Giphy. Every shape of link is taken:
 *
 *   giphy.com/gifs/some-words-<id>      a GIF's page, with or without the words,
 *   giphy.com/gifs/<id>                 and with "/html5", "/fullscreen" and the like after it
 *   giphy.com/stickers/…-<id>           a sticker (see-through background)
 *   giphy.com/embed/<id>                the page other sites put in a frame
 *   giphy.com/clips/…-<id>              a clip: a short video with sound
 *   media.giphy.com/media/<id>/giphy.gif        a file, on media, media0 … media4
 *   media2.giphy.com/media/v1.…/<id>/giphy.mp4  a file, the newer form with a pass before the id
 *   i.giphy.com/<id>.gif, i.giphy.com/media/<id>/giphy.webp   a file
 *   gph.is/…, giphy.com/go/…            short links
 *
 * How the file is found. A link to a FILE is played from addresses made from the
 * GIF's number, with the address in the link itself as the stand-by, and nothing is
 * asked of Giphy. For a link to a PAGE, that page is read once: Giphy writes the
 * addresses of the video and the GIF it serves today into the top of the page, for
 * other sites to show a preview with, and those are what is played. The fixed
 * addresses made from the number (which is all Ember used up to 1.22) are kept as
 * the second choice, and are used alone if the page cannot be read.
 *
 * A GIF is played as a small silent video (far lighter than the GIF itself), with
 * the GIF as the stand-by should no video address play.
 */
object GiphyHost : MediaHost {
    override val name = "Giphy"

    private val ID = Regex("[A-Za-z0-9]{8,40}")
    private val MEDIA_FILE = Regex("\\.(gif|mp4|webp)$", RegexOption.IGNORE_CASE)
    private val SHORT_CODE = Regex("[A-Za-z0-9_-]{2,40}")

    private enum class Kind { GIF, STICKER, CLIP }

    /**
     * What an address says about itself. `id` is the GIF's number (null for a short
     * link, which does not carry it); `file` is the address itself when it is one
     * of Giphy's files; `page` is the page to read, when there is one.
     */
    private class Found(val kind: Kind, val id: String?, val file: String? = null, val page: String? = null)

    private fun read(url: HttpUrl): Found? {
        val host = url.host
        val parts = url.pathSegments.filter { it.isNotEmpty() }
        if (host == "gph.is" || host == "www.gph.is") {
            // gph.is/<code> and gph.is/g/<code>
            val ok = (parts.size == 1 || (parts.size == 2 && parts[0].length <= 2)) && SHORT_CODE.matches(parts.last())
            return if (ok) Found(Kind.GIF, null, page = url.toString()) else null
        }
        if (!isSite(host, "giphy.com")) return null
        if (parts.isEmpty()) return null
        fun id(text: String) = text.takeIf { ID.matches(it) }
        // The last run of letters and digits in "some-words-<id>".
        fun fromSlug(text: String) = id(text.substringAfterLast('-'))
        fun pageOf(kind: Kind, slug: String): Found? {
            val number = fromSlug(slug) ?: return null
            val address = when (kind) {
                Kind.GIF -> "https://giphy.com/gifs/$number"
                Kind.STICKER -> "https://giphy.com/stickers/$number"
                // A clip's page is only found under its full name.
                Kind.CLIP -> "https://giphy.com/clips/$slug"
            }
            return Found(kind, number, page = address)
        }

        val isFileHost = host.startsWith("media") || host.startsWith("i.")
        val last = parts.last()
        return when {
            // A file: …/media/<id>/giphy.gif, or with a pass before the id: /media/v1.Y2lk…/<id>/giphy.gif
            parts[0] == "media" && parts.size >= 3 && MEDIA_FILE.containsMatchIn(last) ->
                id(parts[parts.size - 2])?.let { Found(Kind.GIF, it, file = url.toString()) }
            // i.giphy.com/<id>.gif
            isFileHost && parts.size == 1 && MEDIA_FILE.containsMatchIn(last) ->
                id(last.substringBeforeLast('.'))?.let { Found(Kind.GIF, it, file = url.toString()) }
            isFileHost -> null
            // The words and number come second; anything after them ("/html5", "/fullscreen") is a way of showing it.
            parts[0] == "gifs" && parts.size >= 2 -> pageOf(Kind.GIF, parts[1])
            parts[0] == "stickers" && parts.size >= 2 -> pageOf(Kind.STICKER, parts[1])
            parts[0] == "clips" && parts.size >= 2 -> pageOf(Kind.CLIP, parts[1])
            parts[0] == "embed" && parts.size >= 2 -> pageOf(Kind.GIF, parts[1])
            parts[0] == "go" && parts.size == 2 && SHORT_CODE.matches(parts[1]) -> Found(Kind.GIF, null, page = url.toString())
            else -> null
        }
    }

    override fun handles(url: HttpUrl): Boolean = read(url) != null

    private fun fixedVideo(id: String) = "https://i.giphy.com/media/$id/giphy.mp4"
    private fun otherFixedVideo(id: String) = "https://media.giphy.com/media/$id/giphy.mp4"
    private fun fixedGif(id: String) = "https://i.giphy.com/media/$id/giphy.gif"

    override fun find(url: HttpUrl, web: HostWeb): Hosted {
        val found = read(url) ?: throw changed(name, "no GIF number in the address")
        val notes = ArrayList<String>()

        // ---- a link to a file: nothing is asked
        val file = found.file
        if (file != null) {
            val id = found.id ?: throw changed(name, "no GIF number in the address")
            notes += "$name: a file link, number $id; nothing asked"
            return if (file.substringBefore('?').endsWith(".mp4", ignoreCase = true)) {
                Hosted(listOf(HostedClip(file, silent = true, repeats = true, other = fixedVideo(id), gif = fixedGif(id))), notes)
            } else {
                // The address in the link is the surest GIF there is: it is the stand-by.
                Hosted(listOf(HostedClip(fixedVideo(id), silent = true, repeats = true, other = otherFixedVideo(id), gif = file)), notes)
            }
        }

        // ---- a link to a page: read it once
        val page = found.page ?: throw changed(name, "nothing to read for this address")
        var seen: Seen? = null
        var trouble: HostProblem? = null
        var gone = false
        try {
            val answer = web.get(name, page, mapOf("Accept" to "text/html,*/*;q=0.8"))
            notes += "$name: asked ${short(page)}, code ${answer.code}, ${answer.text.length} characters"
            when {
                answer.code == 404 || answer.code == 410 -> {
                    gone = true
                    trouble = removed(name, if (found.kind == Kind.CLIP) "clip" else "GIF", "${answer.code} for the page")
                }
                answer.code !in 200..299 -> trouble = refused(name, answer.code)
                else -> {
                    seen = fromPage(answer.text, found.id)
                    notes += "$name: the page gave video ${short(seen.video)}, picture ${short(seen.picture)}, number ${seen.id ?: "none"}"
                }
            }
        } catch (e: HostProblem) {
            notes += e.detail
            trouble = e
        }

        // Giphy itself says the thing is gone: that is the answer, and no made-up address is tried.
        if (gone) throw trouble!!

        val id = found.id ?: seen?.id
        val video = seen?.video
        val picture = seen?.picture
        return when (found.kind) {
            Kind.CLIP -> {
                // A clip's file cannot be worked out from its number: only the page says where it is.
                if (video == null) throw trouble ?: HostProblem(
                    "Giphy did not say where this clip's video is, so it cannot be played here.",
                    "$name: no video address in the clip's page"
                )
                Hosted(listOf(HostedClip(video, silent = false, repeats = false)), notes)
            }
            Kind.STICKER -> {
                // A sticker has a see-through background, which a video cannot keep.
                val gif = picture ?: id?.let { fixedGif(it) }
                    ?: throw trouble ?: changed(name, "no picture address in the sticker's page")
                Hosted(listOf(HostedPicture(gif, gif)), notes, keep = seen != null)
            }
            Kind.GIF -> {
                if (id == null && video == null && picture == null) {
                    throw trouble ?: changed(name, "no file address in the page")
                }
                if (seen == null && id != null) notes += "$name: the page was not read; using the fixed addresses for $id"
                val first = video ?: id?.let { fixedVideo(it) }
                val second = id?.let { fixedVideo(it) }?.takeIf { it != first } ?: id?.let { otherFixedVideo(it) }
                val gif = picture ?: id?.let { fixedGif(it) }
                if (first == null) Hosted(listOf(HostedPicture(gif!!, gif)), notes, keep = seen != null)
                else Hosted(listOf(HostedClip(first, silent = true, repeats = true, other = second, gif = gif)), notes, keep = seen != null)
            }
        }
    }

    /** What a page said: the video and the GIF it names, and the GIF's number. */
    internal class Seen(val video: String?, val picture: String?, val id: String?)

    private val META = Regex("<meta\\b[^>]{0,2000}>", RegexOption.IGNORE_CASE)
    private val META_NAME = Regex("\\b(?:property|name)\\s*=\\s*[\"']([^\"']{1,60})[\"']", RegexOption.IGNORE_CASE)
    private val META_CONTENT = Regex("\\bcontent\\s*=\\s*(?:\"([^\"]{1,2000})\"|'([^']{1,2000})')", RegexOption.IGNORE_CASE)

    /**
     * Picks the files out of the top of a page of Giphy's. Only addresses of Giphy's
     * own files are taken, and when the GIF's number is known, only ones that carry
     * it. Separate so it can be tried on a saved page.
     */
    internal fun fromPage(page: String, wanted: String?): Seen {
        var video: String? = null
        var picture: String? = null
        var id: String? = wanted
        // The head is all that is needed; a page is never searched past its first part.
        val head = page.take(400_000)
        for (tag in META.findAll(head)) {
            val label = META_NAME.find(tag.value)?.groupValues?.get(1)?.lowercase() ?: continue
            val content = META_CONTENT.find(tag.value)?.let { it.groupValues[1].ifEmpty { it.groupValues[2] } } ?: continue
            val wantsVideo = label == "og:video" || label == "og:video:secure_url" || label == "og:video:url"
            val wantsPicture = label == "og:image" || label == "og:image:secure_url" || label == "og:image:url"
            if (!wantsVideo && !wantsPicture) continue
            val address = fileAddress(content) ?: continue
            val path = address.substringBefore('?')
            val number = address.toHttpUrlOrNull()?.let { read(it)?.id } ?: continue
            if (id != null && number != id) continue
            if (wantsVideo && video == null && path.endsWith(".mp4", ignoreCase = true)) { video = address; id = number }
            if (wantsPicture && picture == null && (path.endsWith(".gif", ignoreCase = true) || path.endsWith(".webp", ignoreCase = true))) {
                picture = address; id = number
            }
            if (video != null && picture != null) break
        }
        return Seen(video, picture, if (video != null || picture != null) id else wanted)
    }

    /** An address from a page, if it is one of Giphy's files over https. */
    private fun fileAddress(text: String): String? {
        val plain = text.trim().replace("&amp;", "&")
        val address = secure(plain) ?: return null
        val url = address.toHttpUrlOrNull() ?: return null
        if (!isSite(url.host, "giphy.com")) return null
        return if (read(url)?.file != null) address else null
    }

    /** An address cut down for the diagnostics diary: the site and the end of the path. */
    private fun short(address: String?): String {
        if (address == null) return "none"
        val url = address.toHttpUrlOrNull() ?: return "unreadable"
        val path = url.encodedPath
        return url.host + if (path.length > 48) "/…" + path.takeLast(44) else path
    }
}
