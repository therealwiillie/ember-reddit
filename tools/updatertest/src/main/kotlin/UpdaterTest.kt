// Who gets which update: the code that is on people's phones, every published version of
// it, and the present code, let loose on a made-up GitHub with betas on it.
//
//   1  no live version ever asks for, downloads or installs anything of a beta
//   2  ...not even if one of the barriers between the two were to break
//   3  Ember Beta follows each beta, both the silent kind and the kind that is installed,
//      and stays as it is when a version goes live
//   4  the live app's updater does exactly what the published 1.32 does
//
// Run with:  gradle -q -p tools/updatertest run      (build.gradle.kts says what it needs)
import androidx.appcompat.app.AppCompatActivity
import app.ember.reader.Edition
import app.ember.reader.Present
import app.ember.reader.ThisApp
import fakes.Answer
import fakes.Apk
import fakes.App
import fakes.Heard
import fakes.MainThread
import fakes.Phone
import fakes.Published
import fakes.Running
import fakes.Screen
import fakes.Web
import org.json.JSONArray
import org.json.JSONObject
import published.PUBLISHED
import published.WITHOUT_UPDATER
import java.io.File
import kotlin.system.exitProcess

private var passed = 0
private val failures = ArrayList<String>()

private fun check(what: String, good: Boolean, seen: Any? = null) {
    if (good) passed += 1 else {
        failures += what
        println("FAIL  $what" + if (seen != null) "\n      $seen" else "")
    }
}

private const val LIVE = "app.ember.reader"
private const val BETA = "app.ember.reader.beta"
private const val PROJECT = "https://api.github.com/repos/therealwiillie/ember-reddit"
private const val DOWNLOADS = "https://github.com/therealwiillie/ember-reddit/releases/download/"
/** Where GitHub sends a download on to. */
private const val STORE = "https://objects.example/"

private lateinit var story: File

/** What GitHub has at one step of the story (tools/test_release.py tells it). */
private class Step(val number: Int, val name: String) {
    private val folder = File(story, "%02d".format(number))
    val latest = File(folder, "latest.json").readText()
    val list = File(folder, "list.json").readText()
    val releases = JSONArray(list).let { all -> (0 until all.length()).map { all.getJSONObject(it) } }
    val live = JSONObject(latest).getString("tag_name").removePrefix("build-").toInt()
    val newestBeta = releases.map { it.getString("tag_name") }.filter { it.startsWith("beta-") }.maxOfOrNull { it.removePrefix("beta-").toInt() }

    fun answer(address: String): Answer = when {
        address == "$PROJECT/releases/latest" -> Answer(200, latest)
        address == "$PROJECT/releases?per_page=100" -> Answer(200, list)
        address.startsWith(DOWNLOADS) -> Answer(302, ByteArray(0), address.replace(DOWNLOADS, STORE))
        address.startsWith(STORE) -> File(story, "files/" + address.removePrefix(STORE)).let { if (it.isFile) Answer(200, it.readBytes()) else Answer(404) }
        else -> Answer(404)
    }

    fun show() { Web.answer = ::answer }
}

private lateinit var steps: List<Step>

/** The version that is live when the story begins, and the two that are tried and go live in it. */
private lateinit var versions: List<String>
/** The build numbers of its five betas: three of the first version, two of the second. */
private lateinit var betas: List<Int>

private fun file(tag: String, name: String) = File(story, "files/$tag/$name").readBytes()

/** Waits for the one thing the updater has going, and lets it finish on the main thread. */
private fun settle() {
    val until = System.nanoTime() + 20_000_000_000
    while (true) {
        val work = MainThread.waiting.poll()
        if (work != null) return work.run()
        check(System.nanoTime() < until) { "the updater never came back" }
        Thread.sleep(0, 200_000)
    }
}

/** What one look for an update brought. */
private class Seen(val asked: List<String>, val notes: List<String>, val looks: List<String>, val toasts: List<String>, val questions: List<String>, val version: String, val lookBuild: Int, val script: String) {
    override fun toString() = "asked $asked\n      noted $notes\n      toasts $toasts\n      questions $questions\n      version $version, look $lookBuild, script ${script.take(90)}"
    fun everything() = listOf(asked, notes, looks, toasts, questions, version, lookBuild, script)
}

