package app.ember.reader

import android.content.Context
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.os.Handler
import android.os.Looper
import android.util.LruCache
import android.webkit.WebSettings
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * The small round pictures beside subreddits in the menu.
 *
 * Reddit sends each subreddit's icon address together with your subscription list
 * (at most once a day, or when you pull down in the menu). Each picture is then
 * downloaded once, shrunk, and kept in the app's own storage, so opening the menu
 * never asks the network for anything. A picture is fetched again only if Reddit
 * gives a different address for it on a later refresh.
 */
class IconStore(
    context: Context,
    private val prefs: SharedPreferences,
    private val onChanged: () -> Unit
) {

    private val dir = File(context.filesDir, "subreddit-icons")
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()

    /** Reads saved pictures from disk. Its own queue, so the menu never waits behind downloads. */
    private val reader: ExecutorService = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val userAgent: String =
        runCatching { WebSettings.getDefaultUserAgent(context) }.getOrDefault("Mozilla/5.0 (Linux; Android) Ember")

    /** Pictures ready to draw, by subreddit name in small letters. About 6 MB at most. */
    private val memory = object : LruCache<String, Bitmap>(6 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    /** Subreddit (small letters) to the address its saved picture came from. */
    private val saved = HashMap<String, String>()
    private val loading = HashSet<String>()
    private var announceQueued = false

    @Volatile
    private var shutDown = false

    /** Raised each time the list is replaced, so an older download run stops. */
    @Volatile
    private var generation = 0

    init {
        try {
            val json = JSONObject(prefs.getString(PREF_SAVED, null) ?: "{}")
            for (key in json.keys()) saved[key] = json.getString(key)
        } catch (e: Exception) {
            saved.clear()
        }
    }

    /** How many pictures are kept on the phone. */
    fun count(): Int = saved.size

    /** The picture for a subreddit, or null when there is none (yet). Main thread only. */
    fun icon(subreddit: String): Bitmap? {
        val key = subreddit.lowercase(Locale.ROOT)
        memory.get(key)?.let { return it }
        if (key !in saved || key in loading || shutDown) return null
        loading += key
        reader.execute {
            val bitmap = runCatching { BitmapFactory.decodeFile(File(dir, "$key.png").path) }.getOrNull()
            main.post {
                loading -= key
                if (bitmap != null) {
                    memory.put(key, bitmap)
                    announce()
                } else {
                    // The file has gone: forget it, so the next refresh fetches it again.
                    saved.remove(key)
                    persist()
                }
            }
        }
        return null
    }

    /**
     * Takes the icon addresses that came with the subscription list and downloads
     * the ones that are new or have changed. Pictures of subreddits no longer in the
     * list are deleted. Main thread only.
     */
    fun update(fresh: Map<String, String>) {
        if (shutDown) return
        val wanted = HashMap<String, String>()
        for ((name, address) in fresh) {
            if (SideMenu.SUBREDDIT_NAME.matches(name) && address.startsWith("https://") && address.length < 2000) {
                wanted[name.lowercase(Locale.ROOT)] = address
            }
        }
        val gone = saved.keys.filter { it !in wanted }
        for (key in gone) {
            saved.remove(key)
            memory.remove(key)
        }
        val todo = wanted.filter { (key, address) -> saved[key] != address }
        persist()
        val run = ++generation
        worker.execute {
            for (key in gone) File(dir, "$key.png").delete()
            dir.mkdirs()
            for ((key, address) in todo) {
                if (shutDown || run != generation) return@execute
                val ok = runCatching { fetch(address, File(dir, "$key.png")) }.getOrDefault(false)
                if (!ok) continue
                main.post {
                    if (run != generation) return@post
                    saved[key] = address
                    memory.remove(key)
                    persist()
                    announce()
                }
            }
        }
    }

    /** Forgets every picture (the account changed, or the cache was cleared). */
    fun clear() {
        generation++
        saved.clear()
        memory.evictAll()
        persist()
        if (!shutDown) worker.execute { dir.listFiles()?.forEach { it.delete() } }
        announce()
    }

    fun shutDown() {
        shutDown = true
        if (persistQueued) persistNow()
        worker.shutdown()
        reader.shutdown()
        main.removeCallbacksAndMessages(null)
    }

    /** Writes the list of saved pictures down, once, however many arrived together. */
    private fun persist() {
        if (persistQueued || shutDown) return
        persistQueued = true
        main.postDelayed({ if (persistQueued) persistNow() }, 1500)
    }

    private fun persistNow() {
        persistQueued = false
        prefs.edit().putString(PREF_SAVED, JSONObject(saved as Map<*, *>).toString()).apply()
    }

    private var persistQueued = false

    /** Tells the menu to redraw, once, however many pictures arrived together. */
    private fun announce() {
        if (announceQueued || shutDown) return
        announceQueued = true
        main.postDelayed({
            announceQueued = false
            if (!shutDown) onChanged()
        }, 120)
    }

    /** Downloads one icon and saves it as a small round picture. Worker thread. */
    private fun fetch(address: String, file: File): Boolean {
        val bytes = download(address, userAgent) ?: return false
        val picture = round(bytes, ICON_PX) ?: return false
        val temp = File(file.path + ".part")
        temp.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        picture.recycle()
        if (!temp.renameTo(file)) {
            temp.delete()
            return false
        }
        return true
    }

    companion object {
        private const val PREF_SAVED = "subredditIcons"

        /** The side of a saved icon, in pixels. Sharp at the menu's 30dp on any phone. */
        private const val ICON_PX = 120
        private const val MAX_ICON_BYTES = 4 * 1024 * 1024

        /**
         * Downloads one picture and gives its bytes, or null when the answer was not a
         * plain "here it is" or the picture is far too big for an icon. Never on the
         * main thread. (Also used by the subreddit panel, for the icon at its top.)
         */
        fun download(address: String, userAgent: String): ByteArray? {
            val connection = URL(address).openConnection() as HttpURLConnection
            try {
                connection.connectTimeout = 15_000
                connection.readTimeout = 20_000
                connection.setRequestProperty("User-Agent", userAgent)
                connection.setRequestProperty("Accept", "image/webp,image/png,image/jpeg,image/*;q=0.8")
                if (connection.responseCode != 200) return null
                return connection.inputStream.use { input ->
                    val out = java.io.ByteArrayOutputStream()
                    val buffer = ByteArray(16 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        out.write(buffer, 0, read)
                        if (out.size() > MAX_ICON_BYTES) return null
                    }
                    out.toByteArray()
                }
            } finally {
                connection.disconnect()
            }
        }

        /**
         * A picture made into a small round one, `size` pixels across: centre-cropped
         * to a square and cut round. Null when the bytes are not a picture.
         */
        fun round(bytes: ByteArray, size: Int): Bitmap? {
            // Read the size first, so a large original is shrunk while it is decoded.
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
            var sample = 1
            while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= size) sample *= 2
            val decoded = BitmapFactory.decodeByteArray(
                bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }
            ) ?: return null

            val round = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            val scale = size.toFloat() / minOf(decoded.width, decoded.height)
            val shader = BitmapShader(decoded, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
            shader.setLocalMatrix(Matrix().apply {
                setScale(scale, scale)
                postTranslate((size - decoded.width * scale) / 2f, (size - decoded.height * scale) / 2f)
            })
            val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
            paint.shader = shader
            Canvas(round).drawCircle(size / 2f, size / 2f, size / 2f, paint)
            decoded.recycle()
            return round
        }
    }
}
