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
    /** Where Settings lists it. */
    val group: ThemeGroup,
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
    val chip: Int,
    /** The name of what is on screen, in the app's title bar. The bar itself is always as the page. On `bg`. */
    val title: Int,
    /** What the theme has of its own besides colours (see [Touches]). Null for none: plain arrows, stars and pages. */
    val touches: Touches? = null
) {
    /** The same theme with no touches of its own, for "Theme decorations" switched off. */
    val plain: Theme by lazy {
        if (touches == null) this
        else Theme(
            id = id, name = name, group = group, light = light, styleRes = styleRes, bg = bg, card = card,
            raised = raised, line = line, text = text, muted = muted, read = read, link = link, accent = accent,
            up = up, down = down, good = good, danger = danger, bar = bar, sign = sign, chip = chip, title = title
        )
    }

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
    val pageJson: String
        get() {
            // (A background that follows the clock is not the same at every hour.)
            val hour = if (touches?.followsClock == true) Touches.hourNow() else 0
            written?.let { (at, json) -> if (at == hour) return json }
            return writeJson(hour).also { written = hour to it }
        }

    @Volatile private var written: Pair<Int, String>? = null

    private fun writeJson(hour: Int): String {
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
        return JSONObject().put("id", id).put("light", light).put("vars", vars)
            .also { json -> touches?.let { json.put("touches", it.pageJson(hour)) } }
            .toString()
            // Inside a script the page may be part of, "</" must never appear.
            .replace("</", "<\\/")
    }
}

/** The list of themes, and the small sums done on colours. */
object Themes {

