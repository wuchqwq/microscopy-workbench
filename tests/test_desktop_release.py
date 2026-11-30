"""Release gates: tamper refusal, exact provenance, safe extraction and publishing."""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'tools' / (name + '.py'))
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


prepare = module('prepare_desktop_runtimes')
publish = module('publish_desktop_release')
sys.modules['prepare_desktop_runtimes'] = prepare
build = module('build_desktop_release')


class DesktopReleaseTests(unittest.TestCase):
    def assets(self, directory, sha='a' * 40):
        for target in publish.TARGETS:
            prefix = 'microscopy-workbench-0.2.0-' + target
            names = [prefix + '-sources.tar.gz']
            names += [prefix + '-setup.exe', prefix + '.zip'] if target == 'windows-x64' else [prefix + '.dmg']
            records = []
            for name in names:
                data = ('fixture ' + name).encode()
                (directory / name).write_bytes(data)
                records.append({'name': name, 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
            (directory / (prefix + '-evidence.json')).write_text(json.dumps({
                'schema_version': 1, 'result': 'PASS', 'version': '0.2.0', 'target': target, 'source_sha': sha, 'assets': records}))

    def test_empty_missing_duplicate_and_foreign_asset_evidence_is_refused(self):
        for change in ('empty', 'missing', 'duplicate', 'foreign'):
            with self.subTest(change=change), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                self.assets(root)
                file = root / 'microscopy-workbench-0.2.0-windows-x64-evidence.json'
                report = json.loads(file.read_text())
                if change == 'empty':
                    report['assets'] = []
                elif change == 'missing':
                    report['assets'].pop()
                elif change == 'duplicate':
                    report['assets'][1] = report['assets'][0]
                else:
                    report['assets'][1]['name'] = 'microscopy-workbench-0.2.0-macos-arm64.dmg'
                file.write_text(json.dumps(report))
                with self.assertRaisesRegex(ValueError, 'asset evidence'):
                    publish.validate_assets(root, '0.2.0', 'a' * 40)

    def test_smoke_must_prove_science_and_native_on_the_same_commit_and_target(self):
        report = {'schema_version': 1, 'result': 'PASS', 'source_sha': 'a' * 40,
                  'platform': 'darwin', 'architecture': 'arm64', 'scientific': {'result': 'PASS'}, 'native': {'result': 'PASS'}}
        manifest = {'source_commit': 'a' * 40, 'platform': 'darwin', 'architecture': 'arm64'}
        self.assertEqual(build.validate_smoke_report(report, manifest, 'a' * 40), report)
        for key, value in (('result', 'SKIP'), ('source_sha', 'b' * 40), ('platform', 'win32'),
                           ('architecture', 'x64'), ('native', {'result': 'NOT_TESTED'}), ('scientific', {})):
            with self.subTest(key=key), self.assertRaises(ValueError):
                build.validate_smoke_report({**report, key: value}, manifest, 'a' * 40)

    def test_all_platforms_required_and_checksum_matches_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assets(root)
            files = publish.validate_assets(root, '0.2.0', 'a' * 40)
            self.assertEqual(len(files), 8)
            for line in (root / 'SHA256SUMS.txt').read_text().splitlines():
                digest, name = line.split('  ')
                self.assertEqual(digest, hashlib.sha256((root / name).read_bytes()).hexdigest())

    def test_tampered_binary_blocks_publication(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assets(root)
            (root / 'microscopy-workbench-0.2.0-windows-x64-setup.exe').write_bytes(b'different')
            with self.assertRaisesRegex(ValueError, 'no longer matches'):
                publish.validate_assets(root, '0.2.0', 'a' * 40)
            self.assertFalse((root / 'SHA256SUMS.txt').exists())

    def test_other_commit_and_unexpected_assets_are_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assets(root)
            with self.assertRaisesRegex(ValueError, 'mismatched'):
                publish.validate_assets(root, '0.2.0', 'b' * 40)
            (root / 'unreviewed.exe').write_bytes(b'extra')
            with self.assertRaisesRegex(ValueError, 'Unexpected or missing'):
                publish.validate_assets(root, '0.2.0', 'a' * 40)

    def test_missing_platform_cannot_publish(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assets(root)
            (root / 'microscopy-workbench-0.2.0-macos-arm64.dmg').unlink()
            with self.assertRaisesRegex(ValueError, 'no longer matches'):
                publish.validate_assets(root, '0.2.0', 'a' * 40)

    def test_non_main_context_cannot_call_github(self):
        with patch.dict(os.environ, {'GITHUB_REF': 'refs/pull/148/merge', 'GITHUB_REPOSITORY': 'wuchqwq/microscopy-workbench'}, clear=True), patch.object(publish, 'gh') as gh:
            with self.assertRaisesRegex(ValueError, 'restricted'):
                publish.publish(Path('unused'), 'wuchqwq/microscopy-workbench', 'a' * 40)
            gh.assert_not_called()

    def test_newest_exact_commit_check_wins_and_failure_is_fatal(self):
        rows = {'check_runs': [
            {'id': 3, 'name': 'CI scope gate', 'status': 'completed', 'conclusion': 'success'},
            {'id': 1, 'name': 'CI scope gate', 'status': 'completed', 'conclusion': 'failure'},
            {'id': 2, 'name': 'F3b scope gate', 'status': 'completed', 'conclusion': 'success'}]}
        with patch.object(publish, 'api', return_value=rows) as api:
            publish.wait_main_checks('wuchqwq/microscopy-workbench', 'a' * 40)
            self.assertIn('a' * 40, api.call_args.args[0])
        rows['check_runs'][0]['conclusion'] = 'failure'
        with patch.object(publish, 'api', return_value=rows), self.assertRaisesRegex(RuntimeError, 'did not pass'):
            publish.wait_main_checks('wuchqwq/microscopy-workbench', 'a' * 40)

    def test_relative_notes_links_are_usable_on_release_page(self):
        notes = '[Guide](DESKTOP_RELEASE.md#open) [Root](../README.md) [Site](https://example.test/) [Anchor](#same)'
        result = publish.notes_for_release(notes, 'wuchqwq/microscopy-workbench', 'v0.2.0', 'a' * 40)
        self.assertIn('/blob/v0.2.0/docs/DESKTOP_RELEASE.md#open', result)
        self.assertIn('/blob/v0.2.0/README.md', result)
        self.assertIn('[Site](https://example.test/)', result)
        self.assertIn('[Anchor](#same)', result)
        self.assertIn('/commit/' + 'a' * 40, result)

    def test_zip_traversal_and_links_are_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in ('../escape', '/absolute', 'C:/absolute'):
                archive = root / 'input.zip'
                with zipfile.ZipFile(archive, 'w') as z:
                    z.writestr(name, 'bad')
                with self.assertRaises(ValueError):
                    prepare.extract(archive, root / ('out-' + str(len(list(root.iterdir())))))
            archive = root / 'linked.zip'
            entry = zipfile.ZipInfo('linked')
            entry.external_attr = 0o120777 << 16
            with zipfile.ZipFile(archive, 'w') as z:
                z.writestr(entry, '/outside')
            with self.assertRaisesRegex(ValueError, 'Linked'):
                prepare.extract(archive, root / 'linked-out')
            self.assertFalse((root.parent / 'escape').exists())

    def test_tar_escape_is_rejected_before_external_write(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            archive = root / 'input.tar.gz'
            with tarfile.open(archive, 'w:gz') as tar:
                member = tarfile.TarInfo('../escape')
                member.size = 3
                tar.addfile(member, io.BytesIO(b'bad'))
            with self.assertRaises(tarfile.FilterError):
                prepare.extract(archive, root / 'extracted')
            self.assertFalse((root / 'escape').exists())

    def test_download_checksum_precedes_extraction(self):
        with tempfile.TemporaryDirectory() as tmp:
            destination = Path(tmp) / 'runtime.tar.gz'
            with patch.object(prepare.urllib.request, 'urlopen', return_value=io.BytesIO(b'wrong content')):
                with self.assertRaisesRegex(ValueError, 'SHA256 mismatch'):
                    prepare.download('https://example.test/runtime.tar.gz', destination, 'a' * 64)
            self.assertFalse(destination.exists())

    def test_runtime_lock_and_release_versions_match(self):
        lock = json.loads((ROOT / 'packaging/runtime-lock.json').read_text())
        release = json.loads((ROOT / 'packaging/release.json').read_text())
        package = json.loads((ROOT / 'package.json').read_text())
        self.assertEqual(release['version'], package['version'])
        self.assertEqual(release['tag'], 'v' + package['version'])
        self.assertEqual(set(lock['targets']), set(release['targets']))
        for target in lock['targets'].values():
            for runtime in ('node', 'python'):
                self.assertRegex(target[runtime]['sha256'], r'^[a-f0-9]{64}$')
                self.assertTrue(target[runtime]['url'].startswith('https://'))


if __name__ == '__main__':
    unittest.main(verbosity=2)
