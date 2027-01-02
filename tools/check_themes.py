#!/usr/bin/env python3
"""Checks that every Ember theme is easy to read.

Reads the colour values straight from Themes.kt (the one place they are kept) and
works out the contrast between each text colour and the backgrounds it is drawn
on, by the usual web accessibility formula (WCAG). It also checks that the upvote
and downvote colours cannot be mistaken for each other, that a light theme has
no white or nearly white background, that the squares and chips drawn on a card
stay quiet, and that no two themes look alike. The cloud build runs this first and
stops with a clear message if a theme fails, so an unreadable theme can never be
published.

It also looks after res/values/theme_styles.xml: one Android style per theme, in
that theme's colours, for the few things Android draws by itself (a list or box
that a web page opens, for instance). That file is written by this script from
Themes.kt and is never edited by hand; the check fails if the two disagree.

Last, it checks what a theme has of its own besides colours (Touches.kt): every word must
be as easy to read anywhere on its background as on a plain card, the background must stay
quiet, and its arrows and signs must be written so that both the pages and the app can draw
them. (That an arrow still reads as an arrow is checked by the page group `touches`.)

Run it by hand with:  python3 tools/check_themes.py
After adding or re-colouring a theme:  python3 tools/check_themes.py --write
(which writes theme_styles.xml again and then checks everything).
To see which themes come nearest to one:  python3 tools/check_themes.py --near loki dune
"""
import math
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
THEMES_FILE = os.path.join(ROOT, "app", "src", "main", "java", "app", "ember", "reader", "Themes.kt")
TOUCHES_FILE = os.path.join(os.path.dirname(THEMES_FILE), "Touches.kt")
STYLES_FILE = os.path.join(ROOT, "app", "src", "main", "res", "values", "theme_styles.xml")

FIELDS = ["bg", "card", "raised", "line", "text", "muted", "read", "link",
          "accent", "up", "down", "good", "danger", "bar"]

# Colours a theme may leave out, and the one that is used then.
OPTIONAL = {"sign": "muted", "chip": "muted", "title": "text"}

# (colour, the backgrounds it sits on, the least contrast allowed)
RULES = [
    ("text", ["bg", "card", "raised", "bar"], 7.0),
    ("muted", ["bg", "card", "raised", "bar"], 4.5),
    ("link", ["bg", "card"], 4.5),
    ("accent", ["bg", "card", "bar"], 4.5),
    ("up", ["bg", "card"], 4.5),
    ("down", ["bg", "card"], 4.5),
    ("good", ["bg", "card"], 4.5),
    ("danger", ["bg", "card", "raised"], 4.5),
    ("read", ["card"], 3.0),
    ("line", ["card"], 1.3),
    ("sign", ["raised"], 4.5),
    ("chip", ["raised"], 4.5),
    ("title", ["bg"], 4.5),
]


def luminance(colour):
    value = colour.lstrip("#")
    parts = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in parts]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    first, second = luminance(a), luminance(b)
    return (max(first, second) + 0.05) / (min(first, second) + 0.05)


# The upvote and downvote colours must be at least this far apart, measured the way
# the eye judges it (the CIELAB colour difference; about 2 is the smallest step
# anyone can see; most themes are above 70, and the closest pair is at 44).
LEAST_VOTE_DIFFERENCE = 40.0

# These may not look alike either, as `distance` measures it: below about 6 two colours
# are the same in running text. A link or a title that has been read must stand out from
# the words around it, an error from a hint, and your vote from an arrow not pressed.
LEAST_APART = [
    ("read", "text", 15.0),
    ("link", "text", 12.0),
    ("read", "muted", 8.0),
    ("danger", "muted", 10.0),
    ("danger", "accent", 7.0),
    ("up", "muted", 8.0),
    ("down", "muted", 8.0),
]

# The small labels (NSFW, and the kind of a post) are written in their colour on a faint
# wash of the same colour (Theme.dangerSoft and accentSoft), over a card.
LABEL_WASH = 0.16
LEAST_ON_WASH = {"danger": 4.5, "accent": 4.1}

# The outline of a tab that is not chosen, straight on the page.
LEAST_OUTLINE = 1.2

