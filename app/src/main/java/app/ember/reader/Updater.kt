package app.ember.reader

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.IntentCompat
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Keeps Ember up to date from the project's GitHub releases.
 *
 * Every version is built in the cloud and published as a release holding the app
 * (Ember.apk) and the two restyle files (ember.css, ember.js). Ember Beta does all of
 * this in the same way with releases of its own, which the live app never looks at:
 * Edition.kt has the differences, and there are no others.
 *
 * There are two kinds of update:
 *
 *  - Look only: just the restyle files changed. They are downloaded and used
 *    straight away. Nothing to install, nothing to tap.
 *  - App: the app's own code changed. Android does not let an app outside the Play
 *    Store replace itself without your say-so, so Ember downloads the new version
 *    and asks you to confirm.
 *
 * The release notes carry a fingerprint of the app's own code ("native:..."). If it
 * matches the fingerprint this copy was built with, the update is look-only.
 */
class Updater(
    private val activity: AppCompatActivity,
    /** What this copy is: Ember or Ember Beta, and which build of it. */
    private val app: ThisApp,
    /** The theme in use right now, for the colours of the two dialogs shown here. */
    private val theme: () -> Theme,
    private val note: (String) -> Unit,
    private val onRestyleChanged: (String) -> Unit
) {

    private sealed class Outcome {
        data class UpToDate(val build: Int) : Outcome()
        data class NewLook(val build: Int, val version: String) : Outcome()
        data class NewApp(val build: Int, val version: String, val apkUrl: String) : Outcome()
        data class Failed(val reason: String) : Outcome()
    }

    private val prefs = activity.getSharedPreferences("updates", Context.MODE_PRIVATE)
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val hotDir = File(activity.filesDir, "look")

    private var busy = false
    private var lastCheckAt = 0L
    private var status = "Not checked yet"

    /** Build number of an app update we have already offered since the app was opened. */
    private var offeredBuild = 0

    // ------------------------------------------------------------- the look

    /** Is there a downloaded look that is newer than, and made for, this copy of the app? */
    private fun downloadedLookIsUsable(): Boolean =
        prefs.getInt(KEY_LOOK_BUILD, 0) > app.build &&
            prefs.getString(KEY_LOOK_NATIVE, null) == app.native

    /** The build number the look on screen comes from. */
    fun restyleBuild(): Int =
        if (downloadedLookIsUsable()) prefs.getInt(KEY_LOOK_BUILD, 0) else app.build

    /** The version you are effectively running: the app's, or a newer downloaded look's. In Ember Beta: "1.33 beta 2". */
    fun version(): String =
        if (downloadedLookIsUsable()) {
            prefs.getString(KEY_LOOK_VERSION, null) ?: app.version
        } else {
            app.version
        }

    /** The script to inject into Reddit pages: ember.js with ember.css embedded in it. */
    fun restyleScript(): String {
        if (downloadedLookIsUsable()) {
            try {
                val js = File(hotDir, "ember.js").readText()
                val script = combine(File(hotDir, "ember.css").readText(), js)
                if (script != null) {
                    rememberNews(js)
                    return script
                }
            } catch (e: IOException) {
                // Fall through to the look that shipped inside the app.
            }
        }
        val js = readAsset("ember.js")
        val script = combine(readAsset("ember.css"), js)
            ?: error("ember.js inside the app is missing its stylesheet placeholder")
        rememberNews(js)
        return script
    }

    // ------------------------------------------------------- what is new

    /**
     * The "what is new" words of the look in use, as found in its ember.js: the
     * version they are about, and the words. Null when that ember.js has no such
     * line. Read each time restyleScript() is (at the start, and when a new look
     * has been downloaded), so it always comes from the same ember.js as the pages
     * are given, and the file is not read again every time Settings is drawn.
     */
    private var news: Pair<String, String>? = null

    /** What changed in every version, newest first, from the same ember.js (see Changes.kt). */
    private var history: List<Change> = emptyList()

    /** The look build the words and the list above were read for (0: not read yet). */
    private var newsBuild = 0

    /**
     * What is new in the look in use, for Settings: the version, and a few words.
     * The words come from one line near the top of ember.js, of exactly this form
     * (tools/changelog.py writes it, and tools/check_news.py makes sure every
     * release has it):
     *
     *     var WHATS_NEW = ['1.22', 'a few words on what is new'];
     *
     * Null when the line is missing or not in that exact form. The version in it
     * can be an older one than version() (a look that forgot to change it), so
     * whoever shows the words checks that the two agree. It is "1.33" in Ember Beta too
     * (see Edition.number).
     */
    fun whatsNew(): Pair<String, String>? = if (newsIsRead()) news else null

    /** What changed in every version up to the one in use, for Settings > What changed. */
    fun whatChanged(): List<Change> = if (newsIsRead()) history else emptyList()

    /** Has the script in use been read for its news? If not (or it is another one since), it is read now. */
    private fun newsIsRead(): Boolean {
        if (newsBuild == restyleBuild()) return true
        return try {
            restyleScript()
            true
        } catch (e: Exception) {
            false
        }
    }

    /** Finds the news in the ember.js about to be used, and keeps what it says. */
    private fun rememberNews(js: String) {
        newsBuild = restyleBuild()
        history = Changes.read(js)
        val found = NEWS_PATTERN.findAll(js).toList()
        news = if (found.size == 1 && js.split(NEWS_START).size == 2) {
            found[0].groupValues[1] to found[0].groupValues[2]
        } else {
            null
        }
    }

    private fun readAsset(name: String): String =
        activity.assets.open(name).bufferedReader().use { it.readText() }

    /** Returns null when the JavaScript does not look like a genuine ember.js. */
    private fun combine(css: String, js: String): String? {
        if (js.split(CSS_PLACEHOLDER).size != 2) return null
        // (The list of what changed is for Settings. A page has no use for it.)
        return Changes.without(js).replace(CSS_PLACEHOLDER, JSONObject.quote(css))
    }

    // ------------------------------------------------------------- checking

    /**
     * Looks for an update. Quiet checks (when the app comes to the front) happen at
     * most every few minutes; a check you ask for always runs and always answers.
     */
    fun check(userAsked: Boolean) {
        if (busy) return
        val now = SystemClock.elapsedRealtime()
        if (!userAsked && lastCheckAt != 0L && now - lastCheckAt < CHECK_EVERY_MS) return
        lastCheckAt = now
        busy = true
        worker.execute {
            val outcome = try {
                lookForUpdate()
            } catch (e: Exception) {
                Outcome.Failed(e.message ?: e.javaClass.simpleName)
            }
            main.post {
                busy = false
                if (!activity.isFinishing && !activity.isDestroyed) report(outcome, userAsked)
            }
        }
    }

    /** Runs on the background thread. */
    private fun lookForUpdate(): Outcome {
        val edition = app.edition
        val (code, body) = fetch(API + edition.question) { it.bufferedReader().readText() }
        if (code == 404) return Outcome.Failed("GitHub could not find any builds. Is the project public?")
        if (code == 403 || code == 429) return Outcome.Failed("GitHub is asking us to slow down. Try again later.")
        if (code != 200 || body == null) return Outcome.Failed("GitHub answered with code $code")

        val release = edition.pick(body) ?: return Outcome.Failed("There is no beta on GitHub at the moment")
        val build = edition.build(release) ?: return Outcome.Failed("Could not read the build number")
        val notes = release.optString("body")
        val native = NATIVE_PATTERN.find(notes)?.groupValues?.get(1)
        // Builds from before version numbers existed are called by their build number.
        val version = edition.version(notes) ?: "build $build"

        val files = HashMap<String, String>()
        val assets = release.optJSONArray("assets")
        if (assets != null) {
            for (i in 0 until assets.length()) {
                val asset = assets.getJSONObject(i)
                files[asset.optString("name")] = asset.optString("browser_download_url")
            }
        }

        if (build <= app.build) return Outcome.UpToDate(build)

        if (native != null && native == app.native) {
            // Only the look changed.
            if (build <= prefs.getInt(KEY_LOOK_BUILD, 0) && downloadedLookIsUsable()) {
                return Outcome.UpToDate(build)
            }
            val cssUrl = files[edition.css] ?: return Outcome.Failed("Build $build has no ${edition.css}")
            val jsUrl = files[edition.js] ?: return Outcome.Failed("Build $build has no ${edition.js}")
            val css = fetch(cssUrl) { it.bufferedReader().readText() }.second
                ?: return Outcome.Failed("Could not download ${edition.css}")
            val js = fetch(jsUrl) { it.bufferedReader().readText() }.second
                ?: return Outcome.Failed("Could not download ${edition.js}")
            if (combine(css, js) == null) return Outcome.Failed("Build $build has a broken ${edition.js}")

            hotDir.mkdirs()
            File(hotDir, "ember.css").writeText(css)
            File(hotDir, "ember.js").writeText(js)
            prefs.edit()
                .putInt(KEY_LOOK_BUILD, build)
                .putString(KEY_LOOK_NATIVE, native)
                .putString(KEY_LOOK_VERSION, version)
                .apply()
            return Outcome.NewLook(build, version)
        }

        val apkUrl = files[edition.apk] ?: return Outcome.Failed("Build $build has no ${edition.apk}")
        return Outcome.NewApp(build, version, apkUrl)
    }

    /** Runs on the main thread. */
    private fun report(outcome: Outcome, userAsked: Boolean) {
        when (outcome) {
            is Outcome.UpToDate -> {
                status = "Up to date"
                if (userAsked) toast("${app.name} is up to date")
            }
            is Outcome.NewLook -> {
                status = "Updated to ${outcome.version}"
                note("look updated to ${outcome.version} (build ${outcome.build})")
                onRestyleChanged(restyleScript())
                toast("${app.name} updated to ${outcome.version}")
            }
            is Outcome.NewApp -> {
                status = "${app.name} ${outcome.version} is ready to install"
                note("app update available: ${outcome.version} (build ${outcome.build})")
                if (userAsked || offeredBuild != outcome.build) {
                    offeredBuild = outcome.build
                    offer(outcome)
                }
            }
            is Outcome.Failed -> {
                status = "Last check failed: ${outcome.reason}"
                note("update check failed: ${outcome.reason}")
                if (userAsked) toast(outcome.reason)
            }
        }
    }

    private fun offer(update: Outcome.NewApp) {
        Dialogs.build(
            activity, theme(),
            title = "Update available",
            message = "${app.name} ${update.version} is ready. You have ${version()}.\n\n" +
                "${app.name} will close when the update is installed. Open it again afterwards.",
            positive = "Update", onPositive = { downloadAndInstall(update) },
            negative = "Later"
        ).show()
    }

    /** The screen behind Settings > Check for updates. */
    fun showDialog() {
        val message = "${app.name} ${version()}\n\n" + status
        Dialogs.build(
            activity, theme(),
            title = "Updates",
            message = message,
            positive = "Check now", onPositive = { check(userAsked = true) },
            negative = "Close"
        ).show()
    }

    // ----------------------------------------------------------- installing

    private fun downloadAndInstall(update: Outcome.NewApp) {
        if (busy) return
        busy = true
        toast("Downloading ${app.name} ${update.version}...")
        worker.execute {
            val problem: String? = try {
                val dir = File(activity.cacheDir, "update").apply { mkdirs() }
                val apk = File(dir, "Ember.apk")
                val (code, saved) = fetch(update.apkUrl) { input ->
                    apk.outputStream().use { input.copyTo(it) }
                    true
                }
                if (saved == true) {
                    install(apk)
                    null
                } else {
                    "Download failed (code $code)"
                }
            } catch (e: Exception) {
                e.message ?: e.javaClass.simpleName
            }
            main.post {
                busy = false
                if (problem != null) {
                    status = "Update failed: $problem"
                    note("update failed: $problem")
                    toast("Update failed: $problem")
                }
            }
        }
    }

    /**
     * Hands the downloaded file to Android's installer. Android then either installs it
     * by itself or shows its own "Update this app?" question; InstallResultReceiver
     * below hears which.
     */
    private fun install(apk: File) {
        val installer = activity.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(activity.packageName)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            // Ask Android to skip its question where it is willing to. It is free to ask anyway.
            params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val sessionId = installer.createSession(params)
        installer.openSession(sessionId).use { session ->
            session.openWrite("Ember.apk", 0, apk.length()).use { out ->
                apk.inputStream().use { it.copyTo(out) }
                session.fsync(out)
            }
            val intent = Intent(activity, InstallResultReceiver::class.java)
            var flags = PendingIntent.FLAG_UPDATE_CURRENT
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags = flags or PendingIntent.FLAG_MUTABLE
            val whenDone = PendingIntent.getBroadcast(activity, sessionId, intent, flags)
            session.commit(whenDone.intentSender)
        }
    }

    // ----------------------------------------------------------- networking

    /**
     * Downloads `url` and gives the response to `read`. Returns the HTTP status code and
     * what `read` produced (null unless the status was 200). Redirects are followed by hand.
     */
    private fun <T> fetch(url: String, read: (InputStream) -> T): Pair<Int, T?> {
        var target = url
        repeat(6) {
            val connection = URL(target).openConnection() as HttpURLConnection
            try {
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 15_000
                connection.readTimeout = 30_000
                connection.setRequestProperty("User-Agent", "Ember-Android")
                connection.setRequestProperty("Accept", "application/vnd.github+json, */*")
                val code = connection.responseCode
                if (code in 300..399) {
                    target = connection.getHeaderField("Location") ?: return code to null
                    if (!target.startsWith("https://")) return code to null
                    return@repeat
                }
                if (code != 200) return code to null
                return code to connection.inputStream.use(read)
            } finally {
                connection.disconnect()
            }
        }
        return 310 to null
    }

    private fun toast(text: String) {
        if (activity.isFinishing || activity.isDestroyed) return
        Toast.makeText(activity, text, Toast.LENGTH_SHORT).show()
    }

    fun shutDown() {
        worker.shutdown()
    }

    private companion object {
        const val API = "https://api.github.com/repos/therealwiillie/ember-reddit"
        const val CSS_PLACEHOLDER = "\"__EMBER_CSS__\""
        const val KEY_LOOK_BUILD = "lookBuild"
        const val KEY_LOOK_NATIVE = "lookNative"
        const val KEY_LOOK_VERSION = "lookVersion"
        const val CHECK_EVERY_MS = 5 * 60 * 1000L
        val NATIVE_PATTERN = Regex("native:([0-9a-f]+)")

        /**
         * The "what is new" line in ember.js, exactly as tools/check_news.py wants it:
         * two spaces, then var WHATS_NEW = ['1.22', 'the words']; on a line of its own.
         * The words are 10 to 220 letters with no quote mark or backslash among them.
         */
        val NEWS_PATTERN = Regex(
            "^  var WHATS_NEW = \\['([0-9]+(?:\\.[0-9]+){1,2})', '([^'\\\\\\r\\n]{10,220})'\\];\\r?\$",
            RegexOption.MULTILINE
        )
        const val NEWS_START = "var WHATS_NEW = "
    }
}

/** Hears back from Android's installer after Updater.install(). */
class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                // Android wants to ask "Update this app?". Show its question.
                val question = IntentCompat.getParcelableExtra(intent, Intent.EXTRA_INTENT, Intent::class.java)
                if (question != null) {
                    try {
                        context.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (e: Exception) {
                        Toast.makeText(context, "Could not open the installer", Toast.LENGTH_LONG).show()
                    }
                }
            }
            PackageInstaller.STATUS_SUCCESS -> Unit
            PackageInstaller.STATUS_FAILURE_ABORTED -> Unit // you tapped Cancel
            else -> {
                val why = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "unknown reason"
                Toast.makeText(context, "Update failed: $why", Toast.LENGTH_LONG).show()
            }
        }
    }
}
