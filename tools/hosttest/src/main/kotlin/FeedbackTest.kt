// Checks for "Send feedback" (Feedback.kt): that only what you see is sent, and that it
// is called sent only when it has arrived. Run by main in HostTest.kt.
import app.ember.reader.Feedback
import java.io.File
import java.net.URLDecoder

private fun pairs(form: String) = form.split('&').associate { URLDecoder.decode(it.substringBefore('='), "UTF-8") to URLDecoder.decode(it.substringAfter('='), "UTF-8") }

fun checkFeedback() {
    val about = Feedback.about("Ember", "1.30", "15", "Utopia")
    check("the line about the app holds the version, Android's version and the theme", about == "Ember 1.30, Android 15, theme Utopia", about)
    val fromBeta = Feedback.about("Ember Beta", "1.33 beta 2", "15", "Utopia")
    check("...and from the test app it says so", fromBeta == "Ember Beta 1.33 beta 2, Android 15, theme Utopia", fromBeta)
    check("...in what is sent, too", pairs(Feedback.body("a", fromBeta))["entry.761449653"] == fromBeta)
    val said = "I like it & the \"glass\".\nWhat about 100% more = cats? é 🐈 + tea"
    val sent = pairs(Feedback.body(said, about))
    check("two answers are sent and nothing else", sent.size == 2, sent.keys)
    check("...the words exactly as they were written", sent["entry.1790394968"] == said, sent)
    check("...and the line about the app", sent["entry.761449653"] == about, sent)
    check("the line can be changed", pairs(Feedback.body("a", "only this"))["entry.761449653"] == "only this")
    for (empty in listOf("", "   ")) check("...or cleared: then only the words are sent", pairs(Feedback.body("a", empty)).keys == setOf("entry.1790394968"))
    check("space around the words is not sent", pairs(Feedback.body("  hello \n", ""))["entry.1790394968"] == "hello")
    check("there is an end to how much is sent", pairs(Feedback.body("x".repeat(9000), "y".repeat(900))).let { it["entry.1790394968"]!!.length == Feedback.LONGEST && it["entry.761449653"]!!.length == Feedback.LONGEST_ABOUT })

    val page = Feedback.page(said, about)
    check("the form's own page is filled in with the same two", page.startsWith("https://docs.google.com/forms/d/e/") && page.contains("/viewform?usp=pp_url&") && pairs(page.substringAfter("usp=pp_url&")) == sent, page)
    val long = Feedback.page("🐈 é".repeat(1300), about)
    check("...very long words are cut to what an address can hold", long.length <= 6000 && long.contains("entry.761449653") && !long.contains("%3F%3F"), long.length)
    check("...never through the middle of a sign", !URLDecoder.decode(long, "UTF-8").contains('\uFFFD') && !URLDecoder.decode(long, "UTF-8").contains("?&"), long.takeLast(120))
    check("sending goes to the form's own address", Feedback.ADDRESS.startsWith("https://docs.google.com/forms/d/e/") && Feedback.ADDRESS.endsWith("/formResponse"))

    val there = Feedback.ADDRESS
    // (The two things the real page that thanks you has; the form's owner can change either.)
    val thanks = "<html><div class=\"vHW8K\">Your response has been recorded.</div><a href=\"$there/../viewform?usp=form_confirm\">Submit another response</a></html>"
    val form = "<html><input name=\"entry.1790394968\"></html>"
    check("taken", Feedback.outcome(200, there, thanks).sent)
    check("taken, with thanks in the owner's own words", Feedback.outcome(200, there, "<html>Cheers! <a href=\"viewform?usp=form_confirm\">Another</a></html>").sent)
    check("taken, with no link to send another", Feedback.outcome(200, there, "<html>Your response has been recorded.</html>").sent)
    for (page in listOf("", "<html>Something went wrong</html>", "<html>You need permission</html>", "<html>This form is no longer accepting responses</html>"))
        check("a page that does not say it was taken is no thanks: $page", !Feedback.outcome(200, there, page).sent)
    for ((name, outcome) in mapOf(
        "the form comes back" to Feedback.outcome(200, there, form),
        "the form is closed" to Feedback.outcome(200, there.replace("formResponse", "closedform"), thanks),
        "a login is asked for" to Feedback.outcome(200, "https://accounts.google.com/v3/signin/identifier?continue=$there", thanks),
        "the form's first page comes" to Feedback.outcome(200, there.replace("formResponse", "viewform"), form),
        "refused" to Feedback.outcome(400, there, form), "not allowed" to Feedback.outcome(401, there, thanks),
        "gone" to Feedback.outcome(404, there, ""), "too many" to Feedback.outcome(429, there, ""), "Google is down" to Feedback.outcome(503, there, "")
    )) check("not called sent: $name", !outcome.sent && outcome.words.endsWith(".") && outcome.words.length < 80 && outcome.detail.isNotEmpty(), outcome.words)

    // ---- what the box may know at all
    val source = File("../../app/src/main/java/app/ember/reader/FeedbackDialog.kt").readText()
    check("the request keeps no cookies and does not name the phone", source.contains("CookieJar.NO_COOKIES") && source.contains(".header(\"User-Agent\", \"Ember\")"))
    check("it is sent from one place, when Send is pressed", Regex("[^n ] *send\\(\\)").findAll(source).count() == 1 && source.contains("setOnClickListener { send() }"))
    val main = File("../../app/src/main/java/app/ember/reader/MainActivity.kt").readText()
    val asks = main.substringAfter("private fun askForFeedback()").substringBefore("\n    }\n")
    check("the app gives it only its name, the version, Android's version and the theme's name", asks.contains("Feedback.about(thisApp.name, updater.version(), Build.VERSION.RELEASE, palette.name)") && !asks.contains("username") && !asks.contains("diary"))
    // (And what else MainActivity has to hand on for Ember Beta, which no other check sees.)
    check("the pages are told which beta this is, for the note after an update, and in Ember nothing of the kind", main.contains("val beta = Edition.tryOf(updater.version())") && main.contains(".apply { if (beta > 0) put(\"beta\", beta) }"))
    check("Settings and Diagnostics say that it is a beta, in Ember Beta only", main.contains("betaBuild = if (thisApp.isBeta) updater.restyleBuild() else null") && main.contains("if (thisApp.isBeta) {\n                append(\"Beta: \")"))
    check("only Settings opens it", Regex("askForFeedback\\(\\)").findAll(main).count() == 2 && main.contains("SettingsScreen.Action.FEEDBACK -> askForFeedback()"))
}