# In a light theme no background may be brighter than this (white is 1.0), so that
# a page is never a glaring white at night.
BRIGHTEST_LIGHT_BACKGROUND = 0.93


# The colour of buttons, chips and the square of a post with no picture ("raised")
# lies on a card all over a feed. It must be seen, but it must never shout: this is
# the contrast it may have with the card.
QUIET_RAISED = (1.08, 1.60)

# No two themes may look alike. For every pair, `likeness` adds up how far apart their
# grounds (page, cards, raised parts) and their marks (accent, upvote, links) are, as the
# eye judges it. 0 is the same theme twice. Below about 15 two themes are easily taken
# for each other; at 22 they are clearly two things, side by side and from memory.
LEAST_THEME_DIFFERENCE = 22.0

# Pairs from before this rule (1.31) that are closer than that. They stay as they are;
# the number is how far apart they must remain. Nothing may be added to this list.
CLOSE_PAIRS = {
    ("amoled", "dune"): 14.0,
    ("blade_runner", "spider_verse"): 17.0,
    ("alien", "matrix"): 17.0,
    ("wall_e", "up"): 20.0,
    ("dune", "interstellar"): 21.0,
}


def lab(colour):
    """A colour as CIELAB: lightness, green-to-red, blue-to-yellow."""
    value = colour.lstrip("#")
    parts = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts]
    x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
    y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883

    def curve(t):
        return t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116

    return 116 * curve(y) - 16, 500 * (curve(x) - curve(y)), 200 * (curve(y) - curve(z))


def difference(a, b):
    """How different two colours look: 0 (the same) to about 100 and beyond (nothing alike)."""
    first, second = lab(a), lab(b)
    return sum((p - q) ** 2 for p, q in zip(first, second)) ** 0.5


def distance(a, b):
    """How different two colours look, by the finer measure (CIEDE2000), which also holds
    for very dark and for very strong colours: 1 is the smallest step anyone can see."""
    l1, a1, b1 = lab(a)
    l2, a2, b2 = lab(b)
    mean_c = (math.hypot(a1, b1) + math.hypot(a2, b2)) / 2
    g = 0.5 * (1 - math.sqrt(mean_c ** 7 / (mean_c ** 7 + 25 ** 7)))
    a1, a2 = a1 * (1 + g), a2 * (1 + g)
    c1, c2 = math.hypot(a1, b1), math.hypot(a2, b2)
    h1 = math.degrees(math.atan2(b1, a1)) % 360 if c1 else 0
    h2 = math.degrees(math.atan2(b2, a2)) % 360 if c2 else 0
    turn = 0
    middle = h1 + h2
    if c1 * c2:
        turn = (h2 - h1 + 180) % 360 - 180
        middle = (h1 + h2) / 2
        if abs(h1 - h2) > 180:
            middle += 180 if h1 + h2 < 360 else -180
    d_l, d_c = l2 - l1, c2 - c1
    d_h = 2 * math.sqrt(c1 * c2) * math.sin(math.radians(turn / 2))
    l, c = (l1 + l2) / 2, (c1 + c2) / 2
    t = (1 - 0.17 * math.cos(math.radians(middle - 30)) + 0.24 * math.cos(math.radians(2 * middle))
         + 0.32 * math.cos(math.radians(3 * middle + 6)) - 0.20 * math.cos(math.radians(4 * middle - 63)))
    s_l = 1 + 0.015 * (l - 50) ** 2 / math.sqrt(20 + (l - 50) ** 2)
    s_c, s_h = 1 + 0.045 * c, 1 + 0.015 * c * t
    r_t = (-math.sin(math.radians(60 * math.exp(-((middle - 275) / 25) ** 2)))
           * 2 * math.sqrt(c ** 7 / (c ** 7 + 25 ** 7)))
    return math.sqrt((d_l / s_l) ** 2 + (d_c / s_c) ** 2 + (d_h / s_h) ** 2 + r_t * (d_c / s_c) * (d_h / s_h))


def likeness(first, second):
    """How far apart two whole themes are: their grounds, and the marks drawn on them."""
    ground = sum(distance(first[name], second[name]) for name in ("bg", "card", "raised")) / 3
    marks = (2 * distance(first["accent"], second["accent"]) + distance(first["up"], second["up"])
             + distance(first["link"], second["link"])) / 4
    return ground + marks


