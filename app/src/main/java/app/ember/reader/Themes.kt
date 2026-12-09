package app.ember.reader

import android.graphics.Color
import org.json.JSONObject
import java.util.Locale
import kotlin.math.pow
import kotlin.math.roundToInt

/**
 * One theme: every colour the app uses, in one place.
 *
 * Nothing else in the app carries a colour of its own. The app's own screens (the
 * title bar, the two slide-out panels, Settings, dialogs, the viewer's controls)
 * read these values directly, and the Reddit pages receive the same values as CSS
 * variables (see [pageJson]), which ember.css is written against.
 *
 * To add a theme, add one more `theme(...)` block to [Themes.all] below. The
 * script tools/check_themes.py reads this file and refuses the build if any text
 * colour would be hard to read on its background.
 */
class Theme(
    /** A short fixed name, kept in the app's settings. Never shown. */
    val id: String,
    /** The name shown in Settings. */
    val name: String,
    /** A light theme: dark words on a light page. */
    val light: Boolean,
    /** The page behind everything. */
    val bg: Int,
    /** Post cards, comments and messages. */
    val card: Int,
    /** Buttons, pills and boxes you type into. */
    val raised: Int,
    /** Thin dividers. */
    val line: Int,
    /** Main text. */
    val text: Int,
    /** Secondary text: times, counts, hints. */
    val muted: Int,
    /** The title of a post you have already opened. */
    val read: Int,
    /** Links inside text. */
    val link: Int,
    /** Labels, the selected tab, the main button. */
    val accent: Int,
    /** Your upvote. */
    val up: Int,
    /** Your downvote. */
    val down: Int,
    /** Pinned posts and moderators. */
    val good: Int,
    /** NSFW labels and error messages. */
    val danger: Int,
    /** Dialogs and other surfaces that float above the page. */
    val bar: Int
) {
    // ---- colours worked out from the ones above, so a new theme need not list them

    /** Text on top of the accent colour: black or white, whichever reads better. */
    val onAccent: Int = if (Themes.contrast(Color.BLACK, accent) >= Themes.contrast(Color.WHITE, accent)) Color.BLACK else Color.WHITE

    /** A faint wash of the accent, behind small labels. */
    val accentSoft: Int = Themes.withAlpha(accent, 0.16f)

    /** The background of the menu row for the feed on screen: the accent, mostly faded into the page. */
    val accentDim: Int = Themes.blend(accent, bg, 0.17f)

    /** The flash under a finger on a Reddit page. */
    val tap: Int = Themes.withAlpha(accent, 0.15f)

    /** A faint wash of the danger colour, behind the NSFW label. */
    val dangerSoft: Int = Themes.withAlpha(danger, 0.16f)

    /**
     * The accent for the full-screen viewer, which always lies on black: the accent
     * itself where it shows up well on black, and otherwise lightened until it does.
     */
    val accentOnBlack: Int = run {
        var color = accent
        var steps = 0
        while (Themes.contrast(color, Color.BLACK) < 4.5 && steps < 20) {
            color = Themes.blend(Color.WHITE, color, 0.12f)
            steps++
        }
        color
    }

    /** What dims the page behind an open panel or dialog. */
    val scrim: Int = if (light) 0x66000000 else 0x99000000.toInt()

    /** The theme as the Reddit pages receive it: a name for each CSS variable in ember.css. */
    val pageJson: String by lazy {
        val vars = JSONObject()
            .put("--bg", Themes.css(bg))
            .put("--card", Themes.css(card))
            .put("--raised", Themes.css(raised))
            .put("--line", Themes.css(line))
            .put("--text", Themes.css(text))
            .put("--muted", Themes.css(muted))
            .put("--read", Themes.css(read))
            .put("--link", Themes.css(link))
            .put("--accent", Themes.css(accent))
            .put("--on-accent", Themes.css(onAccent))
            .put("--accent-soft", Themes.css(accentSoft))
            .put("--tap", Themes.css(tap))
            .put("--up", Themes.css(up))
            .put("--down", Themes.css(down))
            .put("--good", Themes.css(good))
            .put("--danger", Themes.css(danger))
            .put("--danger-soft", Themes.css(dangerSoft))
        JSONObject().put("id", id).put("light", light).put("vars", vars).toString()
            // Inside a script the page may be part of, "</" must never appear.
            .replace("</", "<\\/")
    }
}

