package app.ember.reader.hosts

import okhttp3.HttpUrl

/**
 * Giphy: giphy.com/gifs/some-words-<id>, giphy.com/embed/<id>, and the addresses
 * of its files (media.giphy.com/media/<id>/giphy.gif, i.giphy.com/<id>.mp4).
 *
 * Nothing is asked of Giphy to find the file: every GIF there has a number, the
 * number is in the link, and the files live at fixed addresses made from it. The
 * clip is played as a small silent video (far lighter than the GIF itself), with
 * the GIF as the stand-by should the video not play.
 *
 * Giphy "clips" (short videos with sound) are kept at addresses that cannot be
 * worked out from the link, so those are left to the browser.
 */
object GiphyHost : MediaHost {
    override val name = "Giphy"

    private val ID = Regex("[A-Za-z0-9]{8,40}")
    private val MEDIA_FILE = Regex("\\.(gif|mp4|webp)$", RegexOption.IGNORE_CASE)

    private class Found(val id: String, val sticker: Boolean)

    private fun read(url: HttpUrl): Found? {
        val host = url.host
        if (!isSite(host, "giphy.com")) return null
        val parts = url.pathSegments.filter { it.isNotEmpty() }
        if (parts.isEmpty()) return null
        fun id(text: String) = text.takeIf { ID.matches(it) }
        // The last run of letters and digits in "some-words-<id>".
        fun fromSlug(text: String) = id(text.substringAfterLast('-'))

        val isFileHost = host.startsWith("media") || host.startsWith("i.")
        return when {
            parts[0] == "gifs" && parts.size >= 2 -> fromSlug(parts.last())?.let { Found(it, false) }
            parts[0] == "stickers" && parts.size >= 2 -> fromSlug(parts.last())?.let { Found(it, true) }
            parts[0] == "embed" && parts.size == 2 -> id(parts[1])?.let { Found(it, false) }
            // media.giphy.com/media/<id>/giphy.gif, and the newer form with one more
            // part before the id: /media/v1.Y2lk…/<id>/giphy.gif
            parts[0] == "media" && parts.size >= 3 && MEDIA_FILE.containsMatchIn(parts.last()) ->
                id(parts[parts.size - 2])?.let { Found(it, false) }
            // i.giphy.com/<id>.gif
            isFileHost && parts.size == 1 && MEDIA_FILE.containsMatchIn(parts[0]) ->
                id(parts[0].substringBeforeLast('.'))?.let { Found(it, false) }
            else -> null
        }
    }

    override fun handles(url: HttpUrl): Boolean = read(url) != null

    override fun find(url: HttpUrl, web: HostWeb): Hosted {
        val found = read(url) ?: throw changed(name, "no GIF number in the address")
        val gif = "https://i.giphy.com/media/${found.id}/giphy.gif"
        // A sticker has a see-through background, which a video cannot keep.
        if (found.sticker) return Hosted(listOf(HostedPicture(gif, gif)))
        return Hosted(
            listOf(
                HostedClip(
                    mp4 = "https://i.giphy.com/media/${found.id}/giphy.mp4",
                    silent = true,
                    repeats = true,
                    other = "https://media.giphy.com/media/${found.id}/giphy.mp4",
                    gif = gif
                )
            )
        )
    }
}