def style_name(theme_id):
    """The Android style that goes with a theme: blade_runner has Theme.Ember.BladeRunner."""
    return "Theme.Ember." + "".join(part.capitalize() for part in theme_id.split("_"))


def blend(top, under, strength):
    """`top` laid over `under` at the given strength, as one solid colour (as Themes.blend does)."""
    a, b = top.lstrip("#"), under.lstrip("#")
    mixed = [int(int(a[i:i + 2], 16) * strength + int(b[i:i + 2], 16) * (1 - strength) + 0.5) for i in (0, 2, 4)]
    return "#%02X%02X%02X" % tuple(mixed)


def on(colour):
    """Black or white, whichever reads better on the colour (as Theme.onAccent does)."""
    return "#000000" if contrast("#000000", colour) >= contrast("#FFFFFF", colour) else "#FFFFFF"


def styles_xml(themes):
    """The whole of theme_styles.xml for these themes."""
    lines = [
        '<?xml version="1.0" encoding="utf-8"?>',
        "<!--",
        "    One Android style for each theme in Themes.kt, in that theme's colours.",
        "",
        "    The app colours its own screens in code, straight from Themes.kt. These styles",
        "    are for the few things Android draws by itself: a list or a box that a web",
        "    page opens, the handles for selecting text, the first frame of a new window.",
        "    MainActivity puts on the style of the theme in use (Theme.styleRes).",
        "",
        "    Written by tools/check_themes.py from Themes.kt. Do not edit it by hand: change",
        "    the colours in Themes.kt, then run that script the way its first lines say.",
        "-->",
        "<resources>",
    ]
    for theme in themes:
        accent_dim = blend(theme["accent"], theme["bg"], 0.17)
        items = [
            ("colorPrimary", theme["accent"]),
            ("colorOnPrimary", on(theme["accent"])),
            ("colorPrimaryContainer", accent_dim),
            ("colorOnPrimaryContainer", theme["accent"]),
            ("colorSecondary", theme["accent"]),
            ("colorOnSecondary", on(theme["accent"])),
            ("colorSecondaryContainer", accent_dim),
            ("colorOnSecondaryContainer", theme["accent"]),
            ("colorTertiary", theme["link"]),
            ("colorOnTertiary", on(theme["link"])),
            ("colorError", theme["danger"]),
            ("colorOnError", on(theme["danger"])),
            ("android:colorBackground", theme["bg"]),
            ("colorOnBackground", theme["text"]),
            ("colorSurface", theme["bg"]),
            ("colorSurfaceDim", theme["bg"]),
            ("colorSurfaceBright", theme["raised"]),
            ("colorSurfaceContainerLowest", theme["bg"]),
            ("colorSurfaceContainerLow", theme["bg"]),
            ("colorSurfaceContainer", theme["bar"]),
            ("colorSurfaceContainerHigh", theme["bar"]),
            ("colorSurfaceContainerHighest", theme["raised"]),
            ("colorSurfaceVariant", theme["raised"]),
            ("colorOnSurface", theme["text"]),
            ("colorOnSurfaceVariant", theme["muted"]),
            ("colorOutline", theme["line"]),
            ("colorOutlineVariant", theme["line"]),
            ("android:windowBackground", theme["bg"]),
        ]
        parent = "Theme.Material3.Light.NoActionBar" if theme["light"] else "Theme.Material3.Dark.NoActionBar"
        lines.append("    <!-- %s -->" % theme["name"])
        lines.append('    <style name="%s" parent="%s">' % (style_name(theme["id"]), parent))
        for name, value in items:
            lines.append('        <item name="%s">%s</item>' % (name, value.upper()))
        lines.append("    </style>")
        lines.append("")
    lines[-1] = "</resources>"
    return "\n".join(lines) + "\n"


