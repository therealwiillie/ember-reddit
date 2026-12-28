// Checks for when the viewer's video has the phone's sound (SoundKeeper.kt), against a
// stand-in for Android. Run by main in HostTest.kt.
import app.ember.reader.SoundKeeper

/** Android and the viewer's player, as far as SoundKeeper has to do with them. */
private class Phone : SoundKeeper.Door {
    /** How often the sound was asked for, and how often that made a difference to the other app. */
    var asks = 0
    var takes = 0
    var backs = 0
    var inCall = false
    var heard = false
    var pauses = 0
    var refusals = 0
    val reasons = ArrayList<String>()
    lateinit var keeper: SoundKeeper

    /** Is the other app (YouTube, say) being kept from playing? */
    val otherStopped get() = takes > backs

    override fun take(): Boolean { asks++; if (inCall) return false; if (takes == backs) takes++; return true }
    override fun handBack(why: String) { backs++; reasons += why }
    override fun setAudible(audible: Boolean) { heard = audible }
    override fun pauseVideo(refused: Boolean) { pauses++; if (refused) refusals++; keeper.playingChanged(false) }
}

private fun phone(muted: Boolean = false): Pair<Phone, SoundKeeper> {
    val phone = Phone()
    val keeper = SoundKeeper(phone)
    phone.keeper = keeper
    keeper.opened(muted)
    return phone to keeper
}

