#!/usr/bin/env python3
"""
What changed in every version: CHANGELOG.md is the one place it is written.

    python3 tools/changelog.py

copies it into app/src/main/assets/ember.js, from where the app shows it:

  - the WHATS_NEW line near the top, for the small note after an update and the
    foot of Settings. Its words are the "In short:" line of the newest version.
  - the list at the end of the file, for Settings > What changed.

ember.js travels with every update, also with those that need no install, so the
list on a phone is never older than the version it runs. The app loads nothing to
show it. tools/check_news.py stops a build whose ember.js was not brought up to
date, and tools/release_notes.py writes the release page from the same place.

The form of CHANGELOG.md (the newest version first):

    ## Ember 1.30 (3 January 2027)

    In short: the same in one line for the note, 10 to 220 letters; no quote marks

    - What changed, one line for each thing, in plain words.

    ## Ember 1.29 (28 December 2026, build 66)

    - ...

A version's build number is only known once it is out, so the newest one has none;
the app fills it in by itself. When the next version is written, the one before it
gets its number (it is in the name of its release on GitHub: build-66).

A version is tried in Ember Beta first, as "1.30 beta 1", "1.30 beta 2" and so on. All of
those are the same entry: it is written for the people who get the version when it goes
live, it may be improved from one beta to the next, and it goes live with the code it
stands in, word for word. Nobody sees it before that, because the live app only knows the
list inside itself, and the CHANGELOG.md on the main branch is the one of the live version.
The number of the beta is never written here; tools/release.py counts them.
"""
import re
import sys
from datetime import date
from pathlib import Path
from typing import List, NamedTuple, Optional, Tuple

ROOT = Path(__file__).resolve().parent.parent

MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August",
          "September", "October", "November", "December"]
HEADING = re.compile(
    r"^## Ember (?:(?P<version>\d+(?:\.\d+){1,2})|build (?P<alone>\d+)) "
    r"\((?P<date>(?P<day>\d{1,2}) (?P<month>[A-Z][a-z]+) (?P<year>\d{4}))(?:, build (?P<build>\d+))?\)$")
SHORT = "In short: "
SHORT_WORDS = re.compile(r"^[^'\\\r\n]{10,220}$")

# What must never be in it: the repository is public, and so is every release page.
PRIVATE = re.compile(r"https?:|www\.|@|\bu/\w|/user/", re.I)
# What would end the list in ember.js early, or be taken for the marks the app's
# updater looks for on a release page.
AWKWARD = re.compile(r"\*/|\[what changed: |(?:version|native|beta):\S")
MOST_LINES = 10
LONGEST_LINE = 220

NEWS_LINE = re.compile(r"^  var WHATS_NEW = \['([0-9]+(?:\.[0-9]+){1,2})', '([^'\\\n]{10,220})'\];$", re.M)
NEWS_START = "var WHATS_NEW = "
START = "[what changed: start]"
END = "[what changed: end]"


class Entry(NamedTuple):
    """One version. `version` is None for the builds from before versions had numbers."""
    version: Optional[str]
    build: Optional[int]
    date: str
    day: Optional[date]
    short: Optional[str]
    lines: List[str]

    @property
    def name(self) -> str:
        return self.version or f"build {self.build}"


