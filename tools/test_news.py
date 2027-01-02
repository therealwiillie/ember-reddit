#!/usr/bin/env python3
"""
Checks the check: tools/check_news.py must stop a release that does not say what is
new in it. Each case is a small copy of the project with one thing wrong.

    python3 tools/test_news.py
"""
import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

import changelog
import check_news
import release_notes

GOOD = """# What changed in each version

The newest version is at the top.

## Ember 1.30 (3 January 2027)

In short: a first thing; and a second thing

- A first thing.
- A second thing.

## Ember 1.29 (28 December 2026, build 66)

In short: older words that nobody needs any more

- An older thing.

## Ember 1.28 (27 December 2026, build 64)

- A viewer.

## Ember build 5 (8 December 2026)

- A fix.
"""
SCRIPT = f"""(function () {{
  var WHATS_NEW = ['1.0', 'the words of long ago'];
}})();

/* The list.
{changelog.START}
{changelog.END} */
"""


class News(unittest.TestCase):
    def project(self, log=GOOD, version="1.30", script=SCRIPT, copied=True):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        assets = root / "app/src/main/assets"
        assets.mkdir(parents=True)
        (root / "version.txt").write_text(version + "\n", encoding="utf-8")
        (root / "CHANGELOG.md").write_text(log, encoding="utf-8")
        (assets / "ember.js").write_text(script, encoding="utf-8")
        if copied:
            self.run_tool(changelog.main, root)
        return root

    @staticmethod
    def run_tool(tool, *arguments):
        out, errors = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(errors):
            code = tool(*arguments)
        return code, out.getvalue() + errors.getvalue()

    def stops(self, words, **project):
        """The build stops, and says why."""
        code, said = self.run_tool(check_news.main, self.project(**project))
        self.assertEqual(code, 1, said)
        self.assertIn("::error::", said)
        self.assertIn(words, said)

    def changed(self, old, new):
        self.assertIn(old, GOOD)
        return GOOD.replace(old, new, 1)

    def test_a_good_release_passes(self):
        root = self.project()
        code, said = self.run_tool(check_news.main, root)
        self.assertEqual(code, 0, said)
        script = (root / "app/src/main/assets/ember.js").read_text(encoding="utf-8")
        self.assertIn("  var WHATS_NEW = ['1.30', 'a first thing; and a second thing'];\n", script)
        self.assertIn("## Ember 1.29 (28 December 2026, build 66)\n- An older thing.\n", script)
        self.assertNotIn("older words", script)

    def test_a_release_without_an_entry_is_stopped(self):
        self.stops("has no entry for version 1.31", version="1.31")
        self.stops("has no entry for version 1.3.", version="1.3")
        self.stops("has no entry", log="# What changed\n")

    def test_the_entry_must_be_the_first(self):
        self.stops("should be the first one", version="1.29")

    def test_the_entry_must_say_something(self):
        self.stops("says nothing", log=self.changed("- A first thing.\n- A second thing.\n", ""))
        self.stops('needs an "In short:" line', log=self.changed("In short: a first thing; and a second thing\n", ""))
        self.stops("10 to 220 letters", log=self.changed("a first thing; and a second thing", "short"))
        self.stops("10 to 220 letters", log=self.changed("a first thing; and a second thing", "it can't have this mark"))
        self.stops("too long", log=self.changed("- A first thing.", "- " + "long " * 50))

    def test_an_older_version_needs_its_build_number(self):
        self.stops("1.29 is out, so its build number is known", log=self.changed(", build 66", ""))

    def test_the_order(self):
        self.stops("the newest goes first", log=self.changed("Ember 1.28 ", "Ember 1.31 "))
        self.stops("each version once", log=self.changed("Ember 1.28 ", "Ember 1.29 "))
        self.stops("stands above build", log=self.changed("build 64", "build 67"))
        self.stops("is dated before", log=self.changed("(27 December 2026, build 64)", "(9 January 2027, build 64)"))

    def test_the_last_entry_cannot_pass_for_this_one(self):
        # The heading of the last version renamed, instead of an entry added above it.
        renamed = GOOD[:GOOD.index("## Ember 1.30")] + GOOD[GOOD.index("## Ember 1.29"):].replace(
            "## Ember 1.29 (28 December 2026, build 66)", "## Ember 1.30 (3 January 2027)")
        self.stops("a version in between is missing", log=renamed)
        # Or its words copied.
        self.stops("says the same as the one for 1.29", log=self.changed("- A first thing.\n- A second thing.", "- An older thing."))
        self.stops("says the same as the one for 1.29", log=self.changed(
            "a first thing; and a second thing", "older words that nobody needs any more"))

    def test_what_comes_next(self):
        for above, below, right in (("1.30", "1.29", True), ("1.29.1", "1.29", True), ("2.0", "1.29", True), ("1.30", "1.29.1", True),
                                    ("1.31", "1.29", False), ("2.1", "1.29", False), ("1.29", "1.29", False), ("1.28", "1.29", False)):
            self.assertEqual(changelog.is_next(above, below), right, (above, below))

    def test_against_what_was_published(self):
        root = self.project()
        published = "build-66\tEmber 1.29\nbuild-64\tEmber 1.28\nbuild-5\tEmber build 5\nsomething else\n"
        self.assertEqual(self.run_tool(check_news.main, root, published)[0], 0)
        # Building the newest version once more after it is out is no mistake.
        self.assertEqual(self.run_tool(check_news.main, root, "build-68\tEmber 1.30\n" + published)[0], 0)
        code, said = self.run_tool(check_news.main, root, published.replace("build-64", "build-63"))
        self.assertEqual(code, 1)
        self.assertIn("1.28 was published as build 63, but CHANGELOG.md says build 64", said)
        code, said = self.run_tool(check_news.main, root, "build-4\tEmber build 4\n" + published)
        self.assertEqual(code, 1)
        self.assertIn("build 4 was published as build 4, but CHANGELOG.md has no entry for it", said)

    def test_the_form(self):
        self.stops("should read like", log=self.changed("## Ember 1.29 (28 December 2026, build 66)", "## Ember 1.29"))
        self.stops("is not a date", log=self.changed("28 December", "31 November"))
        self.stops("is not a date", log=self.changed("28 December", "28 Dezember"))
        self.stops('neither a "- " line', log=self.changed("- An older thing.", "An older thing."))

    def test_nothing_private_and_nothing_that_breaks_the_app(self):
        for words in ("See https://example.com.", "Thanks to u/someone.", "Mail me@example.com."):
            self.stops("this is public", log=self.changed("- An older thing.", "- " + words))
        for words in ("Ends a comment */ early.", "Says version:1.2 itself.", "Says beta:2 itself.", f"Holds {changelog.END} itself."):
            self.stops("a mark of its own", log=self.changed("- An older thing.", "- " + words))

    def test_the_two_places_cannot_drift_apart(self):
        self.stops("Run: python3 tools/changelog.py", copied=False)
        for old, new in (("a first thing;", "another thing;"), ("- An older thing.", "- Something else."), ("build 66", "build 65")):
            root = self.project()
            path = root / "app/src/main/assets/ember.js"
            text = path.read_text(encoding="utf-8")
            self.assertIn(old, text)
            path.write_text(text.replace(old, new, 1), encoding="utf-8")
            code, said = self.run_tool(check_news.main, root)
            self.assertEqual(code, 1, said)
            self.assertIn("Run: python3 tools/changelog.py", said)
            self.run_tool(changelog.main, root)
            self.assertEqual(self.run_tool(check_news.main, root)[0], 0)

    def test_an_ember_js_without_a_place_for_it(self):
        self.stops("should hold", script="var a = 1;\n", copied=False)
        self.stops("should hold", script=SCRIPT.replace(changelog.END, ""), copied=False)

    def test_the_release_page(self):
        code, page = self.run_tool(release_notes.main, ["0123abcd"], self.project())
        self.assertEqual(code, 0)
        self.assertIn("## What is new\n\n- A first thing.\n- A second thing.\n\n", page)
        self.assertNotIn("In short", page)
        self.assertNotIn("older thing", page)
        self.assertEqual(page.count("version:"), 1)
        self.assertEqual(page.count("native:"), 1)
        self.assertTrue(page.endswith("version:1.30 native:0123abcd\n"), page)
        self.assertEqual(self.run_tool(release_notes.main, ["0123abcd"], self.project(version="1.31"))[0], 1)
        self.assertEqual(self.run_tool(release_notes.main, ["not one"], self.project())[0], 2)

    def test_the_release_page_of_a_beta(self):
        code, page = self.run_tool(release_notes.main, ["0123abcd", "--beta", "2"], self.project())
        self.assertEqual(code, 0)
        self.assertTrue(page.startswith("> ⚠️ **This is a test version, and it may be broken.**"), page)
        self.assertIn(f"[the latest version]({release_notes.PROJECT}/releases/latest)", page)
        self.assertIn("## What is being tried\n\n- A first thing.\n- A second thing.\n\n", page)
        self.assertNotIn("older thing", page)
        for mark in ("version:", "beta:", "native:"):
            self.assertEqual(page.count(mark), 1, mark)
        self.assertTrue(page.endswith("version:1.30 beta:2 native:0123abcd\n"), page)
        for wrong in (["0123abcd", "--beta", "-1"], ["0123abcd", "--beta", "two"], ["0123abcd", "--beta"]):
            self.assertEqual(self.run_tool(release_notes.main, wrong, self.project())[0], 2, wrong)

    def test_a_beta_is_never_history(self):
        # Betas on GitHub are passed over, those of this version and of older ones.
        root = self.project()
        published = ("beta-71\tEmber Beta 1.30 beta 2 (test version, may be broken)\nbeta-70\tEmber Beta 1.30 beta 1 (test version, may be broken)\n"
                     "build-66\tEmber 1.29\nbeta-65\tEmber Beta 1.29 beta 1 (test version, may be broken)\nbuild-64\tEmber 1.28\nbuild-5\tEmber build 5\n")
        self.assertEqual(self.run_tool(check_news.main, root, published)[0], 0)
        # Nor can one be written down as a version of its own.
        self.stops("should read like", log=self.changed("## Ember 1.30 (3", "## Ember 1.30 beta 2 (3"))


if __name__ == "__main__":
    sys.exit(0 if unittest.main(exit=False, verbosity=1).result.wasSuccessful() else 1)
