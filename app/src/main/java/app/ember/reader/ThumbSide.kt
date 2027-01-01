package app.ember.reader

/**
 * The side of a post its thumbnail is on. It is switched with the tab at the foot of a
 * feed (see "the thumbnails' side" in ember.js), so that the thumbnails are under the thumb
 * of whichever hand holds the phone. The first is the side they have always been on, and
 * what everybody has until they switch.
 *
 * The app only remembers the choice and tells the pages (see optionsJson in
 * MainActivity); ember.css sets the posts out.
 */
enum class ThumbSide(val id: String, val words: String) {
    RIGHT("right", "on the right"),
    LEFT("left", "on the left");

    companion object {
        /** The side saved under this name, or null if there is none. */
        fun byId(id: String?): ThumbSide? = entries.firstOrNull { it.id == id }
    }
}
