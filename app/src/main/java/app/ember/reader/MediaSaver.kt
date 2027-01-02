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
import android.os.SystemClock
import android.provider.MediaStore
import android.util.Xml
import okhttp3.Call
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.xmlpull.v1.XmlPullParser
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/**
 * Saves the picture or video on screen to the phone's gallery.
 *
 * Pictures go to Pictures/Ember and videos to Movies/Ember (in Ember Beta: Ember Beta,
 * so that the two never write in one folder). Reddit keeps a video's
 * picture and its sound as two separate files, so a video is saved by downloading
 * both and joining them into one ordinary MP4 on the phone. Everything here blocks
 * while it works, so it must be called away from the main thread.
 *
 * Every save is given a [Job]: the save tells it how far it has got (so the viewer
 * can show a percentage), and the viewer can use it to stop the save part way. A
 * stopped save leaves nothing behind: no half-downloaded files in the app's own
 * storage and no half-written file in the gallery.
 */
class MediaSaver(private val context: Context, private val client: OkHttpClient) {

    /** The folder in the gallery: this app's own name. */
    private val album = context.getString(R.string.app_name)

    sealed class Result {
        /**
         * `folder` is "Pictures/Ember" or "Movies/Ember"; `caveat` is set when something
         * is missing (a video saved without its sound always says so). `detail` is a
         * line for Diagnostics: where the sound was found and how much of it was joined.
         */
        data class Saved(val folder: String, val caveat: String?, val detail: String = "") : Result()
        data class Failed(val reason: String) : Result()

        /** You stopped the save. Nothing was kept. */
        object Cancelled : Result()
    }

    /**
     * How far a save has got.
     *
     * `done` is the bytes downloaded so far and `total` the bytes expected in all, or
     * -1 when the site did not say how big its files are. `saving` is the short last
     * step, after the download: joining a video's picture and sound, and copying the
     * finished file into the gallery. It has no measure of its own.
     */
    class Progress(val saving: Boolean, val done: Long, val total: Long)

    /**
     * One save, as the viewer sees it: a way to follow it and a way to stop it.
     *
     * [cancel] may be called from any thread at any time, even before the save has
     * started. It cuts the network transfer that is under way at once, and every
     * other step (copying, joining, writing to the gallery) checks for it between
     * small pieces of work, so the save ends within a moment. [onProgress] is called
     * on the saving thread, at most about ten times a second, and never once the save
     * has been stopped or has finished.
     */
    class Job {
        @Volatile var onProgress: ((Progress) -> Unit)? = null

        /** Set once [cancel] has been called. Never set back. */
        @Volatile var cancelled = false
            private set

        @Volatile private var over = false
        private val lock = Any()
        private var call: Call? = null

        // Used only by the saving thread.
        private var lastReport = 0L
        private var lastSaving = false

        /** The bytes of the files already fully downloaded in this save (a video's picture, before its sound). */
        internal var base = 0L

        /** Stops the save. Harmless if it has finished already. */
        fun cancel() {
            cancelled = true
            val running = synchronized(lock) { call }
            running?.cancel()
        }

        /** The network request now under way, so [cancel] can cut it. One that comes in after a cancel is cut at once. */
        internal fun attach(next: Call) {
            synchronized(lock) { call = next }
            if (cancelled) next.cancel()
        }

        /** Stops here, with [Stopped], if the save has been cancelled. */
        internal fun check() {
            if (cancelled) throw Stopped()
        }

        /** Passes on how far the save has got, but not too often, and never after it is over. */
        internal fun report(saving: Boolean, done: Long, total: Long) {
            if (cancelled || over) return
            val now = SystemClock.elapsedRealtime()
            if (lastReport != 0L && saving == lastSaving && now - lastReport < REPORT_GAP_MS) return
            lastReport = now
            lastSaving = saving
            onProgress?.invoke(Progress(saving, done, total))
        }

