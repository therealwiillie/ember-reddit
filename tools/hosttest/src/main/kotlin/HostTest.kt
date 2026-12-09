// Checks for the outside hosts. See build.gradle.kts beside this folder for how to run them.
import app.ember.reader.hosts.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody

var failures = 0
var checks = 0
fun check(name: String, ok: Boolean, extra: Any? = null) { checks++; if (!ok) { failures++; println("FAIL $name ${extra ?: ""}") } }

val canned = HashMap<String, Pair<Int, String>>()
val asked = ArrayList<String>()
val headersSeen = HashMap<String, Headers>()

fun web(): HostWeb {
    val client = OkHttpClient.Builder().addInterceptor { chain ->
        val url = chain.request().url.toString()
        asked += url
        headersSeen[url] = chain.request().headers
        val (code, body) = canned[url] ?: (599 to "unexpected $url")
        Response.Builder().request(chain.request()).protocol(Protocol.HTTP_1_1).code(code).message("x")
            .body(body.toResponseBody("application/json".toMediaType())).build()
    }.build()
    val store = HashMap<String, String?>()
    return HostWeb(client, object : HostMemory {
        override fun read(key: String) = store[key]
        override fun write(key: String, value: String?) { store[key] = value }
    })
}

fun host(a: String) = MediaHosts.forAddress(a)?.first?.name
fun find(w: HostWeb, a: String): Hosted { val (h, u) = MediaHosts.forAddress(a)!!; return h.find(u, w) }
fun problem(w: HostWeb, a: String): String = try { find(w, a); "none" } catch (e: HostProblem) { e.words }

