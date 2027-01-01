package app.ember.reader

import android.Manifest
import android.app.ActivityManager
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.drawable.Animatable
import android.graphics.drawable.Drawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.RippleDrawable
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.GestureDetector
import android.view.Gravity
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.view.animation.PathInterpolator
import android.webkit.WebSettings
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import android.net.Uri
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.core.view.isVisible
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import androidx.recyclerview.widget.RecyclerView
import androidx.viewpager2.widget.ViewPager2
import app.ember.reader.hosts.HostCache
import app.ember.reader.hosts.HostMemory
import app.ember.reader.hosts.HostProblem
import app.ember.reader.hosts.HostWeb
import app.ember.reader.hosts.Hosted
import app.ember.reader.hosts.HostedClip
import app.ember.reader.hosts.HostedItem
import app.ember.reader.hosts.HostedPicture
import app.ember.reader.hosts.MediaHost
import app.ember.reader.hosts.MediaHosts
import coil.ImageLoader
import coil.annotation.ExperimentalCoilApi
import coil.decode.GifDecoder
import coil.decode.ImageDecoderDecoder
import coil.disk.DiskCache
import coil.request.CachePolicy
import coil.request.Disposable
import coil.request.ImageRequest
import coil.size.Precision
import coil.size.Scale
import com.google.android.material.button.MaterialButton
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import java.io.File
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * The full-screen viewer for pictures, galleries and videos.
 *
 * It lies over the whole app on frosted glass: a blurred picture of the screen it
 * was opened over, washed with the theme's background colour (see [Frost]). The
 * AMOLED theme keeps a plain black background. Pictures can be pinched, double
 * tapped and dragged; galleries swipe sideways with a counter, and may mix pictures
 * and videos; videos play in a real player (Media3 ExoPlayer) with their sound, a
 * seek bar and a mute button whose setting is remembered. What was playing in another
 * app pauses only while a video can be heard, and may carry on after it (see
 * [SoundKeeper]).
 *
 * A tap on the picture or video hides the buttons and controls, and with them the
 * phone's own status bar and navigation bar, so only the picture and the glass are
 * left; a second tap brings them all back. On a video they also go by themselves a
 * few seconds after it starts playing. A tap never closes the viewer: swipe up or
 * down, press back or tap the cross for that. Zoomed in, a picture moves under the
 * finger and stops at its edges; a new swipe from an edge closes the viewer, or
 * turns to the next picture of a gallery (see [ViewerDragLayout]). The arrow at the top right saves what is on
 * screen to the phone's gallery; while it saves, a ring there fills up with a
 * percentage beside it, and a tap on the ring's small cross stops the save.
 *
 * Besides what Reddit keeps itself, the viewer shows pictures and videos from the
 * sites listed in the `hosts` folder (Redgifs, Imgur, Streamable, Giphy, Tenor and
 * plain video files); see [showHosted].
 *
 * A YouTube video (when Settings says "Inside Ember") is played by YouTube's own small
 * player on the same glass; see [showTube]. YouTube does not allow anything to lie over
 * its player or to take touches from it, so there the cross and the button "Open in
 * YouTube app" stand beside it and always show, only the phone's own bars come and go,
 * and a swipe closes the viewer when it starts anywhere but on the player.
 *
 * Nothing underneath is touched while it is open, so closing it leaves the feed or
 * the comments exactly where they were.
 */
