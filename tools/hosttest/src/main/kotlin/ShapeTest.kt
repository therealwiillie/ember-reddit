// Checks for when a video in the viewer may be seen, and in what shape (VideoShape.kt).
// Run by main in HostTest.kt.
import app.ember.reader.VideoShape
import kotlin.math.abs

/** The player's picture on the screen. It counts every moment at which a frame could be seen in a wrong shape. */
private class Screen(val real: Float) : VideoShape.Door {
    var ratio = 0f
    var visible = true
    val notes = ArrayList<String>()
    val seen = ArrayList<Float>()

    override fun fit(ratio: Float) { this.ratio = ratio; look() }
    override fun show(visible: Boolean) { this.visible = visible; look() }
    override fun note(text: String) { notes += text }
    /** What the phone could draw at this very moment. */
    fun look() { if (visible) seen += ratio }
    val everWrong get() = seen.any { abs(it - real) > 0.01f }
}

fun checkShape() {
    data class Kind(val name: String, val w: Int, val h: Int, val dot: Float = 1f)
    val kinds = listOf(Kind("landscape", 1280, 720), Kind("portrait", 720, 1280), Kind("square", 720, 720),
        Kind("very wide", 1920, 400), Kind("one with dots that are not square", 720, 576, 64f / 45f))
    for (kind in kinds) {
        val real = kind.w * kind.dot / kind.h
        // as the player does it: the frame first, the shape a moment later, then "the first frame is there"
        for (promise in listOf("is said beforehand", "is not known beforehand", "is said wrongly beforehand")) {
            val screen = Screen(real)
            val shape = VideoShape(screen)
            when (promise) {
                "is said beforehand" -> shape.opened((kind.w * kind.dot).toInt(), kind.h)
                "is not known beforehand" -> shape.opened(0, 0)
                else -> shape.opened(100, 300)
            }
            check("${kind.name}, when the shape $promise: nothing is seen to begin with", !screen.visible && !shape.shown && (promise != "is said beforehand" || abs(screen.ratio - real) < 0.01f), screen.ratio)
            screen.look()           // the first frame is put on the screen
            shape.measured(kind.w, kind.h, kind.dot)
            screen.look()
            check("...nor when only the shape is known", !screen.visible)
            shape.firstFrame()
            check("...then it is seen, in its own shape", screen.visible && shape.shown && abs(screen.ratio - real) < 0.01f, screen.ratio)
            check("...and never for a moment in another", !screen.everWrong, screen.seen)
            check("...a wrong word beforehand is put in the diary, a right one is not", screen.notes.size == (if (promise == "is said wrongly beforehand") 1 else 0), screen.notes)
        }
    }
    run {
        // the first address fails once its shape was told; the second one stands upright
        val screen = Screen(0.5f)
        val shape = VideoShape(screen)
        shape.opened(0, 0)
        shape.measured(800, 400, 1f)
        shape.again()
        shape.firstFrame()
        check("a second address of another shape: its first frame is not seen in the shape of the first", !screen.visible)
        shape.measured(400, 800, 1f)
        check("...only in its own", screen.visible && screen.ratio == 0.5f && !screen.everWrong, screen.seen)
    }
    run {
        val screen = Screen(2f)
        val shape = VideoShape(screen)
        shape.opened(0, 0)
        shape.firstFrame()
        check("a first frame with no shape told yet stays unseen", !screen.visible)
        shape.measured(0, 0, 1f)
        check("...and a shape of nothing is no shape", !screen.visible)
        shape.measured(800, 400, 1f)
        check("...it is seen once the shape is told", screen.visible && screen.ratio == 2f && !screen.everWrong)
        // the address stops working half-way: the next one may have another shape
        shape.again()
        check("another address for the same video: unseen again", !screen.visible && !shape.shown)
        shape.firstFrame()
        check("...until that one has been measured too", !screen.visible)
        shape.measured(800, 400, 1f)
        check("...and then seen", screen.visible && !screen.everWrong)
        // a sharper copy of the same video while it plays
        shape.measured(1600, 800, 1f)
        check("a sharper copy while playing changes nothing to see", screen.visible && screen.ratio == 2f)
        // the next video of a gallery, in a new picture
        shape.opened(300, 600)
        check("the next video starts unseen", !screen.visible && screen.ratio == 0.5f)
        shape.measured(300, 600, Float.NaN)
        shape.firstFrame()
        check("...and a nonsense dot counts as square", screen.visible && screen.ratio == 0.5f)
    }
}