/** Opens the app as it is on the phone, looks for an update, and (if it asks) presses Update. */
private fun open(app: App, make: (AppCompatActivity, Heard) -> Running, byYou: Boolean = true, pressUpdate: Boolean = true): Seen {
    Screen.clear()
    Web.asked.clear()
    val heard = Heard()
    val running = make(AppCompatActivity(app), heard)
    try {
        running.start()
        running.check(byYou)
        settle()
        val seen = Screen.questions.map { it.title + ": " + it.message }
        val version = running.version()
        val look = running.lookBuild()
        val script = running.start()
        if (pressUpdate) Screen.questions.toList().forEach { it.yes(); settle() }
        return Seen(Web.asked.toList(), heard.notes, heard.looks, Screen.toasts.toList(), seen, version, look, script)
    } finally {
        running.close()
    }
}

private val present: (AppCompatActivity, Heard) -> Running = { activity, heard -> Present(activity, heard) }

/** The live app as this published version put it on a phone. */
private fun phoneWith(old: Published) = App(LIVE, old.build, old.version, old.native, "/* look of ${old.version} */", js(old.version))

private fun js(version: String) = "(function () {\n  var WHATS_NEW = ['$version', 'the words about $version'];\n  style.textContent = \"__EMBER_CSS__\";\n})();\n"

/** Once another version has been installed, it is that one's code that runs. Later ones than 1.32 have the present code. */
private fun codeOf(app: App): (AppCompatActivity, Heard) -> Running = PUBLISHED.firstOrNull { it.build == app.build }?.make ?: present

private fun ofABeta(address: String) = address.contains("beta", ignoreCase = true) || address.contains("/releases?")

// ------------------------------------------------------------------ 1  live ignores betas

private fun liveIgnoresBetas() {
    check("all 31 versions there have been are looked at", PUBLISHED.size + WITHOUT_UPDATER.size >= 31, PUBLISHED.size)

    // ---- someone opens an old version, at any moment of the story
    var silent = 0
    var installed = 0
    for (old in PUBLISHED) for (step in steps) for (byYou in listOf(true, false)) {
        step.show()
        Phone.clear()
        val app = Phone.put(phoneWith(old))
        val beta = Phone.put(App(Apk(file("beta-${betas[0]}", "Ember-Beta.apk"))))
        val betaBefore = beta.kept() to beta.build
        val seen = open(app, old.make, byYou)
        val what = "Ember ${old.version} (build ${old.build}), ${step.name}, ${if (byYou) "Check now" else "by itself"}"
        check("$what: asks GitHub for the latest version, and for nothing of a beta", seen.asked.first() == "$PROJECT/releases/latest" && seen.asked.none(::ofABeta), seen)
        check("$what: has the live version in the end", maxOf(app.build, seen.lookBuild) == step.live, seen)
        check("$what: nothing it says names a beta", (seen.notes + seen.toasts + seen.questions + seen.version).none { it.contains("beta", ignoreCase = true) }, seen)
        check("$what: what it keeps has nothing of a beta", app.kept().values.none { kept -> listOf("look one", "look two").any { it in kept && step.number < 4 } } && app.packageName == LIVE, app.kept())
        check("$what: Ember Beta beside it is as it was", beta.kept() to beta.build == betaBefore && Phone.refused.isEmpty())
        if (seen.looks.isNotEmpty()) silent += 1
        if (Phone.installed.isNotEmpty()) installed += 1
    }
    // ---- someone has the live app and opens it every day, from before the first beta to the last live version
    for (old in PUBLISHED) {
        Phone.clear()
        val app = Phone.put(phoneWith(old))
        for (step in steps) {
            step.show()
            val before = app.kept() to app.build
            Phone.installed.clear()
            val seen = open(app, codeOf(app), byYou = false)
            if (seen.looks.isNotEmpty()) silent += 1
            if (Phone.installed.isNotEmpty()) installed += 1
            val what = "Ember that began as ${old.version}, day by day, ${step.name}"
            check("$what: only the latest live version is asked for and taken", seen.asked.none(::ofABeta) && maxOf(app.build, seen.lookBuild) == step.live, seen)
            if (step.number in 1..3 || step.number in 5..6) check("$what: a beta appears and nothing at all happens", app.kept() to app.build == before && seen.asked == listOf("$PROJECT/releases/latest") && seen.toasts.isEmpty() && seen.questions.isEmpty() && seen.looks.isEmpty(), seen)
        }
    }
    check("...and both kinds of update came by, the silent one and the one that is installed", silent > 0 && installed > 0, "$silent and $installed")
}

