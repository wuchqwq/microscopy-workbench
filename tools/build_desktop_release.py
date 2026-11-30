#!/usr/bin/env python3
"""Build, relocate, validate and archive a desktop release on its native OS."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tarfile

from prepare_desktop_runtimes import clean_env, prepare, sha256

ROOT = Path(__file__).resolve().parents[1]


def run(argv, env=None):
    print('Running: ' + json.dumps([str(x) for x in argv]), flush=True)
    subprocess.run([str(x) for x in argv], check=True, env=env or clean_env(), cwd=ROOT)


def sign_macos(app):
    # This is explicitly ad-hoc signing, not a Developer ID or notarization.
    # Retain the hardened runtime and the entitlements required by Electron.
    entitlements = ROOT / 'packaging/macos-entitlements.plist'
    magic = {b'\xcf\xfa\xed\xfe', b'\xfe\xed\xfa\xcf', b'\xce\xfa\xed\xfe', b'\xfe\xed\xfa\xce',
             b'\xca\xfe\xba\xbe', b'\xbe\xba\xfe\xca', b'\xca\xfe\xba\xbf'}
    for file in sorted(app.rglob('*')):
        if file.is_symlink() or not file.is_file():
            continue
        with file.open('rb') as handle:
            header = handle.read(4)
        if header in magic:
            run(['codesign', '--force', '--sign', '-', '--timestamp=none', '--options', 'runtime',
                 '--entitlements', entitlements, file])
    payload = app / 'Contents/Resources/app'
    manifest_file = payload / 'BUNDLE.json'
    manifest = json.loads(manifest_file.read_text())
    manifest['distribution_signing'] = {
        'kind': 'ad-hoc', 'developer_id': False, 'notarized': False,
        'note': 'Locally verifiable code integrity; no verified publisher identity or Apple notarization.'}
    manifest['post_sign_runtime_sha256'] = {
        'node': sha256(payload / 'runtimes/node/bin/node'),
        'python': sha256(payload / 'runtimes/python/bin/python3.13')}
    manifest_file.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    run(['codesign', '--force', '--deep', '--sign', '-', '--timestamp=none', '--options', 'runtime',
         '--entitlements', entitlements, app])
    run(['codesign', '--verify', '--deep', '--strict', '--verbose=2', app])


def validate_smoke_report(report, manifest, source_sha, native=True):
    if not isinstance(report, dict) or report.get('schema_version') != 1 or report.get('result') != 'PASS':
        raise ValueError('Packaged runtime evidence does not report a completed PASS')
    if (report.get('source_sha') != source_sha or manifest.get('source_commit') != source_sha or
        report.get('platform') != manifest.get('platform') or report.get('architecture') != manifest.get('architecture')):
        raise ValueError('Packaged runtime evidence has a different source or native target')
    if not isinstance(report.get('scientific'), dict) or report['scientific'].get('result') != 'PASS':
        raise ValueError('Packaged scientific round trip did not pass')
    if native and (not isinstance(report.get('native'), dict) or report['native'].get('result') != 'PASS'):
        raise ValueError('Packaged native desktop validation did not pass')
    return report


def smoke(payload, output, native=True):
    windows = sys.platform == 'win32'
    node = payload / ('runtimes/node/node.exe' if windows else 'runtimes/node/bin/node')
    env = clean_env()
    # The test and all child scientific processes must not find the build
    # runner's Node/Python installation or its installed scientific packages.
    env['PATH'] = (str(Path(os.environ['SystemRoot']) / 'System32') + os.pathsep + os.environ['SystemRoot']) if windows else '/usr/bin:/bin'
    env['MWB_RELEASE_SOURCE_SHA'] = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    args = [node, ROOT / 'tests/desktop-release-smoke.mjs', '--app', payload, '--output', output]
    if native:
        args.append('--native')
    run(args, env)
    report = output / 'report.json'
    if not report.is_file():
        raise RuntimeError('Packaged runtime test did not produce evidence')
    return validate_smoke_report(json.loads(report.read_text(encoding='utf-8')),
                                 json.loads((payload / 'BUNDLE.json').read_text(encoding='utf-8')),
                                 env['MWB_RELEASE_SOURCE_SHA'], native)


def build(target, output):
    if not output.is_absolute() or output.exists() or not output.parent.is_dir():
        raise ValueError('Select a NEW absolute release-build directory')
    output.mkdir()
    version = json.loads((ROOT / 'package.json').read_text())['version']
    release = json.loads((ROOT / 'packaging/release.json').read_text())
    if release['version'] != version or release['tag'] != 'v' + version or target not in release['targets']:
        raise ValueError('Release and application versions/targets must agree')
    prepare(target, output / 'inputs')
    inputs = json.loads((output / 'inputs/prepared.json').read_text())
    lock = json.loads((ROOT / 'packaging/runtime-lock.json').read_text())['targets'][target]
    source_sha = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    staging = output / 'staging'
    staging.mkdir()
    windows = lock['platform'] == 'win32'
    name = 'MicroscopyWorkbench' if windows else 'Microscopy Workbench.app'
    app = staging / name
    run([sys.executable, ROOT / 'tools/package_desktop.py', '--runtime', ROOT / 'dist',
         '--electron-dist', ROOT / 'desktop-runtime/node_modules/electron/dist',
         '--node-root', inputs['node_root'], '--python-root', inputs['python_root'],
         '--third-party-materials', inputs['third_party_materials'], '--source-sha', source_sha,
         '--platform', lock['platform'], '--arch', lock['arch'], '--output', app])
    if not windows:
        sign_macos(app)
    # Test the application after relocation, with spaces and non-ASCII paths.
    relocated = output / 'Relocated 应用'
    relocated.mkdir()
    app = Path(shutil.move(str(app), relocated / name))
    payload = app / ('resources/app' if windows else 'Contents/Resources/app')
    bundle_details = json.loads((payload / 'BUNDLE.json').read_text(encoding='utf-8'))
    evidence = output / 'evidence'
    evidence.mkdir()
    smoke_reports = {'relocated': smoke(payload, evidence / 'relocated')}
    if not windows:
        run(['codesign', '--verify', '--deep', '--strict', '--verbose=2', app])
    assets = output / 'assets'
    assets.mkdir()
    prefix = 'microscopy-workbench-' + version + '-' + target
    if windows:
        shutil.make_archive(str(assets / prefix), 'zip', root_dir=relocated, base_dir=name)
        # Inno Setup is part of the pinned GitHub Windows runner image.
        compiler = Path(os.environ.get('ProgramFiles(x86)', r'C:\Program Files (x86)')) / 'Inno Setup 6/ISCC.exe'
        if not compiler.is_file():
            raise RuntimeError('Inno Setup compiler is unavailable; no installer will be published')
        run([compiler, '/DAppVersion=' + version, '/DSourceRoot=' + str(app), '/DOutputRoot=' + str(assets), ROOT / 'packaging/windows.iss'])
        installer = assets / (prefix + '-setup.exe')
        installed = output / 'Installed 应用'
        run([installer, '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', '/DIR=' + str(installed),
             '/LOG=' + str(evidence / 'windows-install.log')])
        smoke_reports['installed'] = smoke(installed / 'resources/app', evidence / 'installed')
        run([installed / 'unins000.exe', '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART',
             '/LOG=' + str(evidence / 'windows-uninstall.log')])
        if (installed / 'Microscopy Workbench.exe').exists():
            raise RuntimeError('Silent uninstall did not remove the installed executable')
    else:
        image_root = output / 'disk-image'
        image_root.mkdir()
        shutil.move(str(app), image_root / name)
        (image_root / 'Applications').symlink_to('/Applications')
        shutil.copy2(ROOT / 'docs/DESKTOP_RELEASE.md', image_root / 'README.md')
        dmg = assets / (prefix + '.dmg')
        run(['hdiutil', 'create', '-volname', 'Microscopy Workbench ' + version, '-srcfolder', image_root,
             '-ov', '-format', 'UDZO', dmg])
        run(['hdiutil', 'verify', dmg])
        mount = output / 'Mounted 应用'
        mount.mkdir()
        run(['hdiutil', 'attach', '-readonly', '-nobrowse', '-mountpoint', mount, dmg])
        try:
            run(['codesign', '--verify', '--deep', '--strict', '--verbose=2', mount / name])
            # Exercise the exact immutable filesystem shipped in the DMG.
            smoke_reports['disk_image'] = smoke(mount / name / 'Contents/Resources/app', evidence / 'disk-image')
        finally:
            run(['hdiutil', 'detach', mount])
    # Matching source archives remain available beside the binary assets even
    # though the distribution also retains license/source materials internally.
    source_archive = assets / (prefix + '-sources.tar.gz')
    with tarfile.open(source_archive, 'w:gz') as archive:
        archive.add(inputs['third_party_materials'], arcname='third-party-sources')
        archive.add(ROOT / 'requirements-desktop.txt', arcname='requirements-desktop.txt')
        archive.add(ROOT / 'packaging/runtime-lock.json', arcname='runtime-lock.json')
    summary = {
        'schema_version': 1, 'result': 'PASS', 'version': version, 'target': target, 'source_sha': source_sha,
        'native_runner': {'platform': sys.platform, 'architecture': lock['arch'], 'os_version': platform.platform()},
        'components': {'electron': bundle_details['electron_version'], 'node': bundle_details['runtimes']['node'],
                       'python': bundle_details['runtimes']['python']},
        'checks': ['relocated bundled Node/Python', 'packaged native Electron', 'scientific save/reopen/export',
                   'installed Windows runtime and uninstall' if windows else 'read-only disk image and code integrity'],
        'publisher_signing': 'unsigned' if windows else 'ad-hoc; no Developer ID or notarization',
        'smoke_reports': smoke_reports,
        'not_tested': ['real-specimen accuracy', 'every supported consumer OS version', 'third-party computer installation'],
        'assets': [{'name': file.name, 'size': file.stat().st_size, 'sha256': sha256(file)} for file in sorted(assets.iterdir())]
    }
    (assets / (prefix + '-evidence.json')).write_text(json.dumps(summary, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(summary, indent=2), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=['macos-arm64', 'macos-x64', 'windows-x64'], required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    build(args.target, args.output)