class MediaViewer(
    private val activity: AppCompatActivity,
    private val root: FrameLayout,
    private val prefs: SharedPreferences,
    private var theme: Theme,
    private val listener: Listener
) {

    interface Listener {
        /** The viewer has closed, for whatever reason. */
        fun onViewerClosed()

        /** Every address of a video that was only guessed has failed. Called at most once per token. */
        fun onViewerNeedsBetterSource(token: Int)

        /** "Open in browser" was pressed on the failure screen. */
        fun onViewerOpenLink(url: String)

        /** This YouTube address belongs in the YouTube app now: you asked for that, or it cannot be played here. */
        fun onViewerOpenYouTube(url: String)

        /** A line for the diagnostics diary. */
        fun onViewerNote(text: String)
    }

    /** One page of what the viewer shows: a picture or a video. */
    sealed interface Slide

    /** `src` is shown first; `full` is the original, fetched when you zoom in and when you download. */
    data class Picture(val src: String, val full: String, val width: Int, val height: Int) : Slide

    /**
     * The addresses of one video, best first: streaming with sound (hls, dash), then
     * a plain file (mp4), then a second plain file for the same video (other).
     *
     * `loops` marks a silent, GIF-like clip: it leaves other sound on the phone alone.
     * `repeats` says it starts again when it ends. `guessed` means the addresses were
     * worked out from a Reddit post's link, so Reddit is asked if none of them plays.
     * `gif` is the same clip as a GIF, shown as a picture if no address plays at all.
     */
    data class Video(
        val hls: String?,
        val dash: String?,
        val mp4: String?,
        val width: Int,
        val height: Int,
        val loops: Boolean,
        val guessed: Boolean,
        val repeats: Boolean = loops,
        val other: String? = null,
        val gif: String? = null
    ) : Slide

    private val frame: ViewerDragLayout
    private val backdrop: View
    private val glass: ImageView
    private val tint: View
    private val content: View
    private val thumb: ImageView
    private val pager: ViewPager2
    private val videoHolder: FrameLayout
    private val spinner: ProgressBar
    private val failure: View
    private val failureText: TextView
    private val failureButton: MaterialButton
    private val topBar: View
    private val closeButton: ImageView
    private val counter: TextView
    private val downloadBox: View
    private val downloadButton: ImageView
    private val downloadBusy: ProgressBar
    private val downloadRing: View
    private val downloadCancel: ImageView
    private val downloadStatus: TextView
    private val controls: View
    private val pill: View
    private val playButton: ImageView
    private val seek: SeekBar
    private val timeText: TextView
    private val muteButton: ImageView

    private val main = Handler(Looper.getMainLooper())
    private val density = activity.resources.displayMetrics.density
    private val userAgent: String = runCatching { WebSettings.getDefaultUserAgent(activity) }.getOrDefault("Mozilla/5.0 (Linux; Android) Ember")

    /** One client for pictures, downloads and the other sites. Every request carries the WebView's own browser name. */
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            chain.proceed(chain.request().newBuilder().header("User-Agent", userAgent).build())
        }
        .build()

    private val imageLoader: ImageLoader by lazy {
        ImageLoader.Builder(activity.applicationContext)
            .okHttpClient(client)
            .components {
                // Moving pictures: GIFs and animated WebP.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) add(ImageDecoderDecoder.Factory()) else add(GifDecoder.Factory())
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(File(activity.cacheDir, "viewer-images"))
                    .maxSizeBytes(IMAGE_CACHE_BYTES)
                    .build()
            }
            // A picture's address never changes what it shows, so a saved copy is always good.
            .respectCacheHeaders(false)
            .build()
    }

    private val saver = MediaSaver(activity.applicationContext, client)
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()

    /** Asks the other sites where their files are. Two at once at most, away from the main thread. */
    private val hostWorker: ExecutorService = Executors.newFixedThreadPool(2)
    /** The small pictures inside comments are looked up one at a time, apart, so a tap never waits behind them. */
    private val inlineWorker: ExecutorService = Executors.newSingleThreadExecutor()
    private val hostCache = HostCache({ SystemClock.elapsedRealtime() })
    /** Per site: when it was last asked gently, and until when it is left alone after a "slow down". */
    private val hostTimes = HashMap<String, Long>()
    private val hostRests = HashMap<String, Long>()

    /** What a site needs remembered between videos (the Redgifs visitor's pass), kept with the app's settings. */
    private val hostWeb = HostWeb(client.newBuilder().callTimeout(HOST_CALL_SECONDS, TimeUnit.SECONDS).build(), object : HostMemory {
        override fun read(key: String): String? = prefs.getString(PREF_HOST + key, null)
        override fun write(key: String, value: String?) {
            prefs.edit().apply { if (value == null) remove(PREF_HOST + key) else putString(PREF_HOST + key, value) }.apply()
        }
    })

    /** Only needed before Android 10, where saving to the gallery takes a permission. */
    private val askToSave = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startSave() else toast("Ember needs that permission to save files.")
    }

    /** The token of what is open, or 0 while the viewer is closed. */
    private var openToken = 0

    /**
     * Counts the times the viewer has been opened and closed. A page's own numbers start
     * again from one in every page, so an answer that comes back late is matched against
     * this, never against the page's number alone.
     */
    private var session = 0
    private var link = ""
    private var destroyed = false

    /**
     * The save under way, or null when there is none. Only one save runs at a time.
     * It carries on when the viewer is closed or you swipe to another page (its
     * message still comes when it ends, and the ring is back if the viewer is opened
     * again meanwhile); it is stopped when the app itself is shut.
     */
    private var saveJob: MediaSaver.Job? = null

    /** How far the save under way has got, as last reported. Null until it first says. */
    private var saveProgress: MediaSaver.Progress? = null

    private val saving: Boolean get() = saveJob != null

    /** The ring that fills as a download arrives, in the theme's colours. */
    private val ring = RingDrawable(2.5f * density)

    /** Are the buttons and controls meant to be showing? A tap turns this over. */
    private var barsShown = true

    /**
     * Hides and shows the phone's own status bar and navigation bar. (On Android 11
     * and later this is Android's own control for them; before that, the same thing
     * done with the older "system UI" switches on the window.)
     */
    private val phoneBars: WindowInsetsControllerCompat by lazy {
        WindowCompat.getInsetsController(activity.window, activity.window.decorView)
    }

    /** The viewer has hidden the phone's bars, and has not yet shown them again. */
    private var phoneBarsHidden = false

    /** How the phone's bars came back before the viewer first hid them, to be put back on closing. Null while untouched. */
    private var phoneBarsBehaviour: Int? = null

    /** After a close, the app keeps the bars' room until this moment (see [keepsBarRoom]). */
    private var barRoomUntil = 0L

    /** The viewer listens for the app's window getting the phone's attention back (see [watchFocus]). */
    private var watchingFocus = false

    /** The frosted glass now showing, and a count that tells one opening's glass from the next. */
    private var glassPicture: Bitmap? = null
    private var glassRun = 0

    /** The pages of the gallery (a single picture is a gallery of one). Empty for a video shown by itself. */
    private var slides: List<Slide> = emptyList()
    private val holders = ArrayList<Page>()
    private var thumbRequest: Disposable? = null

    /** The video that is playing or about to, and the gallery page it plays in (null for a video by itself). */
    private var video: Video? = null
    private var videoPage: VideoPage? = null
    private var player: ExoPlayer? = null
    private var playerView: PlayerView? = null
    private var playerHost: FrameLayout? = null
    private var sources: List<Pair<String, String?>> = emptyList()
    private var sourceIndex = 0
    private var askedForBetter = false
    private var scrubbing = false
    private var hasAudio = true

    /** Is the app on screen? A video never starts, or starts again, while it is not. */
    private var resumed = true

    /** You pressed pause. Moving on to another address for the same video keeps it paused. */
    private var userPaused = false

    /**
     * This clip is meant to be silent (a GIF kept as a video). Should its file have a
     * sound track all the same, it starts muted, so that it never stops other sound by
     * itself; the mute button then turns it on.
     */
    private var quiet = false

    /** When the video has the phone's sound. The player itself is told to leave that alone. */
    private val sound = SoundKeeper(object : SoundKeeper.Door {
        override fun take(): Boolean {
            val given = audioManager.requestAudioFocus(soundRequest) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
            listener.onViewerNote(if (given) "sound: taken for a while" else "sound: Android did not give it")
            return given
        }

        override fun handBack(why: String) {
            audioManager.abandonAudioFocusRequest(soundRequest)
            listener.onViewerNote("sound: handed back ($why)")
        }

        override fun setAudible(audible: Boolean) {
            player?.volume = if (audible) 1f else 0f
        }

        override fun pauseVideo(refused: Boolean) {
            userPaused = true
            player?.pause()
            showPlayState()
            if (refused) toast("Another app has the sound now. Mute the video to watch it without.")
        }
    })

    /** When the video may be seen, and in what shape: never in a wrong one, not even for one frame. */
    private val shape = VideoShape(object : VideoShape.Door {
        @OptIn(UnstableApi::class)
        override fun fit(ratio: Float) {
            playerView?.findViewById<AspectRatioFrameLayout>(androidx.media3.ui.R.id.exo_content_frame)?.setAspectRatio(ratio)
        }

        @OptIn(UnstableApi::class)
        override fun show(visible: Boolean) {
            // See-through rather than taken away: a view that is not there at all gets no
            // frames, and the first one is what is being waited for.
            playerView?.videoSurfaceView?.alpha = if (visible) 1f else 0f
            // The thumbnail stands in until this very moment.
            if (visible) thumb.isVisible = false
        }

        override fun note(text: String) = listener.onViewerNote(text)
    })

    // ---- YouTube's player (see showTube)

    /** Room for the player itself, and under or beside it for its button. Both move with a swipe, like a picture. */
    private val tubeArea = FrameLayout(activity)
    private val tubeFoot = FrameLayout(activity)
    private val tubeButton = TextView(activity)

    /** What the player's own full screen button fills: over everything, the cross included. */
    private val wholeScreen = FrameLayout(activity)
    private var tube: TubePlayer? = null
    private var tubeLink: TubeLink? = null
    private var tubePlaying = false

    /** The YouTube video the failure message is about, if it is about one. */
    private var failedTube: TubeLink? = null

    /** The room the phone's bars take when showing: left, top, right, bottom. */
    private val barRoom = IntArray(4)

    /** Lets what was playing in another app carry on after a YouTube video (see [CarryOn]). */
    private val carryOn = CarryOn(object : CarryOn.Door {
        override fun somethingPlaying(): Boolean = audioManager.isMusicActive
        override fun inCall(): Boolean = audioManager.mode != AudioManager.MODE_NORMAL
        override fun later(delay: Long, run: () -> Unit) {
            main.postDelayed({ if (!destroyed) run() }, delay)
        }

        override fun pressPlay() {
            for (action in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
                audioManager.dispatchMediaKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_MEDIA_PLAY))
            }
        }

        override fun note(text: String) = listener.onViewerNote(text)
    })

    private val audioManager: AudioManager = activity.getSystemService(AudioManager::class.java)

    /**
     * "For a while" (GAIN_TRANSIENT) is what lets the app that had the sound carry on
     * afterwards. Asked for with the plain GAIN, as the player does by itself and as
     * Ember did up to 1.28, it counts as taken for good, and that app is never told.
     */
    private val soundRequest: AudioFocusRequest by lazy {
        AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(
                android.media.AudioAttributes.Builder()
                    .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_MOVIE)
                    .build()
            )
            .setOnAudioFocusChangeListener({ change ->
                when (change) {
                    AudioManager.AUDIOFOCUS_LOSS -> sound.taken(forGood = true)
                    AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> sound.taken(forGood = false)
                    AudioManager.AUDIOFOCUS_GAIN -> sound.returned()
                    // (For a short sound over it, such as a notification, Android itself turns the video down.)
                    else -> Unit
                }
            }, main)
            .build()
    }

    val isOpen: Boolean get() = openToken != 0

    /**
     * While this is true, the app lays itself out as if the phone's bars were showing,
     * even if the viewer has hidden them: the room they take is kept, so nothing on
     * the screen behind the viewer (the page, the menu, Settings) moves or is laid
     * out again, and the viewer's own buttons stay put. It stays true for a moment
     * after the viewer closes, while the bars come back.
     */
    val keepsBarRoom: Boolean get() = isOpen || SystemClock.uptimeMillis() < barRoomUntil

    /** What picture files to ask for. AVIF only where the phone can read it (Android 12 and later). */
    private val pictureAccept: String =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) MediaSaver.IMAGE_ACCEPT
        else MediaSaver.IMAGE_ACCEPT.replace("image/avif,", "")

    /**
     * The most memory the full-size copy of a zoomed picture may take (see
     * [SharpDecoder]). Phones with little memory get less.
     */
    private val sharpBytes: Long by lazy {
        val manager = activity.getSystemService(ActivityManager::class.java)
        when {
            manager == null -> SHARP_BYTES_SOME
            manager.isLowRamDevice -> SHARP_BYTES_FEW
            manager.memoryClass < 192 -> SHARP_BYTES_SOME
            else -> SHARP_BYTES
        }
    }

    /** The longest side of the full-size copy (see [SharpDecoder] for why Android 8 is different). */
    private val sharpSide: Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) SHARP_SIDE else MAX_PICTURE_PX

    init {
        LayoutInflater.from(activity).inflate(R.layout.viewer, root, true)
        frame = find(R.id.viewer_frame)
        backdrop = find(R.id.viewer_backdrop)
        glass = find(R.id.viewer_glass)
        tint = find(R.id.viewer_tint)
        content = find(R.id.viewer_content)
        thumb = find(R.id.viewer_thumb)
        pager = find(R.id.viewer_pager)
        videoHolder = find(R.id.viewer_video)
        spinner = find(R.id.viewer_spinner)
        failure = find(R.id.viewer_failure)
        failureText = find(R.id.viewer_failure_text)
        failureButton = find(R.id.viewer_failure_open)
        topBar = find(R.id.viewer_top)
        closeButton = find(R.id.viewer_close)
        counter = find(R.id.viewer_counter)
        downloadBox = find(R.id.viewer_download_box)
        downloadButton = find(R.id.viewer_download)
        downloadBusy = find(R.id.viewer_download_busy)
        downloadRing = find(R.id.viewer_download_ring)
        downloadCancel = find(R.id.viewer_download_cancel)
        downloadStatus = find(R.id.viewer_download_status)
        controls = find(R.id.viewer_controls)
        pill = find(R.id.viewer_controls_pill)
        playButton = find(R.id.viewer_play)
        seek = find(R.id.viewer_seek)
        timeText = find(R.id.viewer_time)
        muteButton = find(R.id.viewer_mute)

        setUpTubeViews()
        root.background = null
        root.visibility = View.GONE
        downloadRing.background = ring
        applyTheme(theme)
        // The phone's volume keys change the media volume while Ember is in front.
        activity.volumeControlStream = AudioManager.STREAM_MUSIC
        reachUnderCutout()
        // Turning the phone round (the app is not started again for that): the phone's
        // bars are put back in step with the viewer's own once it has settled.
        activity.addOnConfigurationChangedListener { _ -> if (isOpen) main.post { matchPhoneBars() } }

        frame.content = content
        frame.canStartAt = { x, y -> mayDragFrom(x, y) }
        frame.onProgress = { progress ->
            // The glass fades as the picture is pulled away, and the screen behind shows through.
            backdrop.alpha = (1f - progress).coerceIn(0f, 1f)
            if (barsShown || tube != null) {
                val barAlpha = (1f - progress * 3f).coerceIn(0f, 1f)
                for (bar in listOf(topBar, controls)) {
                    bar.animate().cancel()
                    bar.alpha = barAlpha
                    bar.translationY = 0f
                }
            }
        }
        frame.onDismissed = { closeNow(notify = true) }
        frame.onTap = { toggleBars() }
        // Any touch puts off the moment a video's controls fade away by themselves.
        frame.onDown = { hideBarsLater() }
        // A zoomed-in picture's side of the rule for swiping past its edges.
        frame.gate = object : ViewerDragLayout.Gate {
            override fun waysOut(x: Float, y: Float): Int? {
                if (onButtons(x, y)) return null
                val page = pictureOnScreen() ?: return null
                if (!page.zoomed) return null
                var ways = page.zoom.waysOut()
                // Sideways only where there is a picture to go to. A finger moving right
                // brings the one before (the one after, in a right-to-left language).
                val position = pager.currentItem
                val before = position > 0
                val after = position < slides.size - 1
                val rtl = pager.layoutDirection == View.LAYOUT_DIRECTION_RTL
                if (!(if (rtl) after else before)) ways = ways and ViewerDragLayout.RIGHT.inv()
                if (!(if (rtl) before else after)) ways = ways and ViewerDragLayout.LEFT.inv()
                return ways
            }

            override fun keep() {
                pictureOnScreen()?.zoom?.keepTouch()
            }

            override fun letGo() {
                pictureOnScreen()?.zoom?.letGo()
            }
        }

        closeButton.setOnClickListener { closeNow(notify = true) }
        downloadButton.setOnClickListener { onDownloadPressed() }
        downloadCancel.setOnClickListener { cancelSave() }
        failureButton.setOnClickListener { failedTube?.let { leaveForYouTube(it, it.start) } ?: openLinkOutside() }

        pager.offscreenPageLimit = 1
        pager.registerOnPageChangeCallback(object : ViewPager2.OnPageChangeCallback() {
            override fun onPageSelected(position: Int) {
                showCounter(position)
                // The turning circle belongs to the page on screen, whichever arrived first.
                val shown = holders.firstOrNull { it.bindingAdapterPosition == position }
                if (shown != null) {
                    spinner.isVisible = !shown.settled
                    if (shown.settled) thumb.isVisible = false
                }
                // A picture you have swiped away from goes back to fitted: at once if the
                // page was changed without a swipe, or else as soon as the swipe has come
                // to rest, so that it does not jump while still sliding off the screen.
                if (pager.scrollState == ViewPager2.SCROLL_STATE_IDLE) fitOtherPages()
                pager.isUserInputEnabled = true
                // A video on the page you left stops; one on the page you came to starts.
                playCurrentPage()
                showDownload()
            }

            override fun onPageScrollStateChanged(state: Int) {
                if (state == ViewPager2.SCROLL_STATE_IDLE) fitOtherPages()
            }
        })

        playButton.setOnClickListener { onPlayPressed() }
        muteButton.setOnClickListener {
            val muted = !isMuted()
            quiet = false
            prefs.edit().putBoolean(PREF_MUTED, muted).apply()
            applyMute()
        }
        seek.setOnSeekBarChangeListener(object : SeekBar.OnSeekBarChangeListener {
            override fun onProgressChanged(bar: SeekBar, progress: Int, fromUser: Boolean) {
                if (!fromUser) return
                val current = player ?: return
                val length = current.duration
                if (length <= 0) return
                val target = length * progress / SEEK_STEPS
                current.seekTo(target)
                showTime(target, length)
            }

            override fun onStartTrackingTouch(bar: SeekBar) {
                scrubbing = true
                main.removeCallbacks(hideBars)
            }

            override fun onStopTrackingTouch(bar: SeekBar) {
                scrubbing = false
                hideBarsLater()
            }
        })
    }

    /** A view from the viewer's own layout. */
    private fun <T : View> find(id: Int): T =
        root.findViewById<T>(id) ?: error("the viewer layout is missing a view")

    // ------------------------------------------------------------- opening

    /** Shows the viewer at once: the glass, a turning circle, and the post's thumbnail as a soft stand-in. */
    fun openLoading(token: Int, thumb: String?, link: String) {
        if (destroyed || token == 0) return
        val wasOpen = isOpen
        if (wasOpen) clearMedia()
        openToken = token
        session++
        this.link = link
        askedForBetter = false

        frame.reset()
        backdrop.alpha = 1f
        setBars(true, animate = false)
        showCounter(0)
        failure.isVisible = false
        spinner.isVisible = true
        showDownload()

        this.thumb.setImageDrawable(null)
        this.thumb.isVisible = false
        if (thumb != null && thumb.startsWith("https://")) {
            thumbRequest = imageLoader.enqueue(
                ImageRequest.Builder(activity)
                    .data(thumb)
                    .setHeader("Accept", pictureAccept)
                    .size(256, 256)
                    .target(onSuccess = { drawable ->
                        // Only while still waiting for the real thing.
                        if (openToken == token && spinner.isVisible && !failure.isVisible) {
                            this.thumb.setImageDrawable(drawable)
                            this.thumb.isVisible = true
                        }
                    })
                    .build()
            )
        }

        // Opened over the app (not over an earlier picture in the viewer itself): the
        // glass is made from what is on screen at this moment.
        if (!wasOpen) appear()
        root.bringToFront()
    }

    /**
     * Brings the viewer onto the screen. The screen behind is copied and blurred
     * first, which takes a frame or two, and the viewer then fades in over about a
     * seventh of a second. Should the copy be slow or fail, the viewer does not
     * wait for it: it fades in on the theme's plain background colour, and the glass
     * is laid in behind when (if) it arrives.
     */
    private fun appear() {
        watchFocus()
        root.animate().cancel()
        dropGlass()
        val run = ++glassRun
        root.alpha = 0f
        root.visibility = View.VISIBLE
        var started = false
        fun fadeIn() {
            if (started || run != glassRun || !isOpen) return
            started = true
            root.animate().alpha(1f).setDuration(FADE_IN_MS).start()
        }
        if (theme.plainViewer) {
            fadeIn()
            return
        }
        val asked = SystemClock.elapsedRealtime()
        Frost.capture(activity, main) { picture ->
            if (run != glassRun || !isOpen || destroyed) {
                picture?.recycle()
                return@capture
            }
            if (picture == null) {
                listener.onViewerNote("the screen could not be copied for the viewer's glass; plain background used")
            } else {
                glassPicture = picture
                glass.setImageBitmap(picture)
                glass.animate().cancel()
                glass.isVisible = true
                if (started) {
                    // The viewer is already on screen with a plain background.
                    glass.alpha = 0f
                    glass.animate().alpha(1f).setDuration(180).start()
                    listener.onViewerNote("viewer glass was late: ${SystemClock.elapsedRealtime() - asked} ms")
                } else {
                    glass.alpha = 1f
                }
            }
            fadeIn()
        }
        main.postDelayed({ fadeIn() }, GLASS_WAIT_MS)
    }

    private fun dropGlass() {
        glass.animate().cancel()
        glass.setImageDrawable(null)
        glass.isVisible = false
        glassPicture?.recycle()
        glassPicture = null
    }

    /** Shows one picture, or a gallery starting at picture number `start` (counting from 0). */
    fun showPictures(token: Int, pictures: List<Picture>, start: Int) = showSlides(token, pictures, start)

    /** Shows a gallery that may mix pictures and videos. A single video is simply played. */
    fun showSlides(token: Int, items: List<Slide>, start: Int) {
        if (destroyed || token != openToken || token == 0) return
        val usable = items.filter {
            when (it) {
                is Picture -> it.src.startsWith("https://") && it.full.startsWith("https://")
                is Video -> sourcesOf(it).isNotEmpty()
            }
        }
        if (usable.isEmpty()) {
            fail(token)
            return
        }
        val only = usable.singleOrNull()
        if (only is Video) {
            showVideo(token, only)
            return
        }
        stopVideo()
        videoHolder.isVisible = false
        for (holder in holders) holder.clear()
        holders.clear()
        slides = usable
        failure.isVisible = false
        val first = start.coerceIn(0, usable.size - 1)
        pager.adapter = SlideAdapter()
        pager.setCurrentItem(first, false)
        pager.isUserInputEnabled = true
        pager.isVisible = true
        showCounter(first)
        showDownload()
        setBars(barsShown, animate = false)
    }

    /** Plays a video by itself. May be called again for the same token with better addresses. */
    fun showVideo(token: Int, video: Video) {
        if (destroyed || token != openToken || token == 0) return
        if (sourcesOf(video).isEmpty()) {
            fail(token)
            return
        }
        stopVideo()
        pager.adapter = null
        for (holder in holders) holder.clear()
        holders.clear()
        pager.isVisible = false
        slides = emptyList()
        failure.isVisible = false
        showCounter(0)
        videoHolder.isVisible = true
        play(video, videoHolder)
    }

    // ------------------------------------------------------------ YouTube

    private fun setUpTubeViews() {
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        val room = content as FrameLayout
        tubeButton.text = "Open in YouTube app"
        tubeButton.gravity = Gravity.CENTER
        tubeButton.isClickable = true
        tubeButton.isFocusable = true
        tubeButton.setOnClickListener {
            val link = tubeLink ?: return@setOnClickListener
            val player = tube ?: return@setOnClickListener
            // On from where it is here.
            player.whereNow { at -> if (tube === player) leaveForYouTube(link, at) }
        }
        tubeFoot.addView(tubeButton, FrameLayout.LayoutParams(wrap, wrap, Gravity.CENTER))
        tubeArea.visibility = View.GONE
        tubeFoot.visibility = View.GONE
        room.addView(tubeArea, FrameLayout.LayoutParams(fill, fill))
        room.addView(tubeFoot, FrameLayout.LayoutParams(fill, wrap))
        wholeScreen.setBackgroundColor(Color.BLACK)
        wholeScreen.isClickable = true
        wholeScreen.visibility = View.GONE
        root.addView(wholeScreen, FrameLayout.LayoutParams(fill, fill))
        // The phone was turned, or the app's window was made larger or smaller.
        frame.addOnLayoutChangeListener { _, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom ->
            if (tube != null && (right - left != oldRight - oldLeft || bottom - top != oldBottom - oldTop)) {
                main.post { if (!layTube()) tubeHasNoRoom() }
            }
        }
    }

    /** Where everything goes for a YouTube video on the screen as it is now, or null when it is too small for one. */
    private fun tubePlan(link: TubeLink): TubeLayout.Plan? {
        // (Before the viewer is first shown it has no size of its own; it fills what it is in.)
        val around = (if (frame.width > 0 && root.isVisible) frame else root.parent as? View) ?: return null
        return TubeLayout.plan(
            around.width / density, around.height / density,
            barRoom[0] / density, barRoom[1] / density, barRoom[2] / density, barRoom[3] / density, link.tall
        )
    }

    /** Is there room for YouTube's player? It may not be smaller than YouTube says. */
    fun hasRoomFor(link: TubeLink): Boolean = tubePlan(link) != null

    /**
     * Plays a YouTube video in YouTube's own player (see [TubePlayer]), set out as
     * [TubeLayout] says. Nothing of YouTube is loaded before this is called. Should the
     * player not come, or YouTube not allow the video here, one line says so and the
     * video opens in the YouTube app. False when it cannot even be tried.
     */
    fun showTube(token: Int, link: TubeLink): Boolean {
        if (destroyed || token != openToken || token == 0) return false
        if (!hasRoomFor(link)) return false
        stopVideo()
        closeTube()
        pager.adapter = null
        for (holder in holders) holder.clear()
        holders.clear()
        pager.isVisible = false
        videoHolder.isVisible = false
        slides = emptyList()
        failure.isVisible = false
        failedTube = null
        carryOn.opened()
        spinner.isVisible = true
        tubeLink = link
        val player = TubePlayer(activity, tubeArea, wholeScreen, link, tubeListener)
        tube = player
        showCounter(0)
        showDownload()
        topBar.layoutParams = topBar.layoutParams.apply { width = ViewGroup.LayoutParams.WRAP_CONTENT }
        layTube()
        tubeArea.isVisible = true
        tubeFoot.isVisible = true
        setBars(barsShown, animate = false)
        player.start()
        return true
    }

    /** Puts the player, its button and what stands in for it in their places. False when there is no room. */
    private fun layTube(): Boolean {
        val link = tubeLink ?: return true
        val plan = tubePlan(link) ?: return false
        fun px(dp: Float) = (dp * density).toInt()
        fun place(view: View, box: TubeLayout.Box) {
            // (From the left, whichever way the phone's language runs.)
            view.layoutParams = FrameLayout.LayoutParams(px(box.width), px(box.height), Gravity.TOP or Gravity.LEFT).apply {
                leftMargin = px(box.left)
                topMargin = px(box.top)
            }
        }
        place(tubeArea, plan.player)
        place(thumb, plan.player)
        place(tubeFoot, plan.button)
        val side = (44 * density).toInt()
        spinner.layoutParams = FrameLayout.LayoutParams(side, side, Gravity.TOP or Gravity.LEFT).apply {
            leftMargin = px(plan.player.left + plan.player.width / 2) - side / 2
            topMargin = px(plan.player.top + plan.player.height / 2) - side / 2
        }
        val beside = plan.way == TubeLayout.Way.SIDES
        tubeButton.maxLines = if (beside) 4 else 1
        // Beside the player there is only so much room, however large the phone's letters are.
        val letters = activity.resources.configuration.fontScale.coerceAtMost(if (beside) 1.15f else 1.6f)
        tubeButton.setTextSize(android.util.TypedValue.COMPLEX_UNIT_DIP, (if (beside) 12.5f else 14f) * letters)
        val across = (if (beside) 10 else 20) * density
        val down = (if (beside) 10 else 0) * density
        tubeButton.setPadding(across.toInt(), down.toInt(), across.toInt(), down.toInt())
        tubeButton.minimumHeight = (44 * density).toInt()
        val along = when (plan.way) {
            TubeLayout.Way.ROW -> Gravity.RIGHT or Gravity.CENTER_VERTICAL
            else -> Gravity.CENTER
        }
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        tubeButton.layoutParams = FrameLayout.LayoutParams(wrap, wrap, along).apply {
            if (beside) setMargins((4 * density).toInt(), 0, (4 * density).toInt(), 0)
        }
        return true
    }

    private fun tubeHasNoRoom() {
        val link = tubeLink ?: return
        listener.onViewerNote("YouTube: the window became too small for the player")
        tubeFailed(link, "There is no room here for YouTube's player.")
    }

    private val tubeListener = object : TubePlayer.Listener {
        override fun onTubeReady() {
            spinner.isVisible = false
            thumb.isVisible = false
            listener.onViewerNote("YouTube: the player is ready")
        }

        override fun onTubePlaying() {
            if (!tubePlaying) listener.onViewerNote("YouTube: playing")
            tubePlaying = true
            root.keepScreenOn = true
            carryOn.playing()
            hideBarsLater()
        }

        override fun onTubeStopped(ended: Boolean) {
            tubePlaying = false
            root.keepScreenOn = false
            main.removeCallbacks(hideBars)
            if (ended) carryOn.over("the video ended")
            if (!barsShown) setBars(true, animate = true)
        }

        override fun onTubeWholeScreen(on: Boolean) = matchPhoneBars()

        override fun onTubeLink(uri: Uri) {
            // Something in the player was tapped that leads to YouTube or to an advertiser.
            carryOn.dropped()
            tube?.pause()
            listener.onViewerOpenYouTube(uri.toString())
        }

        override fun onTubeFailed(words: String, detail: String, hasPlayed: Boolean) {
            val link = tubeLink ?: return
            if (hasPlayed || !resumed) {
                // It was playing, or Ember is not on the screen: you are not sent away without asking.
                listener.onViewerNote("$detail; said so in the viewer")
                tubeFailed(link, words)
                return
            }
            listener.onViewerNote("$detail; opened in the YouTube app instead")
            toast("$words Opening it in YouTube.")
            leaveForYouTube(link, link.start)
        }

        override fun onTubeNote(text: String) = listener.onViewerNote(text)
    }

    private fun tubeFailed(link: TubeLink, words: String) {
        showFailure(words)
        failedTube = link
        failureButton.text = "Open in YouTube app"
    }

    /** The viewer closes and the video goes on in the YouTube app (or the browser, when there is none). */
    private fun leaveForYouTube(link: TubeLink, at: Int) {
        carryOn.dropped()
        closeNow(notify = true)
        listener.onViewerOpenYouTube(link.address(at))
    }

    /** Lets go of YouTube's player, and gives the viewer's own parts their usual places back. */
    private fun closeTube() {
        tubeLink = null
        tubePlaying = false
        val player = tube ?: return
        // (First, so that leaving its full screen brings the phone's bars back.)
        tube = null
        player.close()
        tubeArea.removeAllViews()
        tubeArea.visibility = View.GONE
        tubeFoot.visibility = View.GONE
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        val side = (44 * density).toInt()
        thumb.layoutParams = FrameLayout.LayoutParams(fill, fill)
        spinner.layoutParams = FrameLayout.LayoutParams(side, side, Gravity.CENTER)
        topBar.layoutParams = topBar.layoutParams.apply { width = fill }
        root.keepScreenOn = false
    }

    /**
     * Shows what a link to another site holds (see the `hosts` folder). The site is
     * asked away from the main thread; the viewer shows its turning circle meanwhile.
     * False when no site in the list takes this address, in which case nothing happens.
     */
    fun showHosted(token: Int, address: String): Boolean {
        if (destroyed || token != openToken || token == 0) return false
        val (host, url) = MediaHosts.forAddress(address) ?: return false
        val asked = SystemClock.elapsedRealtime()
        val mine = session
        // Whatever the site does, the wait ends: after this long the viewer says so and
        // offers the browser, and an answer that comes later still is left alone.
        var answered = false
        main.postDelayed({
            if (answered || destroyed || mine != session) return@postDelayed
            answered = true
            listener.onViewerNote("${host.name}: no answer in ${HOST_WAIT_MS / 1000} s")
            showFailure("${host.name} is taking too long to answer.")
        }, HOST_WAIT_MS)
        hostWorker.execute {
            val answer = askHost(host, url, gently = false)
            val found = answer.found
            val problem = answer.problem
            main.post {
                if (answered || destroyed || mine != session || token != openToken) return@post
                answered = true
                val took = SystemClock.elapsedRealtime() - asked
                val items = found?.items
                if (answer.remembered) listener.onViewerNote("${host.name}: answer remembered from a moment ago")
                if (items != null) {
                    found?.notes?.forEach { listener.onViewerNote(it) }
                    listener.onViewerNote("${host.name}: ${items.size} item(s) found in $took ms")
                    showSlides(token, items.map { slideOf(it) }, 0)
                } else {
                    listener.onViewerNote("${problem?.detail ?: host.name} ($took ms)")
                    showFailure(problem?.words ?: "This cannot be shown here.")
                }
            }
        }
        return true
    }

    private class HostAnswered(val found: Hosted?, val problem: HostProblem?, val remembered: Boolean)

    /**
     * Asks a site what a link holds, or recalls what it said a short while ago (see
     * [HostCache]). Blocks: call it on [hostWorker]. `gently` is for the small
     * pictures inside comments, which are asked for as you scroll: those wait their
     * turn so one site is never asked more than about three times a second, and are
     * not asked at all for ten minutes after that site says "slow down".
     */
    private fun askHost(host: MediaHost, url: HttpUrl, gently: Boolean): HostAnswered {
        val address = url.toString()
        hostCache.get(address)?.let { return HostAnswered(it.found, it.problem, true) }
        if (gently) {
            val wait = synchronized(hostTimes) {
                val now = SystemClock.elapsedRealtime()
                val restUntil = hostRests[host.name] ?: 0L
                if (now < restUntil) return HostAnswered(null, HostProblem("", "${host.name}: resting after being told to slow down", lasting = false), false)
                val next = maxOf(now, (hostTimes[host.name] ?: 0L) + HOST_GAP_MS)
                hostTimes[host.name] = next
                next - now
            }
            if (wait > 0) runCatching { Thread.sleep(wait) }
            // Another request for the same link may have been answered while this one waited.
            hostCache.get(address)?.let { return HostAnswered(it.found, it.problem, true) }
        }
        var found: Hosted? = null
        var problem: HostProblem? = null
        try {
            found = host.find(url, hostWeb)
        } catch (e: HostProblem) {
            problem = e
        } catch (e: Exception) {
            problem = HostProblem(
                "${host.name} answered in a way Ember did not understand. The site may have changed.",
                "${host.name}: ${e.javaClass.simpleName}"
            )
        }
        if (problem?.detail?.endsWith("http 429") == true) {
            synchronized(hostTimes) { hostRests[host.name] = SystemClock.elapsedRealtime() + HOST_REST_MS }
        }
        hostCache.put(host, address, found, problem)
        return HostAnswered(found, problem, false)
    }

    /**
     * For a picture or GIF shown small inside a comment: what does this link hold?
     * The answer comes on the main thread. False when no site in the list takes the
     * address. Nothing is shown by this; the viewer stays as it is.
     */
    fun findHosted(address: String, done: (Hosted?, HostProblem?) -> Unit): Boolean {
        if (destroyed) return false
        val (host, url) = MediaHosts.forAddress(address) ?: return false
        inlineWorker.execute {
            val answer = askHost(host, url, gently = true)
            main.post { if (!destroyed) done(answer.found, answer.problem) }
        }
        return true
    }

    private fun slideOf(item: HostedItem): Slide = when (item) {
        is HostedPicture -> Picture(item.src, item.full, 0, 0)
        is HostedClip -> Video(
            hls = null, dash = null, mp4 = item.mp4, width = 0, height = 0,
            loops = item.silent, guessed = false, repeats = item.repeats, other = item.other, gif = item.gif
        )
    }

    /** Nothing playable was found: say so, and offer the browser. */
    fun fail(token: Int) {
        if (destroyed || token != openToken || token == 0) return
        showFailure("This cannot be shown here.")
    }

    /** The whole viewer gives way to a message and an "Open in browser" button. Never a blank screen. */
    private fun showFailure(text: String) {
        stopVideo()
        closeTube()
        failedTube = null
        failureButton.text = "Open in browser"
        videoHolder.isVisible = false
        pager.adapter = null
        for (holder in holders) holder.clear()
        holders.clear()
        pager.isVisible = false
        slides = emptyList()
        thumb.isVisible = false
        spinner.isVisible = false
        showCounter(0)
        failureText.text = text
        failure.isVisible = true
        showDownload()
        setBars(true, animate = false)
    }

    /** "Open in browser": the viewer closes and the link goes to whichever app takes it. */
    private fun openLinkOutside() {
        val address = link
        closeNow(notify = true)
        if (address.startsWith("https://")) listener.onViewerOpenLink(address)
    }

    // -------------------------------------------------------------- closing

    /** Closes the viewer at once. */
    fun close() {
        closeNow(notify = true)
    }

    /** Back was pressed. True when the viewer was open (and is now closed). */
    fun onBackPressed(): Boolean {
        if (!isOpen) return false
        // Out of YouTube's full screen first, back to its place in the viewer.
        if (tube?.leaveWholeScreen() == true) return true
        closeNow(notify = true)
        return true
    }

    private fun closeNow(notify: Boolean) {
        if (!isOpen) return
        if (tube != null || failedTube != null) carryOn.over("the video was closed")
        openToken = 0
        session++
        glassRun++
        clearMedia()
        root.animate().cancel()
        root.visibility = View.GONE
        root.keepScreenOn = false
        frame.reset()
        dropGlass()
        // However it closes (the cross, Back, a swipe, "Open in browser", the app being
        // shut), the phone's bars are back as the rest of the app has them.
        giveBackPhoneBars()
        if (notify && !destroyed) listener.onViewerClosed()
    }

    /** Lets go of whatever is showing: the player, the pictures, requests still under way. */
    private fun clearMedia() {
        main.removeCallbacks(hideBars)
        stopVideo()
        closeTube()
        failedTube = null
        thumbRequest?.dispose()
        thumbRequest = null
        thumb.setImageDrawable(null)
        thumb.isVisible = false
        pager.adapter = null
        for (holder in holders) holder.clear()
        holders.clear()
        pager.isVisible = false
        videoHolder.isVisible = false
        slides = emptyList()
        scrubbing = false
    }

    fun onActivityPaused() {
        resumed = false
        player?.pause()
        sound.onScreen(false)
        // YouTube's player may not play on while Ember is not on the screen. And what you
        // do next outside Ember is yours to start.
        tube?.onPause()
        carryOn.dropped()
        showPlayState()
    }

    /**
     * The app is on screen again. A video that was stopped by leaving stays paused
     * until you press play. The phone's bars are put back in step with the viewer's
     * own (another app may have shown them).
     */
    fun onActivityResumed() {
        resumed = true
        sound.onScreen(true)
        tube?.onResume()
        if (isOpen) matchPhoneBars()
    }

    /**
     * The app is being shut. A save still under way is stopped (it could no longer
     * tell you how it went, nor be stopped by you), and cleans up after itself.
     */
    fun onActivityDestroyed() {
        if (destroyed) return
        closeNow(notify = false)
        destroyed = true
        saveJob?.cancel()
        saveJob = null
        saveProgress = null
        main.removeCallbacksAndMessages(null)
        worker.shutdown()
        hostWorker.shutdown()
        inlineWorker.shutdownNow()
        runCatching { imageLoader.shutdown() }
    }

    // ------------------------------------------------------------ the colours

    /**
     * Colours the viewer for a theme.
     *
     * The background is the frosted glass washed with the theme's background colour
     * (plain black in the AMOLED theme). The buttons must read against that glass
     * and also against whatever picture or video lies under them, in a light theme
     * as much as a dark one, so each sits on a disc of the theme's background colour
     * and is drawn in the theme's text colour: the pair of colours the whole theme
     * is built to be readable in. The video controls share one such strip.
     */
    fun applyTheme(theme: Theme) {
        this.theme = theme
        val ink = ColorStateList.valueOf(theme.text)
        val disc = Themes.withAlpha(theme.bg, DISC_STRENGTH)
        val accent = ColorStateList.valueOf(theme.accent)

        backdrop.setBackgroundColor(theme.bg)
        tint.setBackgroundColor(if (theme.plainViewer) theme.bg else Themes.withAlpha(theme.bg, GLASS_TINT))

        closeButton.imageTintList = ink
        closeButton.background = discBehind(disc, theme.text)
        downloadButton.imageTintList = ink
        downloadButton.background = touchGlow(theme.text)
        downloadBox.background = InsetDrawable(oval(disc), (8 * density).toInt())
        downloadBusy.indeterminateTintList = accent
        ring.setColors(Themes.withAlpha(theme.text, 0.28f), theme.accent)
        downloadCancel.imageTintList = ink
        downloadCancel.background = touchGlow(theme.text)
        downloadStatus.setTextColor(theme.text)
        downloadStatus.background = rounded(disc, 16f)

        counter.setTextColor(theme.text)
        counter.background = rounded(disc, 16f)

        pill.background = rounded(disc, 28f)
        playButton.imageTintList = ink
        playButton.background = touchGlow(theme.text)
        muteButton.imageTintList = ink
        muteButton.background = touchGlow(theme.text)
        timeText.setTextColor(theme.text)
        seek.progressTintList = accent
        seek.thumbTintList = accent
        seek.progressBackgroundTintList = ColorStateList.valueOf(Themes.withAlpha(theme.text, 0.28f))
        seek.secondaryProgressTintList = ColorStateList.valueOf(Themes.withAlpha(theme.text, 0.5f))

        tubeButton.setTextColor(theme.text)
        tubeButton.background = RippleDrawable(
            ColorStateList.valueOf(Themes.withAlpha(theme.text, 0.22f)), rounded(disc, 22f), rounded(-1, 22f)
        )

        spinner.indeterminateTintList = accent
        failureText.setTextColor(theme.text)
        styleButton(failureButton)
        // Gallery pages already made keep their colours; they are few and short-lived.
    }

    private fun oval(color: Int) = GradientDrawable().apply {
        shape = GradientDrawable.OVAL
        setColor(color)
    }

    private fun rounded(color: Int, radiusDp: Float) = GradientDrawable().apply {
        shape = GradientDrawable.RECTANGLE
        cornerRadius = radiusDp * density
        setColor(color)
    }

    /** A round disc, a little smaller than the button, that brightens under a finger. */
    private fun discBehind(color: Int, ink: Int): Drawable =
        RippleDrawable(ColorStateList.valueOf(Themes.withAlpha(ink, 0.22f)), InsetDrawable(oval(color), (8 * density).toInt()), null)

    /** No disc of its own (it sits on one already): just the glow under a finger. */
    private fun touchGlow(ink: Int): Drawable =
        RippleDrawable(ColorStateList.valueOf(Themes.withAlpha(ink, 0.22f)), null, InsetDrawable(oval(-1), (8 * density).toInt()))

    private fun styleButton(button: MaterialButton) {
        button.backgroundTintList = ColorStateList.valueOf(theme.accent)
        button.setTextColor(theme.onAccent)
    }

    /**
     * Keeps the buttons and the video controls clear of the status bar, cut-outs and
     * gesture bar. While the viewer is open these are the sizes of the phone's bars when
     * showing, even while it has hidden them (see [keepsBarRoom]), so the buttons come
     * back exactly where they were. The picture, the video and the glass ignore them and
     * always fill the whole screen.
     */
    fun applyInsets(left: Int, top: Int, right: Int, bottom: Int) {
        topBar.setPadding(left, top, right, 0)
        controls.setPadding(left, 0, right, bottom)
        val room = intArrayOf(left, top, right, bottom)
        if (!room.contentEquals(barRoom)) {
            room.copyInto(barRoom)
            if (tube != null) main.post { if (!layTube()) tubeHasNoRoom() }
        }
    }

    /** Empties the saved pictures and any half-finished downloads. Returns roughly how many bytes that freed. */
    @kotlin.OptIn(ExperimentalCoilApi::class)
    fun clearCaches(): Long {
        var freed = 0L
        runCatching { freed += saver.clearTemp() }
        runCatching {
            imageLoader.diskCache?.let {
                freed += it.size
                it.clear()
            }
            imageLoader.memoryCache?.clear()
        }
        return freed
    }

    // ----------------------------------------------------- bars and touches

    /**
     * Shows or hides the buttons at the top and, on a video, the controls at the
     * bottom, and with them the phone's own status bar and navigation bar. Hidden ones
     * take no touches, so a tap where a button was lands on the picture or video like
     * any other tap, and brings them back.
     *
     * The phone slides its bars away (or back) over about a quarter of a second. The
     * buttons go in the same moment, over the same time and at the same pace, fading
     * as they slide toward the bar beside them, so it looks like one movement.
     */
    private fun setBars(show: Boolean, animate: Boolean) {
        barsShown = show
        main.removeCallbacks(hideBars)
        matchPhoneBars()
        // (Beside YouTube's player the cross is in nobody's way, and always there.)
        fade(topBar, show || tube != null, animate, View.INVISIBLE, -slideFor(topBar.paddingTop))
        fade(controls, show && video != null && !failure.isVisible, animate, View.GONE, slideFor(controls.paddingBottom))
        if (show) hideBarsLater()
    }

    /** How far a row of buttons slides as it goes: as far as the phone's bar beside it, and a little at least. */
    private fun slideFor(barSize: Int): Float = max(barSize.toFloat(), 12 * density)

    private fun fade(view: View, show: Boolean, animate: Boolean, hidden: Int, away: Float) {
        view.animate().cancel()
        if (show) {
            if (!view.isVisible) {
                view.alpha = if (animate) 0f else 1f
                view.translationY = if (animate) away else 0f
                view.visibility = View.VISIBLE
            }
            if (animate) {
                view.animate().alpha(1f).translationY(0f).setDuration(BARS_SHOW_MS).setInterpolator(BARS_MOTION).start()
            } else {
                view.alpha = 1f
                view.translationY = 0f
            }
        } else if (view.isVisible) {
            if (animate) {
                view.animate().alpha(0f).translationY(away).setDuration(BARS_HIDE_MS).setInterpolator(BARS_MOTION)
                    .withEndAction {
                        view.visibility = hidden
                        view.translationY = 0f
                    }
                    .start()
            } else {
                view.visibility = hidden
                view.translationY = 0f
            }
        }
    }

    /**
     * Puts the phone's status bar and navigation bar in step with the viewer's own
     * buttons: hidden while they are hidden (also in the AMOLED theme), showing
     * otherwise. Called whenever the buttons come or go, and again when the app gets
     * the screen back (from another app, a message box or the notification shade,
     * any of which may have brought the bars back meanwhile) and when the phone is
     * turned round.
     *
     * While hidden, a swipe in from the edge of the screen shows the bars for a few
     * seconds over the picture, the usual Android way, and they go again by themselves.
     * That peek is the phone's business: Ember's buttons stay as they are, and a tap
     * brings back the buttons and the bars together. On Android 10 and older the same
     * setting also lets a tap reach the picture instead of only waking the bars, so the
     * tap still brings the buttons back.
     */
    private fun matchPhoneBars() {
        if (destroyed) return
        if (isOpen && (!barsShown || tube?.isWholeScreen == true)) {
            if (phoneBarsBehaviour == null) {
                phoneBarsBehaviour = phoneBars.systemBarsBehavior
                phoneBars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            }
            phoneBars.hide(WindowInsetsCompat.Type.systemBars())
            phoneBarsHidden = true
        } else if (phoneBarsHidden) {
            phoneBars.show(WindowInsetsCompat.Type.systemBars())
            phoneBarsHidden = false
        }
    }

    /**
     * The viewer has closed: the phone's bars are shown, and behave again as they did
     * before the viewer first hid them. Done on every close, whatever state they are
     * in, so they can never stay hidden over the rest of the app. The app keeps the
     * bars' room a moment longer, while they slide back in (see [keepsBarRoom]).
     */
    private fun giveBackPhoneBars() {
        val wasHidden = phoneBarsHidden
        phoneBars.show(WindowInsetsCompat.Type.systemBars())
        phoneBarsHidden = false
        phoneBarsBehaviour?.let { phoneBars.systemBarsBehavior = it }
        phoneBarsBehaviour = null
        if (wasHidden) {
            barRoomUntil = SystemClock.uptimeMillis() + BAR_ROOM_MS
            // Then the app is laid out from the bars as they really are. (They are
            // back by then, so in fact nothing moves.)
            main.postDelayed({ if (!destroyed) ViewCompat.requestApplyInsets(root) }, BAR_ROOM_MS + 50)
        }
    }

    /**
     * Listens, once the viewer is on screen for the first time, for the app's window
     * getting the phone's attention back: after a message box, a permission question,
     * the notification shade or another app. The phone may have shown its bars
     * meanwhile; they are hidden again if the viewer's buttons are.
     */
    private fun watchFocus() {
        if (watchingFocus || !root.isAttachedToWindow) return
        watchingFocus = true
        root.viewTreeObserver.addOnWindowFocusChangeListener { hasFocus ->
            if (hasFocus && isOpen) matchPhoneBars()
        }
    }

    /**
     * Lets the app's window (and so the frosted glass, and the picture) reach into the
     * corner or strip where the camera sits, in every direction the phone is held,
     * with or without the phone's bars. Android's edge-to-edge set-up for the app
     * normally asks for this already; this only fills it in if not, before the window
     * is first shown. Without it, hiding the bars leaves a black band by the camera.
     */
    private fun reachUnderCutout() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return
        val window = activity.window ?: return
        val attributes = window.attributes
        if (attributes.layoutInDisplayCutoutMode != WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT) return
        attributes.layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        } else {
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        window.attributes = attributes
        listener.onViewerNote("the app's window now reaches under the camera cut-out")
    }

    /** A tap on the picture or video: the buttons and controls go, or come back. It never closes the viewer. */
    private fun toggleBars() {
        if (!isOpen || failure.isVisible) return
        setBars(!barsShown, animate = true)
    }

    /**
     * On a video that is playing, the controls fade away by themselves after a few
     * seconds. They stay while it is paused or has ended, while the seek bar is
     * being dragged, and for a few seconds more after every touch.
     */
    private fun hideBarsLater() {
        main.removeCallbacks(hideBars)
        if (barsShown && somethingPlays && !scrubbing) main.postDelayed(hideBars, BARS_STAY_MS)
    }

    private val somethingPlays: Boolean get() = (video != null && player?.isPlaying == true) || (tube != null && tubePlaying)

    private val hideBars = Runnable {
        if (isOpen && barsShown && somethingPlays && !scrubbing && !failure.isVisible) setBars(false, animate = true)
    }

    private fun showCounter(position: Int) {
        counter.text = if (slides.size > 1) "${position + 1} / ${slides.size}" else ""
        counter.isVisible = slides.size > 1
    }

    /**
     * The download arrow shows when there is something on screen that can be saved.
     * While a save is under way it gives way to the progress ring with its cross, and
     * a small label beside it: the percentage when the size is known, the amount so
     * far when it is not, and "Saving…" for the short last step.
     */
    private fun showDownload() {
        if (tube != null) {
            // YouTube does not allow its videos to be saved. (A save begun earlier carries on unseen.)
            downloadBox.visibility = View.GONE
            downloadStatus.isVisible = false
            return
        }
        val savable = isOpen && !failure.isVisible && (video != null || slides.getOrNull(pager.currentItem) is Picture)
        val busy = saving
        downloadButton.visibility = if (savable && !busy) View.VISIBLE else View.INVISIBLE
        downloadBox.visibility = if (busy || savable) View.VISIBLE else View.INVISIBLE
        downloadCancel.isVisible = busy
        if (!busy) {
            downloadBusy.isVisible = false
            downloadRing.isVisible = false
            downloadStatus.isVisible = false
            downloadStatus.text = ""
            return
        }
        val progress: MediaSaver.Progress? = saveProgress
        val lastStep = progress?.saving ?: false
        val done = progress?.done ?: 0L
        val total = progress?.total ?: -1L
        val known = progress != null && !lastStep && total > 0L
        downloadRing.isVisible = known
        downloadBusy.isVisible = !known
        val label = when {
            progress == null -> ""
            lastStep -> "Saving…"
            known -> {
                // Never "100%" while bytes are still to come; the "Saving…" step follows.
                val percent = min(99L, max(0L, done) * 100L / total)
                ring.fraction = done.toFloat() / total.toFloat()
                "$percent%"
            }
            else -> amount(done)
        }
        downloadStatus.text = label
        downloadStatus.isVisible = label.isNotEmpty()
    }

    /** A number of bytes the way people read it: "850 KB", "3.2 MB". */
    private fun amount(bytes: Long): String {
        val mb = 1024.0 * 1024.0
        return if (bytes < mb) {
            String.format(Locale.ROOT, "%d KB", max(0L, bytes) / 1024)
        } else {
            String.format(Locale.ROOT, "%.1f MB", bytes / mb)
        }
    }

    /**
     * Swipe-to-close may not start on the buttons or the video controls. Nor, while
     * the phone's bars are hidden, on the strip at the top or bottom edge where a bar
     * would be: a swipe from there is the phone's own, to peek at its bars. (A
     * zoomed-in picture has a rule of its own besides, through the frame's gate: see
     * [ViewerDragLayout].)
     */
    private fun mayDragFrom(x: Float, y: Float): Boolean {
        if (!isOpen || onButtons(x, y)) return false
        // A touch on YouTube's player is YouTube's, wherever it goes from there.
        if (tube != null) {
            val spot = android.graphics.Rect()
            tubeArea.getHitRect(spot)
            if (spot.contains(x.toInt(), y.toInt())) return false
        }
        if (phoneBarsHidden && (y < topBar.paddingTop || y > frame.height - controls.paddingBottom)) return false
        return true
    }

    /** Is this point on the buttons at the top or the video controls, while they show? */
    private fun onButtons(x: Float, y: Float): Boolean {
        val spot = android.graphics.Rect()
        for (bar in listOf(topBar, controls)) {
            if (!bar.isVisible || !barsShown) continue
            bar.getHitRect(spot)
            if (spot.contains(x.toInt(), y.toInt())) return true
        }
        return false
    }

    /** Every gallery page but the one on screen goes back to fitted (and lets go of its big copy). */
    private fun fitOtherPages() {
        val position = pager.currentItem
        for (holder in holders) if (holder.bindingAdapterPosition != position) holder.resetZoom()
    }

    /** The gallery page on screen, if it holds a picture. */
    private fun pictureOnScreen(): PicturePage? {
        if (!isOpen || slides.isEmpty() || !pager.isVisible) return null
        return holders.firstOrNull { it.bindingAdapterPosition == pager.currentItem } as? PicturePage
    }

    // ----------------------------------------------------- the gallery's pages

    /** How big to decode the first copy of a picture: a little more than the screen. */
    private fun firstSize(): Int {
        val metrics = activity.resources.displayMetrics
        return min(MAX_PICTURE_PX, (max(metrics.widthPixels, metrics.heightPixels) * 1.5f).toInt())
    }

    private fun pictureRequest(address: String, size: Int, onDone: (Drawable?) -> Unit): Disposable =
        imageLoader.enqueue(
            ImageRequest.Builder(activity)
                .data(address)
                .setHeader("Accept", pictureAccept)
                // Never larger than this on its long side, so a huge picture cannot be too big to draw.
                .size(size, size)
                .scale(Scale.FIT)
                .precision(Precision.INEXACT)
                .listener(onError = { _, result ->
                    listener.onViewerNote(
                        "picture not shown (${placeOf(address)}): ${result.throwable.javaClass.simpleName} " +
                            result.throwable.message.orEmpty().take(80)
                    )
                })
                .target(onError = { onDone(null) }, onSuccess = { onDone(it) })
                .build()
        )

    /**
     * The full-size original of a picture, for when you zoom in: as large as the phone
     * can safely hold and draw it (see [SharpDecoder]). It is not kept in memory once
     * let go, as it can be big; the file stays in the picture store on the phone, so
     * making it again (for a picture whose lighter copy was the original itself, or
     * when you come back to it) needs no download.
     */
    private fun fullSizeRequest(address: String, onDone: (Drawable?) -> Unit): Disposable =
        imageLoader.enqueue(
            ImageRequest.Builder(activity)
                .data(address)
                .setHeader("Accept", pictureAccept)
                .memoryCachePolicy(CachePolicy.DISABLED)
                .decoderFactory(SharpDecoder.Factory(sharpBytes, sharpSide, activity.resources))
                // Only for a picture that turns out to move (a GIF), which Coil's own
                // decoders take instead: never larger than this.
                .size(MAX_PICTURE_PX, MAX_PICTURE_PX)
                .scale(Scale.FIT)
                .precision(Precision.INEXACT)
                .listener(onError = { _, result ->
                    listener.onViewerNote("full-size picture not shown: ${result.throwable.javaClass.simpleName} ${result.throwable.message.orEmpty().take(80)}")
                })
                .target(onError = { onDone(null) }, onSuccess = { onDone(it) })
                .build()
        )

    /** The message a page shows when its picture or video would not load, with "Open in browser" under it. */
    private fun problemPanel(words: String): View {
        val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
        val problem = TextView(activity).apply {
            text = words
            setTextColor(theme.text)
            textSize = 15f
            gravity = Gravity.CENTER
        }
        val open = MaterialButton(activity).apply {
            text = "Open in browser"
            setAllCaps(false)
            styleButton(this)
            setOnClickListener { openLinkOutside() }
        }
        return LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            visibility = View.GONE
            val pad = (32 * density).toInt()
            setPadding(pad, pad, pad, pad)
            addView(problem, LinearLayout.LayoutParams(wrap, wrap))
            addView(open, LinearLayout.LayoutParams(wrap, (48 * density).toInt()).apply { topMargin = (16 * density).toInt() })
        }
    }

    private inner class SlideAdapter : RecyclerView.Adapter<Page>() {
        override fun getItemCount(): Int = slides.size

        override fun getItemViewType(position: Int): Int = if (slides[position] is Video) TYPE_VIDEO else TYPE_PICTURE

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Page {
            val fill = ViewGroup.LayoutParams.MATCH_PARENT
            val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
            val page = FrameLayout(activity)
            page.layoutParams = RecyclerView.LayoutParams(fill, fill)
            val holder: Page
            if (viewType == TYPE_VIDEO) {
                val box = FrameLayout(activity)
                page.addView(box, FrameLayout.LayoutParams(fill, fill))
                val error = problemPanel("This video could not be played.")
                page.addView(error, FrameLayout.LayoutParams(fill, wrap, Gravity.CENTER))
                holder = VideoPage(page, box, error)
            } else {
                val zoom = ZoomImageView(activity)
                page.addView(zoom, FrameLayout.LayoutParams(fill, fill))
                val error = problemPanel("This picture could not be loaded.")
                page.addView(error, FrameLayout.LayoutParams(fill, wrap, Gravity.CENTER))
                holder = PicturePage(page, zoom, error)
            }
            holders += holder
            return holder
        }

        override fun onBindViewHolder(holder: Page, position: Int) {
            val slide = slides[position]
            when {
                holder is PicturePage && slide is Picture -> holder.bind(slide, position)
                holder is VideoPage && slide is Video -> holder.bind(slide, position)
            }
        }

        override fun onViewRecycled(holder: Page) {
            holder.clear()
        }
    }

    /** One page of the gallery. */
    private abstract inner class Page(page: View) : RecyclerView.ViewHolder(page) {
        /** The page is showing what it should, or has failed for good: nothing more to wait for. */
        var settled = false
            protected set

        open val zoomed: Boolean get() = false
        open fun resetZoom() {}
        abstract fun clear()
    }

    /**
     * A zoomable picture, or a message if it would not load.
     *
     * It is shown first from the lighter copy (`src`, about as wide as a phone),
     * decoded a little larger than the screen. The moment you zoom in, the full-size
     * original (`full`) is fetched and decoded as large as the phone can safely draw
     * it, and swapped in where you are, without the picture moving. When `src` is the
     * original itself, the same file is simply decoded again, larger, from the phone's
     * store. A picture you swipe away from goes back to fitted and lets go of its big
     * copy.
     */
    private inner class PicturePage(
        page: View,
        val zoom: ZoomImageView,
        private val error: View
    ) : Page(page) {
        private var picture: Picture? = null
        private var firstRequest: Disposable? = null
        private var sharpRequest: Disposable? = null

        /** The lighter copy, once it has arrived. */
        private var light: Drawable? = null

        /** The full-size copy, while it is the one on screen. */
        private var sharp: Drawable? = null

        /** The full-size copy is on its way, or has come and was not needed. */
        private var sharpAsked = false

        /** How often the full-size copy has failed for this picture. It is tried again on the next zoom, twice at most. */
        private var sharpFailures = 0

        override val zoomed: Boolean get() = zoom.isZoomed

        override fun resetZoom() {
            zoom.reset()
            // Left behind in the gallery: the big copy is let go (it is made again, from
            // the phone's store, if you come back and zoom in).
            sharpRequest?.dispose()
            sharpRequest = null
            sharpAsked = false
            val lighter = light
            if (sharp != null && lighter != null) {
                sharp = null
                zoom.setPicture(lighter, keepView = false)
            }
        }

        init {
            zoom.onTap = { toggleBars() }
            zoom.onZoomedChanged = { zoomed -> if (zoomed) sharpen() }
        }

        fun bind(item: Picture, position: Int) {
            clear()
            picture = item
            error.isVisible = false
            if (position == pager.currentItem || !holders.any { it.settled }) spinner.isVisible = true
            firstRequest = pictureRequest(item.src, firstSize()) { drawable ->
                if (picture !== item) return@pictureRequest
                when {
                    drawable != null -> showLight(drawable)
                    // The lighter copy failed; the original may still be there.
                    item.full != item.src -> lightFromOriginal(item)
                    else -> showError()
                }
            }
        }

        /** The lighter copy would not load: the original stands in for it, decoded at the same size. */
        private fun lightFromOriginal(item: Picture) {
            firstRequest = pictureRequest(item.full, firstSize()) { drawable ->
                if (picture !== item) return@pictureRequest
                if (drawable != null) showLight(drawable) else showError()
            }
        }

        private fun showLight(drawable: Drawable) {
            light = drawable
            sharp = null
            zoom.setPicture(drawable, keepView = false)
            error.isVisible = false
            arrived()
        }

        /** Fetches the full-size original, now that you have zoomed in. */
        private fun sharpen() {
            val item = picture ?: return
            val lighter = light ?: return
            if (sharp != null || sharpAsked || sharpFailures >= SHARP_TRIES) return
            // A moving picture (a GIF) is shown from its original already, and is kept moving.
            if (lighter is Animatable) return
            sharpAsked = true
            sharpRequest = fullSizeRequest(item.full) { drawable ->
                if (picture !== item || light !== lighter) return@fullSizeRequest
                sharpRequest = null
                if (drawable == null) {
                    // Tried again the next time you zoom in.
                    sharpFailures++
                    sharpAsked = false
                } else if (better(drawable, lighter)) {
                    sharp = drawable
                    // Same zoom, same place: only the detail changes.
                    zoom.setPicture(drawable, keepView = true)
                }
            }
        }

        /**
         * Is the full-size copy worth swapping in? It must have more dots than the
         * lighter one, and the same shape (a copy turned the other way would make the
         * picture jump; that is noted and the lighter copy kept).
         */
        private fun better(sharpCopy: Drawable, lighter: Drawable): Boolean {
            val sw = sharpCopy.intrinsicWidth
            val sh = sharpCopy.intrinsicHeight
            val lw = lighter.intrinsicWidth
            val lh = lighter.intrinsicHeight
            if (sw <= 0 || sh <= 0 || lw <= 0 || lh <= 0) return false
            if (sw.toLong() * sh <= lw.toLong() * lh) return false
            val sharpShape = sw.toFloat() / sh
            val lightShape = lw.toFloat() / lh
            if (abs(sharpShape - lightShape) > lightShape * SAME_SHAPE) {
                listener.onViewerNote("full-size picture has another shape (${sw}x$sh against ${lw}x$lh); the lighter copy stays")
                return false
            }
            return true
        }

        private fun showError() {
            error.isVisible = true
            arrived()
        }

        /** Something is on this page now: the turning circle and the stand-in thumbnail can go. */
        private fun arrived() {
            settled = true
            if (bindingAdapterPosition == pager.currentItem || bindingAdapterPosition == RecyclerView.NO_POSITION) {
                spinner.isVisible = false
                thumb.isVisible = false
            }
        }

        override fun clear() {
            firstRequest?.dispose()
            sharpRequest?.dispose()
            firstRequest = null
            sharpRequest = null
            picture = null
            light = null
            sharp = null
            sharpAsked = false
            sharpFailures = 0
            settled = false
            zoom.setPicture(null, keepView = false)
        }
    }

    /**
     * A video inside a gallery. Nothing of it is fetched until its page is the one
     * on screen; then the player is put in its box, and taken out again when you
     * swipe on.
     */
    private inner class VideoPage(
        page: View,
        val box: FrameLayout,
        private val error: View
    ) : Page(page) {
        var item: Video? = null
            private set

        /** This page's video could not be played: its message stays, and it is not tried again. */
        var failed = false
            private set

        fun bind(video: Video, position: Int) {
            clear()
            item = video
            // A moment later, not in the middle of the gallery laying itself out.
            if (position == pager.currentItem) main.post { playCurrentPage() }
        }

        /** The player has the video's first frame. */
        fun playing() {
            settled = true
            error.isVisible = false
        }

        /** The player was taken away from this page: it is empty until it plays again. */
        fun stopped() {
            if (!failed) settled = false
        }

        fun showError() {
            settled = true
            failed = true
            error.isVisible = true
            if (bindingAdapterPosition == pager.currentItem) {
                spinner.isVisible = false
                thumb.isVisible = false
            }
        }

        override fun clear() {
            if (videoPage === this) stopVideo()
            item = null
            settled = false
            failed = false
            error.isVisible = false
        }
    }

    /** Starts the video on the gallery page now on screen, if it holds one, and stops any other. */
    private fun playCurrentPage() {
        if (!isOpen || destroyed || slides.isEmpty()) return
        val position = pager.currentItem
        val holder = holders.firstOrNull { it.bindingAdapterPosition == position }
        val slide = slides.getOrNull(position)
        if (holder !is VideoPage || slide !is Video || holder.item !== slide) {
            if (videoPage != null) stopVideo()
            return
        }
        if (videoPage === holder && video === slide) return
        if (holder.failed) {
            // It has already failed here. (The video of the page you came from still stops.)
            if (videoPage != null) stopVideo()
            return
        }
        // (From one video to the next the sound stays Ember's until it is known whether
        // this one has any, so that another app does not start and stop in between.)
        stopVideo(another = true)
        videoPage = holder
        play(slide, holder.box)
    }

    // ---------------------------------------------------------------- video

    /** The addresses of a video in the order they are tried, each with its kind where that is known. */
    private fun sourcesOf(video: Video): List<Pair<String, String?>> {
        val list = ArrayList<Pair<String, String?>>()
        video.hls?.takeIf { it.startsWith("https://") }?.let { list += it to MimeTypes.APPLICATION_M3U8 }
        video.dash?.takeIf { it.startsWith("https://") }?.let { list += it to MimeTypes.APPLICATION_MPD }
        // A plain file may be MP4 or WebM; the player tells which by looking at it.
        video.mp4?.takeIf { it.startsWith("https://") }?.let { list += it to null }
        video.other?.takeIf { it.startsWith("https://") && it != video.mp4 }?.let { list += it to null }
        return list
    }

    /** Starts a video in `host`: the viewer's own video area, or a gallery page's box. */
    private fun play(video: Video, host: FrameLayout) {
        this.video = video
        sources = sourcesOf(video)
        sourceIndex = 0
        userPaused = false
        hasAudio = true
        quiet = video.loops
        spinner.isVisible = true

        val current = createPlayer(host)
        shape.opened(video.width, video.height)
        sound.opened(isMuted())
        current.repeatMode = if (video.repeats) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
        muteButton.isVisible = true
        seek.progress = 0
        seek.secondaryProgress = 0
        timeText.text = "0:00"
        applyMute()
        playSource()
        showDownload()
        setBars(barsShown, animate = false)
        main.removeCallbacks(tick)
        main.post(tick)
    }

    /** Stops and lets go of the video, wherever it was playing. `another`: the next one starts right away. */
    private fun stopVideo(another: Boolean = false) {
        main.removeCallbacks(tick)
        main.removeCallbacks(hideBars)
        releasePlayer()
        if (!another) sound.closed()
        // A page whose video is taken away has nothing on it until it plays again.
        videoPage?.stopped()
        video = null
        videoPage = null
        sources = emptyList()
        scrubbing = false
        fade(controls, false, animate = false, hidden = View.GONE, away = 0f)
    }

    @OptIn(UnstableApi::class)
    private fun createPlayer(host: FrameLayout): ExoPlayer {
        releasePlayer()
        val http = DefaultHttpDataSource.Factory()
            .setUserAgent(userAgent)
            // A web page sent where a video should be is refused by name, so the diary says
            // what came instead of only "could not be read".
            .setContentTypePredicate { type -> !type.trim().lowercase(Locale.ROOT).startsWith("text/html") }
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(20_000)
        val created = ExoPlayer.Builder(activity)
            .setMediaSourceFactory(DefaultMediaSourceFactory(activity).setDataSourceFactory(http))
            // Tells Android this is a film. "false": the player does not ask for the phone's
            // sound itself, because it would take it for good; SoundKeeper sees to that.
            .setAudioAttributes(AUDIO, false)
            // Pulling out headphones pauses it rather than blaring from the speaker.
            .setHandleAudioBecomingNoisy(true)
            .build()
        created.addListener(playerListener)

        // The player's picture is see-through around the video, so the glass shows there.
        val view = LayoutInflater.from(activity).inflate(R.layout.viewer_player, host, false) as PlayerView
        view.player = created
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        host.removeAllViews()
        host.addView(view, FrameLayout.LayoutParams(fill, fill))
        // The player itself ignores touches; this sheet over it hears the taps.
        val touch = View(activity)
        val taps = GestureDetector(activity, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent): Boolean = true
            override fun onSingleTapUp(e: MotionEvent): Boolean {
                toggleBars()
                return true
            }
        })
        // Every tap counts by itself here: a quick second one is not held back as half
        // of a double tap (a video has nothing to zoom).
        taps.setOnDoubleTapListener(null)
        touch.setOnTouchListener { _, event -> taps.onTouchEvent(event) }
        host.addView(touch, FrameLayout.LayoutParams(fill, fill))

        player = created
        playerView = view
        playerHost = host
        return created
    }

    private val playerListener = object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
            if (player == null) return
            when (playbackState) {
                Player.STATE_BUFFERING -> spinner.isVisible = true
                Player.STATE_READY -> {
                    spinner.isVisible = false
                    videoPage?.playing()
                }
                Player.STATE_ENDED -> {
                    spinner.isVisible = false
                    sound.ended()
                    // Over: the controls come back, so you can play it again or close.
                    if (!barsShown) setBars(true, animate = true)
                }
                else -> Unit
            }
            showPlayState()
        }

        override fun onVideoSizeChanged(videoSize: VideoSize) {
            if (player == null) return
            shape.measured(videoSize.width, videoSize.height, videoSize.pixelWidthHeightRatio)
        }

        override fun onRenderedFirstFrame() {
            val current = player ?: return
            // (Another address for the same video may have the same shape as the one
            // before it, and the player does not always say so again.)
            val size = current.videoSize
            shape.measured(size.width, size.height, size.pixelWidthHeightRatio)
            shape.firstFrame()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            val current = player ?: return
            root.keepScreenOn = isPlaying
            // (This may pause it again at once, when there is no having the sound.)
            sound.playingChanged(isPlaying)
            showPlayState()
            if (current.isPlaying) {
                // Playing: the controls fade away by themselves in a few seconds.
                hideBarsLater()
            } else {
                main.removeCallbacks(hideBars)
                // Paused (by you, or because the app left the screen): they come back and stay.
                if (!current.playWhenReady && !barsShown) setBars(true, animate = true)
            }
        }

        override fun onTracksChanged(tracks: Tracks) {
            if (player == null || tracks.isEmpty) return
            // A clip with no sound at all has no use for a mute button.
            hasAudio = tracks.containsType(C.TRACK_TYPE_AUDIO)
            muteButton.isVisible = hasAudio
            sound.soundKnown(hasAudio)
        }

        override fun onPlayerError(error: PlaybackException) {
            if (player == null) return
            listener.onViewerNote(
                "video address ${sourceIndex + 1} of ${sources.size} (${placeOf(sources.getOrNull(sourceIndex)?.first)}) " +
                    "failed: ${error.errorCodeName}${whatCameBack(error)}"
            )
            sourceIndex++
            playSource()
        }
    }

    /** An address cut down for the diagnostics diary: the site and the end of the path, never the query. */
    private fun placeOf(address: String?): String {
        val uri = address?.let { runCatching { Uri.parse(it) }.getOrNull() } ?: return "no address"
        val path = uri.path.orEmpty()
        return uri.host.orEmpty() + if (path.length > 40) "/…" + path.takeLast(36) else path
    }

    /** What the site sent instead of a video, when that is why it would not play: the code, or the kind of thing. */
    @OptIn(UnstableApi::class)
    private fun whatCameBack(error: PlaybackException): String {
        var cause: Throwable? = error.cause
        var depth = 0
        while (cause != null && depth < 6) {
            when (cause) {
                is HttpDataSource.InvalidResponseCodeException -> return "; the site answered ${cause.responseCode}"
                is HttpDataSource.InvalidContentTypeException -> return "; the site sent ${cause.contentType.take(40)} instead of a video"
                else -> Unit
            }
            cause = cause.cause
            depth++
        }
        return ""
    }

    /** Starts the next address in the list, or gives up when there are none left. */
    private fun playSource() {
        val current = player ?: return
        val token = openToken
        if (sourceIndex >= sources.size) {
            current.stop()
            current.clearMediaItems()
            // (It may have played for a while before the connection went.)
            sound.closed()
            val clip = video
            val page = videoPage
            val gif = clip?.gif?.takeIf { it.startsWith("https://") }
            when {
                clip?.guessed == true && !askedForBetter && page == null -> {
                    // The addresses were worked out from the post's link. Ask for the real ones.
                    askedForBetter = true
                    spinner.isVisible = true
                    listener.onViewerNeedsBetterSource(token)
                }
                // The same clip exists as a GIF: show that as a picture instead.
                gif != null -> {
                    listener.onViewerNote("no video address played; showing the GIF instead")
                    val picture = Picture(gif, gif, 0, 0)
                    if (page == null) {
                        showSlides(token, listOf(picture), 0)
                    } else {
                        val position = page.bindingAdapterPosition
                        stopVideo()
                        if (position in slides.indices) {
                            slides = slides.toMutableList().also { it[position] = picture }
                            pager.adapter?.notifyItemChanged(position)
                        }
                    }
                }
                page != null -> {
                    stopVideo()
                    page.showError()
                    showDownload()
                    // Nothing on a failed page hears a tap, so hidden buttons come back.
                    setBars(true, animate = true)
                }
                else -> showFailure("This video could not be played here.")
            }
            return
        }
        // (Not for the first address: the video has only just been opened.)
        if (sourceIndex > 0) shape.again()
        val (address, type) = sources[sourceIndex]
        val item = MediaItem.Builder().setUri(address)
        if (type != null) item.setMimeType(type)
        current.setMediaItem(item.build())
        current.prepare()
        // Never aloud behind your back: not while the app is off screen, and not after
        // you pressed pause.
        current.playWhenReady = resumed && !userPaused
        showPlayState()
    }

    private fun releasePlayer() {
        val current = player ?: return
        player = null
        current.removeListener(playerListener)
        playerView?.player = null
        playerView = null
        current.release()
        playerHost?.removeAllViews()
        playerHost = null
        root.keepScreenOn = false
    }

    private fun onPlayPressed() {
        val current = player ?: return
        when {
            current.playbackState == Player.STATE_ENDED -> {
                userPaused = false
                current.seekTo(0)
                current.play()
            }
            current.playWhenReady -> {
                userPaused = true
                current.pause()
            }
            else -> {
                userPaused = false
                current.play()
            }
        }
        showPlayState()
    }

    private fun showPlayState() {
        val current = player ?: return
        val wantsToPlay = current.playWhenReady && current.playbackState != Player.STATE_ENDED
        playButton.setImageResource(if (wantsToPlay) R.drawable.ic_viewer_pause else R.drawable.ic_viewer_play)
    }

    /** Sound on unless you muted a video before; the choice is kept on the phone. */
    private fun isMuted(): Boolean = quiet || prefs.getBoolean(PREF_MUTED, false)

    private fun applyMute() {
        val muted = isMuted()
        sound.setMuted(muted)
        muteButton.setImageResource(if (muted) R.drawable.ic_viewer_volume_off else R.drawable.ic_viewer_volume_on)
        muteButton.contentDescription = if (muted) "Unmute" else "Mute"
    }

    /** Moves the seek bar and the clock along a few times a second while a video is open. */
    private val tick = object : Runnable {
        override fun run() {
            val current = player ?: return
            val length = current.duration
            if (length > 0) {
                val position = current.currentPosition.coerceIn(0L, length)
                if (!scrubbing) {
                    seek.progress = (position * SEEK_STEPS / length).toInt()
                    showTime(position, length)
                }
                seek.secondaryProgress = (current.bufferedPosition.coerceIn(0L, length) * SEEK_STEPS / length).toInt()
            }
            main.postDelayed(this, 250)
        }
    }

    private fun showTime(position: Long, length: Long) {
        timeText.text = clock(position) + " / " + clock(length)
    }

    private fun clock(ms: Long): String {
        val seconds = max(0L, ms) / 1000
        return String.format(Locale.ROOT, "%d:%02d", seconds / 60, seconds % 60)
    }

    // ------------------------------------------------------------- download

    private fun onDownloadPressed() {
        if (saving || !isOpen || destroyed) return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            askToSave.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            return
        }
        startSave()
    }

    /**
     * Saves what is on screen right now: the picture showing in a gallery, or the
     * video with its sound. The work happens on the saving thread; how far it has got
     * comes back to the screen at most about ten times a second.
     */
    private fun startSave() {
        if (saving || !isOpen || destroyed) return
        val clip = video
        val picture = slides.getOrNull(pager.currentItem) as? Picture
        if (clip == null && picture == null) return
        val job = MediaSaver.Job()
        job.onProgress = { progress ->
            main.post {
                // Only for the save still on screen, and never after it was stopped.
                if (saveJob === job && !job.cancelled && !destroyed) {
                    saveProgress = progress
                    showDownload()
                }
            }
        }
        saveJob = job
        saveProgress = null
        showDownload()
        listener.onViewerNote(if (clip != null) "saving a video" else "saving a picture")
        try {
            worker.execute {
                val result = try {
                    if (clip != null) {
                        saver.saveVideo(clip.dash, clip.mp4 ?: clip.other, job)
                    } else {
                        saver.savePicture(picture!!.full, picture.src, job)
                    }
                } catch (e: Exception) {
                    if (job.cancelled) MediaSaver.Result.Cancelled else MediaSaver.Result.Failed("Saving failed.")
                }
                main.post { saveEnded(job, result) }
            }
        } catch (e: java.util.concurrent.RejectedExecutionException) {
            // The saving thread has already been shut down with the app.
            saveJob = null
            showDownload()
        }
    }

    /** A save has ended: the arrow comes back and a short message says how it went. */
    private fun saveEnded(job: MediaSaver.Job, result: MediaSaver.Result) {
        val current = saveJob === job
        if (current) {
            saveJob = null
            saveProgress = null
        }
        if (destroyed) return
        if (current) showDownload()
        when (result) {
            is MediaSaver.Result.Saved -> {
                // Saved, even if a cancel came a moment too late to stop it: the file is in the gallery.
                listener.onViewerNote(
                    "saved to ${result.folder}" + (result.caveat?.let { " ($it)" } ?: "") +
                        (if (result.detail.isNotEmpty()) ". Sound: ${result.detail}" else "")
                )
                toast(result.caveat ?: "Saved to ${result.folder}")
            }
            is MediaSaver.Result.Failed -> {
                // A stopped save never shows an error; "Download cancelled" was said already.
                if (!job.cancelled) {
                    listener.onViewerNote("save failed: ${result.reason}")
                    toast(result.reason)
                }
            }
            is MediaSaver.Result.Cancelled -> listener.onViewerNote("save stopped and cleaned up")
        }
    }

    /**
     * The cross in the progress ring: stops the save under way. The arrow comes back
     * at once and a short message says so; the saving thread meanwhile cuts the
     * download, stops any joining, and deletes its temporary files and any half-made
     * gallery entry. A new save may be started straight away; it waits its turn
     * behind that clean-up, which takes a moment at most.
     */
    private fun cancelSave() {
        val job = saveJob ?: return
        job.cancel()
        saveJob = null
        saveProgress = null
        listener.onViewerNote("save cancelled")
        showDownload()
        toast("Download cancelled")
    }

    private fun toast(text: String) {
        if (destroyed) return
        Toast.makeText(activity, text, if (text.length > 40) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show()
    }

    /**
     * A thin ring drawn in two colours: a faint full circle, and over it an arc that
     * goes round clockwise from the top as [fraction] grows from 0 to 1. Used for the
     * download's progress; the colours come from the theme ([setColors]).
     */
    private class RingDrawable(private val strokePx: Float) : Drawable() {
        private val track = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = strokePx
        }
        private val arc = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = strokePx
            strokeCap = Paint.Cap.ROUND
        }
        private val oval = RectF()
        private var trackColor = 0
        private var arcColor = 0
        private var opacity = 255

        var fraction = 0f
            set(value) {
                val clean = if (value.isNaN()) 0f else value.coerceIn(0f, 1f)
                if (clean != field) {
                    field = clean
                    invalidateSelf()
                }
            }

        fun setColors(trackColor: Int, arcColor: Int) {
            this.trackColor = trackColor
            this.arcColor = arcColor
            invalidateSelf()
        }

        /** A colour with this drawable's own see-through-ness laid over its own. */
        private fun faded(color: Int): Int = Themes.withAlpha(color, (Color.alpha(color) / 255f) * (opacity / 255f))

        override fun draw(canvas: Canvas) {
            track.color = faded(trackColor)
            arc.color = faded(arcColor)
            val box = bounds
            val half = strokePx / 2f
            oval.set(box.left + half, box.top + half, box.right - half, box.bottom - half)
            canvas.drawOval(oval, track)
            if (fraction > 0f) canvas.drawArc(oval, -90f, 360f * fraction, false, arc)
        }

        override fun setAlpha(alpha: Int) {
            opacity = alpha.coerceIn(0, 255)
            invalidateSelf()
        }

        override fun setColorFilter(colorFilter: ColorFilter?) {
            track.colorFilter = colorFilter
            arc.colorFilter = colorFilter
            invalidateSelf()
        }

        @Deprecated("Required by Drawable on older Android versions", ReplaceWith("PixelFormat.TRANSLUCENT"))
        override fun getOpacity(): Int = PixelFormat.TRANSLUCENT
    }

    private companion object {
        private val AUDIO: AudioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
            .build()

        const val PREF_MUTED = "viewerMuted"
        const val HOST_CALL_SECONDS = 20L
        const val HOST_WAIT_MS = 30_000L
        const val HOST_GAP_MS = 350L
        const val HOST_REST_MS = 10L * 60 * 1000
        const val PREF_HOST = "host."
        const val SEEK_STEPS = 1000L

        const val TYPE_PICTURE = 0
        const val TYPE_VIDEO = 1

        /** How long the viewer takes to fade in. */
        const val FADE_IN_MS = 140L

        /**
         * How long the buttons take to come and to go. These are the times Android
         * itself takes to slide its bars in and out, and the same easing, so the two
         * move as one.
         */
        const val BARS_SHOW_MS = 275L
        const val BARS_HIDE_MS = 340L
        val BARS_MOTION = PathInterpolator(0.4f, 0f, 0.2f, 1f)

        /** After the viewer closes, the app keeps the room of the phone's bars this long while they come back. */
        const val BAR_ROOM_MS = 1000L

        /** A playing video's controls fade away this long after the last touch. */
        const val BARS_STAY_MS = 3000L

        /** The viewer waits no longer than this for its glass before appearing without it. */
        const val GLASS_WAIT_MS = 90L

        /** How much of the theme's background colour is washed over the blurred screen. */
        const val GLASS_TINT = 0.6f

        /** How solid the disc behind each button is. */
        const val DISC_STRENGTH = 0.74f

        /**
         * The longest side the lighter copy of a picture is ever decoded at, and the
         * full-size copy on Android 8 (see [SharpDecoder]).
         */
        const val MAX_PICTURE_PX = 4096

        /**
         * The most memory the full-size copy of a zoomed picture may take: 64 MB is a
         * picture of 16 million dots (a 12-megapixel photo whole, or a long screenshot
         * 1080 dots wide and 15,000 tall); phones with less memory get less.
         */
        const val SHARP_BYTES = 64L * 1024 * 1024
        const val SHARP_BYTES_SOME = 40L * 1024 * 1024
        const val SHARP_BYTES_FEW = 24L * 1024 * 1024

        /** The longest side of the full-size copy on Android 9 and later, which draws larger pictures in tiles. */
        const val SHARP_SIDE = 16384

        /** How often a full-size copy that would not load is tried again. */
        const val SHARP_TRIES = 2

        /** How far apart the shapes of two copies of a picture may be and still be the same picture: 3%. */
        const val SAME_SHAPE = 0.03f

        const val IMAGE_CACHE_BYTES = 150L * 1024 * 1024
    }
}
