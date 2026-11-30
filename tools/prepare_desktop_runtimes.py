#!/usr/bin/env python3
"""Prepare explicit, checksum-locked build inputs; never run on app startup."""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.parse
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def sha256(file):
    with Path(file).open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


def download(url, destination, expected=None):
    if urllib.parse.urlsplit(url).scheme != 'https':
        raise ValueError('Build inputs require HTTPS')
    destination = Path(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)
    partial = destination.with_name(destination.name + '.partial')
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, headers={'User-Agent': 'microscopy-workbench-release/0.2'})
            with urllib.request.urlopen(request, timeout=90) as response, partial.open('wb') as output:
                shutil.copyfileobj(response, output, length=1024 * 1024)
            actual = sha256(partial)
            if expected is not None and actual != expected:
                raise ValueError('SHA256 mismatch: ' + destination.name)
            partial.replace(destination)
            return actual
        except (OSError, TimeoutError):
            partial.unlink(missing_ok=True)
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def extract(archive, destination):
    destination = Path(destination)
    destination.mkdir(parents=True, exist_ok=False)
    if zipfile.is_zipfile(archive):
        with zipfile.ZipFile(archive) as source:
            for entry in source.infolist():
                name = entry.filename.replace('\\', '/')
                if name.startswith('/') or re.match(r'^[A-Za-z]:', name) or '..' in Path(name).parts:
                    raise ValueError('Archive member escapes output')
                if (entry.external_attr >> 16) & 0o170000 == 0o120000:
                    raise ValueError('Linked ZIP member is not a standalone runtime file')
            source.extractall(destination)
    else:
        with tarfile.open(archive) as source:
            source.extractall(destination, filter='data')


def clean_env():
    result = {k: v for k, v in os.environ.items() if k not in {'PYTHONPATH', 'PYTHONHOME', 'VIRTUAL_ENV'}}
    result.update(PYTHONNOUSERSITE='1', PYTHONDONTWRITEBYTECODE='1', PIP_DISABLE_PIP_VERSION_CHECK='1')
    return result


def run(argv, env=None):
    subprocess.run([str(x) for x in argv], check=True, env=env or clean_env())


def collect_sources(python, destination):
    """Retain exact upstream sdists without executing their build systems."""
    destination.mkdir()
    code = ('import importlib.metadata as m,json; '
            'print(json.dumps(sorted([{"name":d.metadata["Name"],"version":d.version,'
            '"license_expression":d.metadata.get("License-Expression"),'
            '"license":d.metadata.get("License"),'
            '"project_urls":d.metadata.get_all("Project-URL") or []}'
            ' for d in m.distributions()],key=lambda x:x["name"].lower())))')
    installed = json.loads(subprocess.check_output([str(python), '-I', '-c', code], env=clean_env(), text=True))

    def collect(distribution):
        name, version = distribution['name'], distribution['version']
        url = 'https://pypi.org/pypi/' + urllib.parse.quote(name, safe='') + '/' + urllib.parse.quote(version, safe='') + '/json'
        request = urllib.request.Request(url, headers={'User-Agent': 'microscopy-workbench-release/0.2'})
        with urllib.request.urlopen(request, timeout=60) as response:
            record = json.load(response)
        candidates = [entry for entry in record['urls'] if entry['packagetype'] == 'sdist']
        if not candidates:
            overrides = json.loads((ROOT / 'packaging/python-source-overrides.json').read_text())
            override = overrides.get(name.lower() + '==' + version)
            if override is None:
                raise ValueError('No corresponding source archive for ' + name + '==' + version)
            entry = {'filename': override['filename'], 'url': override['url'], 'digests': {'sha256': override['sha256']}}
        else:
            entry = sorted(candidates, key=lambda item: item['filename'])[0]
        if Path(entry['filename']).name != entry['filename']:
            raise ValueError('Invalid upstream source filename')
        archive = destination / entry['filename']
        digest = download(entry['url'], archive, entry['digests']['sha256'])
        print('Retained source: ' + name + '==' + version, flush=True)
        return {**distribution, 'source_file': archive.name, 'source_url': entry['url'], 'source_sha256': digest,
                'modifications': 'Unmodified published distribution; build/installation metadata may be relocated.'}

    with ThreadPoolExecutor(max_workers=6) as executor:
        sources = list(executor.map(collect, installed))
    (destination / 'PYTHON-SOURCES.json').write_text(json.dumps(sources, indent=2) + '\n', encoding='utf-8')
    (destination / 'requirements-resolved.txt').write_text(''.join(d['name'] + '==' + d['version'] + '\n' for d in installed), encoding='utf-8')
    (destination / 'README.txt').write_text(
        'Corresponding upstream Python sources for the exact installed distributions.\n'
        'Each archive includes its upstream build instructions and license notices.\n'
        'No numerical package source was modified. Wheel selection and hashes are in pip-install-report.json.\n'
        'Use the versioned workbench source and requirements-desktop.txt to reproduce the application.\n'
        'Electron/Chromium, Node.js and CPython retain their own licenses; runtime input URLs and hashes\n'
        'are in RUNTIME-INPUTS.json. Their upstream source/build locations are listed there.\n', encoding='utf-8')
    return sources


