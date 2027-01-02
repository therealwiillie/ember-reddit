#!/usr/bin/env python3
"""
Publishes Ember: a version to Ember Beta, and later, if it is good, the same version to
everyone. Only the cloud build runs this (.github/workflows/build.yml).

    release.py version                       what this build is called, before it is made
    release.py beta <beta files> <live files>   on the branch "beta": publishes a test version
    release.py live <an empty folder>        on the branch "main": makes the tested version live
    release.py live <an empty folder> --rehearse   all of that but the publishing

How a version travels:

  1. A push to "beta" builds both apps once, from one commit, in one run: Ember Beta and
     Ember itself. Ember Beta is published, as a test version ("pre-release") with the tag
     beta-97. Ember itself is not: it is kept with the run, and its fingerprints are
     written down on the beta's page.
  2. If it is not good, the mend is the next push to "beta", and live stays as it was.
  3. If it is good, "main" is moved to the very commit of that beta. This builds nothing.
     It fetches the Ember that was made in step 1, makes sure by the fingerprints that it
     is that file to the last byte, and publishes it as build-97.

So nothing can become live that was not a beta before, and what becomes live is the file
that was made together with the beta that was tried.

Why Ember never gets a beta. Ember, in every version there has been, asks GitHub for one
thing only: "the latest release". These things stand in a beta's way, the first three each
enough alone, whichever kind of update it is:

  - GitHub never gives a release that is marked as a pre-release as the latest one;
  - its tag says beta-97, and Ember stops at any tag that is not build- and a number;
  - its files have other names than the ones Ember looks for;
  - and Ember Beta is another app to Android, which refuses to install it over Ember.

After publishing, this asks GitHub the same question as Ember does, and takes the beta
away again should the answer have changed. tools/test_release.py and tools/updatertest
try all of it, the last one with the code of every version people may still have.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from typing import Dict, List, NamedTuple, Optional

import changelog

PROJECT = "therealwiillie/ember-reddit"

# The names of the two kinds of release. Edition.kt in the app has the same ones.
LIVE_TAG = re.compile(r"^build-(\d+)$")
BETA_TAG = re.compile(r"^beta-(\d+)$")
LIVE_FILES = ("Ember.apk", "ember.css", "ember.js")
BETA_FILES = ("Ember-Beta.apk", "ember-beta.css", "ember-beta.js")
PAGE = "release-page.md"                       # the text of the page, in both folders

# What the build keeps of the live app until it goes live, and for how long GitHub does.
KEPT = "Ember-live-NOT-RELEASED"
KEPT_DAYS = 90

MARKS = re.compile(r"version:(\d+(?:\.\d+){1,2}) beta:(\d+) native:([0-9a-f]+)\s*$", re.M)
RECORD = re.compile(r"^<!-- for going live: (\{.*\}) -->\s*$", re.M)
LIVE_MARKS = re.compile(r"version:(\d+(?:\.\d+){1,2}) native:[0-9a-f]+\s*$", re.M)

# What the app itself is made of: what the fingerprint in build.yml is taken of, and the two restyle files.
APP = ("app", "build.gradle.kts", "settings.gradle.kts", "gradle.properties", "version.txt")


class Stop(Exception):
    """Something is not as it should be. Nothing is published, and the words say why."""


class WrongFiles(Stop):
    """What is on GitHub after publishing is not what was sent."""


class Release(NamedTuple):
    tag: str
    title: str
    commit: str
    page: str
    test: bool                                 # marked as a pre-release
    draft: bool
    files: Dict[str, str]                      # the name of each file and its fingerprint ("" if GitHub has none)

    @property
    def build(self) -> Optional[int]:
        found = LIVE_TAG.match(self.tag) or BETA_TAG.match(self.tag)
        return int(found[1]) if found else None

    @property
    def is_live(self) -> bool:
        return bool(LIVE_TAG.match(self.tag)) and not self.test and not self.draft

    @property
    def is_beta(self) -> bool:
        return bool(BETA_TAG.match(self.tag)) and self.test and not self.draft


class GitHub:
    """The few things asked of GitHub, through its own command line tool."""

    def run(self, *words: str) -> str:
        done = subprocess.run(["gh", *words], capture_output=True, text=True)
        if done.returncode != 0:
            raise Stop(f"GitHub did not do \"gh {' '.join(words[:3])} ...\": {done.stderr.strip()[:400]}")
        return done.stdout

    @staticmethod
    def read(release: dict) -> Release:
        return Release(
            release["tag_name"], release.get("name") or "", release.get("target_commitish") or "", release.get("body") or "",
            bool(release["prerelease"]), bool(release["draft"]),
            {file["name"]: (file.get("digest") or "").replace("sha256:", "") for file in release["assets"]})

    def releases(self) -> List[Release]:
        found: List[Release] = []
        for number in range(1, 50):
            part = json.loads(self.run("api", f"repos/{PROJECT}/releases?per_page=100&page={number}"))
            found += [self.read(release) for release in part]
            if len(part) < 100:
                return found
        raise Stop("GitHub's list of releases has no end")

    def latest(self) -> Release:
        """What every Ember out there asks, in the same words."""
        return self.read(json.loads(self.run("api", f"repos/{PROJECT}/releases/latest")))

    def commit_of(self, tag: str) -> str:
        return json.loads(self.run("api", f"repos/{PROJECT}/git/ref/tags/{tag}"))["object"]["sha"]

    def publish(self, tag: str, title: str, page: Path, commit: str, files: List[Path], beta: bool) -> None:
        # (A commit that changes build.yml can only be published while a branch or a tag is at it: GitHub's
        # rule. So push one beta at a time, and the next one when that is out.)
        kind = ["--prerelease", "--latest=false"] if beta else ["--latest"]
        self.run("release", "create", tag, *map(str, files), "--repo", PROJECT, "--title", title,
                 "--notes-file", str(page), "--target", commit, *kind)

    def take_back(self, tag: str) -> None:
        self.run("release", "delete", tag, "--repo", PROJECT, "--yes", "--cleanup-tag")

    def fetch_kept(self, run: int, folder: Path) -> None:
        self.run("run", "download", str(run), "--repo", PROJECT, "--name", KEPT, "--dir", str(folder))


class Code:
    """The few things asked of the project's own history."""

    def __init__(self, root: Path = changelog.ROOT):
        self.root = root

    def git(self, *words: str) -> subprocess.CompletedProcess:
        return subprocess.run(["git", *words], cwd=self.root, capture_output=True, text=True)

    def holds(self, commit: str) -> bool:
        """Is that commit part of what is being built?"""
        return self.git("merge-base", "--is-ancestor", commit, "HEAD").returncode == 0

    def same_app_as(self, tag: str) -> bool:
        """Is the app itself the same as in that release?"""
        return self.git("diff", "--quiet", tag, "HEAD", "--", *APP).returncode == 0

    def file(self, name: str) -> bytes:
        return (self.root / name).read_bytes()