fun main() {
    // ---- which site takes which link
    val table = listOf(
        "https://www.redgifs.com/watch/SomeHappyClip" to "Redgifs",
        "https://redgifs.com/ifr/somehappyclip" to "Redgifs",
        "https://v3.redgifs.com/watch/somehappyclip" to "Redgifs",
        "https://i.redgifs.com/i/somehappyclip.jpg" to "Redgifs",
        "https://media.redgifs.com/SomeHappyClip-mobile.mp4" to "Redgifs",
        "https://www.redgifs.com/users/someone" to null,
        "https://www.redgifs.com/" to null,
        "https://imgur.com/abc1234" to "Imgur",
        "https://imgur.com/a/AbCdE12" to "Imgur",
        "https://imgur.com/gallery/a-long-title-here-AbCdE12" to "Imgur",
        "https://imgur.com/gallery/AbCdE12" to "Imgur",
        "https://m.imgur.com/r/aww/abc1234" to "Imgur",
        "https://i.imgur.com/abc1234.gifv" to "Imgur",
        "https://i.imgur.com/abc1234.mp4" to "Imgur",
        "https://i.imgur.com/abc1234.jpg" to null,
        "https://imgur.com/user/someone" to null,
        "https://imgur.com/upload" to null,
        "https://imgur.com/gallery" to null,
        "https://streamable.com/abc12" to "Streamable",
        "https://streamable.com/e/abc12" to "Streamable",
        "https://streamable.com/" to null,
        "https://streamable.com/login/extra/more" to null,
        "https://giphy.com/gifs/cat-funny-3o7TKSjRrfIPjeiVyM" to "Giphy",
        "https://giphy.com/gifs/3o7TKSjRrfIPjeiVyM" to "Giphy",
        "https://giphy.com/embed/3o7TKSjRrfIPjeiVyM" to "Giphy",
        "https://media.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.gif" to "Giphy",
        "https://media0.giphy.com/media/v1.Y2lkPTc5MGI3NjEx/3o7TKSjRrfIPjeiVyM/giphy.gif" to "Giphy",
        "https://i.giphy.com/3o7TKSjRrfIPjeiVyM.mp4" to "Giphy",
        "https://giphy.com/clips/some-clip-AbCdEfGh1234" to null,
        "https://giphy.com/explore/cats" to null,
        "https://tenor.com/view/cat-dance-gif-12345678" to "Tenor",
        "https://tenor.com/en-GB/view/cat-dance-gif-12345678" to "Tenor",
        "https://tenor.com/search/cats-gifs" to null,
        "https://example.com/files/movie.mp4" to "This site",
        "https://example.com/files/movie.WEBM?x=1" to "This site",
        "https://example.com/files/page.html" to null,
        "https://www.youtube.com/watch?v=abc" to null,
        "https://youtu.be/abc" to null,
        "https://www.twitch.tv/videos/1" to null,
        "http://example.com/movie.mp4" to null,
        "https://x.com/a/status/1" to null,
    )
    for ((a, want) in table) check("host of $a", host(a) == want, host(a))

    // ---- plain files
    var w = web()
    var got = find(w, "https://example.com/a/b.gifv").items.single() as HostedClip
    check("gifv to mp4", got.mp4 == "https://example.com/a/b.mp4" && got.silent && got.repeats, got)
    got = find(w, "https://example.com/a/b.mp4?x=1").items.single() as HostedClip
    check("mp4 as is", got.mp4 == "https://example.com/a/b.mp4?x=1" && !got.silent && !got.repeats, got)
    check("no requests for plain files", asked.isEmpty(), asked)

    // ---- giphy
    got = find(w, "https://giphy.com/gifs/cat-funny-3o7TKSjRrfIPjeiVyM").items.single() as HostedClip
    check("giphy mp4", got.mp4 == "https://i.giphy.com/media/3o7TKSjRrfIPjeiVyM/giphy.mp4" && got.silent && got.repeats && got.gif!!.endsWith("giphy.gif"), got)
    val sticker = find(w, "https://giphy.com/stickers/cat-3o7TKSjRrfIPjeiVyM").items.single()
    check("giphy sticker is a picture", sticker is HostedPicture, sticker)
    check("no requests for giphy", asked.isEmpty(), asked)

    // ---- streamable
    canned["https://api.streamable.com/videos/abc12"] = 200 to """{"status":2,"percent":100,"url":"streamable.com/abc12","files":{"mp4":{"status":2,"url":"//cdn-cf-east.streamable.com/video/mp4/abc12.mp4?Expires=1&Signature=x","width":1280},"mp4-mobile":{"status":2,"url":"https://cdn-cf-east.streamable.com/video/mp4-mobile/abc12.mp4?Expires=1"},"original":{"width":1}}}"""
    got = find(w, "https://streamable.com/e/ABC12").items.single() as HostedClip
    check("streamable", got.mp4 == "https://cdn-cf-east.streamable.com/video/mp4/abc12.mp4?Expires=1&Signature=x" && got.other!!.contains("mp4-mobile") && !got.silent, got)
    check("streamable one request", asked.size == 1, asked); asked.clear()
    canned["https://api.streamable.com/videos/gone1"] = 404 to "{}"
    check("streamable 404", problem(w, "https://streamable.com/gone1").contains("no longer has"))
    canned["https://api.streamable.com/videos/busy1"] = 200 to """{"status":1,"files":{}}"""
    check("streamable preparing", problem(w, "https://streamable.com/busy1").contains("preparing"))
    canned["https://api.streamable.com/videos/odd11"] = 200 to "<html>"
    check("streamable html", problem(w, "https://streamable.com/odd11").contains("did not understand"))
    check("streamable unreachable code", problem(w, "https://streamable.com/nope1").contains("code 599"))
    asked.clear()

    // ---- redgifs
    canned["https://api.redgifs.com/v2/auth/temporary"] = 200 to """{"token":"PASS1","addr":"1.2.3.4","agent":"x"}"""
    canned["https://api.redgifs.com/v2/gifs/somehappyclip"] = 200 to """{"gif":{"id":"somehappyclip","type":1,"hasAudio":true,"gallery":null,"urls":{"hd":"https://media.redgifs.com/SomeHappyClip.mp4","sd":"https://media.redgifs.com/SomeHappyClip-mobile.mp4","poster":"https://media.redgifs.com/SomeHappyClip-poster.jpg"}},"user":null}"""
    got = find(w, "https://www.redgifs.com/watch/SomeHappyClip").items.single() as HostedClip
    check("redgifs clip", got.mp4.endsWith("SomeHappyClip.mp4") && got.other!!.endsWith("-mobile.mp4") && !got.silent && got.repeats, got)
    check("redgifs two requests first time", asked == listOf("https://api.redgifs.com/v2/auth/temporary", "https://api.redgifs.com/v2/gifs/somehappyclip"), asked)
    check("redgifs pass sent", headersSeen["https://api.redgifs.com/v2/gifs/somehappyclip"]!!["Authorization"] == "Bearer PASS1")
    asked.clear()
    find(w, "https://media.redgifs.com/SomeHappyClip-mobile.mp4")
    check("redgifs one request afterwards", asked == listOf("https://api.redgifs.com/v2/gifs/somehappyclip"), asked)
    asked.clear()
    canned["https://api.redgifs.com/v2/gifs/silentclipname"] = 200 to """{"gif":{"type":1,"hasAudio":false,"urls":{"sd":"https://media.redgifs.com/S-mobile.mp4"}}}"""
    got = find(w, "https://redgifs.com/ifr/silentclipname").items.single() as HostedClip
    check("redgifs silent sd only", got.silent && got.other == null && got.mp4.endsWith("S-mobile.mp4"), got)
    canned["https://api.redgifs.com/v2/gifs/apicturename"] = 200 to """{"gif":{"type":2,"urls":{"hd":"https://media.redgifs.com/P-large.jpg","sd":"https://media.redgifs.com/P-small.jpg"}}}"""
    val pic = find(w, "https://i.redgifs.com/i/apicturename.jpg").items.single() as HostedPicture
    check("redgifs picture", pic.full.endsWith("P-large.jpg") && pic.src.endsWith("P-small.jpg"), pic)
    canned["https://api.redgifs.com/v2/gifs/ingallery"] = 200 to """{"gif":{"type":2,"gallery":"gal123","urls":{"hd":"https://media.redgifs.com/G1.jpg"}}}"""
    canned["https://api.redgifs.com/v2/gallery/gal123"] = 200 to """{"gifs":[{"type":2,"urls":{"hd":"https://media.redgifs.com/G1.jpg"}},{"type":1,"urls":{"hd":"https://media.redgifs.com/G2.mp4"}}]}"""
    val gal = find(w, "https://www.redgifs.com/watch/ingallery").items
    check("redgifs gallery", gal.size == 2 && gal[0] is HostedPicture && gal[1] is HostedClip, gal)
    canned["https://api.redgifs.com/v2/gallery/gal123"] = 500 to "oops"
    check("redgifs gallery fallback", find(w, "https://www.redgifs.com/watch/ingallery").items.size == 1)
    canned["https://api.redgifs.com/v2/gifs/removedclip"] = 410 to "{}"
    check("redgifs removed", problem(w, "https://www.redgifs.com/watch/removedclip").contains("no longer has this video"))
    // a refused pass is replaced once
    asked.clear()
    canned["https://api.redgifs.com/v2/gifs/expiredpass"] = 401 to "{}"
    check("redgifs refused twice", problem(w, "https://www.redgifs.com/watch/expiredpass").contains("code 401"))
    check("redgifs asked for a new pass once", asked == listOf("https://api.redgifs.com/v2/gifs/expiredpass", "https://api.redgifs.com/v2/auth/temporary", "https://api.redgifs.com/v2/gifs/expiredpass"), asked)
    canned["https://api.redgifs.com/v2/gifs/toomanynow"] = 429 to "{}"
    check("redgifs 429", problem(w, "https://www.redgifs.com/watch/toomanynow").contains("slow down"))
    asked.clear()

    // ---- imgur
    val q = "?client_id=546c25a59c58ad7&include=media"
    canned["https://api.imgur.com/post/v1/albums/AbCdE12$q"] = 200 to """{"id":"AbCdE12","title":"t","is_album":true,"media":[
      {"id":"pic0001","type":"image","mime_type":"image/jpeg","url":"https://i.imgur.com/pic0001.jpg","width":2000,"height":1000,"metadata":{"is_animated":false,"has_sound":false}},
      {"id":"png0001","type":"image","mime_type":"image/png","url":"https://i.imgur.com/png0001.png"},
      {"id":"gif0001","type":"image","mime_type":"image/gif","url":"https://i.imgur.com/gif0001.gif","metadata":{"is_animated":true}},
      {"id":"vid0001","type":"video","mime_type":"video/mp4","url":"https://i.imgur.com/vid0001.mp4","metadata":{"has_sound":true}},
      {"id":"vid0002","type":"video","mime_type":"video/mp4","url":"https://i.imgur.com/vid0002.mp4","metadata":{"has_sound":false}}]}"""
    val album = find(w, "https://imgur.com/gallery/a-long-title-here-AbCdE12").items
    check("imgur album size", album.size == 5, album)
    check("imgur jpg", album[0] == HostedPicture("https://i.imgur.com/pic0001h.jpg", "https://i.imgur.com/pic0001.jpg"), album[0])
    check("imgur png", album[1] == HostedPicture("https://i.imgur.com/png0001.png", "https://i.imgur.com/png0001.png"), album[1])
    check("imgur gif", album[2] == HostedClip("https://i.imgur.com/gif0001.mp4", true, true, null, "https://i.imgur.com/gif0001.gif"), album[2])
    check("imgur video with sound", album[3] == HostedClip("https://i.imgur.com/vid0001.mp4", false, true), album[3])
    check("imgur silent video", (album[4] as HostedClip).silent, album[4])
    check("imgur one request", asked.size == 1, asked); asked.clear()
    canned["https://api.imgur.com/post/v1/albums/single1$q"] = 404 to "{}"
    canned["https://api.imgur.com/post/v1/media/single1$q"] = 200 to """{"id":"single1","media":[{"id":"single1","type":"image","mime_type":"image/jpeg","url":"https://i.imgur.com/single1.jpeg"}]}"""
    check("imgur gallery that is one picture", find(w, "https://imgur.com/gallery/single1").items.size == 1 && asked.size == 2, asked); asked.clear()
    check("imgur single", find(w, "https://imgur.com/single1").items.single() is HostedPicture && asked.size == 1, asked); asked.clear()
    canned["https://api.imgur.com/post/v1/media/gone123$q"] = 404 to "{}"
    check("imgur gone", problem(w, "https://imgur.com/gone123").contains("no longer has"))
    canned["https://api.imgur.com/post/v1/media/ukblock$q"] = 451 to "{}"
    check("imgur 451", problem(w, "https://imgur.com/ukblock").contains("not available in your country"))
    asked.clear()
    val clip = find(w, "https://i.imgur.com/abc1234.gifv").items.single() as HostedClip
    check("imgur gifv", clip.mp4 == "https://i.imgur.com/abc1234.mp4" && clip.silent && asked.isEmpty(), clip)
    check("imgur mp4 may have sound", !(find(w, "https://i.imgur.com/abc1234.mp4").items.single() as HostedClip).silent)

    // ---- tenor
    val page = """<html><head><meta property="og:image" content="https://media1.tenor.com/m/DEBMsntBV9gAAAAC/cat-dance.gif">
      <script id="store-cache" type="text/x-cache">{"gifs":{"byId":{"12345678":{"results":[{"media_formats":{"gif":{"url":"https://media1.tenor.com/m/DEBMsntBV9gAAAAC/cat-dance.gif"},"tinymp4":{"url":"https:\/\/media.tenor.com\/DEBMsntBV9gAAAP1\/cat-dance.mp4"},"mp4":{"url":"https://media.tenor.com/DEBMsntBV9gAAAPo/cat-dance.mp4"}}}]}}}}</script>
      <img src="https://media.tenor.com/OTHERxxxxxxAAAPo/other.mp4"></html>"""
    canned["https://tenor.com/view/cat-dance-gif-12345678"] = 200 to page
    got = find(w, "https://tenor.com/view/cat-dance-gif-12345678").items.single() as HostedClip
    check("tenor mp4", got.mp4 == "https://media.tenor.com/DEBMsntBV9gAAAPo/cat-dance.mp4" && got.gif == "https://media1.tenor.com/m/DEBMsntBV9gAAAAC/cat-dance.gif" && got.silent, got)
    canned["https://tenor.com/view/only-gif-1234"] = 200 to """<img src="https://c.tenor.com/DEBMsntBV9gAAAAC/tenor.gif">"""
    check("tenor gif only", find(w, "https://tenor.com/view/only-gif-1234").items.single() is HostedPicture)
    canned["https://tenor.com/view/nothing-gif-1234"] = 200 to "<html>nothing here</html>"
    check("tenor nothing", problem(w, "https://tenor.com/view/nothing-gif-1234").contains("did not understand"))

    println("$checks checks, $failures failed")
    if (failures > 0) System.exit(1)
}
