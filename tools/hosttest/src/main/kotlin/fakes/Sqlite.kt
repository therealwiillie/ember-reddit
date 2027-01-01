// Android's own database classes, as far as ReadStore.kt uses them, for checks that run
// without Android. They only change names: behind them is the real SQLite (sqlite-jdbc),
// with real files, a real write-ahead log and real damage. Like Android's, a database has
// one connection that writes and another that reads while it does.
// None of this is ever part of the app.
@file:Suppress("PackageDirectoryMismatch", "UNUSED_PARAMETER")

package android.database.sqlite

import android.database.Cursor
import android.database.DatabaseErrorHandler
import android.os.Build
import org.sqlite.SQLiteConfig
import org.sqlite.SQLiteErrorCode
import java.io.File
import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.SQLException

open class SQLiteException(message: String?) : RuntimeException(message)
class SQLiteDatabaseCorruptException(message: String?) : SQLiteException(message)
class SQLiteFullException(message: String?) : SQLiteException(message)
class SQLiteDiskIOException(message: String?) : SQLiteException(message)
class SQLiteCantOpenDatabaseException(message: String?) : SQLiteException(message)

class SQLiteStatement internal constructor(private val db: SQLiteDatabase, private val inner: PreparedStatement) : java.io.Closeable {
    fun bindLong(at: Int, value: Long) = db.guarded { inner.setLong(at, value) }
    fun executeUpdateDelete(): Int = db.guarded { inner.executeUpdate() }
    override fun close() = inner.close()
}

class SQLiteDatabase private constructor(private val file: File, private val flags: Int, private val sync: String, private val handler: DatabaseErrorHandler?) : java.io.Closeable {
    private val writing = connect()
    private val reading = connect()
    private var whole = false

    private fun connect(): Connection = guarded {
        if (flags and CREATE_IF_NECESSARY == 0 && !file.exists()) throw SQLiteCantOpenDatabaseException("Cannot open database '${file.path}'")
        if (file.isDirectory) throw SQLiteCantOpenDatabaseException("Cannot open database '${file.path}': Directory not a file")
        SQLiteConfig().apply {
            setJournalMode(if (flags and ENABLE_WRITE_AHEAD_LOGGING != 0) SQLiteConfig.JournalMode.WAL else SQLiteConfig.JournalMode.DELETE)
            setSynchronous(SQLiteConfig.SynchronousMode.valueOf(sync))
            setBusyTimeout(3000)
        }.createConnection("jdbc:sqlite:" + file.path)
    }

    internal fun <T> guarded(work: () -> T): T {
        try {
            return work()
        } catch (e: SQLException) {
            when (e.errorCode and 0xFF) {
                SQLiteErrorCode.SQLITE_CORRUPT.code, SQLiteErrorCode.SQLITE_NOTADB.code -> {
                    handler?.onCorruption(this)
                    throw SQLiteDatabaseCorruptException(e.message)
                }
                SQLiteErrorCode.SQLITE_FULL.code -> throw SQLiteFullException(e.message)
                SQLiteErrorCode.SQLITE_IOERR.code -> throw SQLiteDiskIOException(e.message)
                SQLiteErrorCode.SQLITE_CANTOPEN.code -> throw SQLiteCantOpenDatabaseException("Cannot open database '${file.path}'")
            }
            throw SQLiteException(e.message)
        }
    }

    fun execSQL(sql: String) { guarded { writing.createStatement().use { it.execute(sql) } } }
    fun compileStatement(sql: String) = SQLiteStatement(this, guarded { writing.prepareStatement(sql) })

    fun rawQuery(sql: String, args: Array<String>?): Cursor {
        val from = reading
        synchronized(from) {
            return guarded {
                from.prepareStatement(sql).use { asked ->
                    args?.forEachIndexed { at, text -> asked.setString(at + 1, text) }
                    val rows = ArrayList<LongArray>()
                    asked.executeQuery().use { found ->
                        val wide = found.metaData.columnCount
                        while (found.next()) rows += LongArray(wide) { found.getLong(it + 1) }
                    }
                    Cursor(rows)
                }
            }
        }
    }

    /** For the checks: how this database writes, "wal 2" (2 is full syncing). */
    internal fun how(): String = guarded {
        listOf("journal_mode", "synchronous").joinToString(" ") { what -> writing.createStatement().use { s -> s.executeQuery("PRAGMA $what").use { it.next(); it.getString(1) } } }
    }

    fun beginTransactionNonExclusive() { guarded { failNext?.let { failNext = null; throw SQLiteFullException(it) }; writing.createStatement().use { it.execute("BEGIN IMMEDIATE") } }; whole = false }
    fun setTransactionSuccessful() { whole = true }
    fun endTransaction() { guarded { writing.createStatement().use { it.execute(if (whole) "COMMIT" else "ROLLBACK") } } }
    override fun close() { reading.close(); writing.close() }

    /** (Android has had this since 9. What nobody asks for it does in its own way: a log that is synced now and then.) */
    class OpenParams(val flags: Int, val sync: String, val handler: DatabaseErrorHandler?) {
        class Builder {
            init { if (Build.VERSION.SDK_INT < 28) throw NoClassDefFoundError("android/database/sqlite/SQLiteDatabase\$OpenParams") }
            private var flags = 0
            private var sync = "NORMAL"
            private var handler: DatabaseErrorHandler? = null
            fun addOpenFlags(more: Int) = apply { flags = flags or more }
            fun setSynchronousMode(mode: String) = apply { sync = mode }
            fun setErrorHandler(one: DatabaseErrorHandler) = apply { handler = one }
            fun build() = OpenParams(flags, sync, handler)
        }
    }

    companion object {
        const val CREATE_IF_NECESSARY = 0x10000000
        const val ENABLE_WRITE_AHEAD_LOGGING = 0x20000000

        /** For the checks: the next thing that is written fails with these words. */
        var failNext: String? = null

        /** For the checks: the last one that was opened. */
        internal var last: SQLiteDatabase? = null

        fun openDatabase(file: File, params: OpenParams) = SQLiteDatabase(file, params.flags, params.sync, params.handler).also { last = it }
        fun openDatabase(path: String, factory: Any?, flags: Int, handler: DatabaseErrorHandler?) =
            SQLiteDatabase(File(path), flags, if (Build.VERSION.SDK_INT >= 28) "NORMAL" else "FULL", handler).also { last = it }
        fun deleteDatabase(file: File): Boolean =
            listOf("", "-journal", "-wal", "-shm").map { File(file.path + it).delete() }.any { it }
    }
}
