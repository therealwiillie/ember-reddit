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
 * To add a theme, add one more `theme(...)` block to [Themes.all] below, then run
 * `python3 tools/check_themes.py --write`. That script reads this file and refuses
 * the build if any text colour would be hard to read on its background, if the
 * upvote and downvote colours look alike, or if a light theme has a white page;
 * with `--write` it also writes the theme's Android style (see [styleRes]).
 */
class Theme(
    /** A short fixed name, kept in the app's settings. Never shown. */
    val id: String,
    /** The name shown in Settings. */
    val name: String,
    /** A light theme: dark words on a light page. */
    val light: Boolean,
    /**
     * The Android style in this theme's colours, from res/values/theme_styles.xml
     * (which tools/check_themes.py writes from the colours below). The app's own
     * screens never need it: it is for the few things Android draws by itself, such
     * as a list or a box that a web page opens and the handles for selecting text.
     */
    val styleRes: Int,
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
    val bar: Int,
    /** The arrow (or other sign) on the square of a post with no picture. On `raised`. */
    val sign: Int,
    /** The words of the small chips, such as a flair. On `raised`. */
    val chip: Int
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
     * The AMOLED theme. The full-screen viewer keeps a plain, true black background
     * in it; in every other theme the viewer lies on frosted glass.
     */
    val plainViewer: Boolean = id == "amoled"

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
            .put("--sign-colour", Themes.css(sign))
            .put("--chip-text", Themes.css(chip))
        JSONObject().put("id", id).put("light", light).put("vars", vars).toString()
            // Inside a script the page may be part of, "</" must never appear.
            .replace("</", "<\\/")
    }
}

/** The list of themes, and the small sums done on colours. */
object Themes {

    /**
     * Builds a theme from colours written as "#RRGGBB". `style` is its Android style (see
     * [Theme.styleRes]). `sign` and `chip` may be left out: they are then as `muted`.
     */
    private fun theme(
        id: String, name: String, light: Boolean, style: Int,
        bg: String, card: String, raised: String, line: String,
        text: String, muted: String, read: String, link: String,
        accent: String, up: String, down: String, good: String, danger: String, bar: String,
        sign: String = muted, chip: String = muted
    ) = Theme(
        id, name, light, style,
        Color.parseColor(bg), Color.parseColor(card), Color.parseColor(raised), Color.parseColor(line),
        Color.parseColor(text), Color.parseColor(muted), Color.parseColor(read), Color.parseColor(link),
        Color.parseColor(accent), Color.parseColor(up), Color.parseColor(down),
        Color.parseColor(good), Color.parseColor(danger), Color.parseColor(bar),
        Color.parseColor(sign), Color.parseColor(chip)
    )