def fingerprint(file: Path) -> str:
    return hashlib.sha256(file.read_bytes()).hexdigest()


def newest_live(releases: List[Release]) -> Release:
    live = [release for release in releases if release.is_live]
    if not live:
        raise Stop("GitHub's list holds no live release at all, which cannot be right")
    return max(live, key=lambda release: release.build)


def version_of(release: Release) -> str:
    """"1.32" of a live release: from the line on its page that the app reads, or else from its title.
    The few from before versions had numbers count as 0.0."""
    found = LIVE_MARKS.search(release.page) or re.match(r"^Ember (\d+(?:\.\d+){1,2})\b", release.title)
    return found[1] if found else "0.0"


def is_out(releases: List[Release], version: str) -> Optional[Release]:
    return next((release for release in releases if release.is_live and version_of(release) == version), None)


def next_beta(releases: List[Release], version: str) -> int:
    """The number of the next test version of this version: 1, then 2, and so on."""
    counted = [0]
    for release in releases:
        # (Not a draft: the job that builds does not see those, and the two have to count alike.)
        found = MARKS.search(release.page) if BETA_TAG.match(release.tag) and not release.draft else None
        if found and found[1] == version:
            counted.append(int(found[2]))
    return max(counted) + 1


def may_be_beta(releases: List[Release], version: str, build: int, code: Code) -> int:
    """Can this be the next beta? Gives its number, or says what is in the way."""
    live = newest_live(releases)
    if is_out(releases, version):
        raise Stop(f"Ember {version} is live already. Raise the number in version.txt: a beta is of the next version")
    if changelog.numbers(version) <= changelog.numbers(version_of(live)):
        raise Stop(f"version.txt says {version}, but {version_of(live)} is live already")
    highest = max(release.build for release in releases if release.build is not None and not release.draft)
    if build <= highest:
        raise Stop(f"this is build {build}, but there has been a build {highest}. An app would not see it as newer")
    if not code.holds(live.commit) or not code.holds("origin/main"):
        raise Stop(f"this does not hold all of \"main\" ({live.tag} is live). Bring \"main\" into \"beta\" first, "
                   "or it could not go live afterwards")
    return next_beta(releases, version)


