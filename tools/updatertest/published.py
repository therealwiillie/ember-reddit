#!/usr/bin/env python3
"""
Gets the updater of every version that was ever published out of the project's history,
so that the checks beside this file can run the code that is on people's phones.

    python3 published.py <folder>

Every release of Ember has a tag (build-78), and the tag has the code. Versions whose
updater is the same to the last letter share one copy, in a package of its own. Each
copy gets a BuildConfig that says which build it is, and a small class (Installed) through
which all of them, and the present one, are used in the same way. Nothing else is added
to the published code and nothing in it is changed but the line with its package.
"""
import re
import shutil
import subprocess
import sys
from hashlib import sha256
from pathlib import Path
from typing import List, NamedTuple

ROOT = Path(__file__).resolve().parent.parent.parent
SOURCE = "app/src/main/java/app/ember/reader"
NATIVE = ["app", "build.gradle.kts", "settings.gradle.kts", "gradle.properties"]
LOOKS = ("app/src/main/assets/ember.css", "app/src/main/assets/ember.js")


def git(*words: str) -> str:
    return subprocess.run(["git", *words], cwd=ROOT, check=True, capture_output=True, text=True).stdout


def file_at(tag: str, name: str) -> str:
    done = subprocess.run(["git", "show", f"{tag}:{name}"], cwd=ROOT, capture_output=True, text=True)
    return done.stdout if done.returncode == 0 else ""


def native_hash(tag: str) -> str:
    """The fingerprint the cloud build gave that version (build.yml, "Fingerprint the app's own code")."""
    lines = []
    for line in git("ls-tree", "-r", tag, "--", *NATIVE).splitlines():
        about, name = line.split("\t")
        mode, _, blob = about.split()
        if name not in LOOKS:
            lines.append((name, f"{mode} {blob} 0\t{name}\n"))
    return sha256("".join(text for _, text in sorted(lines)).encode()).hexdigest()[:16]


class Version(NamedTuple):
    build: int
    version: str
    native: str
    tag: str


def versions() -> List[Version]:
    """Every version there has been, oldest first."""
    tags = sorted((int(tag[6:]), tag) for tag in git("tag", "--list", "build-*").split() if re.fullmatch(r"build-\d+", tag))
    if len(tags) < 31:
        sys.exit(f"Only {len(tags)} published versions are in this copy of the project. Fetch the tags: git fetch --tags origin")
    return [Version(build, file_at(tag, "version.txt").strip() or f"build {build}", native_hash(tag), tag) for build, tag in tags]


def main(folder: Path) -> int:
    shutil.rmtree(folder, ignore_errors=True)
    copies = {}                                     # the code to the name of its package
    found, without = [], []
    for one in versions():
        build, tag = one.build, one.tag
        code = file_at(tag, f"{SOURCE}/Updater.kt")
        if not code:
            without.append(build)
            continue
        code += "\n" + file_at(tag, f"{SOURCE}/Edition.kt")
        package = copies.setdefault(code, f"published.since{build}")
        found.append((one, package))

    for code, package in copies.items():
        tag = next(one.tag for one, its in found if its == package)
        place = folder / package.replace(".", "/")
        place.mkdir(parents=True)
        for name in ("Updater.kt", "Changes.kt", "Edition.kt"):
            text = file_at(tag, f"{SOURCE}/{name}")
            if text:
                moved = text.replace("package app.ember.reader\n", f"package {package}\n", 1)
                assert moved != text, (tag, name)
                (place / name).write_text(moved, encoding="utf-8")
        # How the class is made has changed a few times.
        given = ["activity"]
        if "private val app: ThisApp" in code:
            given.append("ThisApp(activity.packageName, activity.name, version, build, native)")
        if "private val theme: () -> Theme" in code:
            given.append("{ fakes.Theme }")
        given += ["{ heard.notes += it }", "{ heard.looks += it }"]
        says = "updater.version()" if "fun version(): String" in code else '"build ${updater.restyleBuild()}"'
        names = "\n\nobject R {\n    object string {\n        const val app_name = 1\n        const val native_hash = 2\n    }\n}" \
            if (place / "Edition.kt").exists() else ""
        (place / "Installed.kt").write_text(f"""package {package}

import androidx.appcompat.app.AppCompatActivity
import fakes.Heard
import fakes.Running

typealias Theme = fakes.Theme
typealias Dialogs = fakes.Dialogs{names}

object BuildConfig {{
    var VERSION_CODE = 0
    var VERSION_NAME = ""
    var NATIVE_HASH = ""
}}

class Installed(activity: AppCompatActivity, build: Int, version: String, native: String, heard: Heard) : Running {{
    init {{
        BuildConfig.VERSION_CODE = build
        BuildConfig.VERSION_NAME = version
        BuildConfig.NATIVE_HASH = native
    }}
    private val updater = Updater({", ".join(given)})
    override fun start() = updater.restyleScript()
    override fun check(byYou: Boolean) = updater.check(userAsked = byYou)
    override fun version(): String = {says}
    override fun lookBuild() = updater.restyleBuild()
    override fun close() = updater.shutDown()
}}
""", encoding="utf-8")

    lines = [f'    Published({one.build}, "{one.version}", "{one.native}", "{package}") {{ a, h -> {package}.Installed(a, {one.build}, "{one.version}", "{one.native}", h) }},'
             for one, package in found]
    (folder / "published").mkdir(exist_ok=True)
    (folder / "published/List.kt").write_text(
        "package published\n\nimport fakes.Published\n\n"
        f"/** The builds from before there was an updater. They never ask for anything. */\nval WITHOUT_UPDATER = listOf<Int>({', '.join(map(str, without))})\n\n"
        "/** Every other version there has been, oldest first. */\nval PUBLISHED = listOf(\n" + "\n".join(lines) + "\n)\n", encoding="utf-8")
    print(f"{len(found)} published versions with {len(copies)} different updaters; {len(without)} from before there was one")
    return 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]))) if len(sys.argv) == 2 else sys.exit(__doc__)