// ------------------------------------------------------------------ 2  if a barrier broke

/**
 * GitHub promises that "latest" is never a test version. What if it broke its promise? Each
 * barrier is taken away after the other, and what is left has to hold.
 */
private fun barriersHoldByThemselves() {
    class Who(val version: String, val native: String, val make: (AppCompatActivity, Heard) -> Running, val app: () -> App)
    val everyone = PUBLISHED.map { old -> Who(old.version, old.native, old.make) { phoneWith(old) } } +
        Who("(the present code)", "0123456789abcdef", present) { App(LIVE, steps[0].live, versions[0], "0123456789abcdef", "/* mine */", js(versions[0])) }
    for (beta in betas.take(3).map { "beta-$it" }) for (who in everyone) for (silent in listOf(true, false)) {
        // (With the app's own fingerprint the update is of the silent kind, with another it is installed.)
        fun release(change: JSONObject.() -> Unit) = JSONObject(steps[3].releases.first { it.getString("tag_name") == beta }.toString()).apply {
            put("body", getString("body").replace(Regex("native:\\w+"), "native:" + if (silent) who.native else "ffffffffffffffff"))
            change()
        }
        fun isLeftAlone(what: String, latest: JSONObject, good: (Seen) -> Boolean) {
            Phone.clear()
            val app = Phone.put(who.app())
            val before = app.settings.toMap() to app.build
            Web.answer = { if (it == "$PROJECT/releases/latest") Answer(200, latest.toString()) else steps[3].answer(it) }
            val seen = open(app, who.make)
            check("Ember ${who.version}, $beta, ${if (silent) "silent" else "installed"} kind: $what",
                app.settings.toMap() to app.build == before && seen.looks.isEmpty() && Phone.installed.isEmpty() && good(seen), "$seen ${Phone.refused} ${Phone.installed}")
        }
        val liveTag = beta.replace("beta-", "build-")
        isLeftAlone("if GitHub called it the latest, its number could not be read", release { }) { seen ->
            seen.asked == listOf("$PROJECT/releases/latest") && seen.toasts == listOf("Could not read the build number")
        }
        isLeftAlone("and if it had a live version's tag, its files would not be found", release { put("tag_name", liveTag) }) { seen ->
            seen.asked.size == 1 && seen.toasts.single().endsWith(if (silent) " has no ember.css" else " has no Ember.apk")
        }
        if (!silent) isLeftAlone("and if its app had the live one's name, Android would refuse it", release {
            put("tag_name", liveTag)
            getJSONArray("assets").forEach { file -> (file as JSONObject).let { if (it.getString("name") == "Ember-Beta.apk") it.put("name", "Ember.apk") } }
        }) { Phone.refused == listOf("$BETA is not $LIVE") }
    }
}

// ------------------------------------------------------------------ 3  the beta app follows betas