def read_themes():
    with open(THEMES_FILE, encoding="utf-8") as source:
        text = source.read()
    themes = []
    # Each theme is one "theme(" block that starts with its id.
    for block in re.findall(r"\btheme\(\s*id\s*=.*?\n\s*\)", text, flags=re.S):
        theme = {}
        name = re.search(r'\bid\s*=\s*"([a-z0-9_]+)"', block)
        shown = re.search(r'\bname\s*=\s*"([^"]+)"', block)
        light = re.search(r"\blight\s*=\s*(true|false)", block)
        group = re.search(r"\bgroup\s*=\s*ThemeGroup\.(\w+)", block)
        style = re.search(r"\bstyle\s*=\s*R\.style\.(\w+)", block)
        if not name or not shown or not light or not group:
            sys.exit("check_themes: a theme block has no id, no name, no group or no light = true/false:\n" + block)
        if "--" in shown.group(1):
            sys.exit("check_themes: a theme's name may not contain two hyphens in a row: " + shown.group(1))
        theme["id"] = name.group(1)
        theme["name"] = shown.group(1)
        theme["light"] = light.group(1) == "true"
        theme["group"] = group.group(1)
        theme["style"] = style.group(1) if style else None
        for field in FIELDS:
            found = re.search(r"\b" + field + r'\s*=\s*"(#[0-9A-Fa-f]{6})"', block)
            if not found:
                sys.exit("check_themes: theme '%s' has no colour for '%s' (write it as \"#RRGGBB\")."
                         % (theme["id"], field))
            theme[field] = found.group(1)
        for field, instead in OPTIONAL.items():
            found = re.search(r"\b" + field + r'\s*=\s*"(#[0-9A-Fa-f]{6})"', block)
            theme[field] = found.group(1) if found else theme[instead]
        themes.append(theme)
    # (A block written in another order would be passed over in silence.)
    blocks = len(re.findall(r"^\s+theme\($", text, flags=re.M))
    if blocks != len(themes):
        sys.exit("check_themes: Themes.kt has %d themes, but only %d of them start with their id." % (blocks, len(themes)))
    return themes


# A background of its own may not stand out from the card more than this (a contrast of
# 1 is no difference at all): it is there to be noticed, not to be looked at.
LOUDEST_GROUND = 1.45

# A patch no larger than this (how far it reaches to the side times up, in hundredths of the
# screen) is a spot: about 70 by 80 dp on a phone, and fading from its middle on.
SPOT = 50

# A line no thicker than this, in dp, is a thin one.
THIN = 4

# A sign's path: M, L, C and Z only, in capitals, numbers parted by single spaces.
SIGN_PATH = re.compile(r"^(?:M{n} {n}|L{n} {n}|C{n} {n} {n} {n} {n} {n}|Z)+$".replace("{n}", r"-?\d+(?:\.\d+)?"))


