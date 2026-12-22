#!/usr/bin/env python3
"""Build the update.json manifest the Android app polls for release updates.

Usage: python3 scripts/make-update-json.py [apk-path] [out-path]
Reads the latest version + notes from version.json (repo root) and writes
update.json next to the APK with its SHA-256 so the app can verify the
download before opening the Android installer.
"""
import hashlib
import json
import pathlib
import sys

REPO = "adityapandit-bit/note-pad-pro-"


def main():
    apk_path = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "NotePad-Pro.apk")
    out_path = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else "update.json")

    version_data = json.loads(pathlib.Path("version.json").read_text())
    latest = version_data["latest"]
    notes = version_data["releases"][latest]["notes"]

    digest = hashlib.sha256()
    with apk_path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)

    manifest = {
        "latest": latest,
        "version": latest,
        "force": bool(version_data.get("force", False)),
        "apkUrl": f"https://github.com/{REPO}/releases/download/v{latest}/NotePad-Pro.apk",
        "sha256": digest.hexdigest(),
        "size": apk_path.stat().st_size,
        "notes": notes,
        "releases": version_data["releases"],
    }
    out_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print(f"update.json written for v{latest} (apk sha256 {manifest['sha256']})")


if __name__ == "__main__":
    main()
