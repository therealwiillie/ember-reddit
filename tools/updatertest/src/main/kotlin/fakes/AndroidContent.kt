package android.content

import android.content.pm.PackageManager
import fakes.App
import java.io.File

open class Context(val app: App) {
    val name: String get() = app.name
    val packageName: String get() = app.packageName
    val packageManager = PackageManager(this)
    val filesDir: File get() = File(app.folder, "files").apply { mkdirs() }
    val cacheDir: File get() = File(app.folder, "cache").apply { mkdirs() }
    val assets = Assets()
    inner class Assets { fun open(name: String) = app.assets.getValue(name).byteInputStream() }

    fun getSharedPreferences(name: String, mode: Int) = SharedPreferences(app.settings)
    /** The two texts the updater asks for: the app's name and its fingerprint (see R in published.py and Present.kt). */
    fun getString(id: Int) = if (id == 1) app.name else app.native
    fun startActivity(intent: Intent?) = Unit

    companion object { const val MODE_PRIVATE = 0 }
}

class SharedPreferences(private val kept: HashMap<String, Any?>) {
    fun getInt(key: String, other: Int) = kept[key] as Int? ?: other
    fun getString(key: String, other: String?) = kept[key] as String? ?: other
    fun edit() = Editor()
    inner class Editor {
        private val next = HashMap<String, Any?>()
        fun putInt(key: String, value: Int) = apply { next[key] = value }
        fun putString(key: String, value: String?) = apply { next[key] = value }
        fun apply() { kept += next }
    }
}

class Intent(context: Context, receiver: Class<*>) {
    fun getIntExtra(name: String, other: Int) = other
    fun getStringExtra(name: String): String? = null
    fun addFlags(flags: Int) = this
    companion object {
        const val EXTRA_INTENT = "intent"
        const val FLAG_ACTIVITY_NEW_TASK = 1
    }
}

abstract class BroadcastReceiver { abstract fun onReceive(context: Context, intent: Intent) }
