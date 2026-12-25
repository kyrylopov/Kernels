"""Exercise the same freshness check used by main.py, without touching the actual build."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts import build


class LaunchTests(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        dist = root / "dist"
        dist.mkdir()
        (root / "src").mkdir()
        self.source = root / "src/App.tsx"
        self.source.write_text("export const value = 1")
        self.script = dist / "app.js"
        self.script.write_text("original")
        (dist / "index.html").write_text("<script src='app.js'></script>")
        self.enterContext(patch.multiple(build, FRONTEND=root, DIST=dist, STAMP=dist / ".build.json"))
        self.rebuild = self.enterContext(patch.object(build, "build"))
        build.STAMP.write_text(json.dumps({"source":build.source_hash(),"output":build.output_hash()}))

    def test_unchanged_build_skips_node(self):
        build.ensure_current()
        self.rebuild.assert_not_called()

    def test_changed_source_rebuilds(self):
        self.source.write_text("export const value = 2")
        build.ensure_current()
        self.rebuild.assert_called_once()

    def test_missing_asset_rebuilds(self):
        self.script.unlink()
        build.ensure_current()
        self.rebuild.assert_called_once()