def read_touches(path=TOUCHES_FILE):
    """The themes' own touches: {id: {"up": {"off": [(path, width)], "on": [...]}, ..., "ground": [(colour, strength, small, spot, hours)]}}"""
    with open(path, encoding="utf-8") as source:
        text = source.read()
    named = dict(re.findall(r'private const val ([A-Z_]+) =\s*"([^"]+)"', text))
    part = text[text.index("// [touches: start]"):text.index("// [touches: end]")]
    found = {}
    pieces = re.split(r'"([a-z0-9_]+)" to Touches\(', part)
    for name, block in zip(pieces[1::2], pieces[2::2]):
        touches = {"ground": []}
        for what, off, on in re.findall(r"\b(up|down|favourite|eye) = Mark\(\s*off = listOf\((.*?)\n?\s*on = listOf\((.*?)\)\n\s*\)", block, flags=re.S):
            touches[what] = {}
            for state, written in (("off", off), ("on", on + ")")):
                touches[what][state] = [
                    (path[1:-1] if path[0] == '"' else named.get(path, ""), float(width or 0))
                    for kind, path, width in re.findall(r'\b(fill|line)\(("[^"]+"|[A-Z_]+)(?:, ([0-9.]+))?\)', written)]
        for kind, written in re.findall(r"\b(Glow|Dots|Row|Tile|Rings)\(([^)]*)\)", block):
            values = [value.split("=")[-1].strip().strip('"') for value in written.split(",")]
            strength = float(re.search(r"strength = (\d+)", written).group(1))
            line = re.search(r"line = ([0-9.]+)", written)
            # A thin line, or a spot smaller than a button, is nothing a button or a dividing
            # line could be lost on, so only words have to be readable there.
            spot = tuple(float(v) for v in values[1:5]) if kind == "Glow" else None
            small = kind == "Rings" or (line is not None and float(line.group(1)) <= THIN) or (spot is not None and spot[2] * spot[3] <= SPOT)
            # A layer may be there for a part of the day only: from one hour up to another.
            hours = [re.search(r"\b%s = (\d+)" % word, written) for word in ("from", "until")]
            first, last = (int(hour.group(1)) if hour else usual for hour, usual in zip(hours, (0, 24)))
            if not (0 <= first < 24 and first < last <= first + 24):
                sys.exit("check_themes: %s: a layer is there from an hour of the day (0 to 23) until a later one (29 is five in the morning)." % name)
            touches["ground"].append((values[0], strength / 100, small, spot, frozenset(hour % 24 for hour in range(first, last))))
            if kind in ("Row", "Tile") and not SIGN_PATH.match(named.get(values[1], "")):
                sys.exit("check_themes: %s: the picture of a %s is a named path with only M, L, C and Z, in capitals." % (name, kind))
        # The signs that count the favourites: filled shapes, drawn with the same letters as the others.
        counted = re.search(r"\bcounted = listOf\((.*?)\)", block, flags=re.S)
        if counted and not all(SIGN_PATH.match(path) for path in re.findall(r'"([^"]*)"', counted.group(1))):
            sys.exit("check_themes: %s: a sign in `counted` may only use M, L, C and Z, in capitals." % name)
        own = re.search(r'\bown = "([a-z]+)"', block)
        # (A background that follows the clock is made by the app: the stylesheet has no part in it.)
        if own and not (own.group(1) == "sky" and len({layer[4] for layer in touches["ground"]}) > 1):
            with open(os.path.join(os.path.dirname(path), "../../../../assets/ember.css"), encoding="utf-8") as sheet:
                if ".ember-own-%s " % own.group(1) not in sheet.read():
                    sys.exit("check_themes: %s: ember.css knows nothing of '%s'." % (name, own.group(1)))
        if len(re.findall(r"\bMark\(", block)) != len(touches) - 1 or len(re.findall(r"\b(?:Glow|Dots|Row|Tile|Rings)\(", block)) != len(touches["ground"]):
            sys.exit("check_themes: could not read all the touches of '%s' in Touches.kt. Write them the way the others are." % name)
        if name in found:
            sys.exit("check_themes: '%s' has touches twice in Touches.kt." % name)
        found[name] = touches
    return found


def grounds(theme, layers):
    """Every colour the background can reach: each layer there in full or not at all, in every mixture.

    Whatever lies between two of these (a patch fading out, a dot's soft edge, the title
    bar's colour running in) is between them in brightness too, so the contrast of a word
    there is never less than the least of these."""
    def apart(a, b):
        return a and b and (abs(a[0] - b[0]) >= a[2] + b[2] or abs(a[1] - b[1]) >= a[3] + b[3])

    # Each colour, and the patches it came through: two that lie apart never mix.
    colours = {(theme["card"], ()), (theme["bg"], ())}
    for colour, strength, _, spot, _ in reversed(layers):
        colours |= {(blend(colour, under, strength), through + ((tuple(spot),) if spot else ()))
                    for under, through in colours if not any(apart(spot, other) for other in through)}
    colours = {colour for colour, _ in colours}
    return sorted(colours)