private fun betaFollowsBetas() {
    /** What should be on the phone at each step: version, and how it got there. */
    val (_, one, two) = versions
    val expected = listOf(
        null, "$one beta 1" to "nothing", "$one beta 2" to "silent", "$one beta 3" to "installed", "$one beta 3" to "nothing",
        "$two beta 1" to "silent", "$two beta 2" to "silent", "$two beta 2" to "nothing")
    val first = "beta-${betas[0]}"
    val second = "beta-${betas[1]}"
    val third = "beta-${betas[2]}"
    for (byYou in listOf(true, false)) {
        Phone.clear()
        val live = Phone.put(phoneWith(PUBLISHED.last()))
        val app = Phone.put(App(Apk(file(first, "Ember-Beta.apk"))))
        for (step in steps.drop(1)) {
            step.show()
            val (version, how) = expected[step.number]!!
            val liveBefore = live.kept() to live.build
            val before = app.kept() to app.build
            val installedBefore = Phone.installed.size
            val seen = open(app, present, byYou)
            val what = "Ember Beta, ${step.name}, ${if (byYou) "Check now" else "by itself"}"
            check("$what: asks for the list, never for the latest version", seen.asked.first() == "$PROJECT/releases?per_page=100" && seen.asked.none { it.endsWith("/latest") || it.contains("/build-") }, seen)
            when (how) {
                "nothing" -> {
                    check("$what: nothing changes", app.kept() to app.build == before && seen.questions.isEmpty() && seen.looks.isEmpty() && seen.asked.size == 1, seen)
                    check("$what: it says so only when asked", seen.toasts == if (byYou) listOf("Ember Beta is up to date") else emptyList<String>(), seen)
                }
                "silent" -> {
                    check("$what: the new look is there at once, with nothing to press", seen.looks.size == 1 && seen.questions.isEmpty() && seen.script == seen.looks.single() && app.build == before.second && seen.lookBuild == step.newestBeta, seen)
                    check("$what: ...and it says so", seen.toasts == listOf("Ember Beta updated to $version"), seen)
                    check("$what: ...with exactly that beta's files", app.kept()["files/look/ember.css"] == String(file("beta-${step.newestBeta}", "ember-beta.css")) && app.kept()["files/look/ember.js"] == String(file("beta-${step.newestBeta}", "ember-beta.js")))
                    check("$what: version $version", seen.version == version, seen)
                }
                else -> {
                    check("$what: it asks", seen.questions.single().startsWith("Update available: Ember Beta $version is ready. You have $one beta 2."), seen)
                    check("$what: ...and after Update that version is installed", app.build == step.newestBeta && app.version == version && Phone.installed.size == installedBefore + 1, Phone.installed)
                }
            }
            check("$what: what runs now is $version", open(app, present).version == version)
            check("$what: the live app beside it is as it was", live.kept() to live.build == liveBefore && Phone.refused.isEmpty() && Phone.installed.none { it.startsWith("$LIVE ") })
        }
    }

    // ---- someone who did not open it for a while takes the newest beta only
    steps[6].show()
    Phone.clear()
    val behind = Phone.put(App(Apk(file(first, "Ember-Beta.apk"))))
    var seen = open(behind, present)
    check("Ember Beta, several betas behind: straight to the newest", behind.build == betas[4] && seen.asked.none { address -> betas.take(4).any { address.contains("beta-$it/") } }, seen)

    // ---- what it must not take for a beta
    val beta2 = Apk(file(second, "Ember-Beta.apk"))
    fun offered(vararg releases: JSONObject): Seen {
        Phone.clear()
        val app = Phone.put(App(beta2))
        Web.answer = { if (it.startsWith("$PROJECT/")) Answer(200, JSONArray(releases.toList()).toString()) else steps[3].answer(it) }
        val before = app.kept() to app.build
        return open(app, present).also { check("Ember Beta: nothing is taken from a list with ${releases.map { r -> r.getString("tag_name") + if (r.getBoolean("draft")) " (draft)" else "" }}", app.kept() to app.build == before && Phone.installed.isEmpty(), it) }
    }
    val newer = steps[3].releases.first { it.getString("tag_name") == third }
    fun changed(change: JSONObject.() -> Unit) = JSONObject(newer.toString()).apply(change)
    seen = offered()
    check("Ember Beta: an empty list is said in words", seen.toasts == listOf("There is no beta on GitHub at the moment"), seen)
    offered(steps[4].releases.first { it.getString("tag_name") == "build-${betas[2]}" })
    offered(changed { put("draft", true) })
    offered(changed { put("prerelease", false) })
    offered(changed { put("tag_name", "build-${betas[2]}") })
    offered(changed { put("tag_name", third + "b") })
    offered(changed { put("tag_name", "${betas[2]}") })
    offered(steps[3].releases.first { it.getString("tag_name") == first })
    seen = offered(changed { put("assets", JSONArray()) })
    check("Ember Beta: a beta without its app", seen.toasts.single() == "Build ${betas[2]} has no Ember-Beta.apk", seen)
    for ((code, words) in listOf(404 to "could not find", 403 to "slow down", 429 to "slow down", 500 to "code 500")) {
        Phone.clear()
        val app = Phone.put(App(beta2))
        Web.answer = { Answer(code) }
        check("Ember Beta: GitHub answers $code", open(app, present).toasts.single().contains(words) && app.settings.isEmpty())
    }
}

