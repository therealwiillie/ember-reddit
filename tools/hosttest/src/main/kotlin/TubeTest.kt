// Checks for YouTube links opened inside Ember: which video a link stands for and where
// it starts (TubeLink.kt), where the player and the buttons go on every kind of screen
// (TubeLayout.kt), when the app that was playing before is asked to carry on
// (CarryOn.kt), what is said when a video will not play (TubeErrors.kt) and the page
// that holds the player (assets/youtube.html). Run by main in HostTest.kt.
import app.ember.reader.CarryOn
import app.ember.reader.TubeErrors
import app.ember.reader.TubeLayout
import app.ember.reader.TubeLayout.Box
import app.ember.reader.TubeLink
import app.ember.reader.YouTubeChoice
import java.io.File

private const val ID = "dQw4w9WgXcQ"

fun checkTube() {
    checkTubeLinks()
    checkTubeLayout()
    checkCarryOn()
    checkTubeWords()
}

private fun checkTubeLinks() {
    // address to where it should start
    val videos = linkedMapOf(
        "https://www.youtube.com/watch?v=$ID" to 0,
        "http://youtube.com/watch?v=$ID" to 0,
        "https://m.youtube.com/watch?v=$ID" to 0,
        "https://music.youtube.com/watch?v=$ID&si=abc" to 0,
        "https://gaming.youtube.com/watch?v=$ID" to 0,
        "HTTPS://WWW.YouTube.com/watch?v=$ID" to 0,
        "https://www.youtube.com/watch?v=$ID&t=90" to 90,
        "https://www.youtube.com/watch?v=$ID&t=90s" to 90,
        "https://www.youtube.com/watch?v=$ID&t=1m30s" to 90,
        "https://www.youtube.com/watch?v=$ID&t=1h2m3s" to 3723,
        "https://www.youtube.com/watch?v=$ID&t=2h" to 7200,
        "https://www.youtube.com/watch?v=$ID&t=5m" to 300,
        "https://www.youtube.com/watch?t=42&v=$ID" to 42,
        "https://www.youtube.com/watch?v=$ID#t=75" to 75,
        "https://www.youtube.com/watch?v=$ID#t=1m15s" to 75,
        "https://www.youtube.com/watch?v=$ID&t=1:30" to 90,
        "https://www.youtube.com/watch?v=$ID&t=1:02:03" to 3723,
        "https://www.youtube.com/watch?v=$ID&t=12.7" to 12,
        "https://www.youtube.com/watch?v=$ID&time_continue=33" to 33,
        "https://www.youtube.com/watch?v=$ID&start=15" to 15,
        "https://www.youtube.com/watch?v=$ID&t=soon" to 0,
        "https://www.youtube.com/watch?v=$ID&t=" to 0,
        "https://www.youtube.com/watch?v=$ID&t=-5" to 0,
        "https://www.youtube.com/watch?v=$ID&t=99999999999999999999" to 0,
        "https://www.youtube.com/watch?feature=youtu.be&v=$ID&ab_channel=Some+One" to 0,
        "https://www.youtube.com/watch?v=$ID&amp;t=20" to 20,
        // a video opened from inside a playlist is that one video
        "https://www.youtube.com/watch?v=$ID&list=PL1234567890&index=3" to 0,
        "https://www.youtube.com/watch/$ID" to 0,
        "https://www.youtube.com/?v=$ID" to 0,
        "https://www.youtube.com/watch_popup?v=$ID" to 0,
        "https://youtu.be/$ID" to 0,
        "http://youtu.be/$ID/" to 0,
        "https://www.youtu.be/$ID" to 0,
        "https://youtu.be/$ID?t=61" to 61,
        "https://youtu.be/$ID?si=AbCdEf123&t=61" to 61,
        "https://youtu.be/$ID?t=1m1s" to 61,
        "https://youtu.be/$ID?si=AbCdEf123?t=61" to 61,
        "https://youtu.be/$ID&t=61" to 61,
        "https://www.youtube.com/live/$ID?si=abc&t=100" to 100,
        "https://www.youtube.com/live/$ID" to 0,
        "https://www.youtube.com/embed/$ID?start=7&autoplay=1" to 7,
        "https://www.youtube-nocookie.com/embed/$ID" to 0,
        "https://www.youtube.com/v/$ID&hl=en&fs=1" to 0,
        "https://www.youtube.com/e/$ID" to 0,
        "https://www.youtube.com/attribution_link?a=abc&u=%2Fwatch%3Fv%3D$ID%26feature%3Dshare%26t%3D9" to 9,
        "  https://youtu.be/$ID  " to 0
    )
    for ((address, start) in videos) {
        val link = TubeLink.of(address)
        check("YouTube link: $address", link?.id == ID && link.start == start && !link.tall, link)
    }
    for (address in listOf("https://www.youtube.com/shorts/$ID", "https://youtube.com/shorts/$ID?feature=share", "https://m.youtube.com/shorts/$ID?si=x")) {
        val link = TubeLink.of(address)
        check("a Short, which stands upright: $address", link?.id == ID && link.tall, link)
    }
    check("a Short with a start time", TubeLink.of("https://www.youtube.com/shorts/$ID?t=5")?.start == 5)
    check("a name with - and _ in it", TubeLink.of("https://youtu.be/a-_b-_c-_dE")?.id == "a-_b-_c-_dE")

    // not one video, or not YouTube: these belong in the YouTube app or the browser
    for (address in listOf(
        "https://www.youtube.com/playlist?list=PL1234567890", "https://www.youtube.com/@someone", "https://www.youtube.com/@someone/videos",
        "https://www.youtube.com/channel/UC1234567890123456789012", "https://www.youtube.com/c/Someone", "https://www.youtube.com/user/someone",
        "https://www.youtube.com/clip/UgkxAbCdEfGhIjKlMnOp", "https://www.youtube.com/results?search_query=cats", "https://www.youtube.com/",
        "https://www.youtube.com", "https://youtu.be/", "https://www.youtube.com/post/Ugkx1234567890", "https://www.youtube.com/hashtag/cats",
        "https://www.youtube.com/embed/videoseries?list=PL123", "https://www.youtube.com/embed/live_stream?channel=UC123",
        "https://www.youtube.com/feed/subscriptions", "https://www.youtube.com/watch", "https://www.youtube.com/watch?v=", "https://www.youtube.com/watch?v=short",
        "https://www.youtube.com/t/terms", "https://www.youtube.com/redirect?q=https%3A%2F%2Fexample.com", "https://studio.youtube.com/video/$ID/edit",
        "https://youtu.be/${ID}extra", "https://www.youtube.com/shorts/", "https://www.youtube.com/live",
        "https://example.com/watch?v=$ID", "https://notyoutube.com/watch?v=$ID", "https://youtube.com.example.com/watch?v=$ID",
        "https://example.com/?u=https://youtu.be/$ID", "https://youtube.com@example.com/watch?v=$ID", "ftp://youtu.be/$ID", "youtu.be/$ID", "", "nonsense",
        "https://www.youtube.com/attribution_link?a=abc", "https://www.youtube.com/attribution_link?u=https%3A%2F%2Fexample.com%2Fwatch%3Fv%3D$ID",
        "https://www.youtube.com/attribution_link?u=%2Fattribution_link%3Fu%3D%252Fwatch%253Fv%253D$ID"
    )) check("not one YouTube video: $address", TubeLink.of(address) == null, TubeLink.of(address))
    check("no address at all", TubeLink.of(null) == null)
    for (bad in listOf("dQw4w9WgXc\"", "dQw4w9Wg<cQ", "dQw4w9Wg%22Q", "../../../..a")) {
        check("a name that could break out of the player's page is no name: $bad", TubeLink.of("https://youtu.be/$bad") == null && TubeLink.of("https://www.youtube.com/watch?v=$bad") == null)
    }

    for (host in listOf("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtube-nocookie.com", "YouTube.com", "music.youtube.com"))
        check("YouTube's own site: $host", TubeLink.isYouTube(host))
    for (host in listOf("notyoutube.com", "youtube.com.example.com", "youtu.be.example.com", "example.com", "", "ayoutu.be"))
        check("not YouTube's: $host", !TubeLink.isYouTube(host))

    check("on in the YouTube app: from the start", TubeLink(ID).address() == "https://www.youtube.com/watch?v=$ID")
    check("...from where the link said", TubeLink(ID, 90).address() == "https://www.youtube.com/watch?v=$ID&t=90s")
    check("...from where it was here", TubeLink(ID, 90).address(125) == "https://www.youtube.com/watch?v=$ID&t=125s")
    check("...a Short as a Short", TubeLink(ID, 0, true).address(5) == "https://www.youtube.com/shorts/$ID")
    for (link in listOf(TubeLink(ID), TubeLink(ID, 90), TubeLink(ID, 0, true))) check("...and that address is the same video again", TubeLink.of(link.address()) == link, link.address())
}

