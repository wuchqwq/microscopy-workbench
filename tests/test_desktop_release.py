"""Release gates: tamper refusal, exact provenance, safe extraction and publishing."""
import hashlib
import importlib.util
import io
import json
import os
from contextlib import redirect_stdout
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
RELEASE = json.loads((ROOT / 'packaging/release.json').read_text(encoding='utf-8'))
VERSION = RELEASE['version']
TAG = RELEASE['tag']


def module(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'tools' / (name + '.py'))
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


prepare = module('prepare_desktop_runtimes')
publish = module('publish_desktop_release')
sys.modules['prepare_desktop_runtimes'] = prepare
sys.modules['desktop_windows_branding'] = module('desktop_windows_branding')
build = module('build_desktop_release')


class ReleaseApi:
    """GitHub contract: pending-tag drafts exist by ID, never at REST /tags/."""

    def __init__(self, sha, draft=None):
        self.sha = sha
        self.calls = []
        self.release = self.record(draft) if draft is not None else None
        self.tag_sha = sha if draft is False else None

    def record(self, draft):
        return {'id': 314, 'tag_name': TAG, 'target_commitish': self.sha,
                'draft': draft, 'prerelease': False, 'assets': [],
                'html_url': f'https://github.com/wuchqwq/microscopy-workbench/releases/tag/{TAG}'}

    @staticmethod
    def asset(file):
        return {'name': file.name, 'size': file.stat().st_size,
                'digest': 'sha256:' + hashlib.sha256(file.read_bytes()).hexdigest()}

    def __call__(self, args, allow_missing=False):
        self.calls.append(args)
        if args[:2] == ['api', 'graphql']:
            assert any('release(tagName:$tag){databaseId}' in arg for arg in args)
            assert f'tag={TAG}' in args
            result = {'databaseId': self.release['id']} if self.release else None
            return json.dumps({'data': {'repository': {'release': result}}})
        if args[0] == 'api':
            route = args[1]
            if route.endswith('/check-runs?per_page=100'):
                assert '/commits/' + self.sha + '/' in route
                return json.dumps({'check_runs': [
                    {'id': 1, 'name': 'CI scope gate', 'status': 'completed', 'conclusion': 'success'},
                    {'id': 2, 'name': 'F3b scope gate', 'status': 'completed', 'conclusion': 'success'}]})
            if route.endswith(f'/git/ref/tags/{TAG}'):
                if self.tag_sha is not None:
                    return json.dumps({'object': {'type': 'commit', 'sha': self.tag_sha}})
                assert allow_missing
                return None
            if route.endswith('/releases/314'):
                assert self.release is not None
                return json.dumps(self.release)
            if route.endswith(f'/releases/tags/{TAG}'):
                if self.release is None or self.release['draft']:
                    if allow_missing:
                        return None
                    raise AssertionError('A pending-tag draft is not visible at the published REST endpoint')
                return json.dumps(self.release)
        if args[:2] == ['release', 'create']:
            assert self.release is None and '--draft' in args
            assert args[args.index('--target') + 1] == self.sha
            self.release = self.record(True)
            return self.release['html_url']
        if args[:2] == ['release', 'upload']:
            assert self.release is not None and self.release['draft']
            assert '--clobber' not in args
            file = Path(args[3])
            assert file.name not in {asset['name'] for asset in self.release['assets']}
            self.release['assets'].append(self.asset(file))
            return ''
        if args[:2] == ['release', 'edit']:
            assert self.release is not None and self.release['draft']
            assert '--draft=false' in args
            self.release['draft'] = False
            self.tag_sha = self.sha
            return ''
        raise AssertionError('Unexpected GitHub call: ' + repr(args))


