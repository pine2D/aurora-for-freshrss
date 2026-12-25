import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from package_theme import ROOT, build, sync_rtl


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
                original = f.with_name(f.name.replace(".rtl.css", ".css"))
                self.assertEqual((folder / f.relative_to(self.theme)).read_bytes(), original.read_bytes())
        self.assertEqual((folder / "LICENSE").read_bytes(), (ROOT / "LICENSE").read_bytes())

    @unittest.skipUnless((ROOT / ".git").exists(), "needs a Git checkout")
    def test_checkout_preserves_rtl_bytes(self):
        # FreshRSS source imports depend on exact CSS bytes, including line endings.
        for path in ("theme/00-layers.css", "theme/00-layers.rtl.css"):
            blob = subprocess.check_output(["git", "cat-file", "blob", ":" + path], cwd=ROOT)
            checkout = subprocess.check_output(
                ["git", "-c", "core.autocrlf=true", "cat-file", "--filters", ":" + path], cwd=ROOT)
            self.assertEqual(checkout, blob, path)

    def test_rtl_cache_and_archive(self):
        def styles():
            with zipfile.ZipFile(build(self.root)) as z:
                return {name: z.getinfo(name).date_time for name in z.namelist() if name.endswith(".css")}

        before = styles()
        self.assertEqual(sum(name.endswith(".rtl.css") for name in before), 7)
        base = self.theme / "04-components.css"
        rtl = self.theme / "04-components.rtl.css"
        old = rtl.read_bytes()
        base.write_bytes(base.read_bytes() + b"\n/* updated */\n")
        self.assertRaisesRegex(ValueError, "Stale", build, self.root)
        sync_rtl(self.theme)
        self.assertNotEqual(old, rtl.read_bytes())
        after = styles()
        changed = {name for name in before if before[name] != after[name]}
        self.assertEqual(changed, {"Aurora/04-components.css", "Aurora/04-components.rtl.css"})
        rtl.unlink()
        self.assertRaisesRegex(ValueError, "Missing", build, self.root)
        rtl.symlink_to(base)
        self.assertRaisesRegex(ValueError, "symlink", sync_rtl, self.theme)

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
