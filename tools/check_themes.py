#!/usr/bin/env python3
"""Checks that every Ember theme is easy to read.

Reads the colour values straight from Themes.kt (the one place they are kept) and
works out the contrast between each text colour and the backgrounds it is drawn
on, by the usual web accessibility formula (WCAG). The cloud build runs this first
and stops with a clear message if a theme fails, so an unreadable theme can never
be published.

Run it by hand with:  python3 tools/check_themes.py
"""
import os
import re
import sys

THEMES_FILE = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "..",
    "app", "src", "main", "java", "app", "ember", "reader", "Themes.kt",
)

FIELDS = ["bg", "card", "raised", "line", "text", "muted", "read", "link",
          "accent", "up", "down", "good", "danger", "bar"]

# (colour, the backgrounds it sits on, the least contrast allowed)
RULES = [
    ("text", ["bg", "card", "raised", "bar"], 7.0),
    ("muted", ["bg", "card", "bar"], 4.5),
    ("link", ["bg", "card"], 4.5),
    ("accent", ["bg", "card", "bar"], 4.5),
    ("up", ["bg", "card"], 4.5),
    ("down", ["bg", "card"], 4.5),
    ("good", ["bg", "card"], 4.5),
    ("danger", ["bg", "card"], 4.5),
    ("read", ["card"], 3.0),
    ("line", ["card"], 1.3),
]


def luminance(colour):
    value = colour.lstrip("#")
    parts = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    r, g, b = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in parts]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a, b):
    first, second = luminance(a), luminance(b)
    return (max(first, second) + 0.05) / (min(first, second) + 0.05)


def read_themes():
    with open(THEMES_FILE, encoding="utf-8") as source:
        text = source.read()
    themes = []
    # Each theme is one "theme(" block that starts with its id.
    for block in re.findall(r"\btheme\(\s*id\s*=.*?\n\s*\)", text, flags=re.S):
        theme = {}
        name = re.search(r'\bid\s*=\s*"([a-z0-9_]+)"', block)
        light = re.search(r"\blight\s*=\s*(true|false)", block)
        if not name or not light:
            sys.exit("check_themes: a theme block has no id or no light = true/false:\n" + block)
        theme["id"] = name.group(1)
        theme["light"] = light.group(1) == "true"
        for field in FIELDS:
            found = re.search(r"\b" + field + r'\s*=\s*"(#[0-9A-Fa-f]{6})"', block)
            if not found:
                sys.exit("check_themes: theme '%s' has no colour for '%s' (write it as \"#RRGGBB\")."
                         % (theme["id"], field))
            theme[field] = found.group(1)
        themes.append(theme)
    return themes


def main():
    themes = read_themes()
    if not themes:
        sys.exit("check_themes: found no themes in Themes.kt.")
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
    if problems:
        print("Theme check FAILED:")
        for problem in problems:
            print("  - " + problem)
        sys.exit(1)
    print("Theme check passed: %d themes (%s)." % (len(themes), ", ".join(ids)))


if __name__ == "__main__":
    main()