def prepare(target, output):
    lock = json.loads((ROOT / 'packaging/runtime-lock.json').read_text())
    selected = lock['targets'][target]
    actual_arch = {'aarch64': 'arm64', 'arm64': 'arm64', 'x86_64': 'x64', 'amd64': 'x64'}.get(platform.machine().lower())
    if selected['platform'] != sys.platform or selected['arch'] != actual_arch:
        raise ValueError('Build must run natively for ' + target)
    if not output.is_absolute() or output.exists() or not output.parent.is_dir():
        raise ValueError('Select a NEW absolute build input directory with an existing parent')
    output.mkdir()
    downloads = output / 'downloads'
    downloads.mkdir()
    for name in ('node', 'python'):
        entry = selected[name]
        archive = downloads / urllib.parse.unquote(entry['url'].rsplit('/', 1)[1])
        download(entry['url'], archive, entry['sha256'])
        extract(archive, output / (name + '-extracted'))
    node_root = output / 'node-extracted' / selected['node']['root']
    python_root = output / 'python-extracted/python'
    python = python_root / ('python.exe' if sys.platform == 'win32' else 'bin/python3.13')
    node = node_root / ('node.exe' if sys.platform == 'win32' else 'bin/node')
    if not python.is_file() or not node.is_file():
        raise ValueError('Downloaded runtime layout does not match the locked distribution')
    # PBS carries pip installed from its build-time local wheel, which retains
    # a direct_url.json pointing at the upstream builder's temporary directory.
    # Reinstall the exact declared version from the public index rather than
    # deleting provenance or relaxing the assembler's direct-source refusal.
    bootstrap_report = output / 'pip-bootstrap-report.json'
    run([python, '-I', '-m', 'pip', 'install', '--force-reinstall', '--no-deps', '--only-binary=:all:',
         '--no-warn-script-location', '--report', bootstrap_report, 'pip==' + lock['bootstrap_pip_version']])
    report = output / 'pip-install-report.json'
    run([python, '-I', '-m', 'pip', 'install', '--only-binary=:all:', '--no-warn-script-location',
         '--report', report, '-r', ROOT / 'requirements-desktop.txt'])
    run([python, '-I', '-m', 'pip', 'check'])
    materials = output / 'third-party-sources'
    collect_sources(python, materials)
    shutil.copy2(report, materials / report.name)
    shutil.copy2(bootstrap_report, materials / bootstrap_report.name)
    shutil.copy2(ROOT / 'packaging/python-source-overrides.json', materials / 'python-source-overrides.json')
    inputs = {
        'schema_version': 1, 'target': target, 'node': selected['node'], 'python': selected['python'],
        'node_version': lock['node_version'], 'python_version': lock['python_version'],
        'python_build_standalone_release': lock['python_build_standalone_release'],
        'source_locations': {
            'node': 'https://github.com/nodejs/node/tree/v' + lock['node_version'],
            'cpython': 'https://github.com/python/cpython/tree/v' + lock['python_version'],
            'python_build_standalone': 'https://github.com/astral-sh/python-build-standalone/tree/' + lock['python_build_standalone_release'],
            'electron': 'https://github.com/electron/electron/tree/v' + json.loads((ROOT / 'desktop-runtime/package.json').read_text())['dependencies']['electron'],
            'electron_build': 'https://www.electronjs.org/docs/latest/development/build-instructions-gn'
        }
    }
    (materials / 'RUNTIME-INPUTS.json').write_text(json.dumps(inputs, indent=2) + '\n', encoding='utf-8')
    result = {'target': target, 'node_root': str(node_root), 'python_root': str(python_root),
              'node': str(node), 'python': str(python), 'third_party_materials': str(materials)}
    (output / 'prepared.json').write_text(json.dumps(result, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(result), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--target', choices=['macos-arm64', 'windows-x64'], required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    prepare(args.target, args.output)