/** The list of themes, and the small sums done on colours. */
object Themes {

    /** Builds a theme from colours written as "#RRGGBB". */
    private fun theme(
        id: String, name: String, light: Boolean,
        bg: String, card: String, raised: String, line: String,
        text: String, muted: String, read: String, link: String,
        accent: String, up: String, down: String, good: String, danger: String, bar: String
    ) = Theme(
        id, name, light,
        Color.parseColor(bg), Color.parseColor(card), Color.parseColor(raised), Color.parseColor(line),
        Color.parseColor(text), Color.parseColor(muted), Color.parseColor(read), Color.parseColor(link),
        Color.parseColor(accent), Color.parseColor(up), Color.parseColor(down),
        Color.parseColor(good), Color.parseColor(danger), Color.parseColor(bar)
    )

    /**
     * Every theme, in the order Settings shows them. The first is the default.
     * These are colour palettes only: original sets of colours in the mood of a
     * film, with no artwork, lettering or other material from the films.
     */
    val all: List<Theme> = listOf(
        // True black with orange. The look Ember has always had.
        theme(
            id = "amoled", name = "AMOLED", light = false,
            bg = "#000000", card = "#000000", raised = "#1B1B1F", line = "#2A2A30",
            text = "#E7E7EA", muted = "#8B8B94", read = "#6F6F78", link = "#8AB4F8",
            accent = "#FF8A4C", up = "#FF8A4C", down = "#8C9EFF",
            good = "#6FCF97", danger = "#FF6B81", bar = "#0B0B0C"
        ),
        // Near-black green-grey, glowing terminal green, amber warning lights.
        theme(
            id = "alien", name = "Alien", light = false,
            bg = "#060A08", card = "#0B120E", raised = "#152019", line = "#25382C",
            text = "#D2EBD8", muted = "#7FA08A", read = "#5F7B68", link = "#FFC45C",
            accent = "#4DFF88", up = "#4DFF88", down = "#FFB020",
            good = "#7BE0C0", danger = "#FF7A5C", bar = "#0D1611"
        ),
        // Deep rainy navy and teal, neon pink and amber.
        theme(
            id = "blade_runner", name = "Blade Runner", light = false,
            bg = "#060D18", card = "#0B1626", raised = "#132438", line = "#1F3B50",
            text = "#DCE9F5", muted = "#84A0B6", read = "#5F7B90", link = "#5FE0E8",
            accent = "#FF5CAB", up = "#FFB347", down = "#3FD5E0",
            good = "#6FE3B0", danger = "#FF6B81", bar = "#0E1B2D"
        ),
        // Dark desert brown, sand text, spice orange.
        theme(
            id = "dune", name = "Dune", light = false,
            bg = "#120E09", card = "#1A140D", raised = "#2A2016", line = "#403222",
            text = "#EEDFC4", muted = "#AC9A7E", read = "#84745C", link = "#86BDF2",
            accent = "#F58F29", up = "#F58F29", down = "#6FB0F7",
            good = "#B5CC6A", danger = "#FF7A66", bar = "#1F1810"
        ),
        // Pure black with bright code green.
        theme(
            id = "matrix", name = "The Matrix", light = false,
            bg = "#000000", card = "#020803", raised = "#0B1A0E", line = "#173D1F",
            text = "#C4ECCA", muted = "#63AD76", read = "#4C8459", link = "#00FF41",
            accent = "#00FF41", up = "#00FF41", down = "#FF5C5C",
            good = "#7DF5C8", danger = "#FF6B6B", bar = "#051007"
        ),
        // Black with electric cyan, and orange as the opposing colour.
        theme(
            id = "tron", name = "Tron", light = false,
            bg = "#000000", card = "#03080C", raised = "#0A1820", line = "#143444",
            text = "#DDF7FF", muted = "#74A0B0", read = "#557886", link = "#6FE9FF",
            accent = "#18E0FF", up = "#18E0FF", down = "#FF8C1A",
            good = "#5CF2B0", danger = "#FF6B6B", bar = "#061018"
        ),
        // Scorched rust and burnt orange, with a teal accent.
        theme(
            id = "mad_max", name = "Mad Max: Fury Road", light = false,
            bg = "#190A05", card = "#231009", raised = "#381A0E", line = "#572A15",
            text = "#F7E3CC", muted = "#BD997E", read = "#8F6F58", link = "#5ADBCB",
            accent = "#2FD1C0", up = "#FF7F2A", down = "#5ABDE0",
            good = "#C9D36A", danger = "#FF7A6B", bar = "#2A130A"
        ),
        // Black, white and grey, with a single blood red.
        theme(
            id = "sin_city", name = "Sin City", light = false,
            bg = "#000000", card = "#090909", raised = "#1C1C1C", line = "#343434",
            text = "#F2F2F2", muted = "#9C9C9C", read = "#727272", link = "#FF5A5F",
            accent = "#F0383E", up = "#F0383E", down = "#FFFFFF",
            good = "#D0D0D0", danger = "#FF5A5F", bar = "#101010"
        ),
        // Charcoal and cold blue-white, with a faint gold.
        theme(
            id = "interstellar", name = "Interstellar", light = false,
            bg = "#0F1113", card = "#16191C", raised = "#23282D", line = "#363D45",
            text = "#E8F0F7", muted = "#93A0AD", read = "#6F7B87", link = "#9FCBF5",
            accent = "#DDB971", up = "#DDB971", down = "#8FBBEE",
            good = "#8FD6B4", danger = "#FF8A80", bar = "#1B1F23"
        ),
        // Soft pink and plum with a deep red. The one light theme.
        theme(
            id = "grand_budapest", name = "The Grand Budapest Hotel", light = true,
            bg = "#F5D5DD", card = "#FCEBEF", raised = "#F0C4CF", line = "#DDA5B4",
            text = "#3A1730", muted = "#724860", read = "#96778A", link = "#5A2A86",
            accent = "#A1122B", up = "#A1122B", down = "#3A47A0",
            good = "#1C6446", danger = "#8F0F4A", bar = "#F9E1E7"
        )
    )

