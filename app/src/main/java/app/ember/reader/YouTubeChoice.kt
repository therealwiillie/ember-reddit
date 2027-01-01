package app.ember.reader

/**
 * "YouTube links" in Settings: where a link to a video on YouTube opens. The first is
 * the one Ember starts with.
 */
enum class YouTubeChoice(
    /** A short fixed name, kept with the app's settings. Never shown, and never to be changed. */
    val id: String,
    /** The name shown in Settings. */
    val title: String
) {
    APP("app", "In the YouTube app"),
    EMBER("ember", "Inside Ember");

    companion object {
        fun byId(id: String?): YouTubeChoice? = entries.firstOrNull { it.id == id }
    }
}
