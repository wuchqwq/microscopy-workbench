#!/usr/bin/env python3
"""Publish an already-validated main-branch desktop build without overwriting releases."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import posixpath
import re
import subprocess
import time
import urllib.parse

ROOT = Path(__file__).resolve().parents[1]
TARGETS = ('macos-arm64', 'windows-x64')


def sha256(file):
    with file.open('rb') as handle:
        return hashlib.file_digest(handle, 'sha256').hexdigest()


def gh(args, allow_missing=False):
    result = subprocess.run(['gh', *args], text=True, capture_output=True)
    if result.returncode:
        if allow_missing and ('HTTP 404' in result.stderr or 'release not found' in result.stderr.lower()):
            return None
        raise RuntimeError('GitHub operation failed: ' + result.stderr[-1500:])
    return result.stdout


def api(path, allow_missing=False):
    value = gh(['api', path], allow_missing=allow_missing)
    return json.loads(value) if value is not None else None


def release_by_tag(repository, tag, allow_missing=False):
    # REST /releases/tags/{tag} only resolves published releases. A draft can
    # have a pending tag with no Git ref yet; GraphQL resolves that draft and
    # gives us the stable REST release ID needed for assets and their digests.
    owner, name = repository.split('/', 1)
    query = ('query($owner:String!,$name:String!,$tag:String!){'
             'repository(owner:$owner,name:$name){release(tagName:$tag){databaseId}}}')
    response = json.loads(gh(['api', 'graphql', '-f', 'query=' + query,
                             '-f', 'owner=' + owner, '-f', 'name=' + name, '-f', 'tag=' + tag]))
    data = response.get('data')
    repo = data.get('repository') if isinstance(data, dict) else None
    if response.get('errors') or not isinstance(repo, dict):
        raise RuntimeError('Release lookup could not verify the repository')
    release = repo.get('release')
    if release is None:
        if allow_missing:
            return None
        raise RuntimeError('Expected release is not available by its pending or published tag')
    release_id = release.get('databaseId') if isinstance(release, dict) else None
    if type(release_id) is not int or release_id <= 0:
        raise RuntimeError('Release lookup did not return a valid database ID')
    current = api('repos/' + repository + '/releases/' + str(release_id))
    if current.get('id') != release_id or current.get('tag_name') != tag:
        raise ValueError('Release ID no longer identifies the expected tag')
    return current


def validate_assets(directory, version, source_sha):
    expected = {'SHA256SUMS.txt'}
    for target in TARGETS:
        prefix = 'microscopy-workbench-' + version + '-' + target
        expected.update({prefix + '-sources.tar.gz', prefix + '-evidence.json'})
        target_assets = {prefix + '-sources.tar.gz'}
        target_assets.update({prefix + '-setup.exe', prefix + '.zip'} if target == 'windows-x64' else {prefix + '.dmg'})
        expected.update(target_assets)
        evidence_file = directory / (prefix + '-evidence.json')
        evidence = json.loads(evidence_file.read_text(encoding='utf-8'))
        if evidence.get('schema_version') != 1 or evidence.get('result') != 'PASS' or evidence.get('target') != target or evidence.get('source_sha') != source_sha or evidence.get('version') != version:
            raise ValueError('Missing or mismatched native release evidence for ' + target)
        records = evidence.get('assets')
        if not isinstance(records, list) or len(records) != len(target_assets) or any(not isinstance(a, dict) for a in records):
            raise ValueError('Incomplete native asset evidence for ' + target)
        names = [asset.get('name') for asset in records]
        if any(not isinstance(name, str) for name in names) or set(names) != target_assets:
            raise ValueError('Native asset evidence does not match the exact target asset set: ' + target)
        for asset in records:
            name = asset['name']
            if Path(name).name != name or type(asset.get('size')) is not int or asset['size'] <= 0 or not re.fullmatch(r'[a-f0-9]{64}', str(asset.get('sha256', ''))):
                raise ValueError('Invalid native asset identity')
            file = directory / name
            if not file.is_file() or file.stat().st_size != asset['size'] or sha256(file) != asset['sha256']:
                raise ValueError('Artifact no longer matches the native verification: ' + name)
    actual = {file.name for file in directory.iterdir()}
    # Write the checksum only after all native reports have been checked.
    if actual != expected - {'SHA256SUMS.txt'}:
        raise ValueError('Unexpected or missing release assets: ' + str(sorted(actual ^ (expected - {'SHA256SUMS.txt'}))))
    checksums = ''.join(sha256(file) + '  ' + file.name + '\n' for file in sorted(directory.iterdir()))
    (directory / 'SHA256SUMS.txt').write_text(checksums, encoding='utf-8')
    return sorted(directory.iterdir())


def wait_main_checks(repository, source_sha):
    # Packaging must not race ahead of the repository's existing exact-commit
    # engineering/science gates. Keep publication blocked on failure or absence.
    required = {'CI scope gate', 'F3b scope gate'}
    for _ in range(90):
        checks = api('repos/' + repository + '/commits/' + source_sha + '/check-runs?per_page=100')['check_runs']
        newest = {}
        for check in checks:
            name = check['name']
            if name in required and (name not in newest or check['id'] > newest[name]['id']):
                newest[name] = check
        if required.issubset(newest) and all(c['status'] == 'completed' for c in newest.values()):
            failed = {name: c['conclusion'] for name, c in newest.items() if c['conclusion'] != 'success'}
            if failed:
                raise RuntimeError('Exact main-commit checks did not pass: ' + json.dumps(failed))
            return
        print('Waiting for main-commit CI scope and F3b scope gates.', flush=True)
        time.sleep(10)
    raise RuntimeError('Required main-commit checks remain incomplete; release not published')


def tag_commit(repository, tag):
    ref = api('repos/' + repository + '/git/ref/tags/' + urllib.parse.quote(tag, safe=''), allow_missing=True)
    if ref is None:
        return None
    obj = ref['object']
    for _ in range(4):
        if obj['type'] == 'commit':
            return obj['sha']
        if obj['type'] != 'tag':
            break
        obj = api('repos/' + repository + '/git/tags/' + obj['sha'])['object']
    raise ValueError('Release tag does not resolve to a bounded commit reference')


def notes_for_release(notes, repository, tag, source_sha):
    def replace(match):
        url = match.group(2)
        parsed = urllib.parse.urlsplit(url)
        if parsed.scheme or url.startswith(('#', '/')):
            return match.group(0)
        relative = posixpath.normpath(posixpath.join('docs', parsed.path))
        if relative.startswith('../'):
            raise ValueError('Release note link escapes repository')
        target = 'https://github.com/' + repository + '/blob/' + tag + '/' + relative
        if parsed.fragment:
            target += '#' + parsed.fragment
        return match.group(1) + target + ')'
    body = re.sub(r'(\[[^\]\n]+\]\()([^\)\n]+)\)', replace, notes)
    return body + '\n\nSource commit: [' + source_sha + '](https://github.com/' + repository + '/commit/' + source_sha + ').\n'


def publish(directory, repository, source_sha):
    if not re.fullmatch(r'[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+', repository) or not re.fullmatch(r'[0-9a-f]{40}', source_sha):
        raise ValueError('Explicit repository and exact commit required')
    if os.environ.get('GITHUB_REF') != 'refs/heads/main' or os.environ.get('GITHUB_REPOSITORY') != repository:
        raise ValueError('Publication is restricted to this repository main workflow')
    if os.environ.get('GITHUB_SHA') != source_sha:
        raise ValueError('Publication source must be this workflow exact commit')
    release = json.loads((ROOT / 'packaging/release.json').read_text())
    version, tag = release['version'], release['tag']
    if tag != 'v' + version or release['targets'] != list(TARGETS):
        raise ValueError('Unexpected release manifest')
    assets = validate_assets(directory, version, source_sha)
    wait_main_checks(repository, source_sha)
    existing = release_by_tag(repository, tag, allow_missing=True)
    existing_tag = tag_commit(repository, tag)
    if existing_tag is not None and existing_tag != source_sha:
        raise ValueError('Existing release tag points to a different commit; no overwrite allowed')
    if existing is not None and not existing['draft']:
        raise ValueError('Release is already public; existing release assets are never overwritten')
    if existing is not None and existing['target_commitish'] not in (source_sha,):
        raise ValueError('Existing draft does not belong to the exact verified commit')
    note_file = directory.parent / 'release-notes-published.md'
    note_file.write_text(notes_for_release((ROOT / release['notes']).read_text(encoding='utf-8'), repository, tag, source_sha), encoding='utf-8')
    if existing is None:
        gh(['release', 'create', tag, '--repo', repository, '--target', source_sha, '--draft',
            '--title', 'Microscopy Workbench ' + version, '--notes-file', str(note_file)])
    # Resume only an exact same-commit draft. Never clobber an asset; verify any
    # upload already present before deciding it can be retained.
    current = release_by_tag(repository, tag) if existing is None else existing
    if not current['draft'] or current['target_commitish'] != source_sha:
        raise ValueError('Release is no longer an exact same-commit draft; left untouched')
    release_path = 'repos/' + repository + '/releases/' + str(current['id'])
    known = {asset['name']: asset for asset in current['assets']}
    if set(known) - {file.name for file in assets}:
        raise ValueError('Draft contains unexpected assets; left untouched for review')
    for file in assets:
        if file.name in known:
            old = known[file.name]
            if old['size'] != file.stat().st_size or old.get('digest') != 'sha256:' + sha256(file):
                raise ValueError('Existing draft asset differs: ' + file.name)
        else:
            gh(['release', 'upload', tag, str(file), '--repo', repository])
    current = api(release_path)
    if not current['draft'] or current['tag_name'] != tag or current['target_commitish'] != source_sha:
        raise ValueError('Release changed during upload; publication refused')
    remote = {asset['name']: asset for asset in current['assets']}
    if set(remote) != {file.name for file in assets}:
        raise ValueError('Uploaded release asset set is incomplete')
    for file in assets:
        if remote[file.name]['size'] != file.stat().st_size or remote[file.name].get('digest') != 'sha256:' + sha256(file):
            raise ValueError('Uploaded asset verification failed: ' + file.name)
    gh(['release', 'edit', tag, '--repo', repository, '--draft=false', '--latest'])
    published = api('repos/' + repository + '/releases/tags/' + tag)
    if published['draft'] or published['prerelease'] or tag_commit(repository, tag) != source_sha:
        raise RuntimeError('Publication state could not be verified')
    print(json.dumps({'result': 'PUBLISHED', 'tag': tag, 'source_sha': source_sha, 'url': published['html_url'],
                      'assets': [{'name': a['name'], 'size': a['size'], 'digest': a.get('digest')} for a in published['assets']]}, indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--assets', type=Path, required=True)
    parser.add_argument('--repository', required=True)
    parser.add_argument('--sha', required=True)
    args = parser.parse_args()
    publish(args.assets, args.repository, args.sha)
