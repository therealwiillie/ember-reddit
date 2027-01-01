package app.ember.reader

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * The two apps that are made from this code: Ember, which everyone has, and Ember Beta,
 * which stands beside it on a phone to try a change before everyone gets it.
 *
 * Both are built from the same files in the same build, and their code is the same to
 * the last byte (tools/same_code.py stops a build where it is not). What differs lies
 * outside the code: the package name, the name people see, the icon and the words of
 * the version number. So everything that has to differ while the app runs follows from
 * the package name and the name people see (ThisApp, below). What the updater does
 * differently is listed here; the few screens that say which app they are in ask ThisApp.
 *
 * Each follows releases of its own on GitHub, and nothing about the two kinds is alike:
 *
 *   live   asks for "the latest release", which GitHub never answers with a test
 *          version. Its tags read build-78, its files Ember.apk, ember.css, ember.js.
 *   beta   asks for the list of releases and takes only those marked as a test version
 *          with a tag like beta-97. Its files are Ember-Beta.apk, ember-beta.css and
 *          ember-beta.js.
 *
 * These names are also in tools/release.py, which publishes both kinds;
 * tools/updatertest runs this code against what that one publishes.
 */
enum class Edition(
    /** What to ask GitHub for, after the address of the project. */
    val question: String,
    /** How the tag of its releases starts; the build number follows. */
    val tag: String,
    val apk: String,
    val css: String,
    val js: String
) {
    LIVE("/releases/latest", "build-", "Ember.apk", "ember.css", "ember.js"),
    BETA("/releases?per_page=100", "beta-", "Ember-Beta.apk", "ember-beta.css", "ember-beta.js");

    /**
     * The release to look at in GitHub's answer to [question]: for the live app the one
     * it holds, for the beta the test version with the highest number (the order of
     * GitHub's list is nowhere promised). Null when the list holds no test version.
     */
    fun pick(answer: String): JSONObject? {
        if (this == LIVE) return JSONObject(answer)
        val all = JSONArray(answer)
        return (0 until all.length()).mapNotNull { all.optJSONObject(it) }
            .filter { it.optBoolean("prerelease") && !it.optBoolean("draft") && build(it) != null }
            .maxByOrNull { build(it) ?: 0 }
    }

    /** The build number in a release's tag, or null when it is not one of this edition's own. */
    fun build(release: JSONObject): Int? = release.optString("tag_name").let { name ->
        if (this == BETA && !name.startsWith(tag)) null else name.removePrefix(tag).toIntOrNull()
    }

    /**
     * The version a release page says it is, as people read it: "1.33", or "1.33 beta 2"
     * for a test version. Null when the page does not say. (Written by tools/release_notes.py.)
     */
    fun version(page: String): String? {
        val number = NUMBER.find(page)?.groupValues?.get(1) ?: return null
        if (this == LIVE) return number
        return number + (TRY.find(page)?.groupValues?.get(1)?.let { BETA_WORD + it } ?: return null)
    }

    companion object {
        private const val BETA_PACKAGE_END = ".beta"
        private const val BETA_WORD = " beta "
        private val NUMBER = Regex("version:([0-9]+(?:\\.[0-9]+)*)")
        private val TRY = Regex("beta:([0-9]+)")

        fun of(packageName: String): Edition = if (packageName.endsWith(BETA_PACKAGE_END)) BETA else LIVE

        /** "1.33" of both "1.33" and "1.33 beta 2": the version it is, or is to become. */
        fun number(version: String): String = version.substringBefore(BETA_WORD)

        /** 2 of "1.33 beta 2", and 0 of a version that is no test version. */
        fun tryOf(version: String): Int = version.substringAfter(BETA_WORD, "").toIntOrNull() ?: 0
    }
}

/**
 * What this copy of the app is. Read from Android at the start and not from constants in
 * the code, because those would make the code of the two editions differ.
 */
class ThisApp(
    val packageName: String,
    /** "Ember" or "Ember Beta". */
    val name: String,
    /** "1.33" or "1.33 beta 2": the version the app was installed as (see Updater.version for the one in use). */
    val version: String,
    val build: Int,
    /** The fingerprint of the app's own code, worked out by the cloud build. */
    val native: String
) {
    val edition = Edition.of(packageName)
    val isBeta: Boolean get() = edition == Edition.BETA

    companion object {
        fun read(context: Context): ThisApp {
            val info = context.packageManager.getPackageInfo(context.packageName, 0)
            // (A build number is small. The longer form of it is not on every phone Ember runs on.)
            @Suppress("DEPRECATION")
            val build = info.versionCode
            return ThisApp(
                context.packageName, context.getString(R.string.app_name),
                info.versionName.orEmpty(), build, context.getString(R.string.native_hash)
            )
        }
    }
}
