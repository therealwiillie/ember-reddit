#!/usr/bin/env python3
"""
Writes the text of a release page: what is new in the version in version.txt.

    python3 tools/release_notes.py <native fingerprint>                  for everyone
    python3 tools/release_notes.py <native fingerprint> --beta <number>  for Ember Beta

The words are the "- " lines of that version's entry in CHANGELOG.md
(tools/changelog.py describes its form, and tools/check_news.py stops a build that
has no such entry). The page of a beta says first of all that it is a test version.

The last line is for the app, not for people: Edition.kt looks for the first
"version:..." and "native:..." in this text to decide what kind of update it is, and on
the page of a beta also for "beta:...". The apps people already have read the page of a
live release in the same way, so its last line must never change.
"""
import argparse
import re
import sys
from pathlib import Path

import changelog

PROJECT = "https://github.com/therealwiillie/ember-reddit"


def page(version: str, lines, native: str, beta: int = 0) -> str:
    """The whole text. `beta` is the number of the test version, or 0 for a live release."""
    # The app must only ever find its own marks, on the last line.
    news = re.sub(r"(version|native|beta):(?=\S)", r"\1: ", "\n".join(f"- {line}" for line in lines))
    if beta:
        return (
            "> ⚠️ **This is a test version, and it may be broken.** It is here to try changes before everyone gets "
            f"them. If you just want Ember, take [the latest version]({PROJECT}/releases/latest) instead.\n>\n"
            "> It installs as an app of its own, **Ember Beta**, beside Ember. It does not change Ember, "
            "and Ember never updates to it.\n\n"
            f"## What is being tried\n\n{news}\n\n---\n\n"
            f"Ember Beta {version} beta {beta}. Ember Beta updates itself from this page. "
            f"version:{version} beta:{beta} native:{native}\n")
    return (
        f"## What is new\n\n{news}\n\n"
        f"[What changed in every version]({PROJECT}/blob/main/CHANGELOG.md) · "
        f"[How to install Ember]({PROJECT}#install-ember)\n\n---\n\n"
        f"Ember {version}. The app updates itself from this page. version:{version} native:{native}\n")


def main(arguments, root: Path = changelog.ROOT) -> int:
    reader = argparse.ArgumentParser(prog="release_notes.py", add_help=False)
    reader.add_argument("native")
    reader.add_argument("--beta", type=int, default=0)
    try:
        given = reader.parse_args(arguments)
    except SystemExit:
        return 2
    if not re.fullmatch(r"[0-9a-f]+", given.native) or given.beta < 0:
        print("usage: release_notes.py <native fingerprint> [--beta <number>]", file=sys.stderr)
        return 2
    entries, _, version = changelog.load(root)
    lines = next((entry.lines for entry in entries if entry.version == version), [])
    if not lines:
        print(f"::error::CHANGELOG.md has nothing for {version}.", file=sys.stderr)
        return 1
    sys.stdout.write(page(version, lines, given.native, given.beta))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
