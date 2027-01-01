package app.ember.reader

import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteDatabaseCorruptException
import android.database.sqlite.SQLiteDiskIOException
import android.os.Build
import java.io.File
import java.util.concurrent.locks.ReentrantReadWriteLock
import kotlin.concurrent.read
import kotlin.concurrent.write

/**
 * The read marks of one account as they lie on the phone: a small database of its own,
 * with one row for each mark (see ReadMarks). A mark is looked up by its number, which
 * takes as long in a list of half a million as in a short one.
 *
 * What was written stays written when the phone stops the app or runs out of power: the
 * database writes each change beside itself first and waits until it is safely there
 * (SQLite's write-ahead log, with full syncing). Half a change is never seen.
 *
 * There are no times in it, and nothing in it ever runs out.
 *
 * Writing happens on one thread (ReadList's writer); any thread may look a mark up
 * meanwhile, and does not wait for what is being written.
 */
internal class ReadStore(val file: File) {

    /** Looking up holds `read`; opening, closing and mending the database hold `write`. */
    private val gate = ReentrantReadWriteLock()
    private var db: SQLiteDatabase? = null

    /** The database was found damaged while it was being read. It is mended before the next write. */
    @Volatile
    var damaged = false
        private set

    /** How many things are in it: the marks that name a thing. */
    @Volatile
    var things = 0
        private set

    val isOpen: Boolean get() = gate.read { db != null }

    /**
     * Opens the database, and makes it when there is none. One that is damaged is set
     * aside, and everything that can still be read in it is carried over to a new one. It
     * goes when that is done, and not before: if the phone is full, say, this throws, and
     * the next try carries on with the one that was set aside.
     */
    fun open() = gate.write {
        if (db != null && !damaged) return@write
        // (The app was stopped in the middle of mending: that is finished first.)
        val aside = File(file.path + ASIDE)
        if (!damaged && !aside.exists()) {
            try {
                db = openWhole()
                return@write
            } catch (e: SQLiteDatabaseCorruptException) {
                // carried over below
            }
        }
        shut()
        if (!aside.exists()) {
            for (ending in ENDINGS) File(file.path + ending).let { if (it.exists()) it.renameTo(File(aside.path + ending)) }
        }
        damaged = true
        try {
            db = openWhole()
            carryOver(aside)
        } catch (e: RuntimeException) {
            shut()
            // (Should it be the new one that is damaged: all there is in it is in the other as well.)
            if (e is SQLiteDatabaseCorruptException) SQLiteDatabase.deleteDatabase(file)
            throw e
        }
        damaged = false
        SQLiteDatabase.deleteDatabase(aside)
    }

    /** Is it the database itself that cannot be read (and not the phone that is full, or busy)? */
    private fun isDamage(e: Throwable?) = e is SQLiteDatabaseCorruptException || e is SQLiteDiskIOException

    private fun openWhole(): SQLiteDatabase {
        file.parentFile?.mkdirs()
        val made = connect(file)
        try {
            // `thing` is 1 on the mark that names a thing and 0 on its other marks. (Both take no room in a row.)
            made.execSQL("CREATE TABLE IF NOT EXISTS marks (mark INTEGER PRIMARY KEY, thing INTEGER NOT NULL)")
            made.execSQL("CREATE TABLE IF NOT EXISTS about (name TEXT PRIMARY KEY, value INTEGER NOT NULL)")
            made.execSQL("INSERT OR IGNORE INTO about (name, value) VALUES ('things', 0)")
            made.rawQuery("SELECT value FROM about WHERE name = 'things'", null).use { if (it.moveToNext()) things = it.getInt(0) }
        } catch (e: RuntimeException) {
            runCatching { made.close() }
            throw e
        }
        return made
    }

    private fun connect(at: File): SQLiteDatabase {
        // (Android's own way with a damaged database is to delete it. This one is mended instead.)
        val whenDamaged = android.database.DatabaseErrorHandler { damaged = true }
        if (Build.VERSION.SDK_INT >= 28) {
            return SQLiteDatabase.openDatabase(
                at,
                SQLiteDatabase.OpenParams.Builder()
                    .addOpenFlags(SQLiteDatabase.CREATE_IF_NECESSARY or SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING)
                    .setSynchronousMode("FULL")
                    .setErrorHandler(whenDamaged)
                    .build()
            )
        }
        // (Before Android 9 full syncing is what every database has.)
        return SQLiteDatabase.openDatabase(
            at.path, null, SQLiteDatabase.CREATE_IF_NECESSARY or SQLiteDatabase.ENABLE_WRITE_AHEAD_LOGGING, whenDamaged
        )
    }

    /** Reads everything that can still be read in a damaged database: from the front as far as it goes, then from the back. */
    private fun carryOver(from: File) {
        if (!from.exists()) return
        val old = try {
            connect(from)
        } catch (e: RuntimeException) {
            // (Not a database at all any more: there is nothing in it to save.)
            if (isDamage(e)) return
            throw e
        }
        try {
            if (!carry(old, "mark > ? ORDER BY mark ASC", Long.MIN_VALUE)) carry(old, "mark < ? ORDER BY mark DESC", Long.MAX_VALUE)
        } finally {
            runCatching { old.close() }
        }
    }

