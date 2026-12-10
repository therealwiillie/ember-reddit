package app.ember.reader

import android.content.SharedPreferences
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import org.json.JSONObject
import java.util.Locale

/**
 * Fetches your subreddits, their icons and your multireddits, and does not give up.
 *
 * The requests themselves are made by the app's unseen page (Helper), as you, one
 * at a time: a hundred subreddits with their icons per request, then one request
 * for your multireddits. This class decides what is asked next and remembers how
 * far it has got. That split is what makes the list arrive whatever you do
 * meanwhile:
 *
 *  - No page you look at is involved, so opening a post, another feed or closing
 *    the menu changes nothing.
 *  - If the phone pauses Ember while you are in another app, the step that was
 *    under way either finishes when you return or is asked again; the steps
 *    before it are not repeated.
 *  - A step that fails is tried again a few times, a little later each time.
 *  - An attempt that fails as a whole never counts as done. It is tried again by
 *    itself after two minutes, then ten, then thirty, then every hour, and at once
 *    whenever you ask (pulling down in the menu, "Reload my subreddit list", a tap
 *    on the line that says it failed).
 *  - Only an answer from Reddit that really is your list, with nothing in it,
 *    counts as "you have not joined any subreddits".
 *
 * Reddit's limits are kept: requests are a second and a half apart, nothing is
 * asked for ten minutes after Reddit says "too many requests", and a fresh list is
 * fetched by itself at most once a day. Every request and its answer is written
 * to Settings > Diagnostics.
 */
