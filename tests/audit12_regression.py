"""Negative controls for the read-only audit. Run after npm run build."""
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
import unittest
import zipfile

from audit12_outputs import DIST, VERSION, WORKER, check_extension, check_outputs, inventory
from store_package import compare_full, preflight


def changed(files, name, **values):
    return {**files, name: json.dumps({**json.loads(files[name]), **values}).encode()}


class Audit12(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.full = inventory(DIST / 'edge')
        cls.lite = inventory(DIST / 'lite/edge')

    def test_unpacked_version_before_missing_checksums(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'edge').mkdir()
            (root / 'edge/manifest.json').write_text('{"version":"0.8.1"}', encoding='utf-8')
            for path in (root, root / 'edge'):
                with self.assertRaisesRegex(ValueError, re.escape(f'expected {VERSION}, found 0.8.1')):
                    preflight(path)
                with self.assertRaisesRegex(ValueError, re.escape(f'expected {VERSION}, found 0.8.1')):
                    check_outputs(path)

    def test_renamed_zip_before_missing_checksums(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            with zipfile.ZipFile(root / f'Tablay-Store-Full-{VERSION}-edge.zip', 'w') as z:
                z.writestr('manifest.json', '{"version":"0.8.1"}')
            with self.assertRaisesRegex(ValueError, re.escape(f'expected {VERSION}, found 0.8.1')):
                preflight(root)

    def test_missing_or_duplicate_checksum(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            with self.assertRaisesRegex(ValueError, 'SHA256SUMS'):
                preflight(root)
            (root / 'SHA256SUMS.txt').write_text('abc  edge.zip\n' * 2, encoding='utf-8')
            with self.assertRaisesRegex(ValueError, 'duplicate'):
                preflight(root)

    def test_missing_browser_zip(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'SHA256SUMS.txt').touch()
            with self.assertRaisesRegex(ValueError, 'missing expected store ZIPs'):
                preflight(root)

    def test_browser_edition_and_permission_drift(self):
        check_extension(self.full, 'edge', 'Full')
        check_extension(self.lite, 'edge', 'Lite')
        for files, browser, edition in [
            (self.full, 'edge', 'Store'), (self.full, 'firefox', 'Full'),
            (changed(self.lite, 'manifest.json', background={'service_worker': WORKER}), 'edge', 'Lite'),
            (changed(self.full, 'manifest.json', permissions=['search', 'bookmarks']), 'edge', 'Full'),
            (changed(self.full, 'manifest.json', optional_host_permissions=['<all_urls>']), 'edge', 'Full'),
        ]:
            with self.subTest(browser=browser, edition=edition), self.assertRaises(AssertionError):
                check_extension(files, browser, edition)

    def test_stale_or_duplicate_catalog(self):
        name = 'plugin-catalog.json'
        plugins = json.loads(self.full[name])['plugins']
        with self.assertRaisesRegex(ValueError, 'plugin-catalog'):
            check_extension(changed(self.full, name, version='0.8.1'), 'edge', 'Full')
        with self.assertRaises(AssertionError):
            check_extension(changed(self.full, name, plugins=plugins + plugins[:1]), 'edge', 'Full')

    def test_missing_or_unexpected_resources(self):
        for name in ('omni/worker.js', 'launch-0.js', 'plugins/wallengine/clip.js', '16.png'):
            files = self.full.copy()
            del files[name]
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, name):
                check_extension(files, 'edge', 'Full')
        for name in ('.agents/skills/sample/SKILL.md', 'tests/fixture.json', 'debug.js', 'tools/trace.py'):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, name):
                check_extension({**self.full, name: b'synthetic'}, 'edge', 'Full')

    def test_page_cannot_whitelist_debug_script(self):
        files = {**self.lite, 'debug.js': b'/* local debugging only */'}
        files['index.html'] += b'<script src="debug.js"></script>'
        with self.assertRaisesRegex(ValueError, 'debug.js'):
            check_extension(files, 'edge', 'Lite')

    def test_same_version_different_payload(self):
        with self.assertRaisesRegex(ValueError, 'app.js'):
            compare_full({**self.full, 'app.js': b'/* different build */'}, 'edge')


if __name__ == '__main__':
    unittest.main(verbosity=2)