private fun checkTubeLayout() {
    data class Screen(val name: String, val w: Float, val h: Float, val l: Float = 0f, val t: Float = 0f, val r: Float = 0f, val b: Float = 0f)
    val screens = listOf(
        Screen("a usual phone upright", 411f, 914f, t = 48f, b = 24f), Screen("...with three buttons", 411f, 914f, t = 24f, b = 48f),
        Screen("a small phone upright", 320f, 569f, t = 24f, b = 48f), Screen("a narrow phone", 360f, 640f, t = 24f, b = 48f),
        Screen("a tall thin phone", 384f, 960f, t = 40f, b = 24f), Screen("a usual phone on its side", 914f, 411f, l = 48f, b = 24f),
        Screen("...the other way", 914f, 411f, r = 48f, b = 24f), Screen("...with three buttons", 914f, 411f, l = 32f, r = 48f, t = 24f),
        Screen("a small phone on its side", 569f, 320f, t = 24f, r = 48f), Screen("a narrow phone on its side", 640f, 360f, t = 24f, r = 48f),
        Screen("a foldable, open", 673f, 841f, t = 32f, b = 24f), Screen("...on its side", 841f, 673f, t = 32f, b = 24f),
        Screen("a tablet", 800f, 1280f, t = 24f, b = 24f), Screen("a tablet on its side", 1280f, 800f, t = 24f, b = 24f),
        Screen("half the screen", 411f, 440f, t = 48f), Screen("the lower half", 411f, 440f, b = 24f), Screen("a low window", 411f, 300f, t = 24f)
    )
    for (s in screens) for (tall in listOf(false, true)) {
        val what = "${s.name}, ${if (tall) "a Short" else "a wide video"}"
        val plan = TubeLayout.plan(s.w, s.h, s.l, s.t, s.r, s.b, tall)
        check("there is room: $what", plan != null)
        if (plan == null) continue
        val free = Box(s.l, s.t, s.w - s.l - s.r, s.h - s.t - s.b)
        fun inside(box: Box) = box.left >= free.left - 0.01f && box.top >= free.top - 0.01f && box.right <= free.right + 0.01f && box.bottom <= free.bottom + 0.01f
        check("...the player is never smaller than YouTube allows", plan.player.width >= 200f && plan.player.height >= 200f, plan.player)
        check("...nothing lies over it", !plan.player.touches(plan.cross) && !plan.player.touches(plan.button), plan)
        check("...the cross and the button do not touch", !plan.cross.touches(plan.button), plan)
        check("...and all of it is clear of the phone's own bars", inside(plan.player) && inside(plan.cross) && inside(plan.button), plan)
        check("...the button has room to be read and pressed", plan.button.width >= 92f && plan.button.height >= 48f, plan.button)
        val shape = plan.player.width / plan.player.height
        val want = if (tall) 9f / 16 else 16f / 9
        check("...the player has the video's shape, or is a little larger where it must be", kotlin.math.abs(shape - want) < 0.01f || plan.player.width <= 200.01f || plan.player.height <= 200.01f, shape)
    }
    val upright = TubeLayout.plan(411f, 914f, 0f, 48f, 0f, 24f, false)!!
    check("upright, a wide video is as wide as the screen", upright.way == TubeLayout.Way.STACK && upright.player.width == 411f, upright)
    val side = TubeLayout.plan(914f, 411f, 48f, 0f, 0f, 24f, false)!!
    check("on its side, the cross and the button stand beside it", side.way == TubeLayout.Way.SIDES && side.player.height > 380f, side)
    for (tiny in listOf(150f to 300f, 300f to 199f, 190f to 190f, 250f to 250f)) {
        val plan = TubeLayout.plan(tiny.first, tiny.second, 0f, 0f, 0f, 0f, false)
        check("no room for the smallest player YouTube allows: ${tiny.first} by ${tiny.second}", plan == null, plan)
    }
}

