package android.content.pm

import android.content.Context
import fakes.Phone
import java.io.ByteArrayOutputStream
import java.io.Closeable
import java.io.OutputStream

class PackageInfo(@JvmField val versionCode: Int, @JvmField val versionName: String?)

class PackageManager(private val context: Context) {
    val packageInstaller = PackageInstaller()
    fun getPackageInfo(name: String, flags: Int): PackageInfo {
        check(name == context.packageName)
        return PackageInfo(context.app.build, context.app.version)
    }
}

class PackageInstaller {
    private val sessions = HashMap<Int, Session>()

    class SessionParams(mode: Int) {
        var forApp = ""
        fun setAppPackageName(name: String) { forApp = name }
        fun setRequireUserAction(action: Int) = Unit
        companion object { const val MODE_FULL_INSTALL = 1; const val USER_ACTION_NOT_REQUIRED = 2 }
    }

    class Session(private val forApp: String) : Closeable {
        private val file = ByteArrayOutputStream()
        fun openWrite(name: String, from: Long, length: Long): OutputStream = file
        fun fsync(out: OutputStream) = Unit
        fun commit(whenDone: String) = Phone.install(forApp, file.toByteArray())
        override fun close() = Unit
    }

    fun createSession(params: SessionParams): Int { sessions[sessions.size] = Session(params.forApp); return sessions.size - 1 }
    fun openSession(id: Int) = sessions.getValue(id)

    companion object {
        const val EXTRA_STATUS = "status"
        const val EXTRA_STATUS_MESSAGE = "message"
        const val STATUS_PENDING_USER_ACTION = -1
        const val STATUS_SUCCESS = 0
        const val STATUS_FAILURE = 1
        const val STATUS_FAILURE_ABORTED = 3
    }
}