// ------------------------------------------------------------------ 4  live is as it was

/**
 * The updater of 1.32, as published, and the present one, given the same phone and the same
 * GitHub. (1.32 was the last one from before there was an Ember Beta. Should the updater of the
 * live app ever be changed on purpose, compare with the version that brought the change.)
 */
private fun liveIsAsItWas() {
    val last = PUBLISHED.first { it.build == 78 }
    val next = steps[4]
    val release = JSONObject(next.latest)
    fun saying(change: JSONObject.() -> Unit): (String) -> Answer = { if (it == "$PROJECT/releases/latest") Answer(200, JSONObject(next.latest).apply(change).toString()) else next.answer(it) }
    fun page(words: String) = saying { put("body", words) }
    fun without(name: String) = saying {
        val files = getJSONArray("assets")
        put("assets", JSONArray((0 until files.length()).map { files.getJSONObject(it) }.filter { it.getString("name") != name }))
    }
    fun instead(end: String, answer: Answer): (String) -> Answer = { if (it.endsWith(end)) answer else next.answer(it) }
    val same = release.getString("body").replace(Regex("native:\\w+"), "native:${last.native}")
    val silent: (String) -> Answer = page(same)

    val answers = LinkedHashMap<String, (String) -> Answer>()
    for (step in steps) answers[step.name] = step::answer
    for (code in listOf(301, 400, 401, 403, 404, 429, 500, 503)) answers["GitHub answers $code"] = { Answer(code) }
    answers["an answer that is no JSON"] = { Answer(200, "<html>") }
    answers["an empty answer"] = { Answer(200, "") }
    answers["a list where one release should be"] = { Answer(200, next.list) }
    answers["a release with no tag"] = saying { remove("tag_name") }
    answers["a tag with no number"] = saying { put("tag_name", "build-") }
    answers["a tag that is only a number"] = saying { put("tag_name", "9120") }
    answers["a tag of a beta"] = saying { put("tag_name", "beta-9120") }
    answers["a release marked as a test version"] = saying { put("prerelease", true) }
    answers["an older release"] = saying { put("tag_name", "build-74") }
    answers["no page text"] = saying { remove("body") }
    answers["a page with no version"] = page("native:33333333")
    answers["a page with no fingerprint"] = page("version:1.40")
    answers["a page with three numbers in its version"] = page("version:1.33.1 native:44444444")
    answers["a page with a beta's words"] = page("version:1.33 beta:2 native:${last.native}")
    answers["the silent kind"] = silent
    answers["no app"] = without("Ember.apk")
    answers["no css"] = without("ember.css")
    answers["no assets"] = saying { remove("assets") }
    answers["the app cannot be downloaded"] = instead("/Ember.apk", Answer(404))
    for ((name, file) in listOf("css" to "/ember.css", "js" to "/ember.js")) answers["the silent kind, $name cannot be downloaded"] = { if (it.endsWith(file)) Answer(500) else silent(it) }
    answers["the silent kind, a broken ember.js"] = { if (it.startsWith(STORE) && it.endsWith("/ember.js")) Answer(200, "oh no") else silent(it) }
    answers["a download sent on without end"] = { if (it.startsWith(DOWNLOADS) || it.startsWith(STORE)) Answer(302, ByteArray(0), it) else next.answer(it) }
    answers["a download sent on to an unsafe address"] = { if (it.startsWith(DOWNLOADS)) Answer(302, ByteArray(0), "http://example.org/Ember.apk") else next.answer(it) }
    answers["no internet"] = { throw java.net.UnknownHostException("Unable to resolve host") }

    /** How the phone may be when it is opened. */
    val phones = linkedMapOf<String, App.() -> Unit>(
        "as installed" to { },
        "with a newer look" to { settings += mapOf("lookBuild" to 80, "lookNative" to last.native, "lookVersion" to "1.32.1"); look(filesIn(), "80") },
        "with the newest look" to { settings += mapOf("lookBuild" to next.live, "lookNative" to last.native, "lookVersion" to "1.33"); look(filesIn(), "newest") },
        "with a look older than the app" to { settings += mapOf("lookBuild" to 70, "lookNative" to last.native, "lookVersion" to "1.29"); look(filesIn(), "70") },
        "with a look from before an update" to { settings += mapOf("lookBuild" to 90, "lookNative" to "anotherone", "lookVersion" to "1.31.1"); look(filesIn(), "90") },
        "with a look that got lost" to { settings += mapOf("lookBuild" to 80, "lookNative" to last.native) })

    for ((answer, web) in answers) for ((state, prepare) in phones) for (byYou in listOf(true, false)) {
        fun run(make: (AppCompatActivity, Heard) -> Running): List<Any?> {
            Phone.clear()
            val app = Phone.put(phoneWith(last).apply(prepare))
            Web.answer = web
            val seen = open(app, make, byYou)
            return seen.everything() + listOf(app.kept(), app.build, app.version, Phone.installed.toList(), Phone.refused.toList())
        }
        val (was, now) = run(last.make) to run(present)
        check("the live app does what ${last.version} does: $answer, $state, ${if (byYou) "Check now" else "by itself"}", was == now, "was $was\n      now $now")
    }
}

