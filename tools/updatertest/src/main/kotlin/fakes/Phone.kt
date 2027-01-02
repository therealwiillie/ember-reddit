// A made-up phone for the updater: what it keeps, what it shows, and how Android's installer
// treats what it is given. Never part of the app.
package fakes

import androidx.appcompat.app.AppCompatActivity
import org.json.JSONObject
import java.io.File
import java.nio.file.Files
import java.util.concurrent.ConcurrentLinkedQueue

/** What an updater said and did. */
class Heard {
    val notes = ArrayList<String>()
    /** Every new look it put on the pages. */
    val looks = ArrayList<String>()
}

/** An updater at work, of whatever version. */
interface Running {
    fun start(): String
    fun check(byYou: Boolean)
    fun version(): String
    fun lookBuild(): Int
    fun close()
}

/** One published version, and how to start its updater. */
class Published(val build: Int, val version: String, val native: String, val code: String, val make: (AppCompatActivity, Heard) -> Running)

object Theme

/** A box with a question, as it is on the screen. */
class Question(val title: String, val message: String, val positive: String?, val yes: () -> Unit) {
    fun show() { Screen.questions += this }
}

object Dialogs {
    fun build(activity: AppCompatActivity, theme: Theme, title: String, message: String, positive: String? = null, onPositive: () -> Unit = {}, negative: String? = null) =
        Question(title, message, positive, onPositive)
}

object Screen {
    val toasts = ArrayList<String>()
    val questions = ArrayList<Question>()
    fun clear() { toasts.clear(); questions.clear() }
}

/** What is waiting to run on the phone's main thread. */
object MainThread {
    val waiting = ConcurrentLinkedQueue<Runnable>()
}

/** An app file as tools/test_release.py makes them up: what it is, in words. */
class Apk(bytes: ByteArray) {
    private val words = JSONObject(String(bytes))
    val packageName: String = words.getString("package")
    val build: Int = words.getInt("build")
    val version: String = words.getString("version")
    val native: String = words.getString("native")
    val css: String = words.getString("css")
    val js: String = words.getString("js")
}

/** Where the files of all apps are while the checks run. */
private val ALL_PHONES = Files.createTempDirectory("updatertest").also { folder ->
    Runtime.getRuntime().addShutdownHook(Thread { folder.toFile().deleteRecursively() })
}

/** One app on the phone: its own files and settings, which no other app can reach. */
class App(val packageName: String, var build: Int, var version: String, var native: String, css: String, js: String) {
    val folder: File = Files.createTempDirectory(ALL_PHONES, "phone").toFile()
    val settings = HashMap<String, Any?>()
    val assets = hashMapOf("ember.css" to css, "ember.js" to js)
    val name: String get() = if (packageName.endsWith(".beta")) "Ember Beta" else "Ember"

    constructor(apk: Apk) : this(apk.packageName, apk.build, apk.version, apk.native, apk.css, apk.js)

    /** What it has kept, to see whether anything was touched. */
    fun kept(): Map<String, String> = settings.entries.associate { it.key to it.value.toString() } +
        folder.walk().filter { it.isFile }.associate { it.relativeTo(folder).path to it.readText() }
}

/** The phone itself, with what is installed on it. Its rules are Android's. */
object Phone {
    val apps = LinkedHashMap<String, App>()
    val refused = ArrayList<String>()
    val installed = ArrayList<String>()

    fun clear() { apps.clear(); refused.clear(); installed.clear() }

    fun put(app: App): App { apps[app.packageName] = app; return app }

    /** The installer is given a file by an app that says which app it is for. */
    fun install(asked: String, bytes: ByteArray) {
        val apk = Apk(bytes)
        val there = apps[apk.packageName]
        when {
            // "INSTALL_FAILED_INVALID_APK: ... inconsistent with ..."
            apk.packageName != asked -> refused += "${apk.packageName} is not $asked"
            there != null && apk.build < there.build -> refused += "older than what is there"
            else -> {
                installed += "${apk.packageName} ${apk.build}"
                if (there == null) put(App(apk)) else {
                    there.build = apk.build; there.version = apk.version; there.native = apk.native
                    there.assets["ember.css"] = apk.css; there.assets["ember.js"] = apk.js
                }
            }
        }
    }
}
