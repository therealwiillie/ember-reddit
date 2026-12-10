package app.ember.reader

import android.content.Context
import android.content.res.ColorStateList
import android.net.Uri
import android.os.Build
import android.view.View
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.view.isVisible
import com.google.android.material.button.MaterialButton
import java.time.Instant
import java.time.LocalDate
import java.time.Period
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * The slide-out panel on the right while a person's profile is on screen. It lives
 * in the same place as the subreddit panel (InfoPanel) and has the same feel; the
 * app shows one or the other, depending on what the page is.
 *
 * From the top: the person's name, their post karma, comment karma and how old the
 * account is, then buttons. On someone else's profile: Send a message, Follow or
 * Unfollow, and Block or Unblock, then links to their posts and their comments. On
 * your own profile there is nobody to message, follow or block, so the buttons are
 * links to your lists instead: Posts, Comments, Saved, Upvoted and Hidden.
 *
 * When a profile first shows, only the name is known. The rest is asked for (one
 * small request, made by ember.js) the first time the panel is opened there.
 * Follow, Unfollow, Block and Unblock change nothing on screen until Reddit has
 * answered that it is done.
 *
 * The panel's own background is painted by InfoPanel, which shares it; everything
 * drawn on top of it here takes its colour from the theme.
 */
class UserPanel(
    private val context: Context,
    panel: View,
    private var theme: Theme,
    private val listener: Listener
) {

    /** The four things Reddit can be asked to do about a person. `word` is what ember.js calls each. */
    enum class Act(val word: String) {
        FOLLOW("follow"),
        UNFOLLOW("unfollow"),
        BLOCK("block"),
        UNBLOCK("unblock");

        companion object {
            /** The one ember.js means by this word, or null when it is none of them. */
            fun from(word: String): Act? = Act.entries.firstOrNull { it.word == word }
        }
    }

    interface Listener {
        /** A button was pressed. Nothing changes on screen until Reddit has answered. */
        fun onUserActAsked(name: String, act: Act)

        /** "Send a message" or a link to one of the person's lists was tapped. */
        fun onUserLink(uri: Uri)

        /** The name of the account logged in here, or null. Your own profile gets different buttons. */
        fun ownUsername(): String?
    }

    data class Info(
        val name: String,
        /** Only the name is known so far; the rest is asked for when the panel is opened. */
        val partial: Boolean,
        val loggedIn: Boolean,
        /** Null when Reddit did not say. */
        val postKarma: Long?,
        val commentKarma: Long?,
        /** When the account was made, in milliseconds since 1970, or 0 when unknown. */
        val created: Long,
        /** Do you follow them, and have you blocked them? Null when Reddit did not say. */
        val following: Boolean?,
        val blocked: Boolean?,
        /** "suspended", "missing" (deleted, or never existed), or empty for an ordinary account. */
        val gone: String,
        /** Why the rest could not be fetched, in a sentence, or empty. */
        val error: String
    )

    private val scroller: ScrollView = panel.findViewById(R.id.info_user)
    private val name: TextView = panel.findViewById(R.id.user_name)
    private val status: TextView = panel.findViewById(R.id.user_status)
    private val facts: View = panel.findViewById(R.id.user_facts)
    private val postKarmaLabel: TextView = panel.findViewById(R.id.user_post_karma_label)
    private val postKarma: TextView = panel.findViewById(R.id.user_post_karma)
    private val commentKarmaLabel: TextView = panel.findViewById(R.id.user_comment_karma_label)
    private val commentKarma: TextView = panel.findViewById(R.id.user_comment_karma)
    private val ageLabel: TextView = panel.findViewById(R.id.user_age_label)
    private val age: TextView = panel.findViewById(R.id.user_age)
    private val joined: TextView = panel.findViewById(R.id.user_joined)
    private val message: MaterialButton = panel.findViewById(R.id.user_message)
    private val follow: MaterialButton = panel.findViewById(R.id.user_follow)
    private val block: MaterialButton = panel.findViewById(R.id.user_block)
    private val divider: View = panel.findViewById(R.id.user_divider)
    private val posts: MaterialButton = panel.findViewById(R.id.user_posts)
    private val comments: MaterialButton = panel.findViewById(R.id.user_comments)
    private val saved: MaterialButton = panel.findViewById(R.id.user_saved)
    private val upvoted: MaterialButton = panel.findViewById(R.id.user_upvoted)
    private val hidden: MaterialButton = panel.findViewById(R.id.user_hidden)
    private val blockedList: MaterialButton = panel.findViewById(R.id.user_blocked)

    /** The buttons that only take you somewhere. */
    private val links: List<MaterialButton> = listOf(posts, comments, saved, upvoted, hidden, blockedList)

    /** How the day an account was made is written: 3 March 2021. */
    private val dayFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.UK)

    private var shown: Info? = null

    /** The person a Follow, Unfollow, Block or Unblock is under way for, if any, and which of the four it is. */
    var waitingFor: String? = null
        private set
    var waitingAct: Act? = null
        private set

    init {
        message.setOnClickListener {
            val info = shown ?: return@setOnClickListener
            if (!info.loggedIn) return@setOnClickListener
            listener.onUserLink(
                Uri.parse("https://old.reddit.com/message/compose/").buildUpon()
                    .appendQueryParameter("to", info.name).build()
            )
        }
        follow.setOnClickListener {
            val info = shown ?: return@setOnClickListener
            val following = info.following ?: return@setOnClickListener
            ask(info, if (following) Act.UNFOLLOW else Act.FOLLOW)
        }
        block.setOnClickListener {
            val info = shown ?: return@setOnClickListener
            if (waitingFor != null || !info.loggedIn) return@setOnClickListener
            // Blocking is asked about first; taking a block away is not.
            if (info.blocked == true) ask(info, Act.UNBLOCK) else confirmBlock(info.name)
        }
        linkTo(posts, "submitted")
        linkTo(comments, "comments")
        linkTo(saved, "saved")
        linkTo(upvoted, "upvoted")
        linkTo(hidden, "hidden")
        // The people you have blocked are on one of Reddit's own preferences pages.
        blockedList.setOnClickListener { listener.onUserLink(Uri.parse("https://old.reddit.com/prefs/blocked/")) }
        applyTheme(theme)
    }

    /** Recolours the panel. Called once at the start and again whenever the theme changes. */
    fun applyTheme(theme: Theme) {
        this.theme = theme
        name.setTextColor(theme.text)
        for (label in listOf(postKarmaLabel, commentKarmaLabel, ageLabel, joined)) label.setTextColor(theme.muted)
        for (value in listOf(postKarma, commentKarma, age)) value.setTextColor(theme.text)
        divider.setBackgroundColor(theme.line)
        val ripple = ColorStateList.valueOf(Themes.withAlpha(theme.text, 0.12f))
        for (button in links + listOf(message, follow, block)) button.rippleColor = ripple
        // The glow older phones draw when the panel is scrolled past its end.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) scroller.setEdgeEffectColor(theme.accent)
        // The buttons and the line of words under the name are coloured as they are drawn.
        shown?.let { draw(it) }
    }

    /** Fills the panel in. Cheap to call again with the same person. */
    fun show(info: Info) {
        val someoneElse = shown?.name?.equals(info.name, ignoreCase = true) != true
        shown = info
        draw(info)
        // Another person's panel starts at its top.
        if (someoneElse) scroller.scrollTo(0, 0)
    }

    /** Draws the panel again as it stands: who is logged in here has changed. */
    fun redraw() {
        shown?.let { draw(it) }
    }

    /** Reddit has answered (or never did): the buttons can be pressed again. */
    fun doneWaiting() {
        waitingFor = null
        waitingAct = null
        shown?.let { draw(it) }
    }

    private fun linkTo(button: MaterialButton, list: String) {
        button.setOnClickListener {
            val info = shown ?: return@setOnClickListener
            listener.onUserLink(Uri.parse("https://old.reddit.com/user/${info.name}/$list/"))
        }
    }

    /** Starts one of the four requests, unless one is already under way. */
    private fun ask(info: Info, act: Act) {
        if (waitingFor != null || !info.loggedIn) return
        waitingFor = info.name
        waitingAct = act
        draw(info)
        listener.onUserActAsked(info.name, act)
    }

    private fun confirmBlock(person: String) {
        Dialogs.build(
            context, theme,
            title = "Block u/$person?",
            message = "They will not be able to message you, and their posts and comments will be hidden " +
                "from you on Reddit. You can unblock them here later.",
            positive = "Block",
            onPositive = {
                // Only if the panel is still about the person the question named.
                val info = shown
                if (info != null && info.name.equals(person, ignoreCase = true) && info.blocked != true) {
                    ask(info, Act.BLOCK)
                }
            },
            negative = "Cancel"
        ).show()
    }

    private fun draw(info: Info) {
        name.text = "u/${info.name}"

        // An account that is suspended or gone has nothing to show and nothing to press.
        val gone = info.gone.isNotEmpty()
        val words = when {
            info.gone == "suspended" -> "This account has been suspended."
            gone -> "This account does not exist or was deleted."
            info.partial && info.error.isNotBlank() -> info.error
            info.partial -> "Loading…"
            else -> ""
        }
        status.text = words
        status.isVisible = words.isNotEmpty()
        status.setTextColor(if (gone) theme.text else theme.muted)

        val known = !gone && !info.partial
        facts.isVisible = known
        if (known) {
            postKarma.text = count(info.postKarma)
            commentKarma.text = count(info.commentKarma)
            val day = dayOf(info.created)
            age.text = ageSince(day)
            joined.text = if (day == null) "" else "Joined " + dayFormat.format(day)
            joined.isVisible = day != null
        }

        val mine = info.name.equals(listener.ownUsername(), ignoreCase = true)
        // Message, Follow and Block are for other people's profiles.
        val forOthers = !gone && !mine
        val waiting = waitingFor != null
        val act = if (waiting && info.name.equals(waitingFor, ignoreCase = true)) waitingAct else null
        val blocked = info.blocked == true

        message.isVisible = forOthers
        message.text = if (info.loggedIn) "Send a message" else "Log in to send a message"
        message.isEnabled = info.loggedIn
        paint(message, filled = false)

        // Follow is hidden when Reddit did not say whether you follow them (which is
        // also so while the details are still on their way), and for someone you have blocked.
        val showFollow = forOthers && !blocked &&
            (if (info.loggedIn) info.following != null else !info.partial)
        follow.isVisible = showFollow
        if (showFollow) {
            val invites = info.following != true
            follow.text = when {
                !info.loggedIn -> "Log in to follow"
                act == Act.FOLLOW -> "Following…"
                act == Act.UNFOLLOW -> "Unfollowing…"
                invites -> "Follow"
                else -> "Unfollow"
            }
            follow.isEnabled = info.loggedIn && !waiting
            // The accent invites you to follow; once you do, the button goes quiet.
            paint(follow, filled = info.loggedIn && invites && !waiting)
        }

        // Block is hidden while the details are on their way: whether you have blocked
        // them already is not known until then.
        val showBlock = forOthers && !(info.partial && info.error.isBlank())
        block.isVisible = showBlock
        if (showBlock) {
            block.text = when {
                !info.loggedIn -> "Log in to block"
                act == Act.BLOCK -> "Blocking…"
                act == Act.UNBLOCK -> "Unblocking…"
                blocked -> "Unblock user"
                else -> "Block user"
            }
            block.isEnabled = info.loggedIn && !waiting
            block.backgroundTintList = ColorStateList.valueOf(theme.raised)
            // "Block user" is written in the warning colour; taking a block away is not a warning.
            block.setTextColor(
                when {
                    !block.isEnabled -> theme.muted
                    blocked -> theme.text
                    else -> theme.danger
                }
            )
        }

        // Posts and Comments for everyone; Saved, Upvoted and Hidden are lists only you can open.
        posts.isVisible = !gone
        comments.isVisible = !gone
        saved.isVisible = !gone && mine
        upvoted.isVisible = !gone && mine
        hidden.isVisible = !gone && mine
        blockedList.isVisible = !gone && mine
        for (button in links) paint(button, filled = false)
        // The line only has something to part on someone else's profile.
        divider.isVisible = forOthers
    }

    /** A button's colours: filled with the accent, or quiet (and paler still when it cannot be pressed). */
    private fun paint(button: MaterialButton, filled: Boolean) {
        button.backgroundTintList = ColorStateList.valueOf(if (filled) theme.accent else theme.raised)
        button.setTextColor(if (filled) theme.onAccent else if (button.isEnabled) theme.text else theme.muted)
    }

    /** A number with its thousands set apart, such as 12,345. */
    private fun count(value: Long?): String =
        if (value == null) "Unknown" else String.format(Locale.UK, "%,d", value)

    /** The day the account was made, by this phone's clock, or null when Reddit did not say. */
    private fun dayOf(created: Long): LocalDate? {
        if (created <= 0L) return null
        return runCatching { Instant.ofEpochMilli(created).atZone(ZoneId.systemDefault()).toLocalDate() }.getOrNull()
    }

    /** How long ago that day was: "4 years, 2 months", "5 months", or "12 days" when under a month. */
    private fun ageSince(day: LocalDate?): String {
        if (day == null) return "Unknown"
        val today = LocalDate.now()
        if (!day.isBefore(today)) return "Less than a day"
        val span = Period.between(day, today)
        fun some(count: Int, one: String) = if (count == 1) "1 $one" else "$count ${one}s"
        return when {
            span.years > 0 && span.months > 0 -> some(span.years, "year") + ", " + some(span.months, "month")
            span.years > 0 -> some(span.years, "year")
            span.months > 0 -> some(span.months, "month")
            else -> some(span.days, "day")
        }
    }
}