# ------------------------------------------------------------------- what this build is called

def name_build(github: GitHub, code: Code, branch: str, build: int, tell) -> None:
    version = code.file("version.txt").decode("utf-8").strip()
    if not re.fullmatch(r"\d+(\.\d+){1,2}", version):
        raise Stop(f"version.txt should hold a version such as 1.6, but holds '{version}'")
    beta = may_be_beta(github.releases(), version, build, code) if branch == "beta" else 0
    tell("version", version)
    tell("beta", str(beta))
    print(f"Ember {version}, and Ember Beta {version} beta {beta}." if beta else f"A build of {version} on a side branch. It is not published.")


# ------------------------------------------------------------------------------- a beta

def publish_beta(github: GitHub, code: Code, build: int, commit: str, run: int, beta_files: Path, live_files: Path) -> str:
    page = (beta_files / PAGE).read_text(encoding="utf-8")
    marks = MARKS.search(page)
    if not marks:
        raise Stop("the page of the beta does not say which version it is")
    version, number = marks[1], int(marks[2])
    if version != code.file("version.txt").decode("utf-8").strip():
        raise Stop(f"the page says {version}, and version.txt does not")
    releases = github.releases()
    if may_be_beta(releases, version, build, code) != number:
        raise Stop(f"{version} beta {number} has been published in the meantime. Build again")
    if not is_live_answer(github.latest()):
        raise Stop("what GitHub calls the latest release is not a live one even now. Look into that first")

    missing = [name for name in BETA_FILES if not (beta_files / name).is_file()] + \
              [name for name in (*LIVE_FILES, PAGE) if not (live_files / name).is_file()]
    if missing:
        raise Stop(f"missing: {', '.join(missing)}")

    # What is needed to make exactly this live later. Invisible on the page.
    record = {"run": run, "build": build, "commit": commit, **{name: fingerprint(live_files / name) for name in (*LIVE_FILES, PAGE)}}
    (beta_files / PAGE).write_text(f"{page.rstrip()}\n\n<!-- for going live: {json.dumps(record)} -->\n", encoding="utf-8")

    tag = f"beta-{build}"
    github.publish(tag, f"Ember Beta {version} beta {number} (test version, may be broken)", beta_files / PAGE, commit,
                   [beta_files / name for name in BETA_FILES], beta=True)
    try:
        check_published(github, tag, {name: fingerprint(beta_files / name) for name in BETA_FILES}, beta=True)
    except Stop as problem:
        github.take_back(tag)
        raise Stop(f"{problem}. So the beta was taken back; nothing has changed for anyone")
    print(f"Ember Beta {version} beta {number} is out ({tag}). The live version is still {github.latest().title}.")
    return tag


def is_live_answer(release: Release) -> bool:
    return release.is_live and set(LIVE_FILES) <= set(release.files)


def check_published(github: GitHub, tag: str, files: Dict[str, str], beta: bool) -> None:
    """Looks at what GitHub shows now, as the apps will. Its answers may lag behind for a moment."""
    problem, wrong_files = "", False
    for wait in (0, 2, 5, 10, 20):
        time.sleep(wait if github.__class__ is GitHub else 0)
        problem, wrong_files = "", False
        latest = github.latest()
        there = next((release for release in github.releases() if release.tag == tag), None)
        if beta and not is_live_answer(latest):
            # No waiting here: this is what every Ember asks.
            raise Stop(f"GitHub gives {latest.tag} as the latest release, which is not a live one")
        if there is None:
            problem = f"{tag} is not on GitHub's list"
        elif there.is_beta != beta or there.is_live == beta:
            problem = f"{tag} is not marked as {'a test version' if beta else 'a live version'}"
        elif set(there.files) != set(files) or any(there.files[name] not in ("", files[name]) for name in files):
            wrong_files = True
            problem = f"the files at {tag} are not the ones that were sent"
        elif not beta and latest.tag != tag:
            problem = f"GitHub still gives {latest.tag} as the latest release, and not {tag}"
        if not problem:
            return
    raise (WrongFiles if wrong_files else Stop)(problem)


# --------------------------------------------------------------------------- going live

