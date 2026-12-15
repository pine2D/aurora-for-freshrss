"""Build a reproducible install archive from the reviewed runtime file list."""
import hashlib
import json
import re
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = """
00-layers.css
01-mechanics.css
02-tokens.css
03-base-layout.css
04-components.css
05-views.css
06-enhancements.css
aurora.js
""".split()
ICONS = """
FreshRSS-logo.svg add.svg all.svg bookmark-add.svg bookmark-tag.svg category.svg
close.svg configure.svg debug.svg down.svg error.svg favorite.svg help.svg
icon.svg important.svg key.svg label.svg link.svg login.svg logout.svg look.svg
next.svg non-starred.svg notice.svg opml-dyn.svg prev.svg read.svg refresh.svg
rss.svg search.svg share.svg sort-down.svg sort-up.svg starred.svg stats.svg
tag.svg unread.svg up.svg view-global.svg view-normal.svg view-reader.svg
warning.svg
""".split()


def build(root):
    theme = root / "theme"
    expected = set(ASSETS + ["metadata.json", "thumbs/original.png", "icons/LICENSE"])
    expected.update("icons/" + icon for icon in ICONS)
    files = {}
    for path in [theme, *theme.rglob("*")]:
        rel = path.relative_to(theme).as_posix()
        if path.is_symlink():
            raise ValueError(f"Unexpected symlink: {rel}")
        if path.is_dir() and rel in {".", "thumbs", "icons"}:
            continue
        if rel not in expected or not path.is_file():
            raise ValueError(f"Unexpected theme entry: {rel}")
        files[rel] = path.read_bytes()
    if expected != files.keys():
        raise ValueError(f"Missing assets: {sorted(expected - files.keys())}")
    for name in ("LICENSE", "package.json", "package-lock.json"):
        if (root / name).is_symlink() or not (root / name).is_file():
            raise ValueError(f"Expected regular file: {name}")
    files["LICENSE"] = (root / "LICENSE").read_bytes()
    meta = json.loads(files["metadata.json"])
    lock = json.loads((root / "package-lock.json").read_bytes())
    package = json.loads((root / "package.json").read_bytes())
    version = meta["version"]
    if meta["name"] != "Aurora" or meta["files"] != ASSETS:
        raise ValueError("Unexpected theme name or runtime manifest")
    if not re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", version) or not (
        version == package["version"] == lock["version"] == lock["packages"][""]["version"]
    ):
        raise ValueError("Expected matching release versions")

    out = root / "dist"
    if out.is_symlink():
        raise ValueError("Refusing symlinked output directory")
    out.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as folder:
        archive = Path(folder) / f"Aurora-{version}.zip"
        with zipfile.ZipFile(archive, "x") as z:
            for name, data in sorted(files.items()):
                item = zipfile.ZipInfo("Aurora/" + name, (2000, 1, 1, 0, 0, 0))
                item.create_system = 3
                item.external_attr = 0o100644 << 16
                z.writestr(item, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        with zipfile.ZipFile(archive) as z:
            if z.testzip() or z.namelist() != ["Aurora/" + n for n in sorted(files)]:
                raise ValueError("Archive validation failed")
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        checksum = archive.with_suffix(".zip.sha256")
        checksum.write_text(f"{digest}  {archive.name}\n", encoding="ascii")
        archive.replace(out / archive.name)
        checksum.replace(out / checksum.name)
        return out / archive.name


if __name__ == "__main__":
    print(build(ROOT))