    /**
     * Every theme, in the order Settings shows them. The first is the default.
     * These are colour palettes only: original sets of colours in the mood of a
     * film or a television series, with no artwork, lettering or other material
     * from them.
     */
    val all: List<Theme> = listOf(
        // True black with orange. The look Ember has always had.
        theme(
            id = "amoled", name = "AMOLED", light = false,
            style = R.style.Theme_Ember_Amoled,
            bg = "#000000", card = "#000000", raised = "#1B1B1F", line = "#2A2A30",
            text = "#E7E7EA", muted = "#8B8B94", read = "#6F6F78", link = "#8AB4F8",
            accent = "#FF8A4C", up = "#FF8A4C", down = "#8C9EFF",
            good = "#6FCF97", danger = "#FF6B81", bar = "#0B0B0C"
        ),
        // Near-black green-grey, glowing terminal green, amber warning lights.
        theme(
            id = "alien", name = "Alien", light = false,
            style = R.style.Theme_Ember_Alien,
            bg = "#060A08", card = "#0B120E", raised = "#152019", line = "#25382C",
            text = "#D2EBD8", muted = "#7FA08A", read = "#5F7B68", link = "#FFC45C",
            accent = "#4DFF88", up = "#4DFF88", down = "#FFB020",
            good = "#7BE0C0", danger = "#FF7A5C", bar = "#0D1611"
        ),
        // Deep rainy navy and teal, neon pink and amber.
        theme(
            id = "blade_runner", name = "Blade Runner", light = false,
            style = R.style.Theme_Ember_BladeRunner,
            bg = "#060D18", card = "#0B1626", raised = "#132438", line = "#1F3B50",
            text = "#DCE9F5", muted = "#84A0B6", read = "#5F7B90", link = "#5FE0E8",
            accent = "#FF5CAB", up = "#FFB347", down = "#3FD5E0",
            good = "#6FE3B0", danger = "#FF6B81", bar = "#0E1B2D"
        ),
        // Dark desert brown, sand text, spice orange.
        theme(
            id = "dune", name = "Dune", light = false,
            style = R.style.Theme_Ember_Dune,
            bg = "#120E09", card = "#1A140D", raised = "#2A2016", line = "#403222",
            text = "#EEDFC4", muted = "#AC9A7E", read = "#84745C", link = "#86BDF2",
            accent = "#F58F29", up = "#F58F29", down = "#6FB0F7",
            good = "#B5CC6A", danger = "#FF7A66", bar = "#1F1810"
        ),
        // Pure black with bright code green.
        theme(
            id = "matrix", name = "The Matrix", light = false,
            style = R.style.Theme_Ember_Matrix,
            bg = "#000000", card = "#020803", raised = "#0B1A0E", line = "#173D1F",
            text = "#C4ECCA", muted = "#63AD76", read = "#4C8459", link = "#00FF41",
            accent = "#00FF41", up = "#00FF41", down = "#FF5C5C",
            good = "#7DF5C8", danger = "#FF6B6B", bar = "#051007"
        ),
        // Black with electric cyan, and orange as the opposing colour.
        theme(
            id = "tron", name = "Tron", light = false,
            style = R.style.Theme_Ember_Tron,
            bg = "#000000", card = "#03080C", raised = "#0A1820", line = "#143444",
            text = "#DDF7FF", muted = "#74A0B0", read = "#557886", link = "#6FE9FF",
            accent = "#18E0FF", up = "#18E0FF", down = "#FF8C1A",
            good = "#5CF2B0", danger = "#FF6B6B", bar = "#061018"
        ),
        // Scorched rust and burnt orange, with a teal accent.
        theme(
            id = "mad_max", name = "Mad Max: Fury Road", light = false,
            style = R.style.Theme_Ember_MadMax,
            bg = "#190A05", card = "#231009", raised = "#381A0E", line = "#572A15",
            text = "#F7E3CC", muted = "#BD997E", read = "#8F6F58", link = "#5ADBCB",
            accent = "#2FD1C0", up = "#FF7F2A", down = "#5ABDE0",
            good = "#C9D36A", danger = "#FF7A6B", bar = "#2A130A"
        ),
        // Black, white and grey, with a single blood red.
        theme(
            id = "sin_city", name = "Sin City", light = false,
            style = R.style.Theme_Ember_SinCity,
            bg = "#000000", card = "#090909", raised = "#1C1C1C", line = "#343434",
            text = "#F2F2F2", muted = "#9C9C9C", read = "#727272", link = "#FF5A5F",
            accent = "#F0383E", up = "#F0383E", down = "#FFFFFF",
            good = "#D0D0D0", danger = "#FF5A5F", bar = "#101010"
        ),
        // Charcoal and cold blue-white, with a faint gold.
        theme(
            id = "interstellar", name = "Interstellar", light = false,
            style = R.style.Theme_Ember_Interstellar,
            bg = "#0F1113", card = "#16191C", raised = "#23282D", line = "#363D45",
            text = "#E8F0F7", muted = "#93A0AD", read = "#6F7B87", link = "#9FCBF5",
            accent = "#DDB971", up = "#DDB971", down = "#8FBBEE",
            good = "#8FD6B4", danger = "#FF8A80", bar = "#1B1F23"
        ),
        // Soft pink and plum with a deep red. A light theme.
        theme(
            id = "grand_budapest", name = "The Grand Budapest Hotel", light = true,
            style = R.style.Theme_Ember_GrandBudapest,
            bg = "#F5D5DD", card = "#FCEBEF", raised = "#F0C4CF", line = "#DDA5B4",
            text = "#3A1730", muted = "#724860", read = "#96778A", link = "#5A2A86",
            accent = "#A1122B", up = "#A1122B", down = "#3A47A0",
            good = "#1C6446", danger = "#8F0F4A", bar = "#F9E1E7"
        ),
        // Twilight: a deep blue page with purple cards, and sunshine yellow.
        theme(
            id = "la_la_land", name = "La La Land", light = false,
            style = R.style.Theme_Ember_LaLaLand,
            bg = "#151A4C", card = "#251E60", raised = "#372D82", line = "#4E43A2",
            text = "#F3EEFF", muted = "#B8AEE4", read = "#8E84C2", link = "#8EC5FF",
            accent = "#FFD447", up = "#FF9D5C", down = "#7FA6FF",
            good = "#7BE0B5", danger = "#FF7A98", bar = "#2C246C"
        ),
        // Comic-book ink: dark indigo with magenta, yellow and cyan.
        theme(
            id = "spider_verse", name = "Spider-Verse", light = false,
            style = R.style.Theme_Ember_SpiderVerse,
            bg = "#0D0B26", card = "#15123A", raised = "#231D5A", line = "#3B3186",
            text = "#F4F2FF", muted = "#A9A4D8", read = "#807BB0", link = "#4FDFFF",
            accent = "#FF4FA3", up = "#FFE14A", down = "#38D6FF",
            good = "#5CF2A0", danger = "#FF6470", bar = "#1A1646"
        ),
        // Deep ocean blue with glowing teal, and violet and pink for accents.
        theme(
            id = "avatar", name = "Avatar", light = false,
            style = R.style.Theme_Ember_Avatar,
            bg = "#04132B", card = "#0A1E3D", raised = "#12315C", line = "#22528A",
            text = "#DDF3FA", muted = "#88B1C8", read = "#648BA2", link = "#5CE6DC",
            accent = "#B39DFF", up = "#FF8AD8", down = "#3DE8D0",
            good = "#9BE870", danger = "#FF7A8A", bar = "#0E2648"
        ),
        // Warm sand with clean blue-white cards, rusty orange and sky blue. A light theme.
        theme(
            id = "wall_e", name = "Wall-E", light = true,
            style = R.style.Theme_Ember_WallE,
            bg = "#EBDFC9", card = "#EEF3F6", raised = "#DFD0B0", line = "#C6B28B",
            text = "#2F2318", muted = "#5E4C38", read = "#8A7860", link = "#17559E",
            accent = "#9E3906", up = "#9E3906", down = "#17559E",
            good = "#27602F", danger = "#A81C2E", bar = "#F4EDE0"
        ),
        // Rich green with a warm red, and golden yellow highlights.
        theme(
            id = "amelie", name = "Amélie", light = false,
            style = R.style.Theme_Ember_Amelie,
            bg = "#0C2417", card = "#123020", raised = "#1A422E", line = "#2B6044",
            text = "#F6EEDB", muted = "#AFC2A4", read = "#86A088", link = "#F5C84B",
            accent = "#FF7563", up = "#FF7563", down = "#7FC4E8",
            good = "#A6E67E", danger = "#FF93A6", bar = "#153625"
        ),
        // Sky blue, with the colours of balloons: red, yellow, green and blue. A light theme.
        theme(
            id = "up", name = "Up", light = true,
            style = R.style.Theme_Ember_Up,
            bg = "#CFE6F7", card = "#EEF6FB", raised = "#F5E7AC", line = "#9FC4E2",
            text = "#15304A", muted = "#435E78", read = "#6C859C", link = "#1450AE",
            accent = "#B51A26", up = "#B51A26", down = "#1450AE",
            good = "#14662C", danger = "#9C1677", bar = "#E3F0FA"
        ),

        // From here on: palettes in the mood of television series. As with the
        // films, these are sets of colours only, with nothing else from the shows.

        // Cold slate for the whole page, deep emerald for raised parts, a signal yellow for
        // labels, buttons and the arrows, cyan links, crop-field green lines, and a light
        // magenta for the down vote.
        theme(
            id = "utopia", name = "Utopia", light = false,
            style = R.style.Theme_Ember_Utopia,
            bg = "#122129", card = "#182C36", raised = "#0B4F3A", line = "#4E7A12",
            text = "#F0F2E4", muted = "#B9D3A6", read = "#8CA38A", link = "#00B4C5",
            accent = "#FFEB0D", up = "#FFEB0D", down = "#FF5C8D",
            good = "#9BF404", danger = "#FF9DB8", bar = "#1B323D",
            sign = "#FFEB0D", chip = "#D9EFC4"
        ),
        // Dark with a pink cast, hot pink, and the green of a tracksuit beside it.
        theme(
            id = "squid_game", name = "Squid Game", light = false,
            style = R.style.Theme_Ember_SquidGame,
            bg = "#200A18", card = "#2F1023", raised = "#481C37", line = "#6A2F53",
            text = "#FAEEF5", muted = "#C4A3B8", read = "#977A8C", link = "#45DCBB",
            accent = "#FF3D92", up = "#FF3D92", down = "#1EC2A8",
            good = "#C9EC95", danger = "#FF9466", bar = "#38152A"
        ),
        // Black with deep curtain-red cards, cream text, and warm wood brown for raised parts.
        theme(
            id = "twin_peaks", name = "Twin Peaks", light = false,
            style = R.style.Theme_Ember_TwinPeaks,
            bg = "#0C0304", card = "#3A0B11", raised = "#4A2E1B", line = "#6B4027",
            text = "#F5E9D3", muted = "#D2B79A", read = "#A88C74", link = "#F2C879",
            accent = "#F2C879", up = "#FFB454", down = "#9CC8F2",
            good = "#B4DB93", danger = "#FFAE99", bar = "#2A090D"
        ),
        // A cold, pale office green-white with dark navy text and a quiet blue. A light theme.
        theme(
            id = "severance", name = "Severance", light = true,
            style = R.style.Theme_Ember_Severance,
            bg = "#DFEAE5", card = "#F1F6F3", raised = "#CFDED8", line = "#AFC5BD",
            text = "#0F2238", muted = "#3F5468", read = "#73869A", link = "#1B5AA6",
            accent = "#22508F", up = "#A6440C", down = "#22508F",
            good = "#1B6646", danger = "#A3262E", bar = "#EAF1EE"
        ),
        // Retro warm browns, with amber and orange, and the green of an old screen for links.
        theme(
            id = "loki", name = "Loki", light = false,
            style = R.style.Theme_Ember_Loki,
            bg = "#2A190D", card = "#352112", raised = "#4A2F1C", line = "#6A462B",
            text = "#F7E7C8", muted = "#CDAB84", read = "#9D7E5E", link = "#7FD6BC",
            accent = "#FFC21A", up = "#FF7A1A", down = "#7CC0EC",
            good = "#B5DD7A", danger = "#FF8272", bar = "#412A18"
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
