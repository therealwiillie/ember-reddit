// Checks for the last cleaning of a page sample (Sample.kt). Called from HostTest.kt.
import app.ember.reader.Sample
import java.util.Date

fun checkSample() {
    fun clean(text: String) = Sample.scrubName(text, "Some-one1")
    val stands = mapOf(
        "by Some-one1." to "by SAMPLE_USER.",
        "/user/some-ONE1/" to "/user/SAMPLE_USER/",
        "%2Fuser%2FSome-one1%2F" to "%2Fuser%2FSAMPLE_USER%2F",
        """\u003ESome-one1\u003C/a""" to """\u003ESAMPLE_USER\u003C/a""",
        """first line\nSome-one1 said""" to """first line\nSAMPLE_USER said""",
        """a\tSome-one1\"""" to """a\tSAMPLE_USER\""""
    )
    for ((text, want) in stands) check("the name comes out of '$text'", clean(text) == want to 1, clean(text))
    for (text in listOf("xSome-one1", "Some-one12", "Some-one1-bot", "_Some-one1", "Some-one")) {
        check("'$text' is another name", clean(text) == text to 0, clean(text))
    }
    check("without a name nothing is changed", Sample.scrubName("me and Some-one1", null) == "me and Some-one1" to 0)

    val part = Sample.Part("response", "/r/test/comments/p1/x/.json", 200, "application/json", false, """{"a":"\u003ESome-one1\u003C"}""")
    val file = Sample.write(Sample.Answer("post", "https://old.reddit.com/r/test/", listOf(part), emptyMap()), "Some-one1", "1.28", Date(0))
    check("the file does not name you", !file.contains("Some-one1", ignoreCase = true) && file.contains("SAMPLE_USER"), file)

    for (path in listOf("/message/inbox/", "/message/messages/abc", "/prefs/", "/login", "/api/me.json")) {
        check("never taken of $path", !Sample.allowed("https://old.reddit.com$path"))
    }
    check("taken of a post", Sample.allowed("https://old.reddit.com/r/test/comments/p1/x/"))
    check("not of another site", !Sample.allowed("https://example.com/r/test/"))
}
