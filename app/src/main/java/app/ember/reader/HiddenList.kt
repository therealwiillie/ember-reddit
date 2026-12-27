package app.ember.reader

import android.content.SharedPreferences
import org.json.JSONArray
import java.util.Locale

/**
 * Keeps the "Hidden from All" lists on the phone: one for each account, under the
 * account's name, the way favourites are kept. A list stays when you log out, so it
 * is there again when that account logs back in.
 */
class HiddenList(private val prefs: SharedPreferences) {

    private var account: String? = null

    /** The list of the account that is logged in, in alphabetical order. */
    var names: List<String> = emptyList()
        private set

    /** Is there an account to keep a list for? (Not while its name is still unknown.) */
    val ready: Boolean get() = account != null

    /** Whose list this is from now on; null when nobody is logged in, or the name is not known yet. */
    fun setAccount(name: String?) {
        account = name?.lowercase(Locale.ROOT)
        names = account?.let { read(it) } ?: emptyList()
    }

    fun has(name: String): Boolean = HiddenNames.has(names, name)

    /** Puts a name on the list or takes it off. False when that was not possible. */
    fun set(name: String, on: Boolean): Boolean {
        val who = account ?: return false
        val next = (if (on) HiddenNames.with(names, name) else HiddenNames.without(names, name)) ?: return false
        if (next != names) {
            names = next
            write(who, next)
        }
        return true
    }

    /** Every account's list, by account name in small letters (for "Export my setup"). */
    fun byAccount(): Map<String, List<String>> {
        val out = LinkedHashMap<String, List<String>>()
        for (key in prefs.all.keys.sorted()) {
            if (!key.startsWith(PREFIX)) continue
            val who = key.removePrefix(PREFIX)
            if (SideMenu.ACCOUNT_NAME.matches(who)) out[who] = read(who)
        }
        return out
    }

    /** Replaces one account's list (from "Import my setup"). */
    fun setFor(who: String, list: List<String>) {
        val key = who.lowercase(Locale.ROOT)
        if (!SideMenu.ACCOUNT_NAME.matches(key)) return
        val clean = HiddenNames.clean(list)
        write(key, clean)
        if (key == account) names = clean
    }

    private fun read(who: String): List<String> {
        val saved = prefs.getString(PREFIX + who, null) ?: return emptyList()
        return runCatching {
            val array = JSONArray(saved)
            HiddenNames.clean((0 until array.length()).mapNotNull { array.opt(it) as? String })
        }.getOrDefault(emptyList())
    }

    private fun write(who: String, list: List<String>) {
        prefs.edit().putString(PREFIX + who, JSONArray(list).toString()).apply()
    }

    private companion object {
        /** Each list is kept under this plus the account's name in small letters. */
        const val PREFIX = "hiddenFromAll:"
    }
}