class DesktopReleaseTests(unittest.TestCase):
    @unittest.skipUnless(sys.platform == 'win32', 'Actual Windows PowerShell Authenticode boundary')
    def test_windows_powershell_reads_one_and_multiple_unsigned_files_individually(self):
        # These scripts are only inspected, never executed. This exercises the
        # real Windows PowerShell 5.1 JSON/array boundary before large packaging.
        with tempfile.TemporaryDirectory(prefix='signature 中文 ') as tmp:
            files = [Path(tmp) / name for name in ('first file.ps1', 'second file.ps1')]
            for file in files:
                file.write_text('# Unsigned release-validator fixture; never execute.\n', encoding='utf-8')
            for selected in (files[:1], files):
                with self.subTest(file_count=len(selected)):
                    self.assertEqual(build.verify_unsigned_windows_files(selected),
                                     [{'path': str(file), 'status': 'NotSigned', 'signer': None} for file in selected])

    def assets(self, directory, sha='a' * 40):
        for target in publish.TARGETS:
            prefix = f'microscopy-workbench-{VERSION}-' + target
            names = [prefix + '-sources.tar.gz']
            names += [prefix + '-setup.exe', prefix + '.zip'] if target == 'windows-x64' else [prefix + '.dmg']
            records = []
            for name in names:
                data = ('fixture ' + name).encode()
                (directory / name).write_bytes(data)
                records.append({'name': name, 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
            (directory / (prefix + '-evidence.json')).write_text(json.dumps({
                'schema_version': 1, 'result': 'PASS', 'version': VERSION, 'target': target, 'source_sha': sha, 'assets': records}))

    def test_unsigned_windows_check_requires_exact_files_without_an_invalid_or_unexpected_signature(self):
        files = [Path('C:/Release 应用/Microscopy Workbench.exe'), Path('C:/Release 应用/unins000.exe')]
        records = [{'path': str(file), 'status': 'NotSigned', 'signer': None} for file in files]

        def result(value):
            return subprocess.CompletedProcess([], 0, '\ufeff' + json.dumps(value, ensure_ascii=False), '')

        with patch.dict(os.environ, {'SystemRoot': 'C:/Windows'}), patch.object(build.subprocess, 'run', return_value=result(records)) as run:
            self.assertEqual(build.verify_unsigned_windows_files(files), records)
            command = run.call_args.args[0]
            options = run.call_args.kwargs
            self.assertEqual(Path(command[0]), Path('C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'))
            self.assertIn('-NoProfile', command)
            self.assertIn('-NonInteractive', command)
            self.assertTrue(options['check'])
            self.assertEqual(json.loads(options['env']['MWB_RELEASE_SIGNATURE_FILES']), [str(file) for file in files])
            self.assertTrue(all(str(file) not in command[-1] for file in files))

        invalid = {
            'hash mismatch': [{**records[0], 'status': 'HashMismatch'}, records[1]],
            'unexpected signer': [{**records[0], 'signer': 'CN=Unreviewed publisher'}, records[1]],
            'unexpected signed status': [{**records[0], 'status': 'Valid'}, records[1]],
            'missing record': records[:1],
            'extra record': records + [records[0]],
            'foreign path': [{**records[0], 'path': 'C:/Other/unrelated.exe'}, records[1]],
            'duplicate path': [records[0], records[0]],
            'object instead of array': records[0],
        }
        for description, value in invalid.items():
            with self.subTest(case=description), patch.dict(os.environ, {'SystemRoot': 'C:/Windows'}), patch.object(build.subprocess, 'run', return_value=result(value)):
                with self.assertRaisesRegex(ValueError, 'NotSigned Authenticode state'):
                    build.verify_unsigned_windows_files(files)

    def test_empty_missing_duplicate_and_foreign_asset_evidence_is_refused(self):
        for change in ('empty', 'missing', 'duplicate', 'foreign'):
            with self.subTest(change=change), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                self.assets(root)
                file = root / f'microscopy-workbench-{VERSION}-windows-x64-evidence.json'
                report = json.loads(file.read_text())
                if change == 'empty':
                    report['assets'] = []
                elif change == 'missing':
                    report['assets'].pop()
                elif change == 'duplicate':
                    report['assets'][1] = report['assets'][0]
                else:
                    report['assets'][1]['name'] = f'microscopy-workbench-{VERSION}-macos-arm64.dmg'
                file.write_text(json.dumps(report))
                with self.assertRaisesRegex(ValueError, 'asset evidence'):
                    publish.validate_assets(root, VERSION, 'a' * 40)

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
            files = publish.validate_assets(root, VERSION, 'a' * 40)
            self.assertEqual(len(files), 8)
            for line in (root / 'SHA256SUMS.txt').read_text().splitlines():
                digest, name = line.split('  ')
                self.assertEqual(digest, hashlib.sha256((root / name).read_bytes()).hexdigest())

    def test_tampered_binary_blocks_publication(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assets(root)
            (root / f'microscopy-workbench-{VERSION}-windows-x64-setup.exe').write_bytes(b'different')
            with self.assertRaisesRegex(ValueError, 'no longer matches'):
                publish.validate_assets(root, VERSION, 'a' * 40)
            self.assertFalse((root / 'SHA256SUMS.txt').exists())

    def test_other_commit_and_unexpected_assets_are_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assets(root)
            with self.assertRaisesRegex(ValueError, 'mismatched'):
                publish.validate_assets(root, VERSION, 'b' * 40)
            (root / 'unreviewed.exe').write_bytes(b'extra')
            with self.assertRaisesRegex(ValueError, 'Unexpected or missing'):
                publish.validate_assets(root, VERSION, 'a' * 40)

    def test_missing_platform_cannot_publish(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            self.assets(root)
            (root / f'microscopy-workbench-{VERSION}-macos-arm64.dmg').unlink()
            with self.assertRaisesRegex(ValueError, 'no longer matches'):
                publish.validate_assets(root, VERSION, 'a' * 40)

    def test_non_main_context_cannot_call_github(self):
        with patch.dict(os.environ, {'GITHUB_REF': 'refs/pull/148/merge', 'GITHUB_REPOSITORY': 'wuchqwq/microscopy-workbench'}, clear=True), patch.object(publish, 'gh') as gh:
            with self.assertRaisesRegex(ValueError, 'restricted'):
                publish.publish(Path('unused'), 'wuchqwq/microscopy-workbench', 'a' * 40)
            gh.assert_not_called()

    def test_new_draft_is_read_by_id_and_all_assets_verified_before_publication(self):
        sha = 'a' * 40
        remote = ReleaseApi(sha)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / 'assets'
            root.mkdir()
            self.assets(root, sha)
            env = {'GITHUB_REF': 'refs/heads/main', 'GITHUB_REPOSITORY': 'wuchqwq/microscopy-workbench', 'GITHUB_SHA': sha}
            with patch.dict(os.environ, env, clear=True), patch.object(publish, 'gh', side_effect=remote), redirect_stdout(io.StringIO()):
                publish.publish(root, env['GITHUB_REPOSITORY'], sha)
            self.assertFalse(remote.release['draft'])
            self.assertEqual(len(remote.release['assets']), 8)
            self.assertEqual(sum(call[:2] == ['release', 'create'] for call in remote.calls), 1)
            published_lookup = next(i for i, call in enumerate(remote.calls) if call[:2] == ['api', f'repos/wuchqwq/microscopy-workbench/releases/tags/{TAG}'])
            publish_call = next(i for i, call in enumerate(remote.calls) if call[:2] == ['release', 'edit'])
            self.assertGreater(published_lookup, publish_call)
            self.assertEqual(remote.calls[publish_call - 1], ['api', 'repos/wuchqwq/microscopy-workbench/releases/314'])

    def test_same_commit_pending_tag_draft_resumes_without_reuploading_an_existing_asset(self):
        sha = 'a' * 40
        remote = ReleaseApi(sha, draft=True)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / 'assets'
            root.mkdir()
            self.assets(root, sha)
            retained = f'microscopy-workbench-{VERSION}-macos-arm64.dmg'
            remote.release['assets'] = [remote.asset(root / retained)]
            env = {'GITHUB_REF': 'refs/heads/main', 'GITHUB_REPOSITORY': 'wuchqwq/microscopy-workbench', 'GITHUB_SHA': sha}
            with patch.dict(os.environ, env, clear=True), patch.object(publish, 'gh', side_effect=remote), redirect_stdout(io.StringIO()):
                publish.publish(root, env['GITHUB_REPOSITORY'], sha)
            self.assertFalse(any(call[:2] == ['release', 'create'] for call in remote.calls))
            uploads = [Path(call[3]).name for call in remote.calls if call[:2] == ['release', 'upload']]
            self.assertEqual(len(uploads), 7)
            self.assertNotIn(retained, uploads)
            self.assertFalse(remote.release['draft'])

    def test_existing_public_release_or_foreign_commit_draft_is_never_mutated(self):
        sha = 'a' * 40
        for draft in (False, True):
            with self.subTest(draft=draft), tempfile.TemporaryDirectory() as tmp:
                remote = ReleaseApi(sha, draft=draft)
                if draft:
                    remote.release['target_commitish'] = 'b' * 40
                root = Path(tmp)
                self.assets(root, sha)
                env = {'GITHUB_REF': 'refs/heads/main', 'GITHUB_REPOSITORY': 'wuchqwq/microscopy-workbench', 'GITHUB_SHA': sha}
                with patch.dict(os.environ, env, clear=True), patch.object(publish, 'gh', side_effect=remote):
                    with self.assertRaisesRegex(ValueError, 'exact verified commit' if draft else 'already public'):
                        publish.publish(root, env['GITHUB_REPOSITORY'], sha)
                self.assertFalse(any(call[0] == 'release' for call in remote.calls))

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