/** The phone and the app that was playing before, as far as CarryOn has to do with them. */
private class Before(var playing: Boolean = true) : CarryOn.Door {
    var call = false
    var presses = 0
    val notes = ArrayList<String>()
    private var now = 0L
    private val waiting = ArrayList<Pair<Long, () -> Unit>>()
    override fun somethingPlaying() = playing
    override fun inCall() = call
    override fun later(delay: Long, run: () -> Unit) { waiting += now + delay to run }
    override fun pressPlay() { presses++; playing = true }
    override fun note(text: String) { notes += text }
    /** So much time goes by: what was planned for it happens, in its order, what that plans included. */
    fun after(time: Long) {
        val until = now + time
        while (true) {
            val next = waiting.filter { it.first <= until }.minByOrNull { it.first } ?: break
            waiting.remove(next); now = next.first; next.second()
        }
        now = until
    }
    fun later() = after(60_000)
}

private fun checkCarryOn() {
    fun watch(before: Before = Before(), story: (CarryOn, Before) -> Unit): Before {
        val keeper = CarryOn(before)
        story(keeper, before)
        before.later()
        return before
    }
    // (The web page takes the sound for good: the other app stops and is not told that it may go on.)
    val closed = watch { it, phone -> it.opened(); it.playing(); phone.playing = false; it.over("closed") }
    check("closed after it played: the app that was playing is asked to carry on, once", closed.presses == 1, closed.notes)
    val ended = watch { it, phone -> it.opened(); it.playing(); phone.playing = false; it.over("ended"); phone.later(); it.over("closed") }
    check("ended, then closed: still once", ended.presses == 1, ended.notes)
    val silent = watch(Before(playing = false)) { it, _ -> it.opened(); it.playing(); it.over("closed") }
    check("nothing was playing before: nothing is started", silent.presses == 0)
    val unplayed = watch { it, _ -> it.opened(); it.over("closed") }
    check("closed before it played: the other app never stopped, so nothing is pressed", unplayed.presses == 0)
    val moved = watch { it, phone -> it.opened(); it.playing(); phone.playing = false; it.dropped(); it.over("closed") }
    check("the video went on in the YouTube app, or Ember was left: nothing is pressed", moved.presses == 0)
    val left = watch { it, phone -> it.opened(); it.playing(); phone.playing = false; it.over("closed"); it.dropped() }
    check("Ember is left right after closing: nothing is pressed any more", left.presses == 0)
    val call = watch { it, phone -> it.opened(); it.playing(); phone.playing = false; phone.call = true; it.over("closed") }
    check("during a call nothing is pressed", call.presses == 0 && call.notes.any { it.contains("call") }, call.notes)
    val own = watch { it, phone -> it.opened(); it.playing(); phone.playing = true; it.over("closed") }
    check("it carries on by itself: nothing is pressed", own.presses == 0 && own.notes.size == 1, own.notes)
    // two videos, one straight after the other
    val tail = watch(Before(playing = false)) { it, phone ->
        it.opened(); phone.playing = true; it.playing(); it.over("closed")
        phone.after(500); it.opened(); phone.playing = false; it.playing(); it.over("closed")
    }
    check("the last sound of the video before is not taken for another app: nothing is started", tail.presses == 0, tail.notes)
    val two = watch { it, phone ->
        it.opened(); it.playing(); phone.playing = false; it.over("closed")
        phone.after(300); it.opened(); it.playing(); it.over("closed")
    }
    check("a second video opened before the other app was told to go on: it is told after the second, once", two.presses == 1, two.notes)
    val unseen = watch { it, phone ->
        it.opened(); it.playing(); phone.playing = false; it.over("closed")
        phone.after(300); it.opened(); phone.after(5_000); it.over("closed")
    }
    check("...also when the second never played", unseen.presses == 1, unseen.notes)
    val between = watch { it, phone ->
        it.opened(); it.playing(); phone.playing = false; it.over("closed")
        phone.after(300); it.opened(); phone.after(10_000)
    }
    check("...but not while the second is still open", between.presses == 0, between.notes)
    val music = watch(Before(playing = false)) { it, phone ->
        it.opened(); it.playing(); it.over("closed")
        phone.after(CarryOn.ECHO_MS + 1); phone.playing = true; it.opened(); it.playing(); phone.playing = false; it.over("closed")
    }
    check("music put on between two videos carries on after the second", music.presses == 1, music.notes)
    val again = watch { it, phone ->
        it.opened(); it.playing(); phone.playing = false; it.over("ended"); phone.later()
        // played once more: the other app is stopped once more
        it.playing(); phone.playing = false; it.over("closed")
    }
    check("played a second time and closed: asked a second time", again.presses == 2, again.notes)
    val next = watch { it, phone ->
        it.opened(); it.playing(); phone.playing = false; it.over("closed")
        // another video is opened at once, before anything was pressed
        it.opened(); it.playing(); phone.playing = false
    }
    check("another video is opened at once: nothing plays over it", next.presses == 0, next.notes)
    val replayed = watch { it, phone -> it.opened(); it.playing(); phone.playing = false; it.over("ended"); it.playing() }
    check("played again at once after the end: nothing plays over it", replayed.presses == 0)
}

