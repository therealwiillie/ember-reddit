package app.ember.reader

/** What YouTube's player means by the numbers it gives when it cannot play a video, in words. */
object TubeErrors {

    /** For the person, in one line. What happens next ("Opening it in YouTube") is added to it. */
    fun words(code: Int): String = when (code) {
        100 -> "YouTube says this video is gone or private."
        101, 150 -> "YouTube does not let this video play here."
        else -> "YouTube's player could not play this video."
    }

    /** For the diagnostics diary. */
    fun detail(code: Int): String = "error $code, " + when (code) {
        2 -> "the video's name is not a name"
        5 -> "the player itself failed"
        100 -> "the video is gone or private"
        // (The same number also comes when YouTube wants to see a sign-in first, "to confirm you're not a bot".)
        101, 150 -> "YouTube does not let it play outside YouTube: its owner's choice, or YouTube wants a sign-in first"
        152, 153 -> "YouTube did not accept who is showing the player"
        else -> "not one that YouTube explains"
    }
}
