package app.ember.reader

import android.Manifest
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Rect
import android.graphics.drawable.ColorDrawable
import android.graphics.drawable.Drawable
import android.media.AudioManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.GestureDetector
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.WebSettings
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.SeekBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.isVisible
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import androidx.recyclerview.widget.RecyclerView
import androidx.viewpager2.widget.ViewPager2
import coil.ImageLoader
import coil.annotation.ExperimentalCoilApi
import coil.decode.GifDecoder
import coil.decode.ImageDecoderDecoder
import coil.disk.DiskCache
import coil.request.Disposable
import coil.request.ImageRequest
import coil.size.Precision
import coil.size.Scale
import com.google.android.material.button.MaterialButton
import okhttp3.OkHttpClient
import java.io.File
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min

/**
 * The full-screen viewer for pictures, galleries and videos.
 *
 * It lies over the whole app on a black background. Pictures can be pinched,
 * double tapped and dragged; galleries swipe sideways with a counter; videos play
 * in a real player (Media3 ExoPlayer) with their sound, a seek bar and a mute
 * button whose setting is remembered. Tap once, swipe up or down, press back or tap the cross to
 * close. The arrow at the top right saves what is on screen to the phone's gallery.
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

        /** A line for the diagnostics diary. */
        fun onViewerNote(text: String)
    }

    /** `src` is shown first; `full` is the original, fetched when you zoom in and when you download. */
    data class Picture(val src: String, val full: String, val width: Int, val height: Int)

    /** The addresses of one video, best first: streaming with sound (hls, dash), then a plain file. */
    data class Video(
        val hls: String?,
        val dash: String?,
        val mp4: String?,
        val width: Int,
        val height: Int,
        val loops: Boolean,
        val guessed: Boolean
    )

    private val frame: ViewerDragLayout
    private val content: View
    private val thumb: ImageView
    private val pager: ViewPager2
    private val videoHolder: FrameLayout
    private val spinner: ProgressBar
    private val failure: View
    private val failureText: TextView
    private val topBar: View
    private val counter: TextView
    private val downloadButton: View
    private val downloadBusy: View
    private val controls: View
    private val playButton: ImageView
    private val seek: SeekBar
    private val timeText: TextView
    private val muteButton: ImageView

    private val backdrop = ColorDrawable(Color.BLACK)
    private val main = Handler(Looper.getMainLooper())
    private val density = activity.resources.displayMetrics.density
    private val userAgent: String = runCatching { WebSettings.getDefaultUserAgent(activity) }.getOrDefault("Mozilla/5.0 (Linux; Android) Ember")

    /** One client for pictures and downloads. Every request carries the WebView's own browser name. */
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

    /** Only needed before Android 10, where saving to the gallery takes a permission. */
    private val askToSave = activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) startSave() else toast("Ember needs that permission to save files.")
    }

    /** The token of what is open, or 0 while the viewer is closed. */
    private var openToken = 0
    private var link = ""
    private var destroyed = false
    private var barsShown = true
    private var saving = false

    private var pictures: List<Picture> = emptyList()
    private val holders = ArrayList<PageHolder>()
    private var thumbRequest: Disposable? = null

    private var video: Video? = null
    private var player: ExoPlayer? = null
    private var playerView: PlayerView? = null
    private var sources: List<Pair<String, String>> = emptyList()
    private var sourceIndex = 0
    private var askedForBetter = false
    private var scrubbing = false
    private var hasAudio = true

    /** Is the app on screen? A video never starts, or starts again, while it is not. */
    private var resumed = true

    /** You pressed pause. Moving on to another address for the same video keeps it paused. */
    private var userPaused = false

    val isOpen: Boolean get() = openToken != 0

    init {
        LayoutInflater.from(activity).inflate(R.layout.viewer, root, true)
        frame = find<ViewerDragLayout>(R.id.viewer_frame)
        content = find<View>(R.id.viewer_content)
        thumb = find<ImageView>(R.id.viewer_thumb)
        pager = find<ViewPager2>(R.id.viewer_pager)
        videoHolder = find<FrameLayout>(R.id.viewer_video)
        spinner = find<ProgressBar>(R.id.viewer_spinner)
        failure = find<View>(R.id.viewer_failure)
        failureText = find<TextView>(R.id.viewer_failure_text)
        topBar = find<View>(R.id.viewer_top)
        counter = find<TextView>(R.id.viewer_counter)
        downloadButton = find<View>(R.id.viewer_download)
        downloadBusy = find<View>(R.id.viewer_download_busy)
        controls = find<View>(R.id.viewer_controls)
        playButton = find<ImageView>(R.id.viewer_play)
        seek = find<SeekBar>(R.id.viewer_seek)
        timeText = find<TextView>(R.id.viewer_time)
        muteButton = find<ImageView>(R.id.viewer_mute)

        root.background = backdrop
        root.visibility = View.GONE
        applyTheme(theme)
        // The phone's volume keys change the media volume while Ember is in front.
        activity.volumeControlStream = AudioManager.STREAM_MUSIC

        frame.content = content
        frame.canStartAt = { x, y -> mayDragFrom(x, y) }
        frame.onProgress = { progress ->
            backdrop.alpha = (255 * (1f - progress)).toInt().coerceIn(0, 255)
            val barAlpha = (1f - progress * 3f).coerceIn(0f, 1f)
            topBar.alpha = barAlpha
            controls.alpha = barAlpha
        }
        frame.onDismissed = { closeNow(notify = true) }
        frame.onTap = { closeOnTap() }

        find<View>(R.id.viewer_close).setOnClickListener { closeNow(notify = true) }
        downloadButton.setOnClickListener { onDownloadPressed() }
        find<MaterialButton>(R.id.viewer_failure_open).setOnClickListener {
            val address = link
            closeNow(notify = true)
            if (address.startsWith("https://")) listener.onViewerOpenLink(address)
        }

        pager.offscreenPageLimit = 1
        pager.registerOnPageChangeCallback(object : ViewPager2.OnPageChangeCallback() {
            override fun onPageSelected(position: Int) {
                showCounter(position)
                // The turning circle belongs to the picture on screen, whichever arrived first.
                val shown = holders.firstOrNull { it.bindingAdapterPosition == position }
                if (shown != null) {
                    spinner.isVisible = !shown.settled
                    if (shown.settled) thumb.isVisible = false
                }
                // A picture you have swiped away from goes back to fitted.
                for (holder in holders) if (holder.bindingAdapterPosition != position) holder.zoom.reset()
                pager.isUserInputEnabled = true
            }
        })

        playButton.setOnClickListener { onPlayPressed() }
        muteButton.setOnClickListener {
            val muted = !prefs.getBoolean(PREF_MUTED, false)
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
            }

            override fun onStopTrackingTouch(bar: SeekBar) {
                scrubbing = false
            }
        })
    }

    /** A view from the viewer's own layout. */
    private fun <T : View> find(id: Int): T =
        root.findViewById<T>(id) ?: error("the viewer layout is missing a view")

    // ------------------------------------------------------------- opening

    /** Shows the viewer at once: black, a turning circle, and the post's thumbnail as a soft stand-in. */
    fun openLoading(token: Int, thumb: String?, link: String) {
        if (destroyed || token == 0) return
        if (isOpen) clearMedia()
        openToken = token
        this.link = link
        askedForBetter = false
        barsShown = true

        frame.reset()
        backdrop.alpha = 255
        topBar.alpha = 1f
        controls.alpha = 1f
        topBar.isVisible = true
        controls.isVisible = false
        counter.text = ""
        failure.isVisible = false
        spinner.isVisible = true
        downloadButton.visibility = View.INVISIBLE
        showSaving(saving)

        this.thumb.setImageDrawable(null)
        this.thumb.isVisible = false
        if (thumb != null && thumb.startsWith("https://")) {
            thumbRequest = imageLoader.enqueue(
                ImageRequest.Builder(activity)
                    .data(thumb)
                    .setHeader("Accept", MediaSaver.IMAGE_ACCEPT)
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

        if (!root.isVisible) {
            root.alpha = 0f
            root.visibility = View.VISIBLE
            root.animate().alpha(1f).setDuration(140).start()
        }
        root.bringToFront()
    }

    /** Shows one picture, or a gallery starting at picture number `start` (counting from 0). */
    fun showPictures(token: Int, pictures: List<Picture>, start: Int) {
        if (destroyed || token != openToken || token == 0) return
        val usable = pictures.filter { it.src.startsWith("https://") && it.full.startsWith("https://") }
        if (usable.isEmpty()) {
            fail(token)
            return
        }
        releasePlayer()
        videoHolder.isVisible = false
        controls.isVisible = false
        video = null
        for (holder in holders) holder.clear()
        holders.clear()
        this.pictures = usable
        failure.isVisible = false
        val first = start.coerceIn(0, usable.size - 1)
        pager.adapter = PictureAdapter()
        pager.setCurrentItem(first, false)
        pager.isUserInputEnabled = true
        pager.isVisible = true
        showCounter(first)
        downloadButton.visibility = View.VISIBLE
        showBars(true)
    }

    /** Plays a video. May be called again for the same token with better addresses. */
    fun showVideo(token: Int, video: Video) {
        if (destroyed || token != openToken || token == 0) return
        val list = ArrayList<Pair<String, String>>()
        video.hls?.takeIf { it.startsWith("https://") }?.let { list += it to MimeTypes.APPLICATION_M3U8 }
        video.dash?.takeIf { it.startsWith("https://") }?.let { list += it to MimeTypes.APPLICATION_MPD }
        video.mp4?.takeIf { it.startsWith("https://") }?.let { list += it to MimeTypes.VIDEO_MP4 }
        if (list.isEmpty()) {
            fail(token)
            return
        }
        pager.adapter = null
        pager.isVisible = false
        pictures = emptyList()
        this.video = video
        sources = list
        sourceIndex = 0
        userPaused = false
        hasAudio = true
        failure.isVisible = false
        spinner.isVisible = true
        counter.text = ""

        val current = player ?: createPlayer()
        current.repeatMode = if (video.loops) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
        videoHolder.isVisible = true
        controls.isVisible = barsShown
        muteButton.isVisible = true
        seek.progress = 0
        seek.secondaryProgress = 0
        timeText.text = "0:00"
        downloadButton.visibility = View.VISIBLE
        applyMute()
        playSource()
        main.removeCallbacks(tick)
        main.post(tick)
    }

    /** Nothing playable was found: say so, and offer the browser. */
    fun fail(token: Int) {
        if (destroyed || token != openToken || token == 0) return
        showFailure("This cannot be shown here.")
    }

    private fun showFailure(text: String) {
        releasePlayer()
        videoHolder.isVisible = false
        controls.isVisible = false
        pager.adapter = null
        pager.isVisible = false
        thumb.isVisible = false
        spinner.isVisible = false
        downloadButton.visibility = View.INVISIBLE
        failureText.text = text
        failure.isVisible = true
        topBar.isVisible = true
        barsShown = true
    }

    // -------------------------------------------------------------- closing

    /** Closes the viewer at once. */
    fun close() {
        closeNow(notify = true)
    }

    /** Back was pressed. True when the viewer was open (and is now closed). */
    fun onBackPressed(): Boolean {
        if (!isOpen) return false
        closeNow(notify = true)
        return true
    }

    private fun closeNow(notify: Boolean) {
        if (!isOpen) return
        openToken = 0
        clearMedia()
        root.animate().cancel()
        root.visibility = View.GONE
        root.keepScreenOn = false
        frame.reset()
        if (notify && !destroyed) listener.onViewerClosed()
    }

    /** Lets go of whatever is showing: the player, the pictures, requests still under way. */
    private fun clearMedia() {
        main.removeCallbacks(tick)
        releasePlayer()
        thumbRequest?.dispose()
        thumbRequest = null
        thumb.setImageDrawable(null)
        thumb.isVisible = false
        pager.adapter = null
        for (holder in holders) holder.clear()
        holders.clear()
        pager.isVisible = false
        videoHolder.isVisible = false
        pictures = emptyList()
        video = null
        sources = emptyList()
        scrubbing = false
    }

    fun onActivityPaused() {
        resumed = false
        player?.pause()
        showPlayState()
    }

    /** The app is on screen again. A video that was stopped by leaving stays paused until you press play. */
    fun onActivityResumed() {
        resumed = true
    }

    fun onActivityDestroyed() {
        if (destroyed) return
        closeNow(notify = false)
        destroyed = true
        main.removeCallbacksAndMessages(null)
        worker.shutdown()
        runCatching { imageLoader.shutdown() }
    }

    /** Keeps the buttons and the video controls clear of the status bar, cut-outs and gesture bar. */
    /**
     * The viewer always lies on black, so its words and icons stay white whatever
     * the theme. What follows the theme is the accent: the turning circles, the
     * seek bar and the buttons. (An accent too dark to show on black is lightened.)
     */
    fun applyTheme(theme: Theme) {
        this.theme = theme
        val accent = ColorStateList.valueOf(theme.accentOnBlack)
        spinner.indeterminateTintList = accent
        (downloadBusy as? ProgressBar)?.indeterminateTintList = accent
        seek.progressTintList = accent
        seek.thumbTintList = accent
        styleButton(root.findViewById(R.id.viewer_failure_open))
        // Gallery pages already made keep their buttons; they are few and short-lived.
    }

    private fun styleButton(button: MaterialButton) {
        button.backgroundTintList = ColorStateList.valueOf(theme.accentOnBlack)
        button.setTextColor(if (Themes.contrast(Color.BLACK, theme.accentOnBlack) >= 4.5) Color.BLACK else Color.WHITE)
    }

    fun applyInsets(left: Int, top: Int, right: Int, bottom: Int) {
        val shade = (20 * density).toInt()
        topBar.setPadding(left, top, right, shade)
        controls.setPadding(left, shade, right, bottom)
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

    private fun showBars(show: Boolean) {
        barsShown = show
        topBar.isVisible = show
        controls.isVisible = show && video != null && !failure.isVisible
    }

    /**
     * A single tap on the picture or video closes the viewer. It is done a moment
     * later, not inside the touch itself, because closing removes the view that was
     * tapped. (A double tap still zooms: a picture waits to see that a second tap is
     * not coming.)
     */
    private fun closeOnTap() {
        val token = openToken
        main.post { if (token != 0 && token == openToken) closeNow(notify = true) }
    }

    private fun showCounter(position: Int) {
        counter.text = if (pictures.size > 1) "${position + 1} / ${pictures.size}" else ""
    }

    /** Swipe-down-to-close may not start on the buttons or the video controls, or on a zoomed picture. */
    private fun mayDragFrom(x: Float, y: Float): Boolean {
        if (!isOpen) return false
        val spot = Rect()
        for (bar in listOf(topBar, controls)) {
            if (!bar.isVisible) continue
            bar.getHitRect(spot)
            if (spot.contains(x.toInt(), y.toInt())) return false
        }
        if (pictures.isNotEmpty()) {
            val current = holders.firstOrNull { it.bindingAdapterPosition == pager.currentItem }
            if (current != null && current.zoom.isZoomed) return false
        }
        return true
    }

    // -------------------------------------------------------------- pictures

    /** How big to decode the first copy of a picture: a little more than the screen. */
    private fun firstSize(): Int {
        val metrics = activity.resources.displayMetrics
        return min(MAX_PICTURE_PX, (max(metrics.widthPixels, metrics.heightPixels) * 1.5f).toInt())
    }

    private fun pictureRequest(address: String, size: Int, onDone: (Drawable?) -> Unit): Disposable =
        imageLoader.enqueue(
            ImageRequest.Builder(activity)
                .data(address)
                .setHeader("Accept", MediaSaver.IMAGE_ACCEPT)
                // Never larger than this on its long side, so a huge picture cannot be too big to draw.
                .size(size, size)
                .scale(Scale.FIT)
                .precision(Precision.INEXACT)
                .target(onError = { onDone(null) }, onSuccess = { onDone(it) })
                .build()
        )

    private inner class PictureAdapter : RecyclerView.Adapter<PageHolder>() {
        override fun getItemCount(): Int = pictures.size

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): PageHolder {
            val fill = ViewGroup.LayoutParams.MATCH_PARENT
            val wrap = ViewGroup.LayoutParams.WRAP_CONTENT
            val page = FrameLayout(activity)
            page.layoutParams = RecyclerView.LayoutParams(fill, fill)
            val zoom = ZoomImageView(activity)
            page.addView(zoom, FrameLayout.LayoutParams(fill, fill))
            val problem = TextView(activity).apply {
                text = "This picture could not be loaded."
                setTextColor(WORDS_ON_BLACK)
                textSize = 15f
                gravity = Gravity.CENTER
            }
            val open = MaterialButton(activity).apply {
                text = "Open in browser"
                setAllCaps(false)
                styleButton(this)
            }
            val error = LinearLayout(activity).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                visibility = View.GONE
                val pad = (32 * density).toInt()
                setPadding(pad, pad, pad, pad)
                addView(problem, LinearLayout.LayoutParams(wrap, wrap))
                addView(open, LinearLayout.LayoutParams(wrap, (48 * density).toInt()).apply { topMargin = (16 * density).toInt() })
            }
            page.addView(error, FrameLayout.LayoutParams(fill, wrap, Gravity.CENTER))
            val holder = PageHolder(page, zoom, error)
            open.setOnClickListener {
                val address = link
                closeNow(notify = true)
                if (address.startsWith("https://")) listener.onViewerOpenLink(address)
            }
            holders += holder
            return holder
        }

        override fun onBindViewHolder(holder: PageHolder, position: Int) {
            holder.bind(pictures[position])
        }

        override fun onViewRecycled(holder: PageHolder) {
            holder.clear()
        }
    }

    /** One page of the gallery: a zoomable picture, or a message if it would not load. */
    private inner class PageHolder(
        page: View,
        val zoom: ZoomImageView,
        private val error: View
    ) : RecyclerView.ViewHolder(page) {
        private var picture: Picture? = null
        private var firstRequest: Disposable? = null
        private var fullRequest: Disposable? = null
        private var fullAsked = false
        private var loaded = false

        /** The picture is showing, or has failed for good: nothing more to wait for. */
        var settled = false
            private set

        init {
            zoom.onTap = { closeOnTap() }
            zoom.onZoomedChanged = { zoomed ->
                if (bindingAdapterPosition == pager.currentItem) pager.isUserInputEnabled = !zoomed
            }
            zoom.onZoom = { amount -> if (amount > SHARPEN_AT) sharpen() }
        }

        fun bind(item: Picture) {
            clear()
            picture = item
            error.isVisible = false
            if (bindingAdapterPosition == pager.currentItem || !loadedAny()) spinner.isVisible = true
            firstRequest = pictureRequest(item.src, firstSize()) { drawable ->
                if (picture !== item) return@pictureRequest
                when {
                    drawable != null -> show(drawable, keepView = false)
                    // The lighter copy failed; the original may still be there.
                    item.full != item.src && !fullAsked -> sharpen()
                    else -> showError()
                }
            }
        }

        /** Fetches the original once you zoom in far enough to tell the difference. */
        private fun sharpen() {
            val item = picture ?: return
            if (fullAsked || item.full == item.src) return
            fullAsked = true
            fullRequest = pictureRequest(item.full, MAX_PICTURE_PX) { drawable ->
                if (picture !== item) return@pictureRequest
                if (drawable != null) show(drawable, keepView = loaded) else if (!loaded) showError()
            }
        }

        private fun show(drawable: Drawable, keepView: Boolean) {
            loaded = true
            zoom.setPicture(drawable, keepView)
            error.isVisible = false
            arrived()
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

        private fun loadedAny(): Boolean = holders.any { it.loaded }

        fun clear() {
            firstRequest?.dispose()
            fullRequest?.dispose()
            firstRequest = null
            fullRequest = null
            picture = null
            fullAsked = false
            loaded = false
            settled = false
            zoom.setPicture(null, keepView = false)
        }
    }

    // ---------------------------------------------------------------- video

    @OptIn(UnstableApi::class)
    private fun createPlayer(): ExoPlayer {
        val http = DefaultHttpDataSource.Factory()
            .setUserAgent(userAgent)
            .setConnectTimeoutMs(15_000)
            .setReadTimeoutMs(20_000)
        val created = ExoPlayer.Builder(activity)
            .setMediaSourceFactory(DefaultMediaSourceFactory(activity).setDataSourceFactory(http))
            // Tells Android this is a film with sound: other audio is paused while it plays
            // and it pauses for a phone call.
            .setAudioAttributes(AUDIO, false)
            // Pulling out headphones pauses it rather than blaring from the speaker.
            .setHandleAudioBecomingNoisy(true)
            .build()
        created.addListener(playerListener)

        val view = PlayerView(activity)
        view.setUseController(false)
        view.setShutterBackgroundColor(Color.BLACK)
        view.setBackgroundColor(Color.TRANSPARENT)
        view.player = created
        val fill = ViewGroup.LayoutParams.MATCH_PARENT
        videoHolder.removeAllViews()
        videoHolder.addView(view, FrameLayout.LayoutParams(fill, fill))
        // The player itself ignores touches; this sheet over it hears the taps.
        val touch = View(activity)
        val taps = GestureDetector(activity, object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(e: MotionEvent): Boolean = true
            override fun onSingleTapUp(e: MotionEvent): Boolean {
                closeOnTap()
                return true
            }
        })
        touch.setOnTouchListener { _, event -> taps.onTouchEvent(event) }
        videoHolder.addView(touch, FrameLayout.LayoutParams(fill, fill))

        player = created
        playerView = view
        return created
    }

    private val playerListener = object : Player.Listener {
        override fun onPlaybackStateChanged(playbackState: Int) {
            if (player == null) return
            when (playbackState) {
                Player.STATE_BUFFERING -> spinner.isVisible = true
                Player.STATE_READY -> {
                    spinner.isVisible = false
                    thumb.isVisible = false
                }
                Player.STATE_ENDED -> spinner.isVisible = false
                else -> Unit
            }
            showPlayState()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            if (player == null) return
            root.keepScreenOn = isPlaying
            showPlayState()
        }

        override fun onTracksChanged(tracks: Tracks) {
            if (player == null || tracks.isEmpty) return
            // A clip with no sound at all has no use for a mute button.
            hasAudio = tracks.containsType(C.TRACK_TYPE_AUDIO)
            muteButton.isVisible = hasAudio
        }

        override fun onPlayerError(error: PlaybackException) {
            if (player == null) return
            listener.onViewerNote("video address ${sourceIndex + 1} of ${sources.size} failed: ${error.errorCodeName}")
            sourceIndex++
            playSource()
        }
    }

    /** Starts the next address in the list, or gives up when there are none left. */
    private fun playSource() {
        val current = player ?: return
        val token = openToken
        if (sourceIndex >= sources.size) {
            current.stop()
            current.clearMediaItems()
            if (video?.guessed == true && !askedForBetter) {
                // The addresses were worked out from the post's link. Ask for the real ones.
                askedForBetter = true
                spinner.isVisible = true
                listener.onViewerNeedsBetterSource(token)
            } else {
                showFailure("This video cannot be played here.")
            }
            return
        }
        val (address, type) = sources[sourceIndex]
        current.setMediaItem(MediaItem.Builder().setUri(address).setMimeType(type).build())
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
        videoHolder.removeAllViews()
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
    private fun applyMute() {
        val muted = prefs.getBoolean(PREF_MUTED, false)
        player?.volume = if (muted) 0f else 1f
        // Other sound (your music) is only interrupted by a video that will be heard.
        player?.setAudioAttributes(AUDIO, !muted && video?.loops != true)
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
        if (saving || !isOpen) return
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            ContextCompat.checkSelfPermission(activity, Manifest.permission.WRITE_EXTERNAL_STORAGE) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            askToSave.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            return
        }
        startSave()
    }

    /** Saves what is on screen right now: the picture showing in a gallery, or the video with its sound. */
    private fun startSave() {
        if (saving || !isOpen || destroyed) return
        val clip = video
        val picture = pictures.getOrNull(pager.currentItem)
        if (clip == null && picture == null) return
        saving = true
        showSaving(true)
        listener.onViewerNote(if (clip != null) "saving a video" else "saving a picture")
        worker.execute {
            val result = try {
                if (clip != null) saver.saveVideo(clip.dash, clip.mp4) else saver.savePicture(picture!!.full, picture.src)
            } catch (e: Exception) {
                MediaSaver.Result.Failed("Saving failed.")
            }
            main.post {
                saving = false
                if (destroyed) return@post
                showSaving(false)
                when (result) {
                    is MediaSaver.Result.Saved -> {
                        listener.onViewerNote("saved to ${result.folder}" + (result.caveat?.let { " ($it)" } ?: ""))
                        toast(result.caveat ?: "Saved to ${result.folder}")
                    }
                    is MediaSaver.Result.Failed -> {
                        listener.onViewerNote("save failed: ${result.reason}")
                        toast(result.reason)
                    }
                }
            }
        }
    }

    private fun showSaving(busy: Boolean) {
        downloadBusy.isVisible = busy
        if (busy) {
            downloadButton.visibility = View.INVISIBLE
        } else if (isOpen && !failure.isVisible && (video != null || pictures.isNotEmpty())) {
            downloadButton.visibility = View.VISIBLE
        }
    }

    private fun toast(text: String) {
        if (destroyed) return
        Toast.makeText(activity, text, if (text.length > 40) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show()
    }

    private companion object {
        /** Words in the viewer: soft white, because the viewer is always on black. */
        const val WORDS_ON_BLACK = 0xB3FFFFFF.toInt()

        private val AUDIO: AudioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
            .build()

        const val PREF_MUTED = "viewerMuted"
        const val SEEK_STEPS = 1000L

        /** The longest side a picture is ever decoded at. */
        const val MAX_PICTURE_PX = 4096

        /** Zoom past this and the original picture is fetched in place of the lighter copy. */
        const val SHARPEN_AT = 1.5f
        const val IMAGE_CACHE_BYTES = 150L * 1024 * 1024
    }
}
