package app.ember.reader.hosts

import okhttp3.HttpUrl

/**
 * A link straight to a video file, on any site: an address that ends in .mp4,
 * .webm, .m4v, .mov or .gifv. Nothing is asked of anyone; the address is the file.
 *
 * (Links straight to a picture or a .gif never come here: the viewer has always
 * shown those as pictures.)
 */
object DirectFileHost : MediaHost {
    override val name = "This site"

    private val VIDEO_FILE = Regex("\\.(mp4|webm|m4v|mov|gifv)$", RegexOption.IGNORE_CASE)

    override fun handles(url: HttpUrl): Boolean = VIDEO_FILE.containsMatchIn(url.encodedPath)

    override fun find(url: HttpUrl, web: HostWeb): Hosted {
        val path = url.encodedPath
        // ".gifv" is a web page wrapped round a silent clip; the clip itself is the
        // same address ending in ".mp4".
        if (path.endsWith(".gifv", ignoreCase = true)) {
            val file = url.newBuilder().encodedPath(path.dropLast(5) + ".mp4").build().toString()
            return Hosted(listOf(HostedClip(file, silent = true, repeats = true)))
        }
        return Hosted(listOf(HostedClip(url.toString(), silent = false, repeats = false)))
    }
}