    /**
     * Builds a theme from colours written as "#RRGGBB". `style` is its Android style (see
     * [Theme.styleRes]). `sign` and `chip` may be left out: they are then as `muted`. So
     * may `title`: it is then as the main text.
     */
    private fun theme(
        id: String, name: String, group: ThemeGroup, light: Boolean, style: Int,
        bg: String, card: String, raised: String, line: String,
        text: String, muted: String, read: String, link: String,
        accent: String, up: String, down: String, good: String, danger: String, bar: String,
        sign: String = muted, chip: String = muted, title: String = text
    ) = Theme(
        id, name, group, light, style,
        Color.parseColor(bg), Color.parseColor(card), Color.parseColor(raised), Color.parseColor(line),
        Color.parseColor(text), Color.parseColor(muted), Color.parseColor(read), Color.parseColor(link),
        Color.parseColor(accent), Color.parseColor(up), Color.parseColor(down),
        Color.parseColor(good), Color.parseColor(danger), Color.parseColor(bar),
        Color.parseColor(sign), Color.parseColor(chip), Color.parseColor(title),
        Touches.all[id]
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
            id = "amoled", name = "AMOLED", group = ThemeGroup.PLAIN, light = false,
            style = R.style.Theme_Ember_Amoled,
            bg = "#000000", card = "#000000", raised = "#1B1B1F", line = "#2A2A30",
            text = "#E7E7EA", muted = "#8B8B94", read = "#6F6F78", link = "#8AB4F8",
            accent = "#FF8A4C", up = "#FF8A4C", down = "#8C9EFF",
            good = "#6FCF97", danger = "#FF6B81", bar = "#0B0B0C"
        ),
        // Near-black green-grey, glowing terminal green, amber warning lights.
        theme(
            id = "alien", name = "Alien", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_Alien,
            bg = "#060A08", card = "#0B120E", raised = "#152019", line = "#25382C",
            text = "#D2EBD8", muted = "#7FA08A", read = "#5F7B68", link = "#FFC45C",
            accent = "#4DFF88", up = "#4DFF88", down = "#FFB020",
            good = "#7BE0C0", danger = "#FF7A5C", bar = "#0D1611"
        ),
        // Deep rainy navy and teal, neon pink and amber.
        theme(
            id = "blade_runner", name = "Blade Runner", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_BladeRunner,
            bg = "#060D18", card = "#0B1626", raised = "#132438", line = "#1F3B50",
            text = "#DCE9F5", muted = "#84A0B6", read = "#5F7B90", link = "#5FE0E8",
            accent = "#FF5CAB", up = "#FFB347", down = "#3FD5E0",
            good = "#6FE3B0", danger = "#FF6B81", bar = "#0E1B2D"
        ),
        // Dark desert brown, sand text, spice orange.
        theme(
            id = "dune", name = "Dune", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_Dune,
            bg = "#120E09", card = "#1A140D", raised = "#2A2016", line = "#403222",
            text = "#EEDFC4", muted = "#AC9A7E", read = "#84745C", link = "#86BDF2",
            accent = "#F58F29", up = "#F58F29", down = "#6FB0F7",
            good = "#B5CC6A", danger = "#FF7A66", bar = "#1F1810"
        ),
        // Pure black with bright code green.
        theme(
            id = "matrix", name = "The Matrix", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_Matrix,
            bg = "#000000", card = "#020803", raised = "#0B1A0E", line = "#173D1F",
            text = "#C4ECCA", muted = "#63AD76", read = "#4C8459", link = "#00FF41",
            accent = "#00FF41", up = "#00FF41", down = "#FF5C5C",
            good = "#7DF5C8", danger = "#FF6B6B", bar = "#051007"
        ),
        // Black with electric cyan, and orange as the opposing colour.
        theme(
            id = "tron", name = "Tron", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_Tron,
            bg = "#000000", card = "#03080C", raised = "#0A1820", line = "#143444",
            text = "#DDF7FF", muted = "#74A0B0", read = "#557886", link = "#6FE9FF",
            accent = "#18E0FF", up = "#18E0FF", down = "#FF8C1A",
            good = "#5CF2B0", danger = "#FF6B6B", bar = "#061018"
        ),
        // Scorched rust and burnt orange, with a teal accent.
        theme(
            id = "mad_max", name = "Mad Max: Fury Road", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_MadMax,
            bg = "#190A05", card = "#231009", raised = "#381A0E", line = "#572A15",
            text = "#F7E3CC", muted = "#BD997E", read = "#8F6F58", link = "#5ADBCB",
            accent = "#2FD1C0", up = "#FF7F2A", down = "#5ABDE0",
            good = "#C9D36A", danger = "#FF7A6B", bar = "#2A130A"
        ),
        // Black, white and grey, with a single blood red.
        theme(
            id = "sin_city", name = "Sin City", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_SinCity,
            bg = "#000000", card = "#090909", raised = "#1C1C1C", line = "#343434",
            text = "#F2F2F2", muted = "#9C9C9C", read = "#727272", link = "#FF5A5F",
            accent = "#F0383E", up = "#F0383E", down = "#FFFFFF",
            good = "#D0D0D0", danger = "#FF5A5F", bar = "#101010"
        ),
        // Charcoal and cold blue-white, with a faint gold.
        theme(
            id = "interstellar", name = "Interstellar", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_Interstellar,
            bg = "#0F1113", card = "#16191C", raised = "#23282D", line = "#363D45",
            text = "#E8F0F7", muted = "#93A0AD", read = "#6F7B87", link = "#9FCBF5",
            accent = "#DDB971", up = "#DDB971", down = "#8FBBEE",
            good = "#8FD6B4", danger = "#FF8A80", bar = "#1B1F23"
        ),
        // Soft pink and plum with a deep red. A light theme.
        theme(
            id = "grand_budapest", name = "The Grand Budapest Hotel", group = ThemeGroup.FILM, light = true,
            style = R.style.Theme_Ember_GrandBudapest,
            bg = "#F5D5DD", card = "#FCEBEF", raised = "#F0C4CF", line = "#DDA5B4",
            text = "#3A1730", muted = "#724860", read = "#96778A", link = "#5A2A86",
            accent = "#A1122B", up = "#A1122B", down = "#3A47A0",
            good = "#1C6446", danger = "#8F0F4A", bar = "#F9E1E7"
        ),
        // Twilight: a deep blue page with purple cards, and sunshine yellow.
        theme(
            id = "la_la_land", name = "La La Land", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_LaLaLand,
            bg = "#151A4C", card = "#251E60", raised = "#372D82", line = "#4E43A2",
            text = "#F3EEFF", muted = "#B8AEE4", read = "#8E84C2", link = "#8EC5FF",
            accent = "#FFD447", up = "#FF9D5C", down = "#7FA6FF",
            good = "#7BE0B5", danger = "#FF7A98", bar = "#2C246C"
        ),
        // Comic-book ink: dark indigo with magenta, yellow and cyan.
        theme(
            id = "spider_verse", name = "Spider-Verse", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_SpiderVerse,
            bg = "#0D0B26", card = "#15123A", raised = "#231D5A", line = "#3B3186",
            text = "#F4F2FF", muted = "#A9A4D8", read = "#807BB0", link = "#4FDFFF",
            accent = "#FF4FA3", up = "#FFE14A", down = "#38D6FF",
            good = "#5CF2A0", danger = "#FF6470", bar = "#1A1646"
        ),
        // Deep ocean blue with glowing teal, and violet and pink for accents.
        theme(
            id = "avatar", name = "Avatar", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_Avatar,
            bg = "#04132B", card = "#0A1E3D", raised = "#12315C", line = "#22528A",
            text = "#DDF3FA", muted = "#88B1C8", read = "#648BA2", link = "#5CE6DC",
            accent = "#B39DFF", up = "#FF8AD8", down = "#3DE8D0",
            good = "#9BE870", danger = "#FF7A8A", bar = "#0E2648"
        ),
        // Warm sand with clean blue-white cards, rusty orange and sky blue. A light theme.
        theme(
            id = "wall_e", name = "Wall-E", group = ThemeGroup.FILM, light = true,
            style = R.style.Theme_Ember_WallE,
            bg = "#EBDFC9", card = "#EEF3F6", raised = "#DFD0B0", line = "#C6B28B",
            text = "#2F2318", muted = "#5E4C38", read = "#8A7860", link = "#17559E",
            accent = "#9E3906", up = "#9E3906", down = "#17559E",
            good = "#27602F", danger = "#A81C2E", bar = "#F4EDE0"
        ),
        // Rich green with a warm red, and golden yellow highlights.
        theme(
            id = "amelie", name = "Amélie", group = ThemeGroup.FILM, light = false,
            style = R.style.Theme_Ember_Amelie,
            bg = "#0C2417", card = "#123020", raised = "#1A422E", line = "#2B6044",
            text = "#F6EEDB", muted = "#AFC2A4", read = "#86A088", link = "#F5C84B",
            accent = "#FF7563", up = "#FF7563", down = "#7FC4E8",
            good = "#A6E67E", danger = "#FF93A6", bar = "#153625"
        ),
        // Sky blue, with the colours of balloons: red, yellow, green and blue. A light theme.
        theme(
            id = "up", name = "Up", group = ThemeGroup.FILM, light = true,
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
            id = "utopia", name = "Utopia", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_Utopia,
            bg = "#122129", card = "#182C36", raised = "#0B4F3A", line = "#4E7A12",
            text = "#F0F2E4", muted = "#B9D3A6", read = "#8CA38A", link = "#00B4C5",
            accent = "#FFEB0D", up = "#FFEB0D", down = "#FF5C8D",
            good = "#9BF404", danger = "#FF9DB8", bar = "#1B323D",
            sign = "#FFEB0D", chip = "#D9EFC4"
        ),
        // Dark with a pink cast, hot pink, and the green of a tracksuit beside it.
        theme(
            id = "squid_game", name = "Squid Game", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_SquidGame,
            bg = "#200A18", card = "#2F1023", raised = "#481C37", line = "#6A2F53",
            text = "#FAEEF5", muted = "#C4A3B8", read = "#977A8C", link = "#45DCBB",
            accent = "#FF3D92", up = "#FF3D92", down = "#1EC2A8",
            good = "#C9EC95", danger = "#FF9466", bar = "#38152A"
        ),
        // Black with deep curtain-red cards, cream text, and warm wood brown for raised parts.
        theme(
            id = "twin_peaks", name = "Twin Peaks", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_TwinPeaks,
            bg = "#0C0304", card = "#3A0B11", raised = "#4A2E1B", line = "#6B4027",
            text = "#F5E9D3", muted = "#D2B79A", read = "#A88C74", link = "#F2C879",
            accent = "#F2C879", up = "#FFB454", down = "#9CC8F2",
            good = "#B4DB93", danger = "#FFAE99", bar = "#2A090D"
        ),
        // A cold, pale office green-white with dark navy text and a quiet blue. A light theme.
        theme(
            id = "severance", name = "Severance", group = ThemeGroup.TV, light = true,
            style = R.style.Theme_Ember_Severance,
            bg = "#DFEAE5", card = "#F1F6F3", raised = "#CFDED8", line = "#AFC5BD",
            text = "#0F2238", muted = "#3F5468", read = "#73869A", link = "#1B5AA6",
            accent = "#22508F", up = "#A6440C", down = "#22508F",
            good = "#1B6646", danger = "#A3262E", bar = "#EAF1EE"
        ),
        // Retro warm browns, with amber and orange, and the green of an old screen for links.
        theme(
            id = "loki", name = "Loki", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_Loki,
            bg = "#2A190D", card = "#352112", raised = "#4A2F1C", line = "#6A462B",
            text = "#F7E7C8", muted = "#CDAB84", read = "#9D7E5E", link = "#7FD6BC",
            accent = "#FFC21A", up = "#FF7A1A", down = "#7CC0EC",
            good = "#B5DD7A", danger = "#FF8272", bar = "#412A18"
        ),
        // Chemist green all through, from the page to the lines, hazmat yellow for the names and the
        // upvote, sky-blue crystal for links, desert sand for the small signs.
        theme(
            id = "breaking_bad", name = "Breaking Bad", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_BreakingBad,
            bg = "#17301D", card = "#224428", raised = "#2E5735", line = "#47754E",
            text = "#F6F0DE", muted = "#BCCBA8", read = "#91A584", link = "#98D6EA",
            accent = "#F4CB4C", up = "#F4CB4C", down = "#8CCFE6",
            good = "#E4C08C", danger = "#FFB3A3", bar = "#274C2D",
            sign = "#E6B882", chip = "#E6D3AC", title = "#F4CB4C"
        ),
        // The black of a ship's computer screen, lilac for the names, tangerine for the title and the
        // upvote, pale blue for links.
        theme(
            id = "star_trek", name = "Star Trek", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_StarTrek,
            bg = "#000000", card = "#0B090E", raised = "#1F1A28", line = "#37304A",
            text = "#F7E9D6", muted = "#A99CC2", read = "#7D7390", link = "#ABC6FF",
            accent = "#CDA6EC", up = "#FFA450", down = "#8FAEFF",
            good = "#FFE08F", danger = "#FF9180", bar = "#131018",
            sign = "#FFB066", chip = "#D9CBEF", title = "#FFB066"
        ),
        // Lagoon turquoise all through, flamingo pink for the names and the title, sunset peach for
        // the upvote, bright water for links.
        theme(
            id = "miami_vice", name = "Miami Vice", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_MiamiVice,
            bg = "#07353F", card = "#0D4653", raised = "#155A69", line = "#257685",
            text = "#F0FCFB", muted = "#A4D2D7", read = "#7AABB2", link = "#7FE6E4",
            accent = "#FFB1D3", up = "#FEB692", down = "#6FE3E2",
            good = "#FFE096", danger = "#FFB9AD", bar = "#104E5C",
            sign = "#FFB1D3", chip = "#F8CFE0", title = "#FF9AC8"
        ),
        // Cartoon yellow all through, hair blue for the names and the title, shirt orange-red for the
        // upvote, doughnut pink for the small signs. A light theme.
        theme(
            id = "simpsons", name = "The Simpsons", group = ThemeGroup.TV, light = true,
            style = R.style.Theme_Ember_Simpsons,
            bg = "#FFD61A", card = "#FFE46A", raised = "#FFEFA6", line = "#EBB90C",
            text = "#221B04", muted = "#57470C", read = "#867326", link = "#0F5596",
            accent = "#0F5596", up = "#B02E09", down = "#0F5596",
            good = "#2C5E17", danger = "#98144F", bar = "#FFE882",
            sign = "#9C2A5C", chip = "#6E2A48", title = "#0F5596"
        ),
        // Undercity violet all through, the cold blue glow of hextech for the names, old brass for the
        // title and links, shimmer pink for the upvote.
        theme(
            id = "arcane", name = "Arcane", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_Arcane,
            bg = "#1D1133", card = "#291A47", raised = "#3A2763", line = "#533B88",
            text = "#F7F0FF", muted = "#BDA9DC", read = "#9481B2", link = "#E9C581",
            accent = "#74D2F2", up = "#F594D0", down = "#8CD9B8",
            good = "#BFD0FF", danger = "#FFB0A0", bar = "#301F52",
            sign = "#E9C581", chip = "#DCCBF5", title = "#E9C581"
        ),
        // Police-box blue all through, the warm cream of its lit windows for the names and the title,
        // console amber for the upvote.
        theme(
            id = "doctor_who", name = "Doctor Who", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_DoctorWho,
            bg = "#082C66", card = "#103C80", raised = "#194B94", line = "#356CBB",
            text = "#F3F8FF", muted = "#B4CDEC", read = "#86A4CE", link = "#97DAFF",
            accent = "#FFEABB", up = "#FFBE6B", down = "#84DBEA",
            good = "#B5E8A6", danger = "#FFBDB3", bar = "#144288",
            sign = "#FFE3A6", chip = "#DCE7F8", title = "#FFE9BC"
        ),
        // Neon violet all through, glitter pink for the names, the title and the upvote, electric blue
        // for links and the downvote.
        theme(
            id = "euphoria", name = "Euphoria", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_Euphoria,
            bg = "#20104A", card = "#2D1966", raised = "#3F2787", line = "#583BAE",
            text = "#F9F1FF", muted = "#C6B0EE", read = "#9B86C8", link = "#93CAFF",
            accent = "#F8A3E4", up = "#FF9CC4", down = "#86BEFF",
            good = "#A6EBD8", danger = "#FFB39A", bar = "#341F73",
            sign = "#F8A3E4", chip = "#E6D3FA", title = "#F8A3E4"
        ),
        // A pale blue sky over pale meadow green, hero blue for the names and the title, bubble-gum
        // pink for the upvote. A light theme.
        theme(
            id = "adventure_time", name = "Adventure Time", group = ThemeGroup.TV, light = true,
            style = R.style.Theme_Ember_AdventureTime,
            bg = "#A6E0EE", card = "#D2F1E0", raised = "#B9E6CF", line = "#8FCFC2",
            text = "#102E38", muted = "#365A5C", read = "#628481", link = "#14589A",
            accent = "#14589A", up = "#A92667", down = "#14589A",
            good = "#1E5E30", danger = "#9A3212", bar = "#C8EDD9",
            sign = "#AC2A6A", chip = "#1C4B54", title = "#14589A"
        ),
        // Deep space navy all through, portal green for the names and the title, shirt yellow for the
        // upvote, hair blue for links and the downvote.
        theme(
            id = "rick_and_morty", name = "Rick and Morty", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_RickAndMorty,
            bg = "#0D1526", card = "#132232", raised = "#1D3445", line = "#2E4D60",
            text = "#EDF4F8", muted = "#9DBACA", read = "#768F9F", link = "#86D2F4",
            accent = "#74EE55", up = "#F3CF39", down = "#86D2F4",
            good = "#F4CDA8", danger = "#FF9CC0", bar = "#17293A",
            sign = "#F3CF39", chip = "#CFE0EA", title = "#74EE55"
        ),
        // Cold iron, nearly black, ice blue for the names, dragon fire for the upvote, old gold for
        // the title and links.
        theme(
            id = "game_of_thrones", name = "Game of Thrones", group = ThemeGroup.TV, light = false,
            style = R.style.Theme_Ember_GameOfThrones,
            bg = "#0D1216", card = "#161D23", raised = "#242E37", line = "#3C4C5A",
            text = "#EEF3F6", muted = "#9FB2C0", read = "#798894", link = "#E6C588",
            accent = "#AEDCF5", up = "#FF9A64", down = "#8FC8EE",
            good = "#BFE0A4", danger = "#FFA99C", bar = "#1C242B",
            sign = "#FF9A64", chip = "#CFDCE5", title = "#E6C588"
        ),
        // [more television series: end]