def read(text: str) -> Tuple[List[Entry], List[str]]:
    """The versions in CHANGELOG.md, and what is wrong with the way it is written."""
    entries: List[Entry] = []
    wrong: List[str] = []
    current = None

    def finish():
        if current is not None:
            entries.append(Entry(**current))

    for number, line in enumerate(text.replace("\r\n", "\n").split("\n"), start=1):
        line = line.rstrip()
        if line.startswith("## "):
            finish()
            current = None
            found = HEADING.match(line)
            if not found:
                wrong.append(f"line {number} should read like \"## Ember 1.30 (3 January 2027)\" or "
                             f"\"## Ember 1.29 (28 December 2026, build 66)\", but reads \"{line}\"")
                # What follows belongs to it, not to the version above.
                current = dict(version=None, build=None, date="", day=None, short=None, lines=[])
                continue
            day = None
            try:
                day = date(int(found["year"]), MONTHS.index(found["month"]) + 1, int(found["day"]))
            except ValueError:
                wrong.append(f"line {number}: {found['date']} is not a date")
            build = found["alone"] or found["build"]
            if found["alone"] and found["build"]:
                wrong.append(f"line {number} names a build twice")
            current = dict(version=found["version"], build=int(build) if build else None,
                           date=found["date"], day=day, short=None, lines=[])
        elif current is None or not line:
            continue                                    # the introduction, and empty lines
        elif line.startswith("- ") and line[2:].strip():
            current["lines"].append(line[2:].strip())
        elif line.startswith(SHORT) and current["short"] is None and not current["lines"]:
            current["short"] = line[len(SHORT):].strip()
        else:
            wrong.append(f"line {number} is neither a \"- \" line, nor one \"{SHORT.strip()}\" line above those: \"{line[:60]}\"")
    finish()
    return entries, wrong


def numbers(version: str) -> Tuple[int, ...]:
    parts = tuple(int(part) for part in version.split("."))
    return parts + (0,) * (3 - len(parts))


def is_next(above: str, below: str) -> bool:
    """Is `above` the version that comes right after `below`: 1.30 after 1.29, or 1.29.1, or 2.0?"""
    a, b, c = numbers(below)
    return numbers(above) in ((a, b, c + 1), (a, b + 1, 0), (a + 1, 0, 0))


def differs_from_github(entries: List[Entry], releases: str) -> List[str]:
    """
    Compares the list with what was really published. `releases` has a line for each
    release: its tag, a tab and its title ("build-64<tab>Ember 1.28").
    """
    wrong = []
    known = {entry.name: entry.build for entry in entries}
    for line in releases.splitlines():
        found = re.match(r"^build-(\d+)\tEmber (\d+(?:\.\d+){1,2}|build \d+)$", line.strip())
        if not found:
            continue
        build, name = int(found[1]), found[2]
        if name not in known:
            wrong.append(f"{name} was published as build {build}, but CHANGELOG.md has no entry for it")
        elif known[name] != build and not (known[name] is None and name == entries[0].name):
            wrong.append(f"{name} was published as build {build}, but CHANGELOG.md says build {known[name]}")
    return wrong


def problems(entries: List[Entry], version: str) -> List[str]:
    """What stops a release of this version: each a sentence that says what to do."""
    if not any(entry.version == version for entry in entries):
        return [f"CHANGELOG.md has no entry for version {version}. Every release needs its own: "
                f"\"## Ember {version} (the date)\" at the top, an \"{SHORT.strip()}\" line and a few \"- \" lines."]
    wrong = []
    newest = entries[0]
    if newest.version != version:
        wrong.append(f"the entry for {version} should be the first one in CHANGELOG.md, but {newest.name} is")
    if newest.short is None:
        wrong.append(f"the entry for {newest.name} needs an \"{SHORT.strip()}\" line: the words of the note after the update")
    elif not SHORT_WORDS.match(newest.short):
        wrong.append(f"the \"{SHORT.strip()}\" line of {newest.name} should be 10 to 220 letters with no ' or \\ in it "
                     f"(it has {len(newest.short)})")

    if len(entries) > 1:
        before = entries[1]
        if newest.lines and newest.lines == before.lines or newest.short and newest.short == before.short:
            wrong.append(f"the entry for {newest.name} says the same as the one for {before.name}. Write what is new in this one")

    for entry in entries:
        if not entry.lines:
            wrong.append(f"the entry for {entry.name} says nothing about what changed")
        if len(entry.lines) > MOST_LINES:
            wrong.append(f"the entry for {entry.name} has {len(entry.lines)} lines; {MOST_LINES} is the most")
        for line in entry.lines + ([entry.short] if entry.short else []):
            if len(line) > LONGEST_LINE:
                wrong.append(f"a line of {entry.name} is too long ({len(line)} letters, {LONGEST_LINE} is the most): \"{line[:50]}...\"")
            if PRIVATE.search(line):
                wrong.append(f"a line of {entry.name} holds an address or a name, and this is public: \"{line[:50]}\"")
            if AWKWARD.search(line):
                wrong.append(f"a line of {entry.name} holds letters the app would take for a mark of its own: \"{line[:50]}\"")

    for above, below in zip(entries, entries[1:]):
        if below.build is None:
            wrong.append(f"{below.name} is out, so its build number is known: write it in its heading as "
                         f"\"({below.date}, build 66)\". It is in the name of its release on GitHub")
        if above.version and below.version and numbers(above.version) <= numbers(below.version):
            wrong.append(f"{above.name} stands above {below.name}; the newest goes first, and each version once")
        elif above.version and below.version and not is_next(above.version, below.version):
            wrong.append(f"{above.name} stands right above {below.name}, so the entry for a version in between is missing")
        if below.version and not above.version:
            wrong.append(f"{above.name}, which has no version, stands above {below.name}")
        if above.build is not None and below.build is not None and above.build <= below.build:
            wrong.append(f"build {above.build} ({above.name}) stands above build {below.build} ({below.name})")
        if above.day and below.day and above.day < below.day:
            wrong.append(f"{above.name} ({above.date}) is dated before {below.name} ({below.date})")
    return wrong