def check_touches(theme, touches):
    problems = []

    def problem(words, *values):
        problems.append("%s: %s" % (theme["id"], words % values))

    if theme["group"] == "PLAIN":
        problem("is the plain theme and has no touches of its own")
    if "down" in touches and "up" not in touches:
        problem("has a downvote arrow of its own but no upvote arrow")
    for what, mark in touches.items():
        if what == "ground":
            continue
        for state in ("off", "on"):
            if not mark[state]:
                problem("%s has nothing to draw for '%s'", what, state)
            for path, width in mark[state]:
                if not SIGN_PATH.match(path):
                    problem("%s, %s: a path may have only M, L, C and Z, in capitals: %s", what, state, path[:60])
                    continue
                numbers = [float(n) for n in re.findall(r"-?\d+(?:\.\d+)?", path)]
                if min(numbers) - width / 2 < 0 or max(numbers) + width / 2 > 24:
                    problem("%s, %s: sticks out of its field of 24 by 24", what, state)
        if mark["off"] == mark["on"]:
            problem("%s looks the same on and off but for its colour", what)
    for colour, strength, _, _, _ in touches["ground"]:
        if not re.match(r"^#[0-9A-Fa-f]{6}$", colour) or not 0 < strength <= 1:
            sys.exit("check_themes: %s: a background layer needs a colour like \"#RRGGBB\" and a strength of 1 to 100." % theme["id"])
    # (What a background that follows the clock looks like, each kind of hour once.)
    skies = {tuple(layer for layer in touches["ground"] if hour in layer[4]) for hour in range(24)}
    if len({bool(sky) for sky in skies}) > 1:
        problem("has a background at some hours and none at others")
    for sky in skies if touches["ground"] else ():
        wide = grounds(theme, [layer for layer in sky if not layer[2]])
        for under in grounds(theme, sky):
            for colour, backgrounds, least in RULES:
                if colour == "line" and under not in wide:
                    continue
                if "card" not in backgrounds and "bg" not in backgrounds:
                    continue
                # The bare page is as it was without touches: only what is asked of the page itself.
                if under == theme["bg"] and "bg" not in backgrounds:
                    continue
                value = contrast(theme[colour], under)
                if value < least:
                    problem("%s %s has contrast %.2f where the background is %s, needs %.1f", colour, theme[colour], value, under, least)
            for colour, least in LEAST_ON_WASH.items() if under != theme["bg"] else ():
                value = contrast(theme[colour], blend(theme[colour], under, LABEL_WASH))
                if value < least:
                    problem("a small label in %s has contrast %.2f where the background is %s, needs %.1f", colour, value, under, least)
            if under in wide and contrast(theme["raised"], under) < QUIET_RAISED[0]:
                problem("chips and buttons (%s) would not show where the background is %s", theme["raised"], under)
            value = contrast(theme["card"], under)
            if value > LOUDEST_GROUND:
                problem("the background is too loud: %s on card %s has contrast %.2f, at most %.2f", under, theme["card"], value, LOUDEST_GROUND)
    return problems