    /** False when it came to a part that cannot be read, which it gets as near to as it can. */
    private fun carry(old: SQLiteDatabase, order: String, start: Long): Boolean {
        var edge = start
        var piece = PIECE
        while (true) {
            val rows = ArrayList<Pair<Long, Boolean>>()
            val trouble = runCatching {
                old.rawQuery("SELECT mark, thing FROM marks WHERE $order LIMIT $piece", arrayOf(edge.toString())).use {
                    while (it.moveToNext()) rows += it.getLong(0) to (it.getInt(1) == 1)
                }
            }.exceptionOrNull()
            if (trouble != null) {
                if (!isDamage(trouble) && !noTable(trouble)) throw trouble
                // (A piece with something unreadable in it gives nothing at all: try a smaller one.)
                if (piece == 1) return false
                piece = maxOf(1, piece / 10)
                continue
            }
            put(rows)
            if (rows.size < piece) return true
            edge = rows.last().first
        }
    }

    /** The damage took the very list of what is in the database: nothing in it can be found any more. */
    private fun noTable(e: Throwable) = e.message?.contains("no such table") == true

    /** Puts things on the list (see ReadMarks.thing), all of them or, when it throws, none. Mends the database first if it has to. */
    fun add(all: List<LongArray>) {
        val rows = all.flatMap { thing -> thing.mapIndexed { at, mark -> mark to (at == 0) } }
        if (damaged || db == null) open()
        try {
            put(rows)
        } catch (e: SQLiteDatabaseCorruptException) {
            damaged = true
            open()
            put(rows)
        }
    }

    private fun put(rows: List<Pair<Long, Boolean>>) {
        if (rows.isEmpty()) return
        val open = db ?: throw IllegalStateException("closed")
        var more = 0
        open.beginTransactionNonExclusive()
        try {
            open.compileStatement("INSERT OR IGNORE INTO marks (mark, thing) VALUES (?, ?)").use { insert ->
                open.compileStatement("UPDATE marks SET thing = 1 WHERE mark = ? AND thing = 0").use { name ->
                    for ((mark, isThing) in rows) {
                        insert.bindLong(1, mark)
                        insert.bindLong(2, if (isThing) 1 else 0)
                        if (insert.executeUpdateDelete() > 0) {
                            if (isThing) more++
                        } else if (isThing) {
                            name.bindLong(1, mark)
                            more += name.executeUpdateDelete()
                        }
                    }
                }
            }
            if (more > 0) {
                open.compileStatement("UPDATE about SET value = value + ? WHERE name = 'things'").use {
                    it.bindLong(1, more.toLong())
                    it.executeUpdateDelete()
                }
            }
            open.setTransactionSuccessful()
        } finally {
            open.endTransaction()
        }
        things += more
    }

    /** Which of these marks are on the list. Null when it cannot be read: not open yet, damaged, or the phone is in trouble. */
    fun among(marks: Collection<Long>): Set<Long>? = gate.read {
        if (marks.isEmpty()) return emptySet()
        val open = db ?: return null
        val found = HashSet<Long>()
        try {
            for (piece in marks.chunked(LOOKUPS.last())) {
                // The question always has one of a few lengths, so that Android can keep it ready
                // made. What is left over repeats the last mark.
                val size = LOOKUPS.first { it >= piece.size }
                val asked = Array(size) { piece[minOf(it, piece.size - 1)].toString() }
                open.rawQuery(QUESTIONS.getValue(size), asked).use { while (it.moveToNext()) found += it.getLong(0) }
            }
        } catch (e: SQLiteDatabaseCorruptException) {
            damaged = true
            return null
        } catch (e: RuntimeException) {
            return null
        }
        return found
    }

    /** Empties the list for good: the database itself goes, so nothing is left of it on the phone. */
    fun erase() = gate.write {
        shut()
        damaged = false
        SQLiteDatabase.deleteDatabase(file)
        SQLiteDatabase.deleteDatabase(File(file.path + ASIDE))
        things = 0
        db = openWhole()
        if (things > 0) {
            // (The file would not go.)
            db?.execSQL("DELETE FROM marks")
            db?.execSQL("UPDATE about SET value = 0")
            things = 0
        }
    }

    fun close() = gate.write { shut() }

    private fun shut() {
        runCatching { db?.close() }
        db = null
    }

    private companion object {
        /** What a damaged database is called while it is being carried over. */
        const val ASIDE = ".damaged"

        /** The files one database can be made of. */
        val ENDINGS = listOf("", "-wal", "-shm", "-journal")
        const val PIECE = 2000

        /** A question is about one of these numbers of marks. */
        val LOOKUPS = listOf(12, 100, 400)
        val QUESTIONS = LOOKUPS.associateWith { size ->
            "SELECT mark FROM marks WHERE mark IN (" + Array(size) { "?" }.joinToString(",") + ")"
        }
    }
}
