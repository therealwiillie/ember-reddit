package app.ember.reader

/** What YouTube's player means by the numbers it gives when it cannot play a video, in words. */
object TubeErrors {

    /** For the person, in one line. What happens next ("Opening it in YouTube") is added to it. */
    fun words(code: Int): String = when (code) {
        100 -> "YouTube says this video is gone or private."
        101, 150 -> "This video can only be watched on YouTube itself."
        else -> "YouTube's player could not play this video."
    }

    /** For the diagnostics diary. */
    fun detail(code: Int): String = "error $code, " + when (code) {
        2 -> "the video's name is not a name"
        5 -> "the player itself failed"
        100 -> "the video is gone or private"
        101, 150 -> "its owner does not allow it outside YouTube"
        152, 153 -> "YouTube did not accept who is showing the player"
        else -> "not one that YouTube explains"
    }
}