class SubsLoader(
    private val prefs: SharedPreferences,
    private val host: Host
) {

    interface Host {
        /** Asks the unseen page to do one step. `done` gets its answer, or null when none came. */
        fun subsRun(step: JSONObject, done: (JSONObject?) -> Unit)

        /** Is anyone logged in? */
        fun subsLoggedIn(): Boolean

        /**
         * Is Reddit to be left alone for now, because it said "too many requests"?
         * For ten minutes where the app itself would be asking, and for one minute
         * where you ask (`byYou`), the same as for a refresh you ask for.
         */
        fun subsHeldBack(byYou: Boolean): Boolean

        /** Reddit said "too many requests" to one of these requests. */
        fun subsSlowedDown()

        /** Reddit answered with the page that asks for a login. */
        fun subsSawLoggedOut()

        /** A line for Settings > Diagnostics. */
        fun subsNote(text: String)

        /** What the menu should say about the loading: a turning circle and words, a failure, or nothing. */
        fun subsStatus(status: SideMenu.Status)

        /** Names so far, shown while the rest is on its way (only when the menu has no list yet). */
        fun subsPartial(names: List<String>)

        /** The whole list has arrived. `icons` and `multis` are null when Reddit did not say. */
        fun subsLoaded(names: List<String>, icons: Map<String, String>?, multis: List<SideMenu.Multi>?, askedByYou: Boolean)

        /** An attempt failed. `askedByYou`: you are waiting for it, so say so on screen. */
        fun subsFailed(reason: String, askedByYou: Boolean)
    }

    private val handler = Handler(Looper.getMainLooper())

    /** Counts attempts, so that an answer to an attempt that was given up is ignored. */
    private var attempt = 0
    private var running = false
    private var askedByYou = false

    // How far the attempt under way has got.
    private val names = LinkedHashMap<String, String>()
    private val icons = HashMap<String, String>()
    private var haveIcons = false
    private var multis: List<SideMenu.Multi>? = null
    private var byPage = false          // the names are being read from Reddit's page, not its data
    private var after = ""              // where the next hundred start
    private var pageAddress = ""        // the same, when reading the page
    private var requests = 0
    private var stepTries = 0
    private var stage = Stage.LIST
    private var waitingSince = 0L       // when the step under way was asked for (0: none is)

    /** Counts the requests asked for, so that only the newest one's answer is taken (see kick). */
    private var stepToken = 0

    private enum class Stage { LIST, MULTIS }

    val isRunning: Boolean get() = running

    /** Did the last complete answer say that this account follows nothing? */
    val knownEmpty: Boolean get() = prefs.getBoolean(PREF_EMPTY, false)

    /**
     * Starts fetching the list. `byYou` is true when you asked (a pull in the menu,
     * the row in Settings, a tap on the failure line): it starts now whatever was
     * tried before. False is the app's own start, right after a login.
     */
    fun start(byYou: Boolean) {
        if (!host.subsLoggedIn()) {
            if (byYou) host.subsFailed("Log in first.", true)
            return
        }
        if (running) {
            // Already on its way: the circle is turning. Asking again adds nothing.
            if (byYou) askedByYou = true
            return
        }
        if (host.subsHeldBack(byYou)) {
            host.subsNote("subreddit list: not asked (Reddit said slow down a short while ago)")
            fail("Reddit asked Ember to slow down. Your subreddits will load by themselves in a few minutes.", byYou, later = SLOW_RETRY_MS)
            return
        }
        attempt++
        running = true
        askedByYou = byYou
        names.clear()
        icons.clear()
        haveIcons = false
        multis = null
        byPage = false
        after = ""
        pageAddress = ""
        requests = 0
        stepTries = 0
        stage = Stage.LIST
        host.subsNote("subreddit list: started" + if (byYou) " (you asked)" else "")
        host.subsStatus(SideMenu.Status(SideMenu.StatusKind.LOADING, "Loading your subreddits…"))
        step()
    }

    /**
     * Called whenever the app has a quiet moment as a logged-in user (a page has
     * finished loading, the app has come back to the front): starts the list if it
     * is due and nothing is under way, and wakes a step that the phone paused.
     */
    fun kick() {
        if (!host.subsLoggedIn()) return
        if (running) {
            // A step asked for long ago whose answer never came (the phone froze the
            // app in the background): it is asked again from where the list had got to.
            val since = waitingSince
            if (since != 0L && SystemClock.elapsedRealtime() - since > STEP_TIMEOUT_MS + 10_000L) {
                host.subsNote("subreddit list: picking up where it stopped")
                waitingSince = 0L
                step()
            }
            return
        }
        val now = System.currentTimeMillis()
        val loadedAt = prefs.getLong(PREF_AT, 0L)
        val nextAt = prefs.getLong(PREF_NEXT_AT, 0L)
        val fresh = loadedAt in 1..now && now - loadedAt < MAX_AGE_MS
        if (fresh) return
        // After a failure: not before the time set for the next try. (A clock that
        // was changed must not hold the list back for ever.)
        if (nextAt > now && nextAt - now <= MAX_RETRY_MS) return
        start(byYou = false)
    }

    /** The account has gone (logged out) or changed: whatever was under way is dropped, and nothing is remembered. */
    fun reset() {
        attempt++
        running = false
        waitingSince = 0L
        handler.removeCallbacksAndMessages(null)
        prefs.edit().remove(PREF_AT).remove(PREF_NEXT_AT).remove(PREF_FAILS).remove(PREF_EMPTY).apply()
        host.subsStatus(SideMenu.Status(SideMenu.StatusKind.NONE))
    }

    fun shutDown() {
        attempt++
        running = false
        handler.removeCallbacksAndMessages(null)
    }

    // ------------------------------------------------------------------ steps

    private fun step() {
        if (!running) return
        val mine = attempt
        val token = ++stepToken
        val ask = JSONObject()
        val what: String
        when {
            stage == Stage.MULTIS -> {
                ask.put("what", "multis")
                what = "multireddits"
            }
            byPage -> {
                ask.put("what", "page").put("address", pageAddress)
                what = "Reddit's page of your subreddits" + if (requests > 0) ", next part" else ""
            }
            else -> {
                ask.put("what", "list").put("after", after)
                what = if (after.isEmpty()) "the first hundred" else "the next hundred"
            }
        }
        requests++
        waitingSince = SystemClock.elapsedRealtime()
        host.subsNote("subreddit list: request $requests, asking for $what")
        host.subsRun(ask) { answer ->
            // (A step that kick() asked again has a newer number: the old one's late answer is dropped.)
            if (mine != attempt || token != stepToken || !running) return@subsRun
            waitingSince = 0L
            if (stage == Stage.MULTIS) onMultis(answer) else onNames(answer)
        }
    }

    private fun next(delayMs: Long) {
        val mine = attempt
        val token = stepToken
        handler.postDelayed({ if (mine == attempt && token == stepToken && running) step() }, delayMs)
    }

    private fun onNames(answer: JSONObject?) {
        val status = answer?.optInt("status") ?: 0
        if (answer != null && answer.optBoolean("ok")) {
            stepTries = 0
            val array = answer.optJSONArray("names")
            var got = 0
            if (array != null) {
                for (i in 0 until array.length()) {
                    val name = array.optString(i)
                    if (!SideMenu.SUBREDDIT_NAME.matches(name) || names.size >= MAX_NAMES) continue
                    if (names.put(name.lowercase(Locale.ROOT), name) == null) got++
                }
            }
            val iconList = answer.optJSONObject("icons")
            if (iconList != null) {
                haveIcons = true
                for (name in iconList.keys()) {
                    val address = iconList.optString(name)
                    if (address.startsWith("https://")) icons[name] = address
                }
            }
            host.subsNote("subreddit list: request $requests answered $status, $got new names, ${names.size} so far")
            host.subsStatus(
                SideMenu.Status(
                    SideMenu.StatusKind.LOADING,
                    if (names.isEmpty()) "Loading your subreddits…" else "Loading your subreddits… ${names.size} so far"
                )
            )
            if (names.isNotEmpty()) host.subsPartial(names.values.toList())

            val more = if (byPage) answer.optString("next") else answer.optString("after")
            val same = if (byPage) more == pageAddress else more == after
            if (more.isNotEmpty() && !same && requests < MAX_REQUESTS && names.size < MAX_NAMES) {
                if (byPage) pageAddress = more else after = more
                next(STEP_GAP_MS)
            } else {
                stage = Stage.MULTIS
                next(STEP_GAP_MS)
            }
            return
        }

        val problem = answer?.optString("problem").orEmpty().ifEmpty { "no answer" }
        host.subsNote("subreddit list: request $requests failed (${if (status != 0) "code $status, " else ""}$problem)")
        when (problem) {
            "slow" -> {
                host.subsSlowedDown()
                fail("Reddit asked Ember to slow down. Your subreddits will load by themselves in a few minutes.", askedByYou, later = SLOW_RETRY_MS)
            }
            "out" -> {
                host.subsSawLoggedOut()
                // (If that is so, the app goes to its login screen and this stops. If Reddit
                // turns out to be logged in after all, the list is tried again later, not at once.)
                fail("Reddit says you are not logged in.", askedByYou, later = -1L)
            }
            "refused", "shape" -> {
                if (!byPage && names.isEmpty() && after.isEmpty()) {
                    // Reddit will not send the list as data. Its own "my subreddits"
                    // page has the names (without icons): that is read instead.
                    host.subsNote("subreddit list: reading Reddit's own page instead")
                    byPage = true
                    pageAddress = ""
                    stepTries = 0
                    next(STEP_GAP_MS)
                } else {
                    retryStep(
                        if (status != 0) "Reddit would not send your subreddits (code $status)."
                        else "Reddit sent something Ember could not read."
                    )
                }
            }
            else -> retryStep("Reddit could not be reached. Check your connection.")
        }
    }

    /** The same step again, a little later each time; after three tries the attempt has failed. */
    private fun retryStep(reason: String) {
        if (stepTries < STEP_RETRIES.size) {
            val wait = STEP_RETRIES[stepTries]
            stepTries++
            host.subsNote("subreddit list: trying that request again in ${wait / 1000} s")
            next(wait)
        } else {
            fail(reason, askedByYou, later = -1L)
        }
    }

    private fun onMultis(answer: JSONObject?) {
        if (answer != null && answer.optBoolean("ok")) {
            val found = ArrayList<SideMenu.Multi>()
            val array = answer.optJSONArray("multis")
            if (array != null) {
                for (i in 0 until minOf(array.length(), MAX_MULTIS)) {
                    val item = array.optJSONObject(i) ?: continue
                    val path = item.optString("path")
                    val name = item.optString("name").trim().take(50)
                    if (SideMenu.MULTI_PATH.matches(path) && name.isNotEmpty()) found += SideMenu.Multi(name, path)
                }
            }
            multis = found
            host.subsNote("subreddit list: multireddits answered ${answer.optInt("status")}, ${found.size} found")
        } else {
            val status = answer?.optInt("status") ?: 0
            val problem = answer?.optString("problem").orEmpty().ifEmpty { "no answer" }
            if (problem == "slow") host.subsSlowedDown()
            // The subreddits themselves are all here: the multireddits already in the
            // menu are kept, and the next refresh asks for them again.
            host.subsNote("subreddit list: multireddits not loaded (${if (status != 0) "code $status, " else ""}$problem); the ones in the menu are kept")
        }
        finish()
    }

    private fun finish() {
        running = false
        waitingSince = 0L
        val list = names.values.toList()
        prefs.edit()
            .putLong(PREF_AT, System.currentTimeMillis())
            .putBoolean(PREF_EMPTY, list.isEmpty())
            .remove(PREF_NEXT_AT)
            .remove(PREF_FAILS)
            .apply()
        host.subsNote("subreddit list: done, ${list.size} subreddits in $requests requests" + if (haveIcons) ", ${icons.size} icons" else ", no icons this way")
        host.subsStatus(SideMenu.Status(if (list.isEmpty()) SideMenu.StatusKind.EMPTY else SideMenu.StatusKind.NONE))
        host.subsLoaded(list, if (haveIcons) HashMap(icons) else null, multis, askedByYou)
    }

    /**
     * The attempt has failed. It is never counted as done: the next one is set for
     * later (`later`: how long from now; -1 for the usual lengthening wait; 0 for
     * "not by itself", when nobody is logged in).
     */
    private fun fail(reason: String, byYou: Boolean, later: Long) {
        attempt++
        running = false
        waitingSince = 0L
        val fails = prefs.getInt(PREF_FAILS, 0) + 1
        val wait = when {
            later > 0L -> later
            later == 0L -> 0L
            else -> RETRY_WAITS[minOf(fails, RETRY_WAITS.size) - 1]
        }
        val edit = prefs.edit().putInt(PREF_FAILS, fails)
        if (wait > 0L) edit.putLong(PREF_NEXT_AT, System.currentTimeMillis() + wait) else edit.remove(PREF_NEXT_AT)
        edit.apply()
        val again = when {
            wait <= 0L -> ""
            wait < 90_000L -> " Ember will try again in about a minute."
            else -> " Ember will try again in about ${wait / 60_000L} minutes."
        }
        host.subsNote("subreddit list: failed: $reason" + if (wait > 0L) " (next try in ${wait / 1000} s)" else "")
        host.subsStatus(SideMenu.Status(SideMenu.StatusKind.FAILED, reason + again))
        host.subsFailed(reason, byYou)
        if (wait > 0L) {
            val mine = attempt
            // While the app stays open the next try starts by itself; if the app is
            // closed first, kick() finds the time that was set when it is next opened.
            handler.postDelayed({ if (mine == attempt && !running) kick() }, wait + 500L)
        }
    }

    companion object {
        const val PREF_AT = "subscriptionsAt"
        const val PREF_NEXT_AT = "subscriptionsNextAt"
        const val PREF_FAILS = "subscriptionsFails"
        const val PREF_EMPTY = "subscriptionsEmpty"

        /** A list this recent is not fetched again by the app itself. */
        const val MAX_AGE_MS = 24 * 60 * 60 * 1000L

        /** The pause between two requests of one attempt. */
        const val STEP_GAP_MS = 1_500L

        /** How long one request may take before it counts as unanswered. */
        const val STEP_TIMEOUT_MS = 35_000L

        /** The waits before the same request is tried again. */
        val STEP_RETRIES = longArrayOf(3_000L, 8_000L, 20_000L)

        /** The waits before a failed attempt is started again by itself: longer each time. */
        val RETRY_WAITS = longArrayOf(2 * 60_000L, 10 * 60_000L, 30 * 60_000L, 60 * 60_000L)
        const val MAX_RETRY_MS = 60 * 60_000L + 60_000L

        /** After "too many requests": just past the ten minutes the whole app holds back for. */
        const val SLOW_RETRY_MS = 11 * 60_000L

        const val MAX_REQUESTS = 40
        const val MAX_NAMES = 3000
        const val MAX_MULTIS = 100
    }
}