        /** The save has ended one way or another: nothing more is reported. */
        internal fun finish() {
            over = true
            synchronized(lock) { call = null }
        }
    }

    /** Thrown inside a save when it has been cancelled; it always ends as [Result.Cancelled]. */
    private class Stopped : IOException("cancelled")

    private val tempDir = File(context.cacheDir, "viewer-save")

    // ------------------------------------------------------------- pictures

    /** Saves the original picture; if that cannot be had, the lighter copy that was on screen. */
    fun savePicture(address: String, shown: String, job: Job = Job()): Result {
        try {
            val first = pictureOnce(address, job)
            if (first is Result.Saved || first is Result.Cancelled || shown == address) return first
            // The second try counts its bytes from nothing again.
            job.base = 0L
            val second = pictureOnce(shown, job)
            return if (second is Result.Saved || second is Result.Cancelled) second else first
        } finally {
            job.finish()
        }
    }

    /** Saves one picture: GIFs and the rest are all saved this way. */
    fun savePicture(address: String, job: Job = Job()): Result {
        try {
            return pictureOnce(address, job)
        } finally {
            job.finish()
        }
    }

    private fun pictureOnce(address: String, job: Job): Result {
        if (job.cancelled) return Result.Cancelled
        val url = address.toHttpUrlOrNull()?.takeIf { it.isHttps } ?: return Result.Failed("This picture cannot be saved.")
        val temp = newTemp("picture")
        try {
            val type = download(url, temp, IMAGE_ACCEPT, job)
            val kind = pictureKind(type, temp)
                ?: return Result.Failed("Reddit did not send a picture.")
            val name = baseName(url, 1) + "." + kind.first
            publish(temp, name, kind.second, video = false, job = job)
            return Result.Saved("Pictures/$album", null)
        } catch (e: Exception) {
            return if (job.cancelled) Result.Cancelled else Result.Failed(reasonFor(e))
        } finally {
            dropTemp(temp)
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
     *
     * How far it has got is measured against the picture file's size plus the sound
     * file's size, which is asked for before the download starts. If either is not
     * known, only the bytes so far are reported.
     */
    fun saveVideo(dash: String?, mp4: String?, job: Job = Job()): Result {
        try {
            return videoOnce(dash, mp4, job)
        } finally {
            job.finish()
        }
    }

    private fun videoOnce(dash: String?, mp4: String?, job: Job): Result {
        if (job.cancelled) return Result.Cancelled
        val mp4Url = mp4?.toHttpUrlOrNull()?.takeIf { it.isHttps }
        var dashUrl = dash?.toHttpUrlOrNull()?.takeIf { it.isHttps }
        // One of Reddit's own videos handed over as a bare file: its list of picture
        // and sound files has a fixed name beside it, so it is asked for all the same.
        if (dashUrl == null && mp4Url != null && isRedditVideo(mp4Url)) dashUrl = mp4Url.resolve("DASHPlaylist.mpd")
        if (dashUrl == null && mp4Url == null) return Result.Failed("This video cannot be saved.")
        val redditVideo = (dashUrl != null && isRedditVideo(dashUrl)) || (mp4Url != null && isRedditVideo(mp4Url))

        val videoFile = newTemp("video")
        val audioFile = newTemp("audio")
        val joined = newTemp("joined")
        // What happened to the sound, step by step, for Diagnostics.
        val story = ArrayList<String>()
        try {
            var videoUrl: HttpUrl? = null
            var audioUrl: HttpUrl? = null
            // The sound file's size in bytes, -1 when not known.
            var audioSize = -1L
            var caveat: String? = null

            val manifest = dashUrl?.let { runCatching { readManifest(it, job) }.getOrNull() }
            job.check()
            if (manifest != null && manifest.video.isNotEmpty()) {
                videoUrl = best(manifest.video)
                audioUrl = manifest.audio.takeIf { it.isNotEmpty() }?.let { best(it) }
                story += "list read: ${manifest.video.size} picture files, ${manifest.audio.size} sound files"
            } else if (mp4Url != null) {
                videoUrl = mp4Url
                story += if (dashUrl != null) "list of files could not be read" else "a single file"
            } else {
                return Result.Failed("Reddit did not say where this video's files are.")
            }
            val videoAt: HttpUrl = videoUrl ?: return Result.Failed("This video cannot be saved.")
            // The list named no sound (or there was no list): for Reddit's own videos,
            // look for the sound under the names Reddit has used for it over the years.
            if (audioUrl == null && redditVideo) {
                val found = findAudioBeside(videoAt, job)
                audioUrl = found?.first
                audioSize = found?.second ?: -1L
                story += if (found != null) "sound found beside the picture (${found.first.pathSegments.lastOrNull()})"
                else "no sound file found beside the picture"
            } else if (audioUrl != null) {
                story += "sound file ${audioUrl.pathSegments.lastOrNull()}"
                audioSize = sizeOf(audioUrl, job)
            }
            job.check()

            val audioAt: HttpUrl? = audioUrl
            download(videoAt, videoFile, VIDEO_ACCEPT, job, after = if (audioAt == null) 0L else audioSize)
            var haveAudio = false
            if (audioAt != null) {
                val got = runCatching { download(audioAt, audioFile, VIDEO_ACCEPT, job) }
                job.check()
                haveAudio = got.isSuccess
                story += if (haveAudio) "sound downloaded (${audioFile.length() / 1024} KB)"
                else "sound download failed (${got.exceptionOrNull()?.message})"
                if (!haveAudio) caveat = "Saved without sound: the sound file could not be downloaded"
            } else if (redditVideo) {
                // Never silently: a Reddit video saved with no sound always says so.
                caveat = "Saved. Reddit has no sound for this video."
            }

            // Join picture and sound into one ordinary MP4. With no sound the video is
            // still rewritten, because Reddit's streaming files are laid out in pieces
            // that some gallery apps will not play.
            var result = videoFile
            job.report(saving = true, done = job.base, total = -1L)
            if (haveAudio) {
                val made = runCatching { join(videoFile, audioFile, joined, job) }
                job.check()
                val soundSamples = made.getOrDefault(0)
                // The finished file is opened again: only a file that really holds a
                // sound track with sound in it counts as saved with sound.
                if (made.isSuccess && soundSamples > 0 && hasTrack(joined, "audio/")) {
                    result = joined
                    story += "joined: $soundSamples pieces of sound"
                } else {
                    joined.delete()
                    story += "joining failed (" + (made.exceptionOrNull()?.let { it.javaClass.simpleName + ": " + it.message }
                        ?: "no sound ended up in the file") + ")"
                    caveat = "Saved without sound: the sound could not be joined to the picture"
                    haveAudio = false
                }
            }
            if (!haveAudio && dashUrl != null) {
                val ok = runCatching { join(videoFile, null, joined, job) }.isSuccess
                job.check()
                if (ok) result = joined else joined.delete()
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
            publish(result, name, kind, video = true, job = job)
            return Result.Saved("Movies/$album", caveat, story.joinToString("; "))
        } catch (e: Exception) {
            return if (job.cancelled) Result.Cancelled else Result.Failed(reasonFor(e))
        } finally {
            dropTemp(videoFile)
            dropTemp(audioFile)
            dropTemp(joined)
        }
    }

    /** Is this address one of Reddit's own video files (v.redd.it)? */
    private fun isRedditVideo(url: HttpUrl): Boolean = url.host == "v.redd.it" || url.host.endsWith(".v.redd.it")

    /** Does the finished file hold a track of this kind ("audio/" or "video/")? */
    private fun hasTrack(file: File, prefix: String): Boolean {
        val source = MediaExtractor()
        return try {
            source.setDataSource(file.absolutePath)
            trackOf(source, prefix) >= 0
        } catch (e: Exception) {
            false
        } finally {
            runCatching { source.release() }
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
    private fun readManifest(address: HttpUrl, job: Job): Manifest {
        val request = Request.Builder().url(address).header("Accept", "application/dash+xml,*/*").build()
        val text = execute(request, job).use { response ->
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
                        val codecs = repCodecs.lowercase(Locale.ROOT)
                        val found = Representation(bases.last(), repBandwidth, codecs)
                        // Where the list does not say which it is, the codec and the
                        // file's own name do ("mp4a" and "CMAF_AUDIO_128.mp4" are sound).
                        val file = bases.last().pathSegments.lastOrNull().orEmpty().lowercase(Locale.ROOT)
                        val kind = repKind.ifEmpty {
                            when {
                                AUDIO_CODECS.any { codecs.startsWith(it) } || file.contains("audio") -> "audio"
                                VIDEO_CODECS.any { codecs.startsWith(it) } -> "video"
                                else -> ""
                            }
                        }
                        if (kind == "video") video += found else if (kind == "audio") audio += found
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

    /**
     * Without a sound file named in the list: tries the names Reddit has used for a
     * video's sound file over the years. Gives the address that answered and the
     * file's size in bytes (-1 when the site did not say).
     */
    private fun findAudioBeside(video: HttpUrl, job: Job): Pair<HttpUrl, Long>? {
        for (name in AUDIO_NAMES) {
            job.check()
            val candidate = video.resolve(name) ?: continue
            val size = probe(candidate, job)
            if (size != null) return candidate to size
        }
        return null
    }

    /**
     * Is there a file at this address? Its size in bytes if so (-1 when the site
     * does not say), null if not. Asked without downloading the file: first for its
     * details only, and where a site refuses that kind of question, for its first byte.
     */
    private fun probe(url: HttpUrl, job: Job): Long? {
        val head = Request.Builder().url(url).head().header("Accept", VIDEO_ACCEPT).build()
        val code = runCatching {
            execute(head, job).use { if (it.isSuccessful) return lengthOf(it) else it.code }
        }.getOrDefault(0)
        job.check()
        if (code == 404 || code == 410) return null
        val first = Request.Builder().url(url).header("Accept", VIDEO_ACCEPT).header("Range", "bytes=0-0").build()
        return runCatching {
            execute(first, job).use { response ->
                if (!response.isSuccessful) null
                else response.header("Content-Range")?.substringAfterLast('/')?.trim()?.toLongOrNull() ?: -1L
            }
        }.getOrNull()
    }

    /** Asks a site how big a file is without downloading it. -1 when it will not say. */
    private fun sizeOf(url: HttpUrl, job: Job): Long = probe(url, job) ?: -1L

    /** The size a response says its file has, from its Content-Length line. -1 when missing. */
    private fun lengthOf(response: Response): Long =
        response.header("Content-Length")?.trim()?.toLongOrNull()?.takeIf { it >= 0 } ?: -1L

    /**
     * Writes one ordinary MP4 holding the picture from `videoFile` and, when given,
     * the sound from `audioFile`, and returns how many pieces of sound went into it.
     * Nothing is re-encoded: the samples are copied as they are, so it is quick and
     * loses no quality. A cancel is noticed between samples: the half-made file is
     * closed properly and then thrown away.
     *
     * Reddit's sound files begin a fraction of a second "before zero" (the first
     * pieces only warm the decoder up). A time below zero is a real time here, not
     * the sign that a file has run out, and the file that is written cannot hold
     * one: such pieces of sound are left out, exactly as a player skips them.
     */
    @SuppressLint("WrongConstant")
    private fun join(videoFile: File, audioFile: File?, out: File, job: Job): Int {
        val videoSource = MediaExtractor()
        val audioSource = if (audioFile != null) MediaExtractor() else null
        var muxer: MediaMuxer? = null
        var started = false
        var soundSamples = 0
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
            var lastVideoTime = -1L
            // Should the picture itself begin before zero, everything is moved later by
            // that much, so picture and sound stay in step.
            val shift = videoSource.sampleTime.let { if (videoSource.sampleTrackIndex >= 0 && it < 0) -it else 0L }

            // Copy whichever sample comes first in time, so picture and sound end up
            // side by side in the file and it plays smoothly from any point.
            while (true) {
                job.check()
                // (A file has run out when it has no current sample, whatever its time reads.)
                val videoLeft = videoSource.sampleTrackIndex >= 0
                val audioLeft = audioSource != null && audioSource.sampleTrackIndex >= 0
                if (!videoLeft && !audioLeft) break
                val videoTime = videoSource.sampleTime
                val audioTime = audioSource?.sampleTime ?: 0L
                val takeVideo = videoLeft && (!audioLeft || videoTime <= audioTime)
                val source = if (takeVideo) videoSource else audioSource!!

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    val needed = source.sampleSize
                    if (needed > buffer.capacity()) buffer = ByteBuffer.allocate((needed + 4096).toInt())
                }
                buffer.clear()
                val size = source.readSampleData(buffer, 0)
                if (size < 0) {
                    // Nothing more on this track after all.
                    if (!source.advance()) {
                        if (!(if (takeVideo) audioLeft else videoLeft)) break
                    }
                    continue
                }
                val time = source.sampleTime + shift
                val key = source.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0
                if (takeVideo) {
                    // (The file cannot hold a time below zero, nor one that goes backwards past zero.)
                    info.set(0, size, maxOf(time, 0L), if (key) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
                    muxer.writeSampleData(videoOut, buffer, info)
                    lastVideoTime = time
                } else if (time >= 0 && time > lastAudioTime) {
                    // Sound samples must go in strictly in order.
                    info.set(0, size, time, if (key) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
                    muxer.writeSampleData(audioOut, buffer, info)
                    lastAudioTime = time
                    soundSamples++
                }
                source.advance()
            }
            if (lastVideoTime < 0 && soundSamples == 0) throw IOException("nothing to write")
            muxer.stop()
            started = false
        } finally {
            if (started) runCatching { muxer?.stop() }
            runCatching { muxer?.release() }
            runCatching { videoSource.release() }
            runCatching { audioSource?.release() }
        }
        if (out.length() < 1024) throw IOException("joined file is empty")
        return soundSamples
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

    /** Starts a request in a way that [Job.cancel] can cut short. */
    private fun execute(request: Request, job: Job): Response {
        job.check()
        val call = client.newCall(request)
        job.attach(call)
        return call.execute()
    }

    /**
     * Downloads `url` into `file` and returns the content type the server gave.
     *
     * It reports its bytes on top of those already downloaded in this save
     * ([Job.base]); `after` is the bytes still to come in later files of the same save
     * (a video's sound), or -1 if that is not known, which leaves the total unknown.
     */
    private fun download(url: HttpUrl, file: File, accept: String, job: Job, after: Long = 0L): String? {
        val request = Request.Builder().url(url).header("Accept", accept).build()
        execute(request, job).use { response ->
            if (!response.isSuccessful) throw IOException("code " + response.code)
            val body = response.body ?: throw IOException("empty answer")
            val length = body.contentLength()
            if (length > MAX_DOWNLOAD_BYTES) throw IOException("too large")
            val base = job.base
            val expected = if (length > 0 && after >= 0) base + length + after else -1L
            job.report(saving = false, done = base, total = expected)
            var total = 0L
            body.byteStream().use { input ->
                file.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        job.check()
                        val read = input.read(buffer)
                        if (read < 0) break
                        total += read
                        // Nothing Reddit hosts comes near this; it only stops a runaway address.
                        if (total > MAX_DOWNLOAD_BYTES) throw IOException("too large")
                        output.write(buffer, 0, read)
                        job.report(saving = false, done = base + total, total = expected)
                    }
                }
            }
            job.check()
            if (file.length() == 0L) throw IOException("empty file")
            job.base = base + total
            return response.header("Content-Type")
        }
    }

    /** Copies a file to `target` in small pieces, stopping between them if the save is cancelled. */
    private fun copyTo(file: File, target: java.io.OutputStream, job: Job) {
        file.inputStream().use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                job.check()
                val read = input.read(buffer)
                if (read < 0) break
                target.write(buffer, 0, read)
            }
        }
    }

    /**
     * Copies a finished file into the phone's gallery under Pictures/Ember or Movies/Ember.
     *
     * On Android 10 and later the gallery entry is made "pending" first, which keeps it
     * hidden from gallery apps until it is complete. If anything goes wrong, or the
     * save is cancelled, while it is being written, the entry is deleted again, so no
     * half file ever shows in the gallery.
     */
    private fun publish(file: File, name: String, mime: String, video: Boolean, job: Job) {
        job.check()
        job.report(saving = true, done = job.base, total = -1L)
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
                put(MediaStore.MediaColumns.RELATIVE_PATH, if (video) "Movies/$album" else "Pictures/$album")
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val item = resolver.insert(collection, values) ?: throw IOException("the gallery refused the file")
            try {
                val out = resolver.openOutputStream(item) ?: throw IOException("the gallery refused the file")
                out.use { target -> copyTo(file, target, job) }
                // The last moment a cancel can still take the file back out of the gallery.
                job.check()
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
            val folder = File(shared, album)
            if (!folder.isDirectory && !folder.mkdirs()) throw IOException("could not create the $album folder")
            var target = File(folder, name)
            var copy = 1
            while (target.exists()) {
                target = File(folder, name.substringBeforeLast('.') + " ($copy)." + name.substringAfterLast('.'))
                copy++
            }
            try {
                target.outputStream().use { copyTo(file, it, job) }
                job.check()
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

    /** The temporary files of saves under way, which [clearTemp] must leave alone. */
    private val inUse: MutableSet<String> = ConcurrentHashMap.newKeySet()

    private fun newTemp(label: String): File {
        tempDir.mkdirs()
        val file = File(tempDir, label + "-" + System.nanoTime() + ".tmp")
        inUse += file.name
        return file
    }

    /** Deletes a save's temporary file once the save is over, however it ended. */
    private fun dropTemp(file: File) {
        file.delete()
        inUse -= file.name
    }

    /**
     * Deletes anything a crashed save left behind (a save that ends, even by being
     * cancelled, deletes its own files). The files of a save still under way are
     * left alone. Returns the bytes freed.
     */
    fun clearTemp(): Long {
        var freed = 0L
        tempDir.listFiles()?.forEach {
            if (it.name in inUse) return@forEach
            val size = it.length()
            if (it.delete()) freed += size
        }
        return freed
    }

    companion object {
        /** i.redd.it answers with a web page instead of the picture if asked for text/html. */
        const val IMAGE_ACCEPT = "image/avif,image/webp,image/png,image/jpeg,image/gif,image/*;q=0.8"
        const val VIDEO_ACCEPT = "video/mp4,audio/mp4,application/octet-stream;q=0.9,*/*;q=0.5"

        private const val INITIAL_SAMPLE_BYTES = 2 * 1024 * 1024
        private val AUDIO_NAMES = listOf(
            "CMAF_AUDIO_128.mp4", "DASH_AUDIO_128.mp4", "CMAF_AUDIO_64.mp4", "DASH_AUDIO_64.mp4", "DASH_audio.mp4", "audio"
        )

        /** How a codec's name starts, for sound and for picture. */
        private val AUDIO_CODECS = listOf("mp4a", "opus", "ac-3", "ec-3", "vorbis", "flac")
        private val VIDEO_CODECS = listOf("avc", "hev", "hvc", "vp0", "vp8", "vp9", "av01")

        /** A save reports how far it has got no more often than this (ten times a second). */
        private const val REPORT_GAP_MS = 100L

        /** No single download may be larger than this (1 GB). */
        private const val MAX_DOWNLOAD_BYTES = 1024L * 1024L * 1024L
    }
}
