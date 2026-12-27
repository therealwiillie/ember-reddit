#!/usr/bin/env python3
"""
Writes the text of a release page: what is new in the version in version.txt.

    python3 tools/release_notes.py <native fingerprint>

The words come from that version's section of CHANGELOG.md:

    ## Ember 1.29 (3 January 2027)

    - What changed, one line for each thing.

If the section is missing or empty, the short WHATS_NEW line in ember.js is used
instead (tools/check_news.py makes sure that one is there), with a warning.

The last line is for the app, not for people: Updater.kt looks for the first
"version:..." and "native:..." in this text to decide what kind of update it is.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RELEASES = "https://github.com/therealwiillie/ember-reddit"
NEWS = re.compile(r"^  var WHATS_NEW = \['[^']*', '([^'\\\n]+)'\];$", re.M)


def from_changelog(version: str) -> str:
    """The lines under this version's heading, or nothing."""
    path = ROOT / "CHANGELOG.md"
    if not path.exists():
        return ""
    text = path.read_text(encoding="utf-8").replace("\r\n", "\n")
    section = re.search(rf"^## Ember {re.escape(version)}(?![\d.])[^\n]*\n(.*?)(?=^## |\Z)", text, re.M | re.S)
    return section.group(1).strip() if section else ""


def from_news_line() -> str:
    script = (ROOT / "app/src/main/assets/ember.js").read_text(encoding="utf-8")
    line = NEWS.search(script)
    if not line:
        return ""
    words = line.group(1).strip()
    return f"- {words[0].upper()}{words[1:]}."


def main() -> int:
    if len(sys.argv) != 2 or not re.fullmatch(r"[0-9a-f]+", sys.argv[1]):
        print("usage: release_notes.py <native fingerprint>", file=sys.stderr)
        return 2
    native = sys.argv[1]
    version = (ROOT / "version.txt").read_text(encoding="utf-8").strip()

    news = from_changelog(version)
    if not news:
        print(f"::warning::CHANGELOG.md has nothing for {version}, so the release page "
              "gets the short line from ember.js.", file=sys.stderr)
        news = from_news_line()
    # The app must only ever find its own marks, on the last line.
    news = re.sub(r"(version|native):(?=\S)", r"\1: ", news)

    if news:
        print(f"## What is new\n\n{news}\n")
    print(f"[What changed in every version]({RELEASES}/blob/main/CHANGELOG.md) · "
          f"[How to install Ember]({RELEASES}#install-ember)\n\n---\n")
    print(f"Ember {version}. The app updates itself from this page. version:{version} native:{native}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