private fun checkTubeWords() {
    for (code in listOf(2, 5, 100, 101, 150, 152, 153, 999)) {
        val words = TubeErrors.words(code)
        check("YouTube's error $code is said in one short line", words.length in 20..80 && words.endsWith(".") && !words.contains('\n') && !words.contains("$code"), words)
        check("...and the diary has its number", TubeErrors.detail(code).contains("$code"))
    }
    check("not allowed outside YouTube is said in so many words", TubeErrors.words(150).contains("does not let this video play here") && TubeErrors.words(101) == TubeErrors.words(150))
    check("gone or private is said too", TubeErrors.words(100).contains("gone or private"))

    check("YouTube links open in the YouTube app unless chosen otherwise", YouTubeChoice.entries.first() == YouTubeChoice.APP)
    check("the two choices are called what was asked for", YouTubeChoice.entries.map { it.title } == listOf("In the YouTube app", "Inside Ember"))
    check("the choice is found again by its short name", YouTubeChoice.entries.all { YouTubeChoice.byId(it.id) == it } && YouTubeChoice.byId(null) == null && YouTubeChoice.byId("?") == null)

    // ---- the page the player is in, and where it may be used
    val app = File("../../app/src/main")
    val page = File(app, "assets/youtube.html").readText()
    check("the player is the more private form YouTube offers", page.contains("src=\"https://www.youtube-nocookie.com/embed/__VIDEO__?") && Regex("https://[a-z.-]+").findAll(page).map { it.value }.toSet() == setOf("https://www.youtube-nocookie.com", "https://www.youtube.com"))
    check("...it says who shows it, as YouTube asks", page.contains("origin=https%3A%2F%2F__APP__&") && page.contains("strict-origin-when-cross-origin"))
    check("...its full screen button is allowed", page.contains("allowfullscreen") && page.contains("fullscreen;"))
    check("...none of its parts is taken away", !page.contains("controls=0") && !page.contains("modestbranding") && !page.contains("fs=0"))
    val sources = File(app, "java/app/ember/reader").walk().filter { it.extension == "kt" }.associate { it.name to it.readText() }
    val player = sources.getValue("TubePlayer.kt")
    check("...Ember and Ember Beta each under its own name", player.contains("private val ownAddress = \"https://\" + activity.packageName") && player.contains(".replace(\"__APP__\", activity.packageName)") &&
        player.contains("loadDataWithBaseURL(ownAddress,") && player.contains("setOf(ownAddress)"))
    check("no other code names one of the two apps' addresses", sources.values.none { it.contains("https://app.ember.reader") })
    check("only TubePlayer loads that page", sources.filter { it.value.contains("\"youtube.html\"") }.keys == setOf("TubePlayer.kt"))
    check("only the viewer makes a TubePlayer", sources.filter { it.value.contains(Regex("= TubePlayer\\(")) }.keys == setOf("MediaViewer.kt"))
    val main = sources.getValue("MainActivity.kt")
    check("the choice is looked at in one place", Regex("youTube != YouTubeChoice\\.EMBER").findAll(main).count() == 1)
    // every way out of Ember goes through openExternally, which looks at the choice; what is meant to
    // go out all the same says so
    val outs = Regex("openExternally\\(([^)]*\\)?[^)]*)\\)").findAll(main).map { it.groupValues[1] }.filter { !it.startsWith("uri: Uri") }.toList()
    check("there are ${outs.size} ways out of Ember, and two of them may come back in", outs.count { !it.contains("outside =") } == 1 && outs.count { it.contains("outside = page !== current") } == 1, outs)
}
