package app.ember.reader

/**
 * A YouTube link that stands for one video: which video, where in it to start, and
 * whether it is a Short (which stands upright). Pure, so that every form of link can
 * be checked without a phone.
 *
 * YouTube writes the same video in many ways, and people paste all of them: the watch
 * page, the short youtu.be address, Shorts, live pages, the address of the small player
 * itself, the phone and music sites, and old forms nobody makes any more but which are
 * still in old posts. Everything else on YouTube (a playlist, a channel, a clip, search
 * results, a post) is not one video and gives null: that belongs in the YouTube app. A
 * video opened from inside a playlist is that one video.
 */
data class TubeLink(
    /** The eleven letters and figures that name the video. */
    val id: String,
    /** Where to start, in seconds. 0: from the beginning. */
    val start: Int = 0,
    /** A Short: upright, not wide. */
    val tall: Boolean = false
) {

    /** The video's own page on YouTube, for the YouTube app or the browser, from `at` seconds on. */
    fun address(at: Int = start): String = when {
        tall -> "https://www.youtube.com/shorts/$id"
        at > 0 -> "https://www.youtube.com/watch?v=$id&t=${at}s"
        else -> "https://www.youtube.com/watch?v=$id"
    }

    companion object {
        private val ADDRESS = Regex("^https?://([^/?#]+)([^?#]*)(.*)$", RegexOption.IGNORE_CASE)
        private val ID = Regex("^[A-Za-z0-9_-]{11}$")
        private val ID_FIRST = Regex("^([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])")
        private val CLOCK = Regex("^(?:(\\d{1,4})h)?(?:(\\d{1,5})m)?(?:(\\d{1,6})s?)?$", RegexOption.IGNORE_CASE)
        private val COLONS = Regex("^(?:(\\d{1,2}):)?(\\d{1,3}):(\\d{2})$")

        /** Places in the player's own address that are not videos. */
        private val NOT_VIDEOS = setOf("videoseries", "live_stream")

        /** The pages whose address ends in the video's name. */
        private val NAMED_LAST = setOf("shorts", "live", "embed", "v", "e", "vi", "watch")

        private const val LONGEST = 24 * 3600

        /** Is this one of YouTube's own sites? */
        fun isYouTube(host: String): Boolean {
            val name = host.lowercase().removeSuffix(".")
            return name == "youtu.be" || name == "www.youtu.be" || name == "youtube.com" || name.endsWith(".youtube.com") ||
                name == "youtube-nocookie.com" || name.endsWith(".youtube-nocookie.com")
        }

        /** The one video this address stands for, or null: not YouTube, or not one video. */
        fun of(address: String?): TubeLink? = read(address?.trim().orEmpty().replace("&amp;", "&"), inner = false)

        private fun read(address: String, inner: Boolean): TubeLink? {
            val match = ADDRESS.find(address) ?: return null
            val (site, path, rest) = match.destructured
            // (Never a name or a port in front of or behind the site's own.)
            val host = site.lowercase().removePrefix("www.").removePrefix("m.")
            val parts = path.split('/').filter { it.isNotEmpty() }
            // (A "&" straight after the name, where a "?" belongs, is a common slip.)
            val asked = questions(path.substringAfter('&', "") + rest)

            var tall = false
            val named: String? = when (host) {
                "youtu.be" -> parts.firstOrNull()
                "youtube.com", "music.youtube.com", "gaming.youtube.com", "youtube-nocookie.com" -> {
                    val page = parts.firstOrNull()?.lowercase().orEmpty()
                    when {
                        page == "attribution_link" && !inner -> {
                            // An old form that holds the real address, written out inside it.
                            val real = asked["u"]?.let { plain(it) } ?: return null
                            return read(if (real.startsWith("/")) "https://www.youtube.com$real" else real, inner = true)
                        }
                        (page == "watch" || page == "watch_popup" || page == "") && asked["v"] != null -> asked["v"]
                        page in NAMED_LAST && parts.size > 1 && parts[1].lowercase() !in NOT_VIDEOS -> {
                            tall = page == "shorts"
                            parts[1]
                        }
                        else -> null
                    }
                }
                else -> null
            }
            val id = named?.let { if (ID.matches(it)) it else ID_FIRST.find(plain(it))?.groupValues?.get(1) } ?: return null
            val at = asked["t"] ?: asked["start"] ?: asked["time_continue"]
            return TubeLink(id, seconds(at), tall)
        }

        /**
         * What follows the address proper: "?v=…&t=…", and also "#t=…". People join a
         * time on with a second "?" by mistake; that is read as if it were an "&".
         * The first of two with the same name counts.
         */
        private fun questions(rest: String): Map<String, String> {
            val all = HashMap<String, String>()
            for (piece in rest.split('?', '&', '#')) {
                val name = piece.substringBefore('=', "").lowercase()
                if (name.isNotEmpty() && name !in all) all[name] = piece.substringAfter('=')
            }
            return all
        }

        /** "90", "90s", "1m30s", "1h2m3s" and "1:30" in seconds. Anything else is the beginning. */
        fun seconds(text: String?): Int {
            val said = text?.let { plain(it) }?.trim()?.substringBefore('.').orEmpty()
            if (said.isEmpty()) return 0
            val found = (CLOCK.find(said) ?: COLONS.find(said))?.groupValues?.drop(1)?.map { it.toLongOrNull() ?: 0L } ?: return 0
            val total = found[0] * 3600 + found[1] * 60 + found[2]
            return if (total in 1..LONGEST) total.toInt() else 0
        }

        /** An address written out inside another has its signs as %3F and so on. */
        private fun plain(text: String): String =
            runCatching { java.net.URLDecoder.decode(text, "UTF-8") }.getOrDefault(text)
    }
}