def listing(entries: List[Entry]) -> str:
    """The list as it stands in ember.js, between its two marks."""
    out = []
    for entry in entries:
        name = entry.version or f"build {entry.build}"
        build = f", build {entry.build}" if entry.version and entry.build is not None else ""
        out.append(f"## Ember {name} ({entry.date}{build})")
        out += [f"- {line}" for line in entry.lines]
    return "\n".join(out)


def between_marks(script: str) -> Optional[str]:
    """What ember.js holds between the two marks, or None if they are not there exactly once each."""
    if script.count(START) != 1 or script.count(END) != 1 or script.index(START) > script.index(END):
        return None
    return script[script.index(START) + len(START):script.index(END)].strip("\n")


def put_into(script: str, entries: List[Entry]) -> str:
    """ember.js with the newest version's words and the whole list in it."""
    if len(NEWS_LINE.findall(script)) != 1 or script.count(NEWS_START) != 1:
        raise ValueError("ember.js should hold exactly one line of the form var WHATS_NEW = ['1.22', 'a few words'];")
    if between_marks(script) is None:
        raise ValueError(f"ember.js should hold {START} and, after it, {END}, once each")
    newest = entries[0]
    script = NEWS_LINE.sub(lambda _: f"  {NEWS_START}['{newest.version}', '{newest.short}'];", script)
    start, end = script.index(START) + len(START), script.index(END)
    return f"{script[:start]}\n{listing(entries)}\n{script[end:]}"


def load(root: Path) -> Tuple[List[Entry], List[str], str]:
    """The versions, everything that is wrong with them, and the version being built."""
    version = (root / "version.txt").read_text(encoding="utf-8").strip()
    path = root / "CHANGELOG.md"
    entries, wrong = read(path.read_text(encoding="utf-8") if path.exists() else "")
    return entries, wrong + problems(entries, version), version


def main(root: Path = ROOT) -> int:
    entries, wrong, _ = load(root)
    for problem in wrong:
        print(f"::error::{problem}")
    if wrong:
        return 1
    path = root / "app/src/main/assets/ember.js"
    before = path.read_text(encoding="utf-8")
    try:
        after = put_into(before, entries)
    except ValueError as problem:
        print(f"::error::{problem}")
        return 1
    if after == before:
        print("ember.js already holds what CHANGELOG.md says.")
    else:
        path.write_text(after, encoding="utf-8")
        print(f"ember.js now holds what CHANGELOG.md says, up to {entries[0].name}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
