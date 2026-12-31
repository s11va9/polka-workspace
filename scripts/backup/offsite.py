#!/usr/bin/env python3
"""Publish or receive a cold snapshot. Sign the original cut and encrypted archive, never the copy time."""
import argparse
import datetime as dt
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import uuid

import recovery as r
from recovery import require

NAMESPACE = 'polka-offsite-v1'
PAYLOAD = 'snapshot.tar.age'
INDEX = 'snapshot.json'
SIGNATURE = INDEX + '.sig'


def command(*args, data=b'', output=None):
    result = subprocess.run(args, input=data, stdout=output or subprocess.PIPE, stderr=subprocess.DEVNULL,
                            env={'PATH': os.environ['PATH'], 'SSH_ASKPASS_REQUIRE': 'never'})
    require(result.returncode == 0, f'{args[0]} failed. Check keys, permissions and available space.')
    return result.stdout


def private(path, directory=False):
    path = Path(path).absolute()
    require(path == path.resolve() and (path.is_dir() if directory else path.is_file()),
            'Missing or symlinked private path')
    info = path.stat()
    require(info.st_uid == os.getuid() and not info.st_mode & 0o077, 'Private path must belong to caller and exclude other users')
    return path


def destination(path, project, drill):
    if project not in ('polka', 'polka-dev'):
        r.project(project)
    path = private(path, directory=True)
    require(path != r.STATE and r.STATE not in path.parents, 'Use a separate destination')
    if drill:
        r.project(project)  # Only an isolated polka-check project may bypass the mount check.
    else:
        require(path.stat().st_dev not in {r.ROOT.stat().st_dev, r.STATE.stat().st_dev},
                'Destination volume missing or on source filesystem')
        filesystem = command('findmnt', '-n', '-o', 'FSTYPE', '-T', path).strip()
        require(filesystem and filesystem not in (b'tmpfs', b'ramfs', b'overlay'), 'Nonpersistent destination')
    return path


