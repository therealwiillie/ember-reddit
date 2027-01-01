#!/usr/bin/env python3
"""
Checks tools/release.py on a made-up GitHub: who can see what is published, and what is
never published. Nothing here reaches the real one.

    python3 tools/test_release.py
    python3 tools/test_release.py --story <folder>

The second form plays a story of betas and live versions through release.py and writes
down what GitHub answers after each step. tools/updatertest then lets the updaters of
every version people may still have loose on those answers.
"""
import contextlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

import changelog
import release
import release_notes
import same_code

ROOT = changelog.ROOT
DOWNLOADS = f"https://github.com/{release.PROJECT}/releases/download"
LIVE_NOW = "024b2fc67850feee"                  # the fingerprint of Ember 1.31 and 1.32, as published
LIVE = ((72, "1.30", "da78869e065b0536"), (74, "1.31", LIVE_NOW), (78, "1.32", LIVE_NOW))


class FakeGitHub(release.GitHub):
    """Answers the same commands as GitHub's tool, from a list of its own."""

    def __init__(self):
        self.list = []                         # as GitHub's own answer has them
        self.contents = {}                     # (tag, name of the file) to what is in it
        self.latest_tag = None
        self.kept = {}                         # the number of a run to what it kept
        self.log = []                          # everything that was changed
        self.kinds = []                        # as what each release was sent
        self.go_wrong = lambda made: None      # may spoil a release as it is made

    def add(self, tag, title, page, commit, files, prerelease=False, latest=True):
        made = {
            "tag_name": tag, "name": title, "target_commitish": commit, "body": page, "draft": False, "prerelease": prerelease,
            "assets": [{
                "name": name, "digest": "sha256:" + release.hashlib.sha256(data).hexdigest(),
                "browser_download_url": f"{DOWNLOADS}/{tag}/{name}"} for name, data in files.items()]}
        self.list.insert(len(self.list) // 2, made)       # (the order of GitHub's list is not to be relied on)
        for name, data in files.items():
            self.contents[tag, name] = data
        # As GitHub has it: a pre-release can never be the latest one, whatever is asked for.
        if latest and not prerelease:
            self.latest_tag = tag
        self.go_wrong(made)
        return made

    def one(self, tag):
        return next((made for made in self.list if made["tag_name"] == tag), None)

    def run(self, *words):
        place = f"repos/{release.PROJECT}"
        if words[0] == "api":
            address = words[1]
            if address == f"{place}/releases/latest":
                return json.dumps(self.one(self.latest_tag))
            found = re.fullmatch(re.escape(place) + r"/releases\?per_page=(\d+)&page=(\d+)", address)
            if found:
                size, number = int(found[1]), int(found[2])
                return json.dumps(self.list[size * (number - 1):size * number])
            found = re.fullmatch(re.escape(place) + r"/git/ref/tags/(.+)", address)
            if found and self.one(found[1]):
                return json.dumps({"object": {"sha": self.one(found[1])["target_commitish"]}})
            raise release.Stop("404 " + address)
        given = list(words)
        if "--repo" not in given or given[given.index("--repo") + 1] != release.PROJECT:
            raise AssertionError("another project: " + " ".join(words))

        def value(name):
            return given[given.index(name) + 1]
        if words[:2] == ("release", "create"):
            tag = words[2]
            if self.one(tag):
                raise release.Stop(f"{tag} exists already")
            files = {Path(file).name: Path(file).read_bytes() for file in given[3:given.index("--repo")]}
            self.log.append(("create", tag))
            self.kinds.append((tag, *[word for word in given if word in ("--prerelease", "--draft") or word.startswith("--latest")]))
            self.add(tag, value("--title"), Path(value("--notes-file")).read_text(encoding="utf-8"), value("--target"), files,
                     prerelease="--prerelease" in given, latest="--latest" in given)
        elif words[:2] == ("release", "delete"):
            self.log.append(("delete", words[2]))
            self.list = [made for made in self.list if made["tag_name"] != words[2]]
            if self.latest_tag == words[2]:
                self.latest_tag = max((m for m in self.list if not m["prerelease"]), key=lambda m: int(m["tag_name"].split("-")[1]))["tag_name"]
        elif words[:2] == ("run", "download"):
            if value("--name") != release.KEPT or int(words[2]) not in self.kept:
                raise release.Stop("no artifact matches any of the names or patterns provided")
            folder = Path(value("--dir"))
            folder.mkdir(parents=True, exist_ok=True)
            for name, data in self.kept[int(words[2])].items():
                (folder / name).write_bytes(data)
        else:
            raise AssertionError("this is not a thing to ask of GitHub: " + " ".join(words))
        return ""


class FakeCode(release.Code):
    """One commit."""

    def __init__(self, commit, version, native, look, before=()):
        super().__init__(Path("/nowhere"))
        self.commit, self.version, self.native, self.look = commit, version, native, look
        self.before = {commit, "origin/main", *before}
        self.app_as = set()

    def holds(self, commit):
        return commit in self.before

    def same_app_as(self, tag):
        return tag in self.app_as

    def file(self, name):
        return {"version.txt": f"{self.version}\n".encode(), "app/src/main/assets/ember.css": self.css(), "app/src/main/assets/ember.js": self.js()}[name]

    def css(self):
        return f"/* look {self.look} */".encode()

    def js(self):
        return (f"(function () {{\n  var WHATS_NEW = ['{self.version}', 'the words about look {self.look}'];\n  style.textContent = \"__EMBER_CSS__\";\n}})();\n"
                f"/* {changelog.START}\n## Ember {self.version} (1 January 2027)\n- Look {self.look}.\n{changelog.END} */\n").encode()

    def apk(self, build, beta):
        package = "app.ember.reader.beta" if beta else "app.ember.reader"
        name = f"{self.version} beta {beta}" if beta else self.version
        return json.dumps({"package": package, "build": build, "version": name, "native": self.native, "css": self.css().decode(), "js": self.js().decode()}).encode()


class World:
    """A GitHub with a few live versions on it (Ember 1.30 to 1.32), and the branches beta and main."""

    def __init__(self, folder, published=LIVE):
        self.folder = Path(folder)
        self.github = FakeGitHub()
        for build, version, native in published:
            code = FakeCode(f"commit-{build}", version, native, f"of {version}")
            self.github.add(f"build-{build}", f"Ember {version}", release_notes.page(version, ["A thing."], native), code.commit,
                            {"Ember.apk": code.apk(build, 0), "ember.css": code.css(), "ember.js": code.js()})

    def build(self, code, build, beta=None, branch="beta"):
        """What the job that builds does: both apps, in two folders, and the live one kept with the run."""
        said = {}
        with quiet():
            release.name_build(self.github, code, branch, build, said.__setitem__)
        number = int(said["beta"]) if beta is None else beta
        here = self.folder / f"run-{build}"
        live, tried = here / "live", here / "beta"
        for place, files in (
            (live, {"Ember.apk": code.apk(build, 0), "ember.css": code.css(), "ember.js": code.js(),
                    release.PAGE: release_notes.page(code.version, ["What is new."], code.native).encode()}),
            (tried, {"Ember-Beta.apk": code.apk(build, number), "ember-beta.css": code.css(), "ember-beta.js": code.js(),
                     release.PAGE: release_notes.page(code.version, ["What is new."], code.native, number).encode()})):
            place.mkdir(parents=True, exist_ok=True)
            for name, data in files.items():
                (place / name).write_bytes(data)
        self.github.kept[1000 + build] = {file.name: file.read_bytes() for file in live.iterdir()}
        return tried, live

    def beta(self, code, build):
        """A push to the branch beta."""
        tried, live = self.build(code, build)
        with quiet():
            tag = release.publish_beta(self.github, code, build, code.commit, 1000 + build, tried, live)
            release.go_live(self.github, code, code.commit, self.folder / f"rehearsal-{build}", rehearse=True)
        return tag

    def live(self, code, rehearse=False):
        """A push to the branch main."""
        with quiet():
            return release.go_live(self.github, code, code.commit, Path(tempfile.mkdtemp(dir=self.folder)), rehearse)

    def told(self):
        """What GitHub answers to the two questions the apps ask."""
        latest = self.github.run("api", f"repos/{release.PROJECT}/releases/latest")
        return latest, json.dumps(self.github.list)


def quiet():
    return contextlib.redirect_stdout(io.StringIO())


class OnGitHub(unittest.TestCase):
    """A made-up GitHub, and the first beta of 1.33 ready to be pushed."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.world = World(folder.name)
        self.github = self.world.github
        self.first = FakeCode("aaa", "1.33", "1111", "one", before=["commit-78"])

    def stops(self, words, call, *given, **named):
        before = [made["tag_name"] for made in self.github.list], self.github.latest_tag
        with self.assertRaises(release.Stop) as stopped:
            call(*given, **named)
        self.assertIn(words, str(stopped.exception))
        self.assertEqual(before, ([made["tag_name"] for made in self.github.list], self.github.latest_tag), "nothing may be left behind")


class Betas(OnGitHub):
    # ---- what a beta is

    def test_a_beta_is_only_a_beta(self):
        before = self.world.told()[0]
        self.assertEqual(self.world.beta(self.first, 90), "beta-90")
        self.assertEqual(self.world.told()[0], before, "what every Ember asks for is answered as before, letter for letter")
        made = self.github.one("beta-90")
        self.assertTrue(made["prerelease"])
        self.assertEqual({file["name"] for file in made["assets"]}, {"Ember-Beta.apk", "ember-beta.css", "ember-beta.js"})
        self.assertEqual(made["target_commitish"], "aaa")
        self.assertIn("1.33 beta 1", made["name"])
        self.assertIn("may be broken", made["name"])
        self.assertTrue(made["body"].startswith("> ⚠️ **This is a test version, and it may be broken.**"))
        self.assertEqual(self.github.log, [("create", "beta-90")])

    def test_its_page_has_the_marks_once(self):
        self.world.beta(self.first, 90)
        page = self.github.one("beta-90")["body"]
        for mark in ("version:", "native:", "beta:"):
            self.assertEqual(len(re.findall(r"\b" + mark + r"\S", page)), 1, mark)

    def test_they_are_counted(self):
        for build, number in ((90, 1), (93, 2), (94, 3)):
            tag = self.world.beta(self.first, build)
            self.assertIn(f"version:1.33 beta:{number} native:1111", self.github.one(tag)["body"])
        # The next version starts again at 1.
        self.world.beta(FakeCode("bbb", "1.34", "1111", "two", before=["commit-78"]), 95)
        self.assertIn("version:1.34 beta:1 ", self.github.one("beta-95")["body"])

    def test_more_releases_than_fit_on_one_page_of_the_list(self):
        for build in range(200, 420):
            self.github.add(f"beta-{build}", "x", f"version:1.33 beta:{build - 199} native:1\n", "x", {}, prerelease=True)
        self.assertEqual(release.next_beta(self.github.releases(), "1.33"), 221)

    # ---- what cannot be one

    def test_a_version_that_is_live_already(self):
        self.stops("1.32 is live already", self.world.beta, FakeCode("aaa", "1.32", "1", "x", before=["commit-78"]), 90)
        self.stops("1.31 is live already", self.world.beta, FakeCode("aaa", "1.31", "1", "x", before=["commit-78"]), 90)
        self.stops("but 1.32 is live already", self.world.beta, FakeCode("aaa", "1.3", "1", "x", before=["commit-78"]), 90)

    def test_a_build_that_would_not_look_newer(self):
        self.stops("has been a build 78", self.world.beta, self.first, 78)
        self.world.beta(self.first, 90)
        self.stops("has been a build 90", self.world.beta, self.first, 90)

    def test_code_without_what_is_live(self):
        self.stops("does not hold all of \"main\"", self.world.beta, FakeCode("aaa", "1.33", "1", "x"), 90)
        astray = FakeCode("aaa", "1.33", "1", "x", before=["commit-78"])
        astray.before.discard("origin/main")
        self.stops("does not hold all of \"main\"", self.world.beta, astray, 90)

    def test_another_beta_came_out_meanwhile(self):
        slow = self.world.build(self.first, 92)
        self.world.beta(self.first, 91)
        self.stops("has been published in the meantime", release.publish_beta, self.github, self.first, 92, "aaa", 1092, *slow)

    def test_something_is_missing(self):
        tried, live = self.world.build(self.first, 90)
        (live / "Ember.apk").unlink()
        self.stops("missing: Ember.apk", release.publish_beta, self.github, self.first, 90, "aaa", 1090, tried, live)

    def test_a_beta_is_sent_as_a_test_version_and_a_live_one_as_the_latest(self):
        # (GitHub would not take a pre-release for the latest one even if told to. It is never told to.)
        self.world.beta(self.first, 90)
        self.world.live(self.first)
        self.assertEqual(self.github.kinds, [("beta-90", "--prerelease", "--latest=false"), ("build-90", "--latest")])

    def test_a_draft_left_behind_is_in_nobodys_way(self):
        # The job that builds cannot see drafts, and the one that publishes can.
        self.github.add("beta-95", "x", release_notes.page("1.33", ["x"], "1", 7), "x", {}, prerelease=True)["draft"] = True
        self.world.beta(self.first, 90)
        self.assertIn("version:1.33 beta:1 ", self.github.one("beta-90")["body"])

    def test_a_live_title_changed_by_hand(self):
        self.github.one("build-78")["name"] = "Ember 1.32 - the slim bar"
        self.stops("1.32 is live already", self.world.beta, FakeCode("aaa", "1.32", "1", "x", before=["commit-78"]), 90)
        self.github.one("build-78")["name"] = "The slim bar"
        self.stops("1.32 is live already", self.world.beta, FakeCode("aaa", "1.32", "1", "x", before=["commit-78"]), 90)

    def test_a_number_in_version_txt(self):
        for odd in ("1", "1.33 beta 1", "v1.33", ""):
            self.stops("version.txt should hold", release.name_build, self.github, FakeCode("a", odd, "1", "x"), "some/branch", 90, print)

    def test_a_side_branch_is_no_beta(self):
        said = {}
        with quiet():
            # (The number in version.txt may still be the live one there.)
            release.name_build(self.github, FakeCode("a", "1.32", "1", "x"), "claude/something", 90, said.__setitem__)
        self.assertEqual(said, {"version": "1.32", "beta": "0"})

    # ---- should GitHub do something it says it never does

    def test_a_beta_that_became_the_latest_is_taken_away(self):
        def spoil(made):
            self.github.latest_tag = made["tag_name"]
        self.github.go_wrong = spoil
        self.stops("So the beta was taken back", self.world.beta, self.first, 90)
        self.assertEqual(self.github.log, [("create", "beta-90"), ("delete", "beta-90")])

    def test_a_beta_without_its_mark_is_taken_away(self):
        self.github.go_wrong = lambda made: made.update(prerelease=False)
        self.stops("So the beta was taken back", self.world.beta, self.first, 90)

    def test_a_beta_with_other_files_is_taken_away(self):
        self.github.go_wrong = lambda made: made["assets"][0].update(digest="sha256:0")
        self.stops("are not the ones that were sent", self.world.beta, self.first, 90)
        self.github.go_wrong = lambda made: made["assets"].pop()
        self.stops("are not the ones that were sent", self.world.beta, self.first, 91)

    def test_nothing_is_published_while_the_latest_is_no_live_one(self):
        self.github.add("beta-80", "x", "x", "x", {}, prerelease=True)
        self.github.latest_tag = "beta-80"
        self.stops("not a live one even now", self.world.beta, self.first, 90)
        self.assertEqual(self.github.log, [])


class GoingLive(OnGitHub):
    def test_what_was_tried_goes_live(self):
        self.world.beta(self.first, 90)
        kept = dict(self.github.kept[1090])
        self.assertEqual(self.world.live(self.first), "build-90")
        latest = json.loads(self.world.told()[0])
        self.assertEqual((latest["tag_name"], latest["name"], latest["prerelease"], latest["target_commitish"]), ("build-90", "Ember 1.33", False, "aaa"))
        for name in ("Ember.apk", "ember.css", "ember.js"):
            self.assertEqual(self.github.contents["build-90", name], kept[name], "the very file that was made with the beta")
        self.assertEqual(latest["body"].encode(), kept[release.PAGE])
        self.assertEqual(json.loads(self.github.contents["build-90", "Ember.apk"])["package"], "app.ember.reader")
        # The beta stays where it is.
        self.assertTrue(self.github.one("beta-90")["prerelease"])

    def test_a_commit_that_was_never_a_beta(self):
        self.stops("was never a beta", self.world.live, self.first)
        self.world.beta(self.first, 90)
        self.stops("was never a beta", self.world.live, FakeCode("other", "1.33", "1111", "one", before=["commit-78"]))
        self.assertEqual(self.github.log, [("create", "beta-90")])

    def test_words_about_the_project_publish_nothing(self):
        same = FakeCode("words", "1.32", LIVE_NOW, "of 1.32")
        same.app_as = {"build-78"}
        before = self.world.told()
        self.assertIsNone(self.world.live(same))
        self.assertEqual(self.world.told(), before)

    def test_a_change_to_the_app_without_a_beta(self):
        self.stops("Changes go to the branch \"beta\" first", self.world.live, FakeCode("sneaky", "1.32", "2222", "x"))

    def test_a_bad_beta_and_its_mend(self):
        self.world.beta(self.first, 90)
        mended = FakeCode("bbb", "1.33", "2222", "one", before=["commit-78", "aaa"])
        self.world.beta(mended, 91)
        self.assertEqual(json.loads(self.world.told()[0])["tag_name"], "build-78", "live stays as it was")
        self.assertEqual(self.world.live(mended), "build-91")
        # Main could not be moved back to the bad one by mistake.
        self.stops("not the live Ember 1.33 any more", self.world.live, self.first)

    def test_an_earlier_beta_can_be_the_one(self):
        self.world.beta(self.first, 90)
        self.world.beta(FakeCode("bbb", "1.33", "2222", "one", before=["commit-78", "aaa"]), 91)
        self.assertEqual(self.world.live(self.first), "build-90")

    def test_the_same_commit_twice_a_beta(self):
        self.world.beta(self.first, 90)
        self.world.beta(self.first, 91)
        self.assertEqual(self.world.live(self.first), "build-91")

    def test_twice_live(self):
        self.world.beta(self.first, 90)
        self.world.live(self.first)
        self.first.app_as = {"build-90"}
        self.assertIsNone(self.world.live(self.first))

    def test_nothing_older_goes_live(self):
        late = FakeCode("bbb", "1.34", "2222", "two", before=["commit-78"])
        self.world.beta(self.first, 90)
        self.world.beta(late, 91)
        self.world.live(late)
        self.stops("is older than what is live", self.world.live, self.first)

    def test_a_lower_build_does_not_go_live(self):
        # Two lines of work: the beta of the higher version was built first.
        late = FakeCode("bbb", "1.34", "2222", "two", before=["commit-78"])
        self.world.beta(late, 90)
        self.github.add("build-95", "Ember 1.33", release_notes.page("1.33", ["x"], "1"), "aaa", {})
        late.before.add("aaa")
        self.stops("is older than what is live", self.world.live, late)

    def test_code_that_lost_what_is_live(self):
        astray = FakeCode("bbb", "1.34", "2222", "two", before=["commit-78"])
        self.world.beta(self.first, 90)
        self.world.beta(astray, 91)
        self.world.live(self.first)
        self.stops("does not hold all of what is live", self.world.live, astray)
        self.assertEqual(json.loads(self.world.told()[0])["tag_name"], "build-90")

    def test_a_tag_that_was_moved(self):
        self.world.beta(self.first, 90)
        self.github.commit_of = lambda tag: "elsewhere"
        self.stops("was never a beta", self.world.live, self.first)

    def test_live_with_other_files_is_taken_back(self):
        self.world.beta(self.first, 90)
        self.github.go_wrong = lambda made: made["assets"][0].update(digest="sha256:0")
        self.stops("Ember 1.32 is the live version again", self.world.live, self.first)
        self.assertEqual(json.loads(self.world.told()[0])["tag_name"], "build-78")
        self.github.go_wrong = lambda made: None
        self.assertEqual(self.world.live(self.first), "build-90", "and it can be tried again")

    def test_live_that_is_not_the_latest(self):
        self.world.beta(self.first, 90)

        def spoil(made):
            self.github.latest_tag = "build-78"
        self.github.go_wrong = spoil
        # (The release itself is right, so it stays. The build fails, so that somebody looks.)
        with self.assertRaisesRegex(release.Stop, "GitHub still gives build-78 as the latest release"):
            self.world.live(self.first)

    def test_another_file_than_was_kept(self):
        self.world.beta(self.first, 90)
        for name in ("Ember.apk", "ember.css", "ember.js", release.PAGE):
            whole = self.github.kept[1090]
            self.github.kept[1090] = {**whole, name: whole[name] + b" "}
            self.stops(f"{name} is not the file that was made together with beta-90", self.world.live, self.first)
            self.github.kept[1090] = {key: data for key, data in whole.items() if key != name}
            self.stops(f"{name} is not the file", self.world.live, self.first)
            self.github.kept[1090] = whole

    def test_github_has_thrown_the_kept_files_away(self):
        self.world.beta(self.first, 90)
        self.github.kept.clear()
        self.stops("publish the same commit as a beta once more", self.world.live, self.first)

    def test_another_look_than_in_the_commit(self):
        self.world.beta(self.first, 90)
        self.first.look = "changed"
        self.stops("is not the one in this commit", self.world.live, self.first)

    def test_a_page_that_was_changed_by_hand(self):
        self.world.beta(self.first, 90)
        made = self.github.one("beta-90")
        whole = made["body"]
        # GitHub's own editor ends lines in another way. That is no harm.
        made["body"] = whole.replace("\n", "\r\n")
        self.assertIsNone(self.world.live(self.first, rehearse=True))
        for old, new, words in (("<!-- for going live", "<!-- gone", "does not say which files"), ('"commit": "aaa"', '"commit": "bbb"', "another version, commit or build"),
                                ('"build": 90', '"build": 91', "another version, commit or build"), ("version:1.33 ", "version:1.35 ", "another version, commit or build")):
            made["body"] = whole.replace(old, new)
            self.assertNotEqual(made["body"], whole)
            self.stops(words, self.world.live, self.first)
        made["body"] = whole
        # A beta somebody has taken the mark off is none to release.py, just as it is none to Ember Beta.
        made["prerelease"] = False
        self.stops("was never a beta", self.world.live, self.first)

    def test_a_rehearsal_publishes_nothing(self):
        self.world.beta(self.first, 90)
        before = self.world.told()
        self.assertIsNone(self.world.live(self.first, rehearse=True))
        self.assertEqual(self.world.told(), before)


class Names(unittest.TestCase):
    """What is written in two places is the same in both."""

    def test_the_app_looks_for_what_is_published(self):
        source = (ROOT / "app/src/main/java/app/ember/reader/Edition.kt").read_text(encoding="utf-8")
        live = re.search(r'LIVE\("([^"]+)", "([^"]+)", "([^"]+)", "([^"]+)", "([^"]+)"\)', source).groups()
        beta = re.search(r'BETA\("([^"]+)", "([^"]+)", "([^"]+)", "([^"]+)", "([^"]+)"\)', source).groups()
        self.assertEqual(live, ("/releases/latest", "build-", *release.LIVE_FILES))
        self.assertEqual(beta, ("/releases?per_page=100", "beta-", *release.BETA_FILES))
        self.assertFalse(set(release.LIVE_FILES) & set(release.BETA_FILES))
        self.assertTrue(release.LIVE_TAG.match("build-97") and release.BETA_TAG.match("beta-97"))
        self.assertFalse(release.LIVE_TAG.match("beta-97") or release.BETA_TAG.match("build-97"))

    def test_the_build_file(self):
        text = (ROOT / ".github/workflows/build.yml").read_text(encoding="utf-8")
        top, jobs = text.split("\njobs:\n")
        self.assertIn("\npermissions:\n  contents: read\n", top)
        parts = dict(re.findall(r"^  ([a-z-]+):\n((?:(?:    .*)?\n)*)", jobs + "\n", re.M))
        self.assertEqual(set(parts), {"build", "publish-beta", "go-live"})
        self.assertIn("    if: github.ref != 'refs/heads/main'\n", parts["build"])
        self.assertIn("    if: github.ref == 'refs/heads/beta'\n", parts["publish-beta"])
        self.assertIn("    needs: build\n", parts["publish-beta"])
        self.assertIn("    if: github.ref == 'refs/heads/main'\n", parts["go-live"])
        self.assertNotIn("permissions", parts["build"])
        self.assertNotIn("gradle", parts["go-live"])
        self.assertNotIn("release create", text)
        self.assertEqual(text.count("release.py beta "), 1)
        self.assertIn("release.py beta ", parts["publish-beta"])
        for job in ("build", "publish-beta", "go-live"):
            for line in re.findall(r"release\.py live .*", parts[job]):
                self.assertEqual(line.endswith("--rehearse"), job != "go-live", line)
        self.assertEqual(parts["build"].count(release.KEPT), 1)
        self.assertEqual(parts["publish-beta"].count(release.KEPT), 1)
        self.assertIn(f"retention-days: {release.KEPT_DAYS}", parts["build"])

    def test_each_branch_does_only_its_own(self):
        asked = []

        def trap(self_, *words):
            asked.append(words)
            raise release.Stop("asked")
        whole, release.GitHub.run = release.GitHub.run, trap
        self.addCleanup(setattr, release.GitHub, "run", whole)
        env = {"GITHUB_RUN_NUMBER": "90", "GITHUB_SHA": "a", "GITHUB_RUN_ID": "1", "GITHUB_REF_NAME": "x", "GITHUB_OUTPUT": os.devnull}
        before = dict(os.environ)
        self.addCleanup(lambda: (os.environ.clear(), os.environ.update(before)))
        for ref, words in (("refs/heads/main", ["beta", "a", "b"]), ("refs/heads/claude/x", ["beta", "a", "b"]),
                           ("refs/heads/beta", ["live", "a"]), ("refs/heads/claude/x", ["live", "a"])):
            os.environ.update(env, GITHUB_REF=ref)
            with quiet():
                self.assertEqual(release.main(words), 1)
            self.assertEqual(asked, [], (ref, words))

    def test_the_project_is_named_once(self):
        source = (ROOT / "app/src/main/java/app/ember/reader/Updater.kt").read_text(encoding="utf-8")
        self.assertEqual(re.findall(r"https://api\.github\.com/repos/([\w/-]+)", source), [release.PROJECT])


class History(unittest.TestCase):
    """release.Code on a small project of its own."""

    def test_it(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)

        def git(*words):
            return subprocess.run(["git", "-c", "user.name=x", "-c", "user.email=x@x", "-c", "commit.gpgsign=false", *words], cwd=root, check=True, capture_output=True, text=True).stdout.strip()

        def commit(name, text):
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            (root / name).write_text(text)
            git("add", "-A")
            git("commit", "-qm", "x")
            return git("rev-parse", "HEAD")
        git("init", "-q", "-b", "main")
        commit("app/a.kt", "1")
        first = commit("README.md", "1")
        git("tag", "build-1")
        git("update-ref", "refs/remotes/origin/main", "HEAD")
        code = release.Code(root)
        self.assertTrue(code.holds(first) and code.holds("origin/main") and code.same_app_as("build-1"))
        commit("README.md", "words")
        self.assertTrue(code.same_app_as("build-1"))
        commit("app/a.kt", "2")
        self.assertFalse(code.same_app_as("build-1"))
        self.assertFalse(code.holds("0" * 40) or code.holds("nothing"))
        git("checkout", "-q", "--orphan", "other")
        commit("b", "1")
        self.assertFalse(code.holds(first))


class SameCode(unittest.TestCase):
    """tools/same_code.py on made-up app files."""

    def apks(self, **changes):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder)
        files = {"classes.dex": b"code", "classes2.dex": b"more", "assets/ember.js": b"js", "AndroidManifest.xml": b"live", "resources.arsc": b"live",
                 "res/drawable/$ic_launcher_background__0.xml": b"live", "res/mipmap-hdpi-v4/ic_launcher.png": b"live", "res/layout/menu.xml": b"menu"}
        other = {name: b"beta" if data == b"live" else data for name, data in files.items()}
        for name, data in changes.get("beta", {}).items():
            other.pop(name, None) if data is None else other.__setitem__(name, data)
        for name, content in (("a", files), ("b", other)):
            with zipfile.ZipFile(folder / name, "w") as file:
                for entry, data in content.items():
                    file.writestr(entry, data)
        return folder / "a", folder / "b"

    def test_it(self):
        self.assertEqual(same_code.differing_files(*self.apks()), [])
        for name in ("classes.dex", "classes2.dex", "assets/ember.js", "res/layout/menu.xml"):
            self.assertEqual(same_code.differing_files(*self.apks(beta={name: b"other"})), [f"{name} is not the same in both"])
            self.assertEqual(same_code.differing_files(*self.apks(beta={name: None})), [f"{name} is only in Ember"])
        self.assertEqual(same_code.differing_files(*self.apks(beta={"lib/x.so": b"1"})), ["lib/x.so is only in Ember Beta"])

    def test_lines(self):
        def as_live(line):
            return line.replace("1.33 beta 2", "1.33")
        self.assertEqual(same_code.differing_lines("a\nv 1.33", "a\nv 1.33 beta 2", as_live), [])
        self.assertEqual(same_code.differing_lines("a\nb", "a\nc", as_live), ['"b" and "c"'])
        self.assertEqual(len(same_code.differing_lines("a", "a\nc", as_live)), 2)


def story(folder: Path) -> None:
    """Betas and live versions one after another, and what GitHub answers after each.

    It begins with what is really live now: the last published versions, out of the history.
    """
    sys.path.insert(0, str(ROOT / "tools/updatertest"))
    import published
    real = published.versions()[-3:]
    now, version, native = real[-1].build, real[-1].version, real[-1].native
    numbers = [int(part) for part in version.split(".")]
    this, after = f"{numbers[0]}.{numbers[1] + 1}", f"{numbers[0]}.{numbers[1] + 2}"
    betas = [now + 12, now + 13, now + 21, now + 22, now + 23]
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    steps = []
    with tempfile.TemporaryDirectory() as scratch:
        world = World(scratch, [(one.build, one.version, one.native) for one in real])

        def note(name):
            latest, whole = world.told()
            place = folder / f"{len(steps):02d}"
            place.mkdir()
            (place / "latest.json").write_text(latest, encoding="utf-8")
            (place / "list.json").write_text(whole, encoding="utf-8")
            steps.append(name)

        before = [f"commit-{now}"]
        first = FakeCode("c1", this, native, "one", before)
        second = FakeCode("c2", this, native, "two", before)
        third = FakeCode("c3", this, "3333", "three", before)
        fourth = FakeCode("c4", after, "3333", "four", [*before, "c3"])
        fifth = FakeCode("c5", after, "3333", "five", [*before, "c3"])
        note(f"{version} is live, and there is no beta yet")
        world.beta(first, betas[0])
        note(f"{this} beta 1: only the look differs from the live {version}")
        world.beta(second, betas[1])
        note(f"{this} beta 2: only the look differs from beta 1")
        world.beta(third, betas[2])
        note(f"{this} beta 3: the app itself changed")
        world.live(third)
        note(f"{this} goes live, as it was in beta 3")
        world.beta(fourth, betas[3])
        note(f"{after} beta 1: only the look differs from the live {this}")
        world.beta(fifth, betas[4])
        note(f"{after} beta 2: only the look differs from beta 1")
        world.live(fifth)
        note(f"{after} goes live, as it was in beta 2")
        for (tag, name), data in world.github.contents.items():
            file = folder / "files" / tag / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(data)
    (folder / "story.json").write_text(json.dumps({"steps": steps, "live": now, "versions": [version, this, after], "betas": betas}), encoding="utf-8")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--story"] and len(sys.argv) == 3:
        story(Path(sys.argv[2]))
        sys.exit(0)
    sys.exit(0 if unittest.main(exit=False, verbosity=1).result.wasSuccessful() else 1)
