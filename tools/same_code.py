#!/usr/bin/env python3
"""
Checks that Ember and Ember Beta, built together, are the same app but for their names.

    python3 tools/same_code.py <Ember.apk> <Ember-Beta.apk> <version> <beta number> <build number>

What is tried in Ember Beta goes live as Ember, so the two have to be the same: every file
in them, the code above all, must be the same to the last byte. Only these may differ, and
only in the way that is said here:

  - the icon's files;
  - the list of texts: "Ember Beta" where the other has "Ember", and nothing else;
  - Android's description of the app (the manifest): its package name, app.ember.reader.beta
    for app.ember.reader, and the words of its version, "1.33 beta 2" for "1.33".

It also checks that each of the two is the app it should be, with the right version and
build number, and that both are signed with the same key (on the branch "beta": Ember's).
"""
import glob
import os
import re
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import List

PACKAGE = "app.ember.reader"
NAME = "Ember"

# The fingerprint of the certificate every Ember so far was signed with (it is in every
# Ember.apk; the key itself is a secret). Android takes an update only from the same one.
SIGNED_BY = "6a4df8314178c681663dbb0e34e3b838d6c8216352cbce1099326ebc369c5087"

ICON = re.compile(r"^res/(drawable|mipmap)[a-z0-9-]*/\$?ic_launcher\w*\.(xml|png)$")
LISTS = ("AndroidManifest.xml", "resources.arsc")


def differing_files(live: Path, beta: Path) -> List[str]:
    """What is wrong with the files in the two: each a sentence. Empty when nothing is."""
    wrong = []
    with zipfile.ZipFile(live) as one, zipfile.ZipFile(beta) as other:
        names, others = set(one.namelist()), set(other.namelist())
        for name in sorted(names ^ others):
            wrong.append(f"{name} is only in {'Ember' if name in names else 'Ember Beta'}")
        for name in sorted(names & others):
            if name in LISTS or ICON.match(name):
                continue
            if one.read(name) != other.read(name):
                wrong.append(f"{name} is not the same in both")
        code = [name for name in names if re.fullmatch(r"classes\d*\.dex", name)]
        if not code:
            wrong.append("there is no code in Ember.apk")
    return wrong


def differing_lines(live: str, beta: str, as_live) -> List[str]:
    """The lines that still differ when everything that may differ has been made the same."""
    one, other = live.splitlines(), [as_live(line) for line in beta.splitlines()]
    if len(one) != len(other):
        return [f"{len(one)} lines in Ember, {len(other)} in Ember Beta"] + \
               sorted(set(one) ^ set(other))[:10]
    return [f"\"{a.strip()}\" and \"{b.strip()}\"" for a, b in zip(one, other) if a != b]


def tool(name: str) -> str:
    """One of Android's own tools, the newest there is."""
    home = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT") or ""
    found = sorted(glob.glob(f"{home}/build-tools/*/{name}"), key=lambda path: [int(n) for n in re.findall(r"\d+", path.split("/")[-2])])
    if not found:
        sys.exit(f"::error::{name} was not found under {home or 'ANDROID_HOME, which is not set'}")
    return found[-1]


def ask(*words: str) -> str:
    return subprocess.run(words, check=True, capture_output=True, text=True).stdout


def main(words: List[str]) -> int:
    if len(words) != 5:
        print(__doc__)
        return 2
    live, beta = Path(words[0]), Path(words[1])
    version, build = words[2], words[4]
    beta_version = f"{version} beta {words[3]}"
    aapt, signer = tool("aapt2"), tool("apksigner")
    wrong = differing_files(live, beta)

    said = re.compile(r"^package: name='([^']*)' versionCode='([^']*)' versionName='([^']*)'", re.M)
    label = re.compile(r"^application-label:'([^']*)'", re.M)
    for apk, expected in ((live, (PACKAGE, build, version, NAME)), (beta, (f"{PACKAGE}.beta", build, beta_version, f"{NAME} Beta"))):
        badge = ask(aapt, "dump", "badging", str(apk))
        found = said.search(badge)
        named = label.search(badge)
        if not found or not named or (*found.groups(), named[1]) != expected:
            wrong.append(f"{apk.name} says it is {found and found.groups()} {named and named[1]}, and should be {expected}")

    def as_live(line: str) -> str:
        return line.replace(f"{PACKAGE}.beta", PACKAGE).replace(beta_version, version)

    manifests = [ask(aapt, "dump", "xmltree", "--file", "AndroidManifest.xml", str(apk)) for apk in (live, beta)]
    wrong += [f"the manifests differ: {line}" for line in differing_lines(*manifests, as_live)]
    lists = [ask(aapt, "dump", "resources", str(apk)) for apk in (live, beta)]
    wrong += [f"the texts differ: {line}" for line in
              differing_lines(*lists, lambda line: as_live(line).replace(f'"{NAME} Beta"', f'"{NAME}"'))]

    signed = [re.findall(r"certificate SHA-256 digest: ([0-9a-f]{64})", ask(signer, "verify", "--print-certs", str(apk))) for apk in (live, beta)]
    if len(signed[0]) != 1 or signed[0] != signed[1]:
        wrong.append("the two are not signed with the same key")
    elif os.environ.get("GITHUB_REF") == "refs/heads/beta" and signed[0][0] != SIGNED_BY:
        wrong.append("the two are not signed with Ember's key, so no phone could update to them")

    for problem in wrong[:40]:
        print(f"::error::{problem}")
    if wrong:
        return 1
    with zipfile.ZipFile(live) as one:
        same = [entry for entry in one.infolist() if entry.filename not in LISTS and not ICON.match(entry.filename)]
        code = [entry for entry in same if entry.filename.endswith(".dex")]
    print(f"Ember {version} and Ember Beta {beta_version} hold the same code: {len(same)} files are the same to the last byte, "
          f"{len(code)} of them code ({sum(entry.file_size for entry in code):,} bytes). Only the name, the icon and the version's words differ.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