def go_live(github: GitHub, code: Code, commit: str, folder: Path, rehearse: bool = False) -> Optional[str]:
    version = code.file("version.txt").decode("utf-8").strip()
    releases = github.releases()
    live = newest_live(releases)

    betas = [release for release in releases if release.is_beta and release.commit == commit and github.commit_of(release.tag) == commit]
    out = is_out(releases, version)
    if out:
        if code.same_app_as(out.tag):
            print(f"Ember {version} is live already, and the app has not changed since. There is nothing to publish.")
            return None
        raise Stop(f"the app on \"main\" is not the live Ember {version} any more, and it was never a beta. Nothing was "
                   "published. Changes go to the branch \"beta\" first")
    if not betas:
        raise Stop("this commit was never a beta, so it does not go live. Nothing was published. Push it to the branch "
                   "\"beta\", try it in Ember Beta, and then move \"main\" to that same commit. (If its beta is only just "
                   "being published, wait for that and run this once more: \"Re-run jobs\")")
    beta = max(betas, key=lambda release: release.build)

    record_found = RECORD.search(beta.page)
    marks = MARKS.search(beta.page)
    if not record_found or not marks:
        raise Stop(f"the page of {beta.tag} does not say which files belong to it")
    record = json.loads(record_found[1])
    if marks[1] != version or record.get("commit") != commit or record.get("build") != beta.build:
        raise Stop(f"the page of {beta.tag} is about another version, commit or build")
    if beta.build <= live.build or changelog.numbers(version) <= changelog.numbers(version_of(live)):
        raise Stop(f"{beta.tag} ({version}) is older than what is live ({live.tag}, {version_of(live)})")
    if not code.holds(live.commit):
        raise Stop(f"this commit does not hold all of what is live ({live.tag}), so going live would take things away again")
    newer = [release.tag for release in releases if release.is_beta and release.build > beta.build]
    if newer:
        print(f"::notice::There is a newer beta ({', '.join(newer)}). The one that goes live is {beta.tag}, because \"main\" is at its commit.")

    try:
        github.fetch_kept(int(record["run"]), folder)
    except Stop as problem:
        raise Stop(f"the Ember that was made together with {beta.tag} could not be fetched. GitHub keeps it for {KEPT_DAYS} "
                   f"days; if it is gone, publish the same commit as a beta once more. ({problem})")
    for name in (*LIVE_FILES, PAGE):
        if not (folder / name).is_file() or fingerprint(folder / name) != record[name]:
            raise Stop(f"{name} is not the file that was made together with {beta.tag}")
    for name in ("ember.css", "ember.js"):
        if (folder / name).read_bytes() != code.file(f"app/src/main/assets/{name}"):
            raise Stop(f"{name} is not the one in this commit")
    page = (folder / PAGE).read_text(encoding="utf-8")
    if not page.rstrip().endswith(f"version:{version} native:{marks[3]}"):
        raise Stop("the page for everyone does not end with the line the app reads")

    tag = f"build-{beta.build}"
    what = f"Ember {version}, made together with {beta.title.split(' (')[0]}"
    if rehearse:
        print(f"This beta can go live as it is: {what} would become {tag}, with the files\n" +
              "\n".join(f"  {name}  {record[name]}" for name in LIVE_FILES))
        return None
    github.publish(tag, f"Ember {version}", folder / PAGE, commit, [folder / name for name in LIVE_FILES], beta=False)
    try:
        check_published(github, tag, {name: record[name] for name in LIVE_FILES}, beta=False)
    except WrongFiles as problem:
        github.take_back(tag)
        raise Stop(f"{problem}. So it was taken back, and {live.title} is the live version again. Run this once more")
    print(f"{what}, is live now ({tag}).")
    return tag


# ---------------------------------------------------------------------------------------

def main(words: List[str]) -> int:
    env = os.environ
    github, code = GitHub(), Code()

    def tell(name: str, value: str) -> None:
        with open(env["GITHUB_OUTPUT"], "a", encoding="utf-8") as file:
            file.write(f"{name}={value}\n")

    try:
        if words == ["version"]:
            name_build(github, code, env["GITHUB_REF_NAME"], int(env["GITHUB_RUN_NUMBER"]), tell)
        elif words[:1] == ["beta"] and len(words) == 3:
            if env["GITHUB_REF"] != "refs/heads/beta":
                raise Stop("only the branch \"beta\" publishes betas")
            publish_beta(github, code, int(env["GITHUB_RUN_NUMBER"]), env["GITHUB_SHA"], int(env["GITHUB_RUN_ID"]), Path(words[1]), Path(words[2]))
        elif words[:1] == ["live"] and len(words) in (2, 3) and words[2:] in ([], ["--rehearse"]):
            rehearse = words[2:] == ["--rehearse"]
            if env["GITHUB_REF"] != "refs/heads/main" and not rehearse:
                raise Stop("only the branch \"main\" goes live")
            go_live(github, code, env["GITHUB_SHA"], Path(words[1]), rehearse)
        else:
            print(__doc__)
            return 2
    except Stop as problem:
        print(f"::error::{problem}.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
