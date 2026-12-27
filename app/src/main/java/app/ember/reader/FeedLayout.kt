package app.ember.reader

/**
 * "Feed layout" in Settings: how the posts in a feed are set out. The first is the
 * one Ember starts with.
 *
 * The app only remembers the choice and tells the pages (see optionsJson in
 * MainActivity); ember.js does all the drawing.
 */
enum class FeedLayout(
    /**
     * A short fixed name: what the app's settings, the pages and a setup file hold.
     * Never shown, and never to be changed.
     */
    val id: String,
    /** The name shown in Settings. */
    val title: String
) {
    CARDS("cards", "Cards"),
    COMPACT("compact", "Compact");

    companion object {
        /** The layout with exactly this short name, or null when there is none. */
        fun byId(id: String?): FeedLayout? = entries.firstOrNull { it.id == id }
    }
}