        // From here on: palettes in the mood of anime. Sets of colours only, again.

        // [anime: start]
        // The washed blue of an old suit all through, a soft tomato red for the names, shirt yellow
        // for the title, links and the upvote.
        theme(
            id = "cowboy_bebop", name = "Cowboy Bebop", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_CowboyBebop,
            bg = "#22364C", card = "#2C4560", raised = "#385677", line = "#4F7196",
            text = "#FBF7EB", muted = "#BACBDE", read = "#92A5BB", link = "#FFDB84",
            accent = "#FFB8A4", up = "#FFD34D", down = "#98D3EC",
            good = "#C4E4A4", danger = "#FFBDC4", bar = "#314C69",
            sign = "#FFD34D", chip = "#E6E0CC", title = "#FFD34D"
        ),
        // Armour purple all through, acid green for the names and the title, warning orange for links
        // and the upvote.
        theme(
            id = "evangelion", name = "Neon Genesis Evangelion", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_Evangelion,
            bg = "#1B1036", card = "#27194D", raised = "#382669", line = "#503992",
            text = "#F4EFFF", muted = "#B9A8E0", read = "#9080B7", link = "#FFBE82",
            accent = "#B4F052", up = "#FFAC62", down = "#86DBEA",
            good = "#F2E287", danger = "#FFA9B4", bar = "#2E1E58",
            sign = "#FFAC62", chip = "#D5E9B8", title = "#B4F052"
        ),
        // Jacket red all through, the cream of its lettering for the names and the title, headlight
        // yellow for the upvote.
        theme(
            id = "akira", name = "Akira", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_Akira,
            bg = "#420A0E", card = "#5C1116", raised = "#771C21", line = "#9E3236",
            text = "#FFF2EA", muted = "#EBB6AC", read = "#C38882", link = "#FFCDA0",
            accent = "#FFD9BF", up = "#FFC65C", down = "#A8D4EE",
            good = "#D9E59A", danger = "#FFB484", bar = "#67151A",
            sign = "#FFC65C", chip = "#FFDACE", title = "#FFE6D6"
        ),
        // The vermilion lacquer of an old bathhouse, lantern gold for the names, the title and the
        // upvote, roof-tile jade for links and the downvote.
        theme(
            id = "spirited_away", name = "Spirited Away", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_SpiritedAway,
            bg = "#4E1B0C", card = "#672913", raised = "#80391F", line = "#A25434",
            text = "#FFF4E0", muted = "#EBC7A8", read = "#C69B7E", link = "#A9E5CE",
            accent = "#FFD27E", up = "#FFBC6A", down = "#A2E2C8",
            good = "#D6E6A6", danger = "#FFC4B6", bar = "#712F18",
            sign = "#FFD27E", chip = "#F3DFC4", title = "#FFD27E"
        ),
        // Leaf and meadow green with the cream of a soft belly, forest green for the names and the
        // title, umbrella red for the upvote. A light theme.
        theme(
            id = "totoro", name = "My Neighbor Totoro", group = ThemeGroup.ANIME, light = true,
            style = R.style.Theme_Ember_Totoro,
            bg = "#B9D896", card = "#DAEBC1", raised = "#F5F3D9", line = "#9AC376",
            text = "#1A2D13", muted = "#425D37", read = "#6A825B", link = "#1E5886",
            accent = "#285A21", up = "#A02319", down = "#1E5886",
            good = "#6A4A08", danger = "#8A1E48", bar = "#E5EECB",
            sign = "#9A4A10", chip = "#45603A", title = "#285A21"
        ),
        // Blue-green all through, the glowing green of old computer screens for the names, the title
        // and the upvote, violet for the downvote.
        theme(
            id = "ghost_in_the_shell", name = "Ghost in the Shell", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_GhostInTheShell,
            bg = "#05211F", card = "#0A302C", raised = "#14453E", line = "#216257",
            text = "#E6FBF4", muted = "#98C9BC", read = "#709E94", link = "#A6DCF0",
            accent = "#62F0B4", up = "#62F0B4", down = "#C8BCFF",
            good = "#F0DFA0", danger = "#FFB5A0", bar = "#0E3833",
            sign = "#62F0B4", chip = "#C5E6DC", title = "#62F0B4"
        ),
        // The suit's own orange all through, the deep blue of its belt for the names, the title and
        // links, red for the upvote. A light theme.
        theme(
            id = "dragon_ball_z", name = "Dragon Ball Z", group = ThemeGroup.ANIME, light = true,
            style = R.style.Theme_Ember_DragonBallZ,
            bg = "#FAA344", card = "#FFC079", raised = "#FFD7A3", line = "#E28224",
            text = "#2A1203", muted = "#633208", read = "#8F5A28", link = "#122F80",
            accent = "#122F80", up = "#930607", down = "#122F80",
            good = "#2C4F0E", danger = "#7E0E48", bar = "#FFC98A",
            sign = "#122F80", chip = "#633208", title = "#122F80"
        ),
        // Soft pink all through, sailor blue for the names and the title, bow crimson for the upvote.
        // A light theme.
        theme(
            id = "sailor_moon", name = "Sailor Moon", group = ThemeGroup.ANIME, light = true,
            style = R.style.Theme_Ember_SailorMoon,
            bg = "#F8C4DB", card = "#FDE2EE", raised = "#F7D2E5", line = "#EBA3C5",
            text = "#2A1846", muted = "#684777", read = "#927298", link = "#77288A",
            accent = "#2E459C", up = "#AE1246", down = "#2E459C",
            good = "#1C5A42", danger = "#8E3410", bar = "#FBDCEA",
            sign = "#845600", chip = "#684777", title = "#2E459C"
        ),
        // Bright open sea all through, straw-hat yellow for the names and the title, vest red,
        // softened, for the upvote.
        theme(
            id = "one_piece", name = "One Piece", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_OnePiece,
            bg = "#05465F", card = "#0A546D", raised = "#115F79", line = "#2A88AA",
            text = "#FEFFFF", muted = "#B4D6E3", read = "#84B2C2", link = "#98E4F6",
            accent = "#FFDA75", up = "#FFC2B2", down = "#8BE2F4",
            good = "#C2EBA4", danger = "#FED4CB", bar = "#0D5872",
            sign = "#FFDA75", chip = "#E4EEF0", title = "#FFDA75"
        ),
        // The dull green of a cloak all through, jacket tan for the names, the title and links, a
        // softened blood red for the upvote.
        theme(
            id = "attack_on_titan", name = "Attack on Titan", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_AttackOnTitan,
            bg = "#222B1C", card = "#2F3B27", raised = "#404E35", line = "#5B6C4C",
            text = "#F3EDDD", muted = "#BCC4A6", read = "#959E82", link = "#E6C699",
            accent = "#E6BA88", up = "#FCA591", down = "#AFCBE2",
            good = "#CBE09A", danger = "#FFB3A8", bar = "#36432D",
            sign = "#E6BA88", chip = "#E0DCC6", title = "#E6BA88"
        ),
        // Green going into black, like the check of a coat, hemp-leaf pink for the names and the
        // title, flame for the upvote and water for the downvote.
        theme(
            id = "demon_slayer", name = "Demon Slayer", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_DemonSlayer,
            bg = "#0C1713", card = "#13261F", raised = "#1E3C31", line = "#2F5B4A",
            text = "#F1F8F4", muted = "#A3C4B5", read = "#7B988B", link = "#93CFF2",
            accent = "#F7B0C6", up = "#FFA66C", down = "#93CFF2",
            good = "#F2DB8C", danger = "#FFB0A0", bar = "#172F26",
            sign = "#F7B0C6", chip = "#D3E4DB", title = "#F7B0C6"
        ),
        // Uniform blue-black going into violet, cursed-energy blue for the names, a red for the
        // upvote, and the violet the two make for the title and links.
        theme(
            id = "jujutsu_kaisen", name = "Jujutsu Kaisen", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_JujutsuKaisen,
            bg = "#130F2B", card = "#1D1940", raised = "#2C265C", line = "#443B86",
            text = "#F2F0FF", muted = "#B3ACDB", read = "#8983B0", link = "#B7A4FF",
            accent = "#86BEFF", up = "#FF8893", down = "#7FDDF0",
            good = "#A6E8CC", danger = "#FFAE9C", bar = "#231E4B",
            sign = "#FF8893", chip = "#D8D3F2", title = "#B7A4FF"
        ),
        // The violet-blue of a sky at twilight, the peach left at its edge for the names and the
        // title, braided-cord red, softened, for the upvote.
        theme(
            id = "your_name", name = "Your Name", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_YourName,
            bg = "#2C2556", card = "#3A326C", raised = "#4D4488", line = "#695EAA",
            text = "#FFF6F2", muted = "#C9C0EA", read = "#A198C7", link = "#FFD6A0",
            accent = "#FFBFA3", up = "#FFA9AC", down = "#96D5FF",
            good = "#CBE8A6", danger = "#FFBAB8", bar = "#423977",
            sign = "#FFD6A0", chip = "#EBDDF2", title = "#FFCDB6"
        ),
        // Loud purple all through, gold for the names, the title and the upvote, turquoise for the
        // downvote, pink for links.
        theme(
            id = "jojo", name = "JoJo's Bizarre Adventure", group = ThemeGroup.ANIME, light = false,
            style = R.style.Theme_Ember_Jojo,
            bg = "#3C1045", card = "#52195C", raised = "#6B2777", line = "#8D3D9A",
            text = "#FFF3FD", muted = "#DFB3E4", read = "#B888BE", link = "#FFBCEB",
            accent = "#FFD95E", up = "#FFD95E", down = "#86E4DC",
            good = "#C8EBA0", danger = "#FFB9AC", bar = "#5C1F67",
            sign = "#FFD95E", chip = "#F3D6F5", title = "#FFD95E"
        ),
        // Suit yellow for the page with cape-cream cards, glove red for the names, the title, links
        // and the upvote. A light theme.
        theme(
            id = "one_punch_man", name = "One Punch Man", group = ThemeGroup.ANIME, light = true,
            style = R.style.Theme_Ember_OnePunchMan,
            bg = "#FFE352", card = "#FFF4BC", raised = "#FFE97A", line = "#EBCB3C",
            text = "#2A1F05", muted = "#665316", read = "#918044", link = "#AE151A",
            accent = "#AE151A", up = "#AE151A", down = "#2A5796",
            good = "#35590F", danger = "#8A1C66", bar = "#FFF0A2",
            sign = "#AE151A", chip = "#665316", title = "#AE151A"
        ),
        // [anime: end]

