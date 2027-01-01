package app.ember.reader

/**
 * Lets the app that was playing before (YouTube in its small window, music) carry on
 * after a YouTube video was watched inside Ember. Pure rules, so that they can be
 * checked without a phone ([Door] is Android).
 *
 * For Reddit's own videos Ember takes the phone's sound "for a while" and hands it back,
 * which tells the other app by itself (see [SoundKeeper]). YouTube's player lives in a
 * web page, and there Android's web page part takes the sound instead, always "for good":
 * the other app stops and is never told that it may go on. Ember has no say in that. What
 * it can do is press "play" for you afterwards, as the button on a pair of headphones
 * does; the phone passes that to whichever app was playing last.
 *
 * So it is only pressed when all of this is true: something was playing when the video
 * was opened, the video has really played, it has ended or been closed while Ember is on
 * the screen, no call is going on, and nothing is heard by then. Not when the video goes
 * on in the YouTube app, and not when you leave Ember: what you do next is not Ember's
 * to guess.
 */
class CarryOn(private val door: Door) {

    interface Door {
        /** Is anything on the phone playing sound at this moment? */
        fun somethingPlaying(): Boolean

        /** Is there a call, or is the phone ringing? */
        fun inCall(): Boolean

        /** Runs this later. */
        fun later(delay: Long, run: () -> Unit)

        /** Presses "play", as a headphone's button does. */
        fun pressPlay()

        /** A line for the diagnostics diary. */
        fun note(text: String)
    }

    /** Something else was playing and this video has stopped it, or will. */
    private var owed = false
    private var played = false

    /** "Play" was pressed for it. Should the video be played once more, it is stopped once more. */
    private var given = false

    /** Goes up with everything that happens, so that a look planned before that comes to nothing. */
    private var run = 0

    /** A YouTube video is about to be opened inside Ember. */
    fun opened() {
        run++
        owed = door.somethingPlaying()
        played = false
        given = false
    }

    /** It plays. */
    fun playing() {
        run++
        played = true
        if (given) {
            given = false
            owed = true
        }
    }

    /** It has ended, or was closed. */
    fun over(why: String) {
        if (!owed || !played) return
        owed = false
        given = true
        run++
        look(run, why, 1)
    }

    /** The video goes on elsewhere, or you have left Ember: nothing is pressed. */
    fun dropped() {
        run++
        owed = false
        given = false
    }

    /**
     * The web page's own sound takes a moment to die away, so a few looks are taken
     * before deciding that the other app is playing again already.
     */
    private fun look(mine: Int, why: String, time: Int) {
        door.later(if (time == 1) FIRST_LOOK_MS else NEXT_LOOK_MS) {
            when {
                mine != run -> Unit
                door.inCall() -> door.note("sound: a call is going on, so the other app is left as it is")
                !door.somethingPlaying() -> {
                    door.note("sound: pressed play for the app that was playing before ($why)")
                    door.pressPlay()
                }
                time < LOOKS -> look(mine, why, time + 1)
                else -> door.note("sound: something is playing already ($why)")
            }
        }
    }

    companion object {
        const val FIRST_LOOK_MS = 700L
        const val NEXT_LOOK_MS = 900L
        const val LOOKS = 3
    }
}
