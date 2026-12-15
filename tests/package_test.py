import hashlib
import json
import shutil
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from package_theme import ROOT, build


class PackageTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name) / "test checkout"
        self.theme = self.root / "theme"
        shutil.copytree(ROOT / "theme", self.theme, symlinks=True)
        for name in ("LICENSE", "package.json", "package-lock.json"):
            shutil.copy(ROOT / name, self.root)

    def test_rebuild(self):
        archive = build(self.root)
        first = archive.read_bytes()
        self.assertEqual(first, build(self.root).read_bytes())
        self.assertEqual(archive.with_suffix(".zip.sha256").read_text(),
                         f"{hashlib.sha256(first).hexdigest()}  {archive.name}\n")
        with zipfile.ZipFile(archive) as z:
            z.extractall(self.root / "installed")
        folder = self.root / "installed/Aurora"
        for f in self.theme.rglob("*"):
            if f.is_file():
                self.assertEqual((folder / f.relative_to(self.theme)).read_bytes(), f.read_bytes())
        self.assertEqual((folder / "LICENSE").read_bytes(), (ROOT / "LICENSE").read_bytes())

    def test_reject_extra_files(self):
        (self.theme / ".hidden").touch()
        self.assertRaises(ValueError, build, self.root)

    def test_reject_symlink(self):
        f = self.theme / "aurora.js"
        f.unlink()
        f.symlink_to(ROOT / "theme/aurora.js")
        self.assertRaises(ValueError, build, self.root)

    def test_reject_bad_manifest(self):
        path = self.theme / "metadata.json"
        meta = json.loads(path.read_bytes())
        for key, value in (("version", "0.0.0"), ("files", ["../outside"]), ("files", ["/absolute"])):
            path.write_text(json.dumps({**meta, key: value}))
            self.assertRaises(ValueError, build, self.root)


if __name__ == "__main__":
    unittest.main()
