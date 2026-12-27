#!/usr/bin/env python3
"""Checks that every Ember theme is easy to read.

Reads the colour values straight from Themes.kt (the one place they are kept) and
works out the contrast between each text colour and the backgrounds it is drawn
on, by the usual web accessibility formula (WCAG). It also checks that the upvote
and downvote colours cannot be mistaken for each other, that a light theme has
no white or nearly white background, and that no two themes look alike. The cloud build runs this first and stops
with a clear message if a theme fails, so an unreadable theme can never be
published.

It also looks after res/values/theme_styles.xml: one Android style per theme, in
that theme's colours, for the few things Android draws by itself (a list or box
that a web page opens, for instance). That file is written by this script from
Themes.kt and is never edited by hand; the check fails if the two disagree.

Run it by hand with:  python3 tools/check_themes.py
After adding or re-colouring a theme:  python3 tools/check_themes.py --write
(which writes theme_styles.xml again and then checks everything).
"""
import os
import re
import sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
THEMES_FILE = os.path.join(ROOT, "app", "src", "main", "java", "app", "ember", "reader", "Themes.kt")
STYLES_FILE = os.path.join(ROOT, "app", "src", "main", "res", "values", "theme_styles.xml")

FIELDS = ["bg", "card", "raised", "line", "text", "muted", "read", "link",
          "accent", "up", "down", "good", "danger", "bar"]

# Colours a theme may leave out, and the one that is used then.
OPTIONAL = {"sign": "muted", "chip": "muted"}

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
# anyone can see, and every theme so far is above 70).
LEAST_VOTE_DIFFERENCE = 40.0

# In a light theme no background may be brighter than this (white is 1.0), so that
# a page is never a glaring white at night.
BRIGHTEST_LIGHT_BACKGROUND = 0.93


# Two themes must differ by at least this much (the same measure) in their page,
# their cards or their accent colour, so that no two can be mistaken for each other.
LEAST_THEME_DIFFERENCE = 15.0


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
        style = re.search(r"\bstyle\s*=\s*R\.style\.(\w+)", block)
        if not name or not shown or not light:
            sys.exit("check_themes: a theme block has no id, no name or no light = true/false:\n" + block)
        if "--" in shown.group(1):
            sys.exit("check_themes: a theme's name may not contain two hyphens in a row: " + shown.group(1))
        theme["id"] = name.group(1)
        theme["name"] = shown.group(1)
        theme["light"] = light.group(1) == "true"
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
    return themes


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
        # A light theme is soft and tinted, never a white page.
        if theme["light"]:
            for background in ("bg", "card", "raised", "bar"):
                brightness = luminance(theme[background])
                if brightness > BRIGHTEST_LIGHT_BACKGROUND:
                    problems.append("%s: %s %s is white or nearly white (brightness %.2f, at most %.2f)" % (
                        theme["id"], background, theme[background], brightness, BRIGHTEST_LIGHT_BACKGROUND))
        # Each theme names the Android style made for it.
        expected = style_name(theme["id"]).replace(".", "_")
        if theme["style"] != expected:
            problems.append("%s: its block should say  style = R.style.%s  (it says %s)" % (
                theme["id"], expected, "R.style." + theme["style"] if theme["style"] else "nothing"))
    # No two themes may be hard to tell apart: for every pair, the page, the cards or
    # the accent colour must differ clearly.
    for index, first in enumerate(themes):
        for second in themes[index + 1:]:
            apart = max(difference(first[name], second[name]) for name in ("bg", "card", "accent"))
            if apart < LEAST_THEME_DIFFERENCE:
                problems.append("%s and %s look too much alike (their page, cards and accent differ by at most %.0f, needs %.0f)" % (
                    first["id"], second["id"], apart, LEAST_THEME_DIFFERENCE))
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


if __name__ == "__main__":
    main()
