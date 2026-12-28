package app.ember.reader

/**
 * Decides when the viewer's video has the phone's sound, so that whatever was playing
 * before (YouTube in its small window, music, a podcast) is only stopped while there is
 * something to hear, and may carry on by itself afterwards.
 *
 * Android lets one app at a time have the sound. An app can take it "for good", and
 * whoever had it is then never told that it is free again; or "for a while", and then
 * it is told as soon as the sound is handed back. Ember takes it for a while, and:
 *
 *  - only when a video with sound really starts to play with its sound on. A silent
 *    clip, or a video you have muted, never takes it;
 *  - hands it back when the video ends, when you mute it, when it is closed or swiped
 *    away for something that makes no sound, and when Ember leaves the screen;
 *  - keeps it while you have the video paused in the viewer, and in the short gaps of a
 *    video (loading, another address being tried, the next video of a gallery);
 *  - when another app or a call takes the sound, the video is paused, and stays so until
 *    you press play yourself.
 *
 * Until Android has said yes the video is kept silent, so nothing is ever heard over
 * somebody else's sound. This class holds only the rules, so they can be tested without
 * a phone; MediaViewer tells it what happens and does what it asks through [Door].
 */
class SoundKeeper(private val door: Door) {

    interface Door {
        /** Ask Android for the sound, for a while. False when it says no (during a call). */
        fun take(): Boolean

        /** Give it back, so that whoever had it before may carry on. */
        fun handBack(why: String)

        /** Let the video be heard, or not. */
        fun setAudible(audible: Boolean)

        /** Pause the video. `refused`: Android did not give Ember the sound, rather than taking it away. */
        fun pauseVideo(refused: Boolean)
    }

    /** Android knows of Ember's wish for the sound: it has to be handed back at some point. */
    private var asked = false

    /** Ember has the sound now. */
    var held = false
        private set

    private var playing = false
    private var hasSound = false
    private var muted = false
    private var onScreen = true

    /** A video is about to be loaded. Whether it has any sound is not known yet. */
    fun opened(muted: Boolean) {
        playing = false
        hasSound = false
        setMuted(muted)
    }

    /** The video is loaded this far: it has a sound track, or it has none. */
    fun soundKnown(has: Boolean) {
        hasSound = has
        if (has) settle() else giveUp("the video is silent")
    }

    /** The picture has started or stopped moving: played, paused, or waiting for more of it. */
    fun playingChanged(on: Boolean) {
        playing = on
        settle()
    }

    fun setMuted(on: Boolean) {
        muted = on
        if (on) giveUp("muted")
        settle()
    }

    /** The video has come to its end. (One that repeats never does.) */
    fun ended() {
        playing = false
        giveUp("the video ended")
    }

    /** The video is gone from the viewer, and nothing plays in its place. */
    fun closed() {
        playing = false
        hasSound = false
        giveUp("the video closed")
    }

    /** Ember has come onto the screen, or left it. */
    fun onScreen(on: Boolean) {
        onScreen = on
        if (!on) giveUp("Ember left the screen")
        settle()
    }

    /** Another app has the sound now. `forGood`: it did not ask for it only for a while. */
    fun taken(forGood: Boolean) {
        if (!asked) return            // handed back a moment ago: no business of Ember's any more
        held = false
        door.setAudible(false)
        if (forGood) giveUp("another app took it")
        door.pauseVideo(refused = false)
    }

    /** The call is over: Ember has the sound again. The video stays paused until you press play. */
    fun returned() {
        if (!asked) return
        held = true
        settle()
    }

    /** Takes the sound if there is something to hear, and lets the video be heard only if Ember has it. */
    private fun settle() {
        val wanted = playing && hasSound && !muted && onScreen
        if (wanted && !held) {
            held = door.take()
            if (held) {
                asked = true
            } else {
                door.setAudible(false)
                door.pauseVideo(refused = true)
                return
            }
        }
        door.setAudible(held && !muted)
    }

    private fun giveUp(why: String) {
        held = false
        door.setAudible(false)
        if (!asked) return
        asked = false
        door.handBack(why)
    }
}
