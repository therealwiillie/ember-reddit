package app.ember.reader

import android.annotation.SuppressLint
import android.content.ContentValues
import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Xml
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import org.xmlpull.v1.XmlPullParser
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.util.Locale

/**
 * Saves the picture or video on screen to the phone's gallery.
 *
 * Pictures go to Pictures/Ember and videos to Movies/Ember. Reddit keeps a video's
 * picture and its sound as two separate files, so a video is saved by downloading
 * both and joining them into one ordinary MP4 on the phone. Everything here blocks
 * while it works, so it must be called away from the main thread.
 */
class MediaSaver(private val context: Context, private val client: OkHttpClient) {

    sealed class Result {
        /** `folder` is "Pictures/Ember" or "Movies/Ember"; `caveat` is set when something is missing. */
        data class Saved(val folder: String, val caveat: String?) : Result()
        data class Failed(val reason: String) : Result()
    }

    private val tempDir = File(context.cacheDir, "viewer-save")

    // ------------------------------------------------------------- pictures

    /** Saves the original picture; if that cannot be had, the lighter copy that was on screen. */
    fun savePicture(address: String, shown: String): Result {
        val first = savePicture(address)
        if (first is Result.Saved || shown == address) return first
        val second = savePicture(shown)
        return if (second is Result.Saved) second else first
    }

    fun savePicture(address: String): Result {
        val url = address.toHttpUrlOrNull()?.takeIf { it.isHttps } ?: return Result.Failed("This picture cannot be saved.")
        val temp = newTemp("picture")
        try {
            val type = download(url, temp, IMAGE_ACCEPT)
            val kind = pictureKind(type, temp)
                ?: return Result.Failed("Reddit did not send a picture.")
            val name = baseName(url, 1) + "." + kind.first
            publish(temp, name, kind.second, video = false)
            return Result.Saved(PICTURES, null)
        } catch (e: Exception) {
            return Result.Failed(reasonFor(e))
        } finally {
            temp.delete()
        }
    }

    /** The file ending and type of a downloaded picture, from what the server said or the file's first bytes. */
    private fun pictureKind(contentType: String?, file: File): Pair<String, String>? {
        val head = ByteArray(12)
        val read = file.inputStream().use { it.read(head) }
        fun starts(vararg bytes: Int) = read >= bytes.size && bytes.indices.all { head[it] == bytes[it].toByte() }
        return when {
            starts(0x47, 0x49, 0x46, 0x38) -> "gif" to "image/gif"
            starts(0xFF, 0xD8, 0xFF) -> "jpg" to "image/jpeg"
            starts(0x89, 0x50, 0x4E, 0x47) -> "png" to "image/png"
            read >= 12 && starts(0x52, 0x49, 0x46, 0x46) &&
                head[8] == 'W'.code.toByte() && head[9] == 'E'.code.toByte() &&
                head[10] == 'B'.code.toByte() && head[11] == 'P'.code.toByte() -> "webp" to "image/webp"
            else -> when (contentType?.substringBefore(';')?.trim()?.lowercase(Locale.ROOT)) {
                "image/avif" -> "avif" to "image/avif"
                "image/heic" -> "heic" to "image/heic"
                "image/bmp" -> "bmp" to "image/bmp"
                else -> null
            }
        }
    }

    // --------------------------------------------------------------- videos

