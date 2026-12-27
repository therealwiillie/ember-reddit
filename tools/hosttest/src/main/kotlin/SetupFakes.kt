// Setup.kt asks the app's list of themes and its menu for a few names. The real ones
// need Android, so for these checks this file stands in for them, with only the names
// that are asked for. It is never part of the app.
package app.ember.reader

class Theme(val id: String, val name: String)

object Themes {
    val all = listOf(Theme("amoled", "AMOLED"), Theme("dune", "Dune"))
}

object SideMenu {
    const val MAX_FAVOURITES = 2000
    val ACCOUNT_NAME = Regex("[a-z0-9_-]{2,24}")
    val SUBREDDIT_NAME = Regex("[A-Za-z0-9_]{2,24}")
    val SECTIONS = setOf("defaults", "multireddits", "favourites", "subscriptions")
}
