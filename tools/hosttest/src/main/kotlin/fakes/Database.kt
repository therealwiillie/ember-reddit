// See Sqlite.kt. Never part of the app.
@file:Suppress("PackageDirectoryMismatch")

package android.database

import android.database.sqlite.SQLiteDatabase

fun interface DatabaseErrorHandler { fun onCorruption(db: SQLiteDatabase) }

class Cursor(private val rows: List<LongArray>) : java.io.Closeable {
    private var at = -1
    fun moveToNext(): Boolean = ++at < rows.size
    fun getLong(column: Int): Long = rows[at][column]
    fun getInt(column: Int): Int = rows[at][column].toInt()
    override fun close() {}
}