    /**
     * Saves a video with its sound.
     *
     * `dash` is the address of Reddit's list of the video's separate picture and
     * sound files; `mp4` is a plain video file (silent for Reddit's own videos).
     */
    fun saveVideo(dash: String?, mp4: String?): Result {
        val dashUrl = dash?.toHttpUrlOrNull()?.takeIf { it.isHttps }
        val mp4Url = mp4?.toHttpUrlOrNull()?.takeIf { it.isHttps }
        if (dashUrl == null && mp4Url == null) return Result.Failed("This video cannot be saved.")

        val videoFile = newTemp("video")
        val audioFile = newTemp("audio")
        val joined = newTemp("joined")
        try {
            var videoUrl: HttpUrl? = null
            var audioUrl: HttpUrl? = null
            var knownSilent = false
            var caveat: String? = null

            val manifest = dashUrl?.let { runCatching { readManifest(it) }.getOrNull() }
            if (manifest != null && manifest.video.isNotEmpty()) {
                videoUrl = best(manifest.video)
                audioUrl = manifest.audio.takeIf { it.isNotEmpty() }?.let { best(it) }
                knownSilent = audioUrl == null
            } else if (mp4Url != null) {
                videoUrl = mp4Url
                // A clip that never had a manifest (an Imgur one, say) is simply a video
                // file. For Reddit's own, look for the sound under the names it has used.
                if (dashUrl != null) audioUrl = findAudioBeside(mp4Url) else knownSilent = true
            } else {
                return Result.Failed("Reddit did not say where this video's files are.")
            }

            val videoAt: HttpUrl = videoUrl ?: return Result.Failed("This video cannot be saved.")
            val audioAt: HttpUrl? = audioUrl
            download(videoAt, videoFile, VIDEO_ACCEPT)
            var haveAudio = false
            if (audioAt != null) {
                haveAudio = runCatching { download(audioAt, audioFile, VIDEO_ACCEPT) }.isSuccess
            }
            if (!haveAudio && !knownSilent) caveat = "Saved without sound: Reddit did not provide the audio"

            // Join picture and sound into one ordinary MP4. With no sound the video is
            // still rewritten, because Reddit's streaming files are laid out in pieces
            // that some gallery apps will not play.
            var result = videoFile
            if (haveAudio) {
                if (runCatching { join(videoFile, audioFile, joined) }.isSuccess) {
                    result = joined
                } else {
                    joined.delete()
                    caveat = "Saved without sound: the sound could not be joined to the picture"
                    haveAudio = false
                }
            }
            if (!haveAudio && dashUrl != null) {
                if (runCatching { join(videoFile, null, joined) }.isSuccess) result = joined else joined.delete()
            }

            // A file that was not rewritten is saved as what it is (a WebM stays a WebM).
            val path = videoAt.encodedPath.lowercase()
            val (ending, kind) = when {
                result === joined -> ".mp4" to "video/mp4"
                path.endsWith(".webm") -> ".webm" to "video/webm"
                path.endsWith(".mov") -> ".mov" to "video/quicktime"
                else -> ".mp4" to "video/mp4"
            }
            val name = baseName(videoAt, if (videoAt.host.endsWith("v.redd.it")) 2 else 1) + ending
            publish(result, name, kind, video = true)
            return Result.Saved(MOVIES, caveat)
        } catch (e: Exception) {
            return Result.Failed(reasonFor(e))
        } finally {
            videoFile.delete()
            audioFile.delete()
            joined.delete()
        }
    }

    private class Representation(val url: HttpUrl, val bandwidth: Long, val codecs: String)
    private class Manifest(val video: List<Representation>, val audio: List<Representation>)

    /** The best quality on offer, preferring H.264 picture, which every phone and gallery can handle. */
    private fun best(list: List<Representation>): HttpUrl {
        val plain = list.filter { it.codecs.startsWith("avc") || it.codecs.startsWith("mp4a") }
        return (plain.ifEmpty { list }).maxByOrNull { it.bandwidth }!!.url
    }