        // From here on: palettes in the mood of video games. Sets of colours only, again.

        // [video games: start]
        // Olive drab going into black, the mint glow of a radio screen for the names, the title and
        // links, alarm orange for the upvote.
        theme(
            id = "metal_gear", name = "Metal Gear", group = ThemeGroup.GAME, light = false,
            style = R.style.Theme_Ember_MetalGear,
            bg = "#161B0E", card = "#222916", raised = "#323C21", line = "#4B5832",
            text = "#F0F2E0", muted = "#B2BC93", read = "#8A9370", link = "#9FE0C0",
            accent = "#83E6AC", up = "#FFA47A", down = "#9CCDF0",
            good = "#F0DD8C", danger = "#FFAEA0", bar = "#28311A",
            sign = "#83E6AC", chip = "#D2DBB6", title = "#83E6AC"
        ),
        // Sunlit forest green all through, old gold for the title, links and the upvote, the blue-
        // green glow of runes for the names.
        theme(
            id = "zelda", name = "Zelda", group = ThemeGroup.GAME, light = false,
            style = R.style.Theme_Ember_Zelda,
            bg = "#1F3A10", card = "#2C4E18", raised = "#3B6122", line = "#568236",
            text = "#FFFDF2", muted = "#C4D5A4", read = "#99AF7D", link = "#F7D572",
            accent = "#90EAE2", up = "#F7D572", down = "#90D8F7",
            good = "#D6EE9A", danger = "#FEC8B8", bar = "#32561C",
            sign = "#F7D572", chip = "#E8E8C4", title = "#F7D572"
        ),
        // Red and black and white: a full red page, black cards, white for the names and the title,
        // and a little yellow for the upvote.
        theme(
            id = "persona", name = "Persona", group = ThemeGroup.GAME, light = false,
            style = R.style.Theme_Ember_Persona,
            bg = "#860A13", card = "#150708", raised = "#2C1113", line = "#5C1A20",
            text = "#FFFFFF", muted = "#F2BCBC", read = "#B4898A", link = "#FFC9C4",
            accent = "#FFFFFF", up = "#FFD873", down = "#A9DDF5",
            good = "#FFE29A", danger = "#FFCAAC", bar = "#1E0B0C",
            sign = "#FF8088", chip = "#F2D2D2", title = "#FFFFFF"
        ),
        // Black with a cast of yellow in it, signal yellow for the names and the title, a hot red for
        // the upvote, cold cyan for links and the downvote.
        theme(
            id = "cyberpunk_2077", name = "Cyberpunk 2077", group = ThemeGroup.GAME, light = false,
            style = R.style.Theme_Ember_Cyberpunk2077,
            bg = "#0D0C07", card = "#19170E", raised = "#2B2817", line = "#4C4620",
            text = "#F7F4E3", muted = "#BDB68E", read = "#8F896A", link = "#78E2EA",
            accent = "#F9EA3C", up = "#FF8078", down = "#78E2EA",
            good = "#A8E6A0", danger = "#FF9C94", bar = "#201E12",
            sign = "#78E2EA", chip = "#DDD7B4", title = "#F9EA3C"
        ),
        // Deep cave blue all through, bone white for the names and the title, and one warm colour in
        // it all: infected orange.
        theme(
            id = "hollow_knight", name = "Hollow Knight", group = ThemeGroup.GAME, light = false,
            style = R.style.Theme_Ember_HollowKnight,
            bg = "#101C42", card = "#182A58", raised = "#233A74", line = "#3853A0",
            text = "#F1F6FC", muted = "#AEC2E6", read = "#8497BE", link = "#A4CCF8",
            accent = "#DCE9F8", up = "#FFAA5E", down = "#86CBF2",
            good = "#B5E6C2", danger = "#FFB5B8", bar = "#1C3063",
            sign = "#FFAA5E", chip = "#CFDCF2", title = "#EEF3F8"
        ),
        // Pale portal blue all through with clean white-blue panels, portal orange for the names and
        // the upvote, a deeper blue for the title and links. A light theme.
        theme(
            id = "portal", name = "Portal", group = ThemeGroup.GAME, light = true,
            style = R.style.Theme_Ember_Portal,
            bg = "#9ED2EA", card = "#D6EDF7", raised = "#B8DEEF", line = "#7FB8D5",
            text = "#142631", muted = "#415869", read = "#6A818F", link = "#02588D",
            accent = "#8E3B02", up = "#8E3B02", down = "#02588D",
            good = "#1C603F", danger = "#98204E", bar = "#CAE7F4",
            sign = "#9D4206", chip = "#33536A", title = "#02588D"
        ),
        // Blood and wine all through, ember orange for the names, the title and the upvote, laurel
        // green for the downvote, gold for links.
        theme(
            id = "hades", name = "Hades", group = ThemeGroup.GAME, light = false,
            style = R.style.Theme_Ember_Hades,
            bg = "#2E0B1C", card = "#431227", raised = "#5D1D37", line = "#83304E",
            text = "#FFF1E6", muted = "#DDADB6", read = "#B2828E", link = "#FFD08A",
            accent = "#FFB070", up = "#FF9C78", down = "#8ADFB4",
            good = "#E4D88E", danger = "#FFA798", bar = "#4D162D",
            sign = "#FFB070", chip = "#F2D0D0", title = "#FFB070"
        ),
        // Sunlit sand all through, the robe's red for the names, the title and the upvote, dusk blue
        // for links and the downvote. A light theme.
        theme(
            id = "journey", name = "Journey", group = ThemeGroup.GAME, light = true,
            style = R.style.Theme_Ember_Journey,
            bg = "#EDB273", card = "#F7D09C", raised = "#FBE2BE", line = "#DA9449",
            text = "#33150A", muted = "#6E4021", read = "#926742", link = "#2B4676",
            accent = "#8A2114", up = "#8A2114", down = "#2B4676",
            good = "#3D530E", danger = "#7C1B4C", bar = "#F9D7AA",
            sign = "#8A2114", chip = "#6E4021", title = "#8A2114"
        ),
        // The greens of an old hand-held screen, button maroon for the names and the upvote, ink blue
        // for links. A light theme.
        theme(
            id = "game_boy", name = "Game Boy", group = ThemeGroup.GAME, light = true,
            style = R.style.Theme_Ember_GameBoy,
            bg = "#A8C034", card = "#BFD45C", raised = "#D2E284", line = "#88A11E",
            text = "#0F2A10", muted = "#304D25", read = "#557031", link = "#2C3F86",
            accent = "#741D49", up = "#741D49", down = "#2C3F86",
            good = "#1C4F1C", danger = "#7A2A08", bar = "#C7DA6C",
            sign = "#0F380F", chip = "#35532A", title = "#0F380F"
        ),
        // Black with the deep blue of a maze in the cards and lines, yellow for the names and the
        // title, and the red, cyan, pink and orange of four ghosts for the marks.
        theme(
            id = "pac_man", name = "Pac-Man", group = ThemeGroup.GAME, light = false,
            style = R.style.Theme_Ember_PacMan,
            bg = "#000000", card = "#06061A", raised = "#14143F", line = "#2B2B96",
            text = "#FFFFFF", muted = "#A9A9DC", read = "#7B7BA6", link = "#FFBCE6",
            accent = "#FFE640", up = "#FF8A7A", down = "#6FE4F2",
            good = "#FFC988", danger = "#FF9C92", bar = "#0C0C29",
            sign = "#FFE640", chip = "#DCDCF5", title = "#FFE640"
        ),
        // Deep sea green-blue all through, brass for the names and the title, a soft neon red for the
        // upvote.
        theme(
            id = "bioshock", name = "BioShock", group = ThemeGroup.GAME, light = false,
            style = R.style.Theme_Ember_Bioshock,
            bg = "#04242B", card = "#08323A", raised = "#10454D", line = "#1E6069",
            text = "#F8F2E0", muted = "#A3C4C4", read = "#789B9D", link = "#A6DECB",
            accent = "#E3B46A", up = "#FFA08E", down = "#86DDF0",
            good = "#CDE88E", danger = "#FFB5AE", bar = "#0B3A42",
            sign = "#E8C07A", chip = "#E8DCBE", title = "#E8C07A"
        ),
        // City white all through, runner red for everything that leads somewhere, sky blue for the
        // downvote. A light theme.
        theme(
            id = "mirrors_edge", name = "Mirror's Edge", group = ThemeGroup.GAME, light = true,
            style = R.style.Theme_Ember_MirrorsEdge,
            bg = "#ECEEEE", card = "#F7F7F6", raised = "#E0E6E9", line = "#C4CACD",
            text = "#14191C", muted = "#4E5A62", read = "#7D868B", link = "#BE0F20",
            accent = "#BE0F20", up = "#BE0F20", down = "#1E6094",
            good = "#1F6340", danger = "#8A3E00", bar = "#EEF0F1",
            sign = "#1E6094", chip = "#4E5A62", title = "#BE0F20"
        ),
        // Rice-paper cards on pale spring green, sun vermilion for the names, the title and the
        // upvote, pine green for links. A light theme.
        theme(
            id = "okami", name = "Okami", group = ThemeGroup.GAME, light = true,
            style = R.style.Theme_Ember_Okami,
            bg = "#CCE0CC", card = "#F7F0DC", raised = "#E9E4C8", line = "#B9CCAF",
            text = "#231C16", muted = "#57503E", read = "#847D6A", link = "#2A6552",
            accent = "#AC2C14", up = "#AC2C14", down = "#2A6552",
            good = "#4A5A10", danger = "#7A2468", bar = "#F1EBD4",
            sign = "#AC2C14", chip = "#57503E", title = "#AC2C14"
        ),
        // The grey-teal of an oil painting all through, flame orange for the names and the title,
        // ochre for the upvote, violet for the downvote.
        theme(
            id = "disco_elysium", name = "Disco Elysium", group = ThemeGroup.GAME, light = false,
            style = R.style.Theme_Ember_DiscoElysium,
            bg = "#1D2B2D", card = "#2A3B3E", raised = "#3B5053", line = "#546C70",
            text = "#F7EFE0", muted = "#B5C6C4", read = "#8E9F9E", link = "#9ADCE2",
            accent = "#FEAB76", up = "#F5CC68", down = "#C2B6F5",
            good = "#C6E4A0", danger = "#FFB3B5", bar = "#314346",
            sign = "#FFAC74", chip = "#E2DCCB", title = "#FF964E"
        ),
        // Blue-violet ink all through, neon yellow-green for the names and the title, ink pink for the
        // upvote and turquoise for the downvote.
        theme(
            id = "splatoon", name = "Splatoon", group = ThemeGroup.GAME, light = false,
            style = R.style.Theme_Ember_Splatoon,
            bg = "#1A1462", card = "#271F80", raised = "#382FA2", line = "#5147C8",
            text = "#FFFFFF", muted = "#C0BDF2", read = "#9591D2", link = "#8DE6F0",
            accent = "#E9F56A", up = "#FF9CD6", down = "#7CEBDC",
            good = "#FFD08A", danger = "#FFB5B0", bar = "#2E258E",
            sign = "#E9F56A", chip = "#E2E0FA", title = "#E9F56A"
        ),
        // [video games: end]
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