fun checkSound() {
    // ---- a video with sound, watched to its end
    run {
        val (phone, video) = phone()
        check("opening a video does not stop the other app yet", !phone.otherStopped && !phone.heard)
        video.soundKnown(true)
        check("...nor does having loaded it", !phone.otherStopped && !phone.heard)
        video.playingChanged(true)
        check("playing with sound takes the sound, once", phone.otherStopped && phone.takes == 1 && phone.heard)
        video.playingChanged(false)
        check("waiting for more of the video keeps it", phone.otherStopped)
        video.playingChanged(true)
        check("...without asking again", phone.asks == 1 && phone.heard, phone.asks)
        video.ended()
        check("at the end of the video it is handed back", !phone.otherStopped && !phone.heard)
        video.playingChanged(false)
        video.closed()
        check("...once", phone.backs == 1, phone.reasons)
        video.opened(false)
        video.soundKnown(true)
        video.playingChanged(true)
        video.ended()
        video.playingChanged(true)
        check("played again, or moved back from the end, it is taken again", phone.takes == 3 && phone.otherStopped)
    }
    // ---- paused and left open
    run {
        val (phone, video) = phone()
        video.soundKnown(true)
        video.playingChanged(true)
        video.playingChanged(false)
        check("paused by you, the other app stays stopped", phone.otherStopped)
        video.closed()
        check("...until the viewer closes", !phone.otherStopped && phone.reasons == listOf("the video closed"), phone.reasons)
    }
    // ---- silent
    run {
        val (phone, video) = phone()
        video.soundKnown(false)
        video.playingChanged(true)
        video.playingChanged(false)
        video.closed()
        check("a silent clip never touches the other app", phone.takes == 0 && phone.backs == 0 && !phone.heard)
        val (late, slow) = phone()
        slow.playingChanged(true)
        check("while it is not known whether there is sound, nothing is taken and nothing is heard", late.takes == 0 && !late.heard)
        slow.soundKnown(true)
        check("...and once it is, it is", late.otherStopped && late.heard)
    }
    // ---- muted
    run {
        val (phone, video) = phone(muted = true)
        video.soundKnown(true)
        video.playingChanged(true)
        check("a muted video never touches the other app", phone.takes == 0 && !phone.heard)
        video.setMuted(false)
        check("sound turned on while it plays: taken then", phone.otherStopped && phone.heard)
        video.setMuted(true)
        check("muted while it plays: handed back", !phone.otherStopped && !phone.heard && phone.reasons == listOf("muted"), phone.reasons)
        video.playingChanged(false)
        video.setMuted(false)
        check("sound turned on while it is paused: not taken", !phone.otherStopped)
        video.playingChanged(true)
        check("...until it plays", phone.otherStopped && phone.heard)
        video.playingChanged(false)
        video.setMuted(true)
        check("muted while it is paused: handed back", !phone.otherStopped)
        video.closed()
        check("...and nothing more is handed back on closing", phone.takes == phone.backs)
    }
    // ---- leaving Ember
    run {
        val (phone, video) = phone()
        video.soundKnown(true)
        video.playingChanged(true)
        video.playingChanged(false)
        video.onScreen(false)
        check("Ember leaving the screen hands it back", !phone.otherStopped)
        video.playingChanged(true)
        check("...and nothing takes it from there", !phone.otherStopped && !phone.heard)
        video.playingChanged(false)
        video.onScreen(true)
        check("coming back takes nothing: the video stays paused", !phone.otherStopped)
        video.playingChanged(true)
        check("...until you press play", phone.otherStopped && phone.heard)
    }
    // ---- a gallery
    run {
        val (phone, video) = phone()
        video.soundKnown(true)
        video.playingChanged(true)
        video.opened(false)
        check("swiped to another video: kept until it is known whether that has sound", phone.otherStopped)
        video.soundKnown(true)
        video.playingChanged(true)
        check("...and simply kept if it has", phone.otherStopped && phone.takes == 1 && phone.backs == 0)
        video.opened(false)
        video.soundKnown(false)
        check("...and handed back if it is silent", !phone.otherStopped)
        video.opened(false)
        video.soundKnown(true)
        video.playingChanged(true)
        video.closed()
        check("swiped to a picture: handed back", !phone.otherStopped)
        video.opened(false)
        video.soundKnown(true)
        video.playingChanged(true)
        video.opened(true)
        check("swiped to a video that starts muted: handed back at once", !phone.otherStopped)
    }
    // ---- another app takes it: for good
    run {
        val (phone, video) = phone()
        video.soundKnown(true)
        video.playingChanged(true)
        video.taken(forGood = true)
        check("another app starts playing: the video pauses, and is silent", phone.pauses == 1 && phone.refusals == 0 && !phone.heard)
        check("...and Ember has no hold on the sound any more", !phone.otherStopped)
        video.returned()
        video.onScreen(true)
        check("...nor does it start again by surprise", phone.takes == 1 && !video.held)
        video.closed()
        check("...and closing hands nothing back twice", phone.backs == 1, phone.reasons)
        video.opened(false)
        video.soundKnown(true)
        video.playingChanged(true)
        check("...but playing again takes it again", phone.otherStopped && phone.heard)
    }
    // ---- a call
    run {
        val (phone, video) = phone()
        video.soundKnown(true)
        video.playingChanged(true)
        phone.inCall = true
        video.taken(forGood = false)
        check("a call: the video pauses", phone.pauses == 1 && !phone.heard)
        video.playingChanged(true)
        check("played during the call: refused, paused again, never heard", phone.refusals == 1 && !phone.heard)
        phone.inCall = false
        video.returned()
        check("the call is over: it does not start by itself", phone.pauses == 2 && video.held)
        video.playingChanged(true)
        check("...and is heard again once you press play", phone.heard)
        video.closed()
        check("...then handed back as usual", !phone.otherStopped && phone.backs == 1, phone.reasons)
    }
    run {
        val (phone, video) = phone()
        phone.inCall = true
        video.soundKnown(true)
        video.playingChanged(true)
        check("a video opened during a call pauses and says why", phone.refusals == 1 && !phone.heard && phone.takes == 0)
        video.setMuted(true)
        video.playingChanged(true)
        check("...muted, it plays", phone.refusals == 1 && phone.pauses == 1)
        video.closed()
        check("...and nothing is handed back that was never taken", phone.backs == 0)
        video.taken(forGood = true)
        video.returned()
        check("a late word from Android about a sound handed back is passed over", phone.pauses == 1 && !video.held && !phone.heard)
    }
}
