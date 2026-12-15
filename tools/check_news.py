#!/usr/bin/env python3
"""
Checks the "what is new" line in ember.js before a build.

After an update the app shows a small note once ("Updated to 1.22: ...") and
Settings shows the same words beside the version number. Both come from one line
near the top of app/src/main/assets/ember.js:

    var WHATS_NEW = ['1.22', 'a few words on what is new'];

This stops the build if that line is missing, is not in that exact form, or
names a version other than the one in version.txt, so a release can never
announce itself with the last release's words.
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LINE = re.compile(r"^  var WHATS_NEW = \['([0-9]+(?:\.[0-9]+){1,2})', '([^'\\\n]{10,220})'\];$", re.M)


def main() -> int:
    version = (ROOT / "version.txt").read_text(encoding="utf-8").strip()
    script = (ROOT / "app/src/main/assets/ember.js").read_text(encoding="utf-8")
    found = LINE.findall(script)
    if len(found) != 1 or script.count("var WHATS_NEW = ") != 1:
        print("::error::ember.js should hold exactly one line of the form "
              "var WHATS_NEW = ['1.22', 'a few words']; (10 to 220 letters, no quote marks inside).")
        return 1
    named, words = found[0]
    if named != version:
        print(f"::error::The \"what is new\" line in ember.js is for version {named}, "
              f"but version.txt says {version}. Write this release's own line.")
        return 1
    print(f"What is new in {version}: {words}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
