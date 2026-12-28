#!/usr/bin/env python3
"""
Writes the text of a release page: what is new in the version in version.txt.

    python3 tools/release_notes.py <native fingerprint>

The words are the "- " lines of that version's entry in CHANGELOG.md
(tools/changelog.py describes its form, and tools/check_news.py stops a build that
has no such entry).

The last line is for the app, not for people: Updater.kt looks for the first
"version:..." and "native:..." in this text to decide what kind of update it is.
"""
import re
import sys
from pathlib import Path

import changelog

RELEASES = "https://github.com/therealwiillie/ember-reddit"


def main(arguments, root: Path = changelog.ROOT) -> int:
    if len(arguments) != 1 or not re.fullmatch(r"[0-9a-f]+", arguments[0]):
        print("usage: release_notes.py <native fingerprint>", file=sys.stderr)
        return 2
    native = arguments[0]
    entries, _, version = changelog.load(root)
    lines = next((entry.lines for entry in entries if entry.version == version), [])
    if not lines:
        print(f"::error::CHANGELOG.md has nothing for {version}.", file=sys.stderr)
        return 1

    # The app must only ever find its own marks, on the last line.
    news = re.sub(r"(version|native):(?=\S)", r"\1: ", "\n".join(f"- {line}" for line in lines))
    print(f"## What is new\n\n{news}\n")
    print(f"[What changed in every version]({RELEASES}/blob/main/CHANGELOG.md) · "
          f"[How to install Ember]({RELEASES}#install-ember)\n\n---\n")
    print(f"Ember {version}. The app updates itself from this page. version:{version} native:{native}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
