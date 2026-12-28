#!/usr/bin/env python3
"""
Checks before a build that this release says what is new in it.

    python3 tools/check_news.py [a file with what is published]

What changed in every version is written in one place, CHANGELOG.md, and
tools/changelog.py copies it into ember.js, where the app finds it: a few words for
the small note after an update ("Updated to 1.22: ..."), and the whole list for
Settings > What changed. This stops the build if

  - CHANGELOG.md has no entry for the version in version.txt, or a poor one;
  - an older version in it is missing, has no build number, or stands in the wrong place;
  - (given that file: a line "build-64<tab>Ember 1.28" for each release on GitHub)
    a published version is not in it, or has another build number there;
  - ember.js says anything else than CHANGELOG.md does.

So a release can never go out without its own entry, announce itself with the last
release's words, or show one thing in the note and another in the list.
"""
import sys
from pathlib import Path

import changelog


def main(root: Path = changelog.ROOT, published: str = "") -> int:
    entries, wrong, version = changelog.load(root)
    if not wrong:
        wrong = changelog.differs_from_github(entries, published)
    script = (root / "app/src/main/assets/ember.js").read_text(encoding="utf-8")
    if not wrong:
        try:
            if changelog.put_into(script, entries) != script:
                wrong.append("ember.js does not say what CHANGELOG.md says. Run: python3 tools/changelog.py")
        except ValueError as problem:
            wrong.append(str(problem))
    for problem in wrong:
        print(f"::error::{problem}")
    if wrong:
        return 1
    print(f"What is new in {version}: {entries[0].short}")
    print(f"The list in Settings holds {len(entries)} versions, back to {entries[-1].name}.")
    return 0


if __name__ == "__main__":
    sys.exit(main(published=Path(sys.argv[1]).read_text(encoding="utf-8") if len(sys.argv) > 1 else ""))