private fun App.filesIn() = File(folder, "files/look").apply { mkdirs() }
private fun look(folder: File, name: String) {
    File(folder, "ember.css").writeText("/* look $name */")
    File(folder, "ember.js").writeText(js("1.32.1"))
}

// ------------------------------------------------------------------ the names of the editions

private fun names() {
    check("Ember is the live edition", Edition.of(LIVE) == Edition.LIVE && !ThisApp(LIVE, "Ember", "1.33", 99, "0").isBeta)
    check("Ember Beta is the beta", Edition.of(BETA) == Edition.BETA && ThisApp(BETA, "Ember Beta", "1.33 beta 2", 91, "0").isBeta)
    check("the number in a version", Edition.number("1.33 beta 12") == "1.33" && Edition.number("1.33") == "1.33" && Edition.number("build 7") == "build 7")
    check("which beta a version is", Edition.tryOf("1.33 beta 12") == 12 && Edition.tryOf("1.33") == 0 && Edition.tryOf("") == 0)
    check("nothing the two kinds publish has the same name", Edition.LIVE.run { listOf(tag, apk, css, js, question) }.zip(Edition.BETA.run { listOf(tag, apk, css, js, question) }).none { (a, b) -> a == b })
}

fun main(words: Array<String>) {
    story = File(words.single())
    val about = JSONObject(File(story, "story.json").readText())
    steps = about.getJSONArray("steps").mapIndexed { number, name -> Step(number, name as String) }
    versions = about.getJSONArray("versions").map { it as String }
    betas = about.getJSONArray("betas").map { it as Int }
    val now = about.getInt("live")
    check("the story begins with what is live now, and has all its steps", now == PUBLISHED.last().build && steps.map { it.live } == betas.let { listOf(now, now, now, now, it[2], it[2], it[2], it[4]) } &&
        steps.map { it.newestBeta } == betas.let { listOf(null, it[0], it[1], it[2], it[2], it[3], it[4], it[4]) }, steps.map { it.live to it.newestBeta })
    Web.takeOver()
    names()
    liveIgnoresBetas()
    barriersHoldByThemselves()
    betaFollowsBetas()
    liveIsAsItWas()
    if (failures.isNotEmpty()) {
        println("\n${failures.size} of ${passed + failures.size} update checks failed")
        exitProcess(1)
    }
    println("All $passed update checks passed (${PUBLISHED.size} published versions, ${PUBLISHED.map { it.code }.distinct().size} different updaters)")
    exitProcess(0)
}