def persist(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def preflight(args, project):
    target = destination(args.destination, project, args.local_drill)
    key = private(args.signing_key)
    require(target not in key.parents, 'Signing key belongs outside the archive store')
    public = command('ssh-keygen', '-y', '-f', key)
    require(public.startswith(b'ssh-ed25519 '), 'Use a dedicated Ed25519 signing key')
    require(re.fullmatch('age1[a-z0-9]{58}', args.recipient), 'Expected one native age public recipient')
    command('age', '-e', '-r', args.recipient)
    require(args.max_age_minutes > 0, 'Invalid age limit')
    # Discover read-only or inaccessible storage before stopping a single writer.
    with tempfile.TemporaryFile(dir=target) as probe:
        probe.write(b'polka-offsite')
        probe.flush()
        os.fsync(probe.fileno())
    return target, public


def verify(path, public, project, minutes):
    private(path, directory=True)
    for name in (INDEX, SIGNATURE, PAYLOAD):
        file = private(path / name)
        require(name == PAYLOAD or file.stat().st_size < 16384, 'Invalid metadata size')
    index = (path / INDEX).read_bytes()
    fields = public.split()
    require(len(fields) >= 2 and fields[0] == b'ssh-ed25519' and re.fullmatch(rb'[A-Za-z0-9+/=]+', fields[1]),
            'Invalid pinned signer key')
    with tempfile.NamedTemporaryFile(dir=r.STATE) as allowed:
        allowed.write(b'polka ssh-ed25519 ' + fields[1] + b'\n')
        allowed.flush()
        command('ssh-keygen', '-Y', 'verify', '-n', NAMESPACE, '-I', 'polka', '-f', allowed.name,
                '-s', path / SIGNATURE, data=index)
    record = json.loads(index)
    require(record['format'] == NAMESPACE and record['source_project'] == project, 'Archive origin mismatch')
    r.check_age(record['snapshot_at'], minutes)
    payload = path / PAYLOAD
    require(payload.stat().st_size == record['archive_size'] and r.digest(payload) == record['archive_sha256'],
            'Encrypted archive failed integrity check')
    r.check_age(record['snapshot_at'], minutes)
    return record


def latest(directory, project):
    private(directory, directory=True)
    pattern = re.compile(re.escape(project) + r'-\d{8}T\d{6}Z-[a-f0-9]{12}')
    matches = [p for p in directory.iterdir() if pattern.fullmatch(p.name)]
    require(matches, 'No published snapshot for this project')
    return max(matches)  # Do not silently fall back if the newest publication is damaged.


def untagged(path):
    # docker image save is called with IDs. Reject a named export before it could move a local tag.
    with tarfile.open(path, 'r:') as archive:
        manifest = json.load(archive.extractfile('manifest.json'))
        require(manifest and not any(item.get('RepoTags') for item in manifest),
                'Named Docker images cannot be loaded by this recovery path')


def archive_images(runtime, work):
    images = sorted({row['image'] for row in runtime.values()})
    saved = work / 'images.tar'
    with saved.open('xb') as output:
        r.docker('image', 'save', *images, output=output)
    untagged(saved)
    return saved


def encrypt(bundle, manifest, images, recipient, path):
    with path.open('xb') as output, subprocess.Popen(
            ['age', '-e', '-r', recipient], stdin=subprocess.PIPE, stdout=output, stderr=subprocess.DEVNULL) as age:
        with age.stdin, tarfile.open(fileobj=age.stdin, mode='w|', bufsize=1024 * 1024) as archive:
            for name in ['manifest.json', *manifest['files']]:
                archive.add(bundle / name, arcname=name, recursive=False)
            archive.add(images, arcname='images.tar', recursive=False)
        require(age.wait() == 0, 'Archive encryption failed')


def update_status(record):
    path = r.STATE / 'offsite.json'
    if path.exists():
        previous = json.loads(private(path).read_text())
        if dt.datetime.fromisoformat(previous['snapshot_at']) > dt.datetime.fromisoformat(record['snapshot_at']):
            return
    temp = r.STATE / ('.status-' + uuid.uuid4().hex)
    r.write_json(temp, {**record, 'completed_at': dt.datetime.now(dt.timezone.utc).isoformat()})
    persist(temp)
    temp.replace(path)
    persist(r.STATE)


def publish(args, bundle, project, target, public):
    manifest, runtime = r.bundle_valid(bundle, args.max_age_minutes)
    require(manifest['source_project'] == project, 'Unexpected source project')
    stamp = dt.datetime.fromisoformat(manifest['cut_utc']).astimezone(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    final = target / (project + '-' + stamp + '-' + uuid.uuid4().hex[:12])
    # The medium only receives ciphertext and signed non-secret metadata. No compression on the live host.
    with tempfile.TemporaryDirectory(dir=r.STATE) as work, tempfile.TemporaryDirectory(dir=target, prefix='.partial-') as draft:
        path = Path(draft)
        images = archive_images(runtime, Path(work))
        encrypt(bundle, manifest, images, args.recipient, path / PAYLOAD)
        record = {'format': NAMESPACE, 'source_project': project, 'snapshot_at': manifest['cut_utc'],
                  'archive_sha256': r.digest(path / PAYLOAD), 'archive_size': (path / PAYLOAD).stat().st_size,
                  'roles_sha256': r.digest(r.ACCESS_SQL) if manifest['format'] == 2 else None}
        r.write_json(path / INDEX, record)
        command('ssh-keygen', '-Y', 'sign', '-n', NAMESPACE, '-f', args.signing_key, path / INDEX)
        for file in (INDEX, SIGNATURE, PAYLOAD):
            persist(path / file)
        persist(path)
        # Recheck the mount before committing. A slow delivery still preserves the snapshot.
        require(destination(target, project, args.local_drill) == target and not final.exists(), 'Target changed')
        path.rename(final)
        persist(target)
        verified = verify(final, public, project, args.max_age_minutes)
        require(verified == record, 'Archive changed during delivery')
        if project == 'polka' and not args.local_drill:
            update_status(verified)
    print(json.dumps({'archive': str(final), 'verified': True, 'local_drill': args.local_drill, **verified}))


def unpack(path, work):
    names = set()
    allowed = {'manifest.json', 'images.tar', *r.DB_FILES}
    with tarfile.open(path, 'r:') as tar:
        for member in tar:
            name = member.name
            require(name in allowed and member.isfile() and name not in names and not member.issparse(), 'Unexpected archive entry')
            names.add(name)
            with tar.extractfile(member) as source, (work / name).open('xb') as target:
                shutil.copyfileobj(source, target, length=1024 * 1024)
    require(names == allowed or names == allowed - {'identity.dump'}, 'Incomplete archive')


def receive(args, record):
    # Stage the exact signed bytes locally to avoid following a replaced archive on shared media.
    with tempfile.TemporaryDirectory(dir=r.STATE) as tmp:
        work = Path(tmp)
        local = work / PAYLOAD
        shutil.copyfile(args.archive / PAYLOAD, local)
        require(r.digest(local) == record['archive_sha256'], 'Archive changed during receipt')
        plain = work / 'payload.tar'
        with plain.open('xb') as out:
            command('age', '-d', '-i', private(args.identity), local, output=out)
        local.unlink()
        unpack(plain, work)
        plain.unlink()
        manifest, _ = r.bundle_valid(work, args.max_age_minutes, check_images=False)
        require(manifest['cut_utc'] == record['snapshot_at'] and manifest['source_project'] == args.project,
                'Inner snapshot differs from signed origin')
        require(record['roles_sha256'] == (r.digest(r.ACCESS_SQL) if manifest['format'] == 2 else None),
                'Recovery release differs from snapshot access rules')
        images = work / 'images.tar'
        untagged(images)
        with images.open('rb') as source:
            r.docker('image', 'load', '--quiet', input_file=source)
        images.unlink()
        r.bundle_valid(work, args.max_age_minutes)
        final = r.STATE / ('received-' + uuid.uuid4().hex)
        work.rename(final)
    print(json.dumps({'bundle': str(final), 'snapshot_at': record['snapshot_at'], 'images_verified': True}))


def window(value, now):
    require(re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d', value), 'Expected UTC HH:MM-HH:MM')
    start, end = value.split('-')
    clock = now.strftime('%H:%M')
    require(start <= clock < end if start <= end else clock >= start or clock < end, 'Outside maintenance window')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='action', required=True)
    for action in ('publish', 'scheduled', 'verify', 'receive'):
        sub = commands.add_parser(action)
        sub.add_argument('project')
        sub.add_argument('--max-age-minutes', type=int, required=True)
        if action in ('publish', 'scheduled'):
            sub.add_argument('--destination', required=True, type=Path)
            sub.add_argument('--recipient', required=True)
            sub.add_argument('--signing-key', required=True, type=Path)
            sub.add_argument('--local-drill', action='store_true')
            if action == 'publish':
                sub.add_argument('bundle', type=Path)
            else:
                sub.add_argument('--allow-live-stop', action='store_true')
                sub.add_argument('--window-utc', required=True)
        else:
            sub.add_argument('archive', type=Path)
            sub.add_argument('--trusted-key', required=True, type=Path)
            if action == 'receive':
                sub.add_argument('--identity', required=True, type=Path)
            else:
                sub.add_argument('--latest', action='store_true', help='Check newest publication in the given directory')
    args = parser.parse_args()
    os.umask(0o077)
    r.secure_directory(r.STATE, create=True)
    with (r.STATE / 'operation.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        def interrupt(signum, frame):
            raise InterruptedError('Interrupted')
        signal.signal(signal.SIGTERM, interrupt)
        if args.action in ('publish', 'scheduled'):
            target, public = preflight(args, args.project)
            if args.action == 'scheduled':
                window(args.window_utc, dt.datetime.now(dt.timezone.utc))
                args.preflight_only = False
                bundle = r.backup(args)
            else:
                bundle = args.bundle
            publish(args, bundle, args.project, target, public)
            if args.action == 'scheduled':
                # Delete only the newly created plaintext working set, after successful verification.
                shutil.rmtree(bundle)
        else:
            if getattr(args, 'latest', False):
                args.archive = latest(args.archive, args.project)
            signer = args.trusted_key
            require(signer.is_file() and not signer.is_symlink() and signer.stat().st_uid in (0, os.getuid())
                    and not signer.stat().st_mode & 0o022 and args.archive.absolute() not in signer.resolve().parents,
                    'Use a pinned public signing key outside the archive')
            record = verify(args.archive, signer.read_bytes(), args.project, args.max_age_minutes)
            if args.action == 'receive':
                receive(args, record)
            else:
                print(json.dumps({'verified': True, **record}))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError, tarfile.TarError) as error:
        print(f'Offsite operation stopped: {error}', file=sys.stderr)
        sys.exit(2)