def main():
    themes = read_themes()
    if not themes:
        sys.exit("check_themes: found no themes in Themes.kt.")
    if "--write" in sys.argv[1:]:
        with open(STYLES_FILE, "w", encoding="utf-8", newline="\n") as target:
            target.write(styles_xml(themes))
        print("Wrote %s (%d styles)." % (os.path.relpath(STYLES_FILE, ROOT), len(themes)))
    problems = []
    ids = [theme["id"] for theme in themes]
    for name in set(ids):
        if ids.count(name) > 1:
            problems.append("two themes are both called '%s'" % name)
    for theme in themes:
        for colour, backgrounds, least in RULES:
            for background in backgrounds:
                value = contrast(theme[colour], theme[background])
                if value < least:
                    problems.append("%s: %s %s on %s %s has contrast %.2f, needs %.1f" % (
                        theme["id"], colour, theme[colour], background, theme[background], value, least))
        # Text on the accent colour is black or white, whichever reads better.
        on_accent = max(contrast("#000000", theme["accent"]), contrast("#FFFFFF", theme["accent"]))
        if on_accent < 4.5:
            problems.append("%s: neither black nor white reads well on accent %s (best %.2f, needs 4.5)" % (
                theme["id"], theme["accent"], on_accent))
        # A light theme has dark words, a dark theme light ones.
        dark_words = luminance(theme["text"]) < luminance(theme["bg"])
        if dark_words != theme["light"]:
            problems.append("%s: 'light' is %s but its text is %s than its background" % (
                theme["id"], str(theme["light"]).lower(), "darker" if dark_words else "lighter"))
        # Your upvote and your downvote must never look alike.
        apart = difference(theme["up"], theme["down"])
        if apart < LEAST_VOTE_DIFFERENCE:
            problems.append("%s: up %s and down %s look too much alike (difference %.0f, needs %.0f)" % (
                theme["id"], theme["up"], theme["down"], apart, LEAST_VOTE_DIFFERENCE))
        for first, second, least in LEAST_APART:
            apart = distance(theme[first], theme[second])
            if apart < least:
                problems.append("%s: %s %s and %s %s look too much alike (%.1f apart, needs %.0f)" % (
                    theme["id"], first, theme[first], second, theme[second], apart, least))
        for colour, least in LEAST_ON_WASH.items():
            value = contrast(theme[colour], blend(theme[colour], theme["card"], LABEL_WASH))
            if value < least:
                problems.append("%s: a small label in %s %s has contrast %.2f on its own wash, needs %.1f" % (
                    theme["id"], colour, theme[colour], value, least))
        value = contrast(theme["line"], theme["bg"])
        if value < LEAST_OUTLINE:
            problems.append("%s: line %s on bg %s has contrast %.2f, needs %.1f: tabs would have no edge" % (
                theme["id"], theme["line"], theme["bg"], value, LEAST_OUTLINE))
        # A light theme is soft and tinted, never a white page.
        if theme["light"]:
            for background in ("bg", "card", "raised", "bar"):
                brightness = luminance(theme[background])
                if brightness > BRIGHTEST_LIGHT_BACKGROUND:
                    problems.append("%s: %s %s is white or nearly white (brightness %.2f, at most %.2f)" % (
                        theme["id"], background, theme[background], brightness, BRIGHTEST_LIGHT_BACKGROUND))
        # Chips and squares without a picture are there, but quiet.
        value = contrast(theme["raised"], theme["card"])
        if not QUIET_RAISED[0] <= value <= QUIET_RAISED[1]:
            problems.append("%s: raised %s on card %s has contrast %.2f, which should be %.2f to %.2f (%s)" % (
                theme["id"], theme["raised"], theme["card"], value, QUIET_RAISED[0], QUIET_RAISED[1],
                "squares and chips would not show" if value < QUIET_RAISED[0] else "squares and chips would shout"))
        # Each theme names the Android style made for it.
        expected = style_name(theme["id"]).replace(".", "_")
        if theme["style"] != expected:
            problems.append("%s: its block should say  style = R.style.%s  (it says %s)" % (
                theme["id"], expected, "R.style." + theme["style"] if theme["style"] else "nothing"))
    # What themes have of their own besides colours.
    touches = read_touches()
    for name in touches:
        if name not in ids:
            problems.append("Touches.kt has touches for '%s', which is no theme" % name)
    for theme in themes:
        if theme["id"] in touches:
            problems += check_touches(theme, touches[theme["id"]])
    # No two themes may be hard to tell apart.
    pairs = []
    for index, first in enumerate(themes):
        for second in themes[index + 1:]:
            apart = likeness(first, second)
            pairs.append((apart, first["id"], second["id"]))
            least = CLOSE_PAIRS.get((first["id"], second["id"]), LEAST_THEME_DIFFERENCE)
            if apart < least:
                problems.append("%s and %s look too much alike (%.1f apart, needs %.0f)" % (
                    first["id"], second["id"], apart, least))
    if "--near" in sys.argv[1:]:
        # For choosing colours: the nearest neighbours of each theme named after --near.
        wanted = sys.argv[sys.argv.index("--near") + 1:] or ids
        for name in wanted:
            near = sorted((apart, a if b == name else b) for apart, a, b in pairs if name in (a, b))[:5]
            print("%-18s nearest: %s" % (name, ", ".join("%s %.1f" % (other, apart) for apart, other in near)))
    # The Android styles must be the ones this script would write from these colours.
    try:
        with open(STYLES_FILE, encoding="utf-8") as source:
            on_disk = source.read()
    except OSError:
        on_disk = None
    if on_disk != styles_xml(themes):
        problems.append("res/values/theme_styles.xml does not match Themes.kt. "
                        "Run  python3 tools/check_themes.py --write  and commit the file it writes.")
    if problems:
        print("Theme check FAILED:")
        for problem in problems:
            print("  - " + problem)
        sys.exit(1)
    print("Theme check passed: %d themes (%s)." % (len(themes), ", ".join(ids)))
    print("With touches of their own: %s." % (", ".join(name for name in ids if name in touches) or "none"))


if __name__ == "__main__":
    main()