    val default: Theme get() = all[0]

    /** The theme with this saved name, or the default when there is none (or it has gone). */
    fun byId(id: String?): Theme = all.firstOrNull { it.id == id } ?: default

    // ---------------------------------------------------------------- sums

    /** A colour the way a stylesheet writes it: #rrggbb, or rgba(...) when see-through. */
    fun css(color: Int): String {
        val alpha = Color.alpha(color)
        return if (alpha == 255) {
            String.format(Locale.ROOT, "#%06x", color and 0xFFFFFF)
        } else {
            String.format(
                Locale.ROOT, "rgba(%d,%d,%d,%.2f)",
                Color.red(color), Color.green(color), Color.blue(color), alpha / 255f
            )
        }
    }

    /** The same colour, see-through: `alpha` runs from 0 (gone) to 1 (solid). */
    fun withAlpha(color: Int, alpha: Float): Int =
        Color.argb((alpha * 255).roundToInt().coerceIn(0, 255), Color.red(color), Color.green(color), Color.blue(color))

    /** `top` laid over `under` at the given strength, as one solid colour. */
    fun blend(top: Int, under: Int, strength: Float): Int {
        fun mix(a: Int, b: Int) = (a * strength + b * (1f - strength)).roundToInt().coerceIn(0, 255)
        return Color.rgb(
            mix(Color.red(top), Color.red(under)),
            mix(Color.green(top), Color.green(under)),
            mix(Color.blue(top), Color.blue(under))
        )
    }

    /** How bright a colour looks, from 0 (black) to 1 (white), by the usual web formula. */
    private fun luminance(color: Int): Double {
        fun channel(value: Int): Double {
            val c = value / 255.0
            return if (c <= 0.03928) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
        }
        return 0.2126 * channel(Color.red(color)) + 0.7152 * channel(Color.green(color)) + 0.0722 * channel(Color.blue(color))
    }

    /** How well two colours stand apart: 1 (the same) to 21 (black on white). */
    fun contrast(a: Int, b: Int): Double {
        val first = luminance(a)
        val second = luminance(b)
        return (maxOf(first, second) + 0.05) / (minOf(first, second) + 0.05)
    }
}