    /**
     * Reads a DASH manifest: the list of a video's separate picture and sound files,
     * each offered at several qualities, with the address of each.
     */
    private fun readManifest(address: HttpUrl): Manifest {
        val request = Request.Builder().url(address).header("Accept", "application/dash+xml,*/*").build()
        val text = client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("manifest " + response.code)
            response.body?.string() ?: throw IOException("empty manifest")
        }
        val video = ArrayList<Representation>()
        val audio = ArrayList<Representation>()
        val parser = Xml.newPullParser()
        parser.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, false)
        parser.setInput(text.reader())

        // The address everything inside the current element is relative to. One entry
        // for each element we are inside of, the manifest's own address at the bottom.
        val bases = ArrayList<HttpUrl>()
        bases += address
        var setKind = ""          // "video" or "audio", from the adaptation set
        var setCodecs = ""
        var repKind = ""
        var repCodecs = ""
        var repBandwidth = 0L
        var repHasFile = false
        var inRepresentation = false

        fun kindOf(contentType: String?, mimeType: String?): String {
            val hint = (contentType ?: mimeType ?: "").lowercase(Locale.ROOT)
            return when {
                hint.startsWith("video") -> "video"
                hint.startsWith("audio") -> "audio"
                else -> ""
            }
        }

        var event = parser.eventType
        while (event != XmlPullParser.END_DOCUMENT) {
            if (event == XmlPullParser.START_TAG) {
                when (parser.name) {
                    "BaseURL" -> {
                        val value = parser.nextText().trim()
                        // nextText leaves us on this element's end tag. The address applies
                        // to the element we are inside of.
                        val parent = if (bases.size >= 2) bases[bases.size - 2] else address
                        val resolved = parent.resolve(value)
                        if (resolved != null && resolved.isHttps) {
                            bases[bases.size - 1] = resolved
                            if (inRepresentation) repHasFile = true
                        }
                    }
                    else -> {
                        bases += bases.last()
                        when (parser.name) {
                            "AdaptationSet" -> {
                                setKind = kindOf(
                                    parser.getAttributeValue(null, "contentType"),
                                    parser.getAttributeValue(null, "mimeType")
                                )
                                setCodecs = parser.getAttributeValue(null, "codecs") ?: ""
                            }
                            "Representation" -> {
                                inRepresentation = true
                                repHasFile = false
                                repKind = kindOf(null, parser.getAttributeValue(null, "mimeType")).ifEmpty { setKind }
                                repCodecs = parser.getAttributeValue(null, "codecs") ?: setCodecs
                                repBandwidth = parser.getAttributeValue(null, "bandwidth")?.toLongOrNull() ?: 0L
                            }
                        }
                    }
                }
            } else if (event == XmlPullParser.END_TAG) {
                if (parser.name == "Representation") {
                    if (repHasFile) {
                        val found = Representation(bases.last(), repBandwidth, repCodecs.lowercase(Locale.ROOT))
                        if (repKind == "video") video += found else if (repKind == "audio") audio += found
                    }
                    inRepresentation = false
                }
                if (parser.name == "AdaptationSet") {
                    setKind = ""
                    setCodecs = ""
                }
                if (parser.name != "BaseURL" && bases.size > 1) bases.removeAt(bases.size - 1)
            }
            event = parser.next()
        }
        return Manifest(video, audio)
    }

    /** Without a manifest: tries the names Reddit has used for a video's sound file over the years. */
    private fun findAudioBeside(video: HttpUrl): HttpUrl? {
        for (name in AUDIO_NAMES) {
            val candidate = video.resolve(name) ?: continue
            val request = Request.Builder().url(candidate).head().build()
            val found = runCatching { client.newCall(request).execute().use { it.isSuccessful } }.getOrDefault(false)
            if (found) return candidate
        }
        return null
    }

    /**
     * Writes one ordinary MP4 holding the picture from `videoFile` and, when given,
     * the sound from `audioFile`. Nothing is re-encoded: the samples are copied as
     * they are, so it is quick and loses no quality.
     */
    @SuppressLint("WrongConstant")
    private fun join(videoFile: File, audioFile: File?, out: File) {
        val videoSource = MediaExtractor()
        val audioSource = if (audioFile != null) MediaExtractor() else null
        var muxer: MediaMuxer? = null
        var started = false
        try {
            videoSource.setDataSource(videoFile.absolutePath)
            val videoTrack = trackOf(videoSource, "video/")
            if (videoTrack < 0) throw IOException("no picture track")
            videoSource.selectTrack(videoTrack)
            val videoFormat = videoSource.getTrackFormat(videoTrack)

            var audioFormat: MediaFormat? = null
            if (audioSource != null && audioFile != null) {
                audioSource.setDataSource(audioFile.absolutePath)
                val audioTrack = trackOf(audioSource, "audio/")
                if (audioTrack < 0) throw IOException("no sound track")
                audioSource.selectTrack(audioTrack)
                audioFormat = audioSource.getTrackFormat(audioTrack)
            }

            muxer = MediaMuxer(out.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
            // A video filmed sideways says so; pass that on so it is not saved on its side.
            if (videoFormat.containsKey(MediaFormat.KEY_ROTATION)) {
                val turned = videoFormat.getInteger(MediaFormat.KEY_ROTATION)
                if (turned == 90 || turned == 180 || turned == 270) muxer.setOrientationHint(turned)
            }
            val videoOut = muxer.addTrack(videoFormat)
            val audioOut = if (audioFormat != null) muxer.addTrack(audioFormat) else -1
            muxer.start()
            started = true

            var buffer = ByteBuffer.allocate(
                maxOf(INITIAL_SAMPLE_BYTES, maxInput(videoFormat), audioFormat?.let { maxInput(it) } ?: 0)
            )
            val info = MediaCodec.BufferInfo()
            var lastAudioTime = -1L

            // Copy whichever sample comes first in time, so picture and sound end up
            // side by side in the file and it plays smoothly from any point.
            while (true) {
                val videoTime = videoSource.sampleTime
                val audioTime = audioSource?.sampleTime ?: -1L
                val videoLeft = videoTime >= 0
                val audioLeft = audioSource != null && audioTime >= 0
                if (!videoLeft && !audioLeft) break
                val takeVideo = videoLeft && (!audioLeft || videoTime <= audioTime)
                val source = if (takeVideo) videoSource else audioSource!!

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    val needed = source.sampleSize
                    if (needed > buffer.capacity()) buffer = ByteBuffer.allocate((needed + 4096).toInt())
                }
                buffer.clear()
                val size = source.readSampleData(buffer, 0)
                if (size < 0) {
                    // Nothing more on this track after all; its time reads as "none" from now on.
                    if (!source.advance() && !(if (takeVideo) audioLeft else videoLeft)) break
                    continue
                }
                val time = source.sampleTime
                val key = source.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0
                info.set(0, size, time, if (key) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
                if (takeVideo) {
                    muxer.writeSampleData(videoOut, buffer, info)
                } else if (time > lastAudioTime) {
                    // Sound samples must go in strictly in order.
                    muxer.writeSampleData(audioOut, buffer, info)
                    lastAudioTime = time
                }
                source.advance()
            }
            muxer.stop()
            started = false
        } finally {
            if (started) runCatching { muxer?.stop() }
            runCatching { muxer?.release() }
            runCatching { videoSource.release() }
            runCatching { audioSource?.release() }
        }
        if (out.length() < 1024) throw IOException("joined file is empty")
    }

    private fun trackOf(source: MediaExtractor, prefix: String): Int {
        for (i in 0 until source.trackCount) {
            val mime = source.getTrackFormat(i).getString(MediaFormat.KEY_MIME) ?: continue
            if (mime.startsWith(prefix)) return i
        }
        return -1
    }

    private fun maxInput(format: MediaFormat): Int =
        if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE) else 0

    // ------------------------------------------------- fetching and storing

    /** Downloads `url` into `file` and returns the content type the server gave. */
    private fun download(url: HttpUrl, file: File, accept: String): String? {
        val request = Request.Builder().url(url).header("Accept", accept).build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("code " + response.code)
            val body = response.body ?: throw IOException("empty answer")
            if (body.contentLength() > MAX_DOWNLOAD_BYTES) throw IOException("too large")
            body.byteStream().use { input ->
                file.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    var total = 0L
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        total += read
                        // Nothing Reddit hosts comes near this; it only stops a runaway address.
                        if (total > MAX_DOWNLOAD_BYTES) throw IOException("too large")
                        output.write(buffer, 0, read)
                    }
                }
            }
            if (file.length() == 0L) throw IOException("empty file")
            return response.header("Content-Type")
        }
    }

    /** Copies a finished file into the phone's gallery under Pictures/Ember or Movies/Ember. */
    private fun publish(file: File, name: String, mime: String, video: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = context.contentResolver
            val collection = if (video) {
                MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            } else {
                MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            }
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, name)
                put(MediaStore.MediaColumns.MIME_TYPE, mime)
                put(MediaStore.MediaColumns.RELATIVE_PATH, if (video) MOVIES else PICTURES)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val item = resolver.insert(collection, values) ?: throw IOException("the gallery refused the file")
            try {
                val out = resolver.openOutputStream(item) ?: throw IOException("the gallery refused the file")
                out.use { target -> file.inputStream().use { it.copyTo(target, 64 * 1024) } }
                val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
                resolver.update(item, done, null, null)
            } catch (e: Exception) {
                runCatching { resolver.delete(item, null, null) }
                throw e
            }
        } else {
            // Before Android 10 the file is written straight into the shared folder
            // (the app has asked for permission by now) and the gallery is told about it.
            @Suppress("DEPRECATION")
            val shared = Environment.getExternalStoragePublicDirectory(
                if (video) Environment.DIRECTORY_MOVIES else Environment.DIRECTORY_PICTURES
            )
            val folder = File(shared, "Ember")
            if (!folder.isDirectory && !folder.mkdirs()) throw IOException("could not create the Ember folder")
            var target = File(folder, name)
            var copy = 1
            while (target.exists()) {
                target = File(folder, name.substringBeforeLast('.') + " ($copy)." + name.substringAfterLast('.'))
                copy++
            }
            try {
                file.inputStream().use { input -> target.outputStream().use { input.copyTo(it, 64 * 1024) } }
            } catch (e: IOException) {
                // No half-written file is left behind in the gallery.
                target.delete()
                throw e
            }
            MediaScannerConnection.scanFile(context, arrayOf(target.absolutePath), arrayOf(mime), null)
        }
    }

    /**
     * A file name from an address: its last part (or, for Reddit videos, the video's
     * own id one step up), without the ending. Falls back to the time.
     */
    private fun baseName(url: HttpUrl, fromEnd: Int): String {
        val parts = url.pathSegments.filter { it.isNotEmpty() }
        val raw = parts.getOrNull(parts.size - fromEnd) ?: ""
        val clean = raw.substringBeforeLast('.', raw).replace(Regex("[^A-Za-z0-9_-]"), "").take(60)
        return if (clean.length >= 4) "ember_$clean" else "ember_" + System.currentTimeMillis()
    }

    private fun reasonFor(e: Exception): String = when {
        e is SecurityException -> "Ember is not allowed to save files."
        e is IOException && e.message?.startsWith("code ") == true -> "The site refused the download (${e.message})."
        e is IOException -> "The download failed. Check your connection."
        else -> "Saving failed."
    }

    private fun newTemp(label: String): File {
        tempDir.mkdirs()
        return File(tempDir, label + "-" + System.nanoTime() + ".tmp")
    }

    /** Deletes anything a cancelled or crashed save left behind. Returns the bytes freed. */
    fun clearTemp(): Long {
        var freed = 0L
        tempDir.listFiles()?.forEach {
            val size = it.length()
            if (it.delete()) freed += size
        }
        return freed
    }

    companion object {
        const val PICTURES = "Pictures/Ember"
        const val MOVIES = "Movies/Ember"

        /** i.redd.it answers with a web page instead of the picture if asked for text/html. */
        const val IMAGE_ACCEPT = "image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.8"
        const val VIDEO_ACCEPT = "video/mp4,audio/mp4,application/octet-stream;q=0.9,*/*;q=0.5"

        private const val INITIAL_SAMPLE_BYTES = 2 * 1024 * 1024
        private val AUDIO_NAMES = listOf(
            "DASH_AUDIO_128.mp4", "DASH_AUDIO_64.mp4", "CMAF_AUDIO_128.mp4", "CMAF_AUDIO_64.mp4", "DASH_audio.mp4", "audio"
        )

        /** No single download may be larger than this (1 GB). */
        private const val MAX_DOWNLOAD_BYTES = 1024L * 1024L * 1024L
    }
}
