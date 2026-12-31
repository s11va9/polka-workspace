#!/usr/bin/env python3
"""Cold single-node recovery; private local bundles, strict clean quarantined targets."""
import argparse
import datetime as dt
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import signal
import subprocess
import sys
import tarfile
import time
import uuid
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parents[2]
STATE = ROOT / '.local' / 'recovery'
DOCKER = ['sh', str(ROOT / 'scripts/docker.sh')]
CORE = ('postgres', 'minio', 'keycloak', 'api', 'collab', 'worker', 'web')
DATA = {'minio': '/data', 'keycloak': '/opt/keycloak/data'}
FILES = ('runtime.json', 'app.dump', 'minio.tar', 'keycloak.tar')
DB_FILES = FILES + ('identity.dump',)
ACCESS_SQL = ROOT / 'infra/server/access.sql'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def project(value, restore=False):
    pattern = r'polka-restore(-[a-z0-9]+(?:-[a-z0-9]+)*)?' if restore else r'polka-check(-[a-z0-9]+(?:-[a-z0-9]+)*)?'
    require(bool(re.fullmatch(pattern, value)), 'Unsafe project name')
    return value


def secure_directory(path, create=False):
    path = Path(path).absolute()
    require(path == path.resolve(), 'Symlinked recovery path')
    require(path == STATE or STATE in path.parents, 'Recovery path outside private state root')
    if create:
        path.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(path.is_dir() and path.stat().st_uid == os.getuid(), 'Recovery directory owner mismatch')
    require(path.stat().st_mode & 0o077 == 0, 'Recovery directory must be 0700')
    return path


def compose_literal(value):
    # Compose interpolates environment/command strings even in JSON; keep captured literals.
    if isinstance(value, str):
        return value.replace('$', '$$')
    if isinstance(value, list):
        return [compose_literal(item) for item in value]
    if isinstance(value, dict):
        return {key: compose_literal(item) for key, item in value.items()}
    return value


def write_json(path, value):
    with path.open('x', encoding='utf-8') as handle:
        json.dump(value, handle, ensure_ascii=False, indent=2)
        handle.write('\n')


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as handle:
        for part in iter(lambda: handle.read(1024 * 1024), b''):
            h.update(part)
    return h.hexdigest()


def docker(*args, output=None, input_file=None):
    # Never echo container environments or errors which can contain credentials.
    with (STATE / 'docker-private.stderr').open('ab') as errors:
        result = subprocess.run(DOCKER + list(args), stdout=output or subprocess.PIPE,
                                stdin=input_file, stderr=errors, check=False)
    require(result.returncode == 0, 'Docker operation failed; see private recovery stderr')
    return result.stdout.decode() if output is None else ''


def inspect(ids):
    return json.loads(docker('inspect', *ids)) if ids else []


def mounted_volumes(ids):
    # Other projects may share a Docker host. Never inspect their environment or arguments.
    if not ids:
        return []
    rows = docker('inspect', '--format', '{{.Id}} {{json .Mounts}}', *ids)
    return [{'Id': line.split(' ', 1)[0], 'Mounts': json.loads(line.split(' ', 1)[1]) or []}
            for line in rows.splitlines()]


def inventory(name):
    ids = docker('ps', '-aq', '--filter', f'label=com.docker.compose.project={name}').split()
    result = {}
    for row in inspect(ids):
        svc = row['Config']['Labels'].get('com.docker.compose.service')
        require(svc not in result, 'Replicated services unsupported by cold MVP backup')
        result[svc] = row
    return result


def environment(row):
    return dict(s.split('=', 1) for s in row['Config'].get('Env', []) if '=' in s)


def volume(row, destination):
    mounts = [m for m in row['Mounts'] if m['Destination'] == destination]
    require(len(mounts) == 1 and mounts[0]['Type'] == 'volume', 'Expected dedicated named data volume')
    return mounts[0]['Name']


def archive_valid(path):
    # Fail before target creation: no traversal, links, devices or special files.
    with tarfile.open(path, 'r:') as archive:
        for member in archive:
            name = PurePosixPath(member.name)
            require(not name.is_absolute() and '..' not in name.parts, 'Unsafe archive path')
            require(member.isfile() or member.isdir(), 'Links and special archive entries forbidden')


def identity_database(identity, postgres, command):
    if identity.get('KC_DB', 'dev-file') == 'dev-file' and command[:1] == ['start-dev']:
        return False
    require(identity.get('KC_DB') == 'postgres' and command[:1] == ['start'] and
            identity.get('KC_DB_URL') == 'jdbc:postgresql://postgres:5432/polka_identity' and
            identity.get('KC_DB_USERNAME') == 'polka_identity' and
            not any(arg.startswith('--db') for arg in command),
            'Keycloak database differs from the supported server layout')
    require(postgres.get('POSTGRES_DB') == 'polka' and postgres.get('POSTGRES_USER') == 'polka' and
            all(postgres.get(role + '_DB_PASSWORD') for role in ('IDENTITY', 'API', 'WORKER', 'COLLAB')) and
            identity.get('KC_DB_PASSWORD') == postgres['IDENTITY_DB_PASSWORD'] and ACCESS_SQL.is_file(),
            'Database role configuration incomplete')
    return True


def check_age(cut, minutes):
    if minutes is None:
        return
    when = dt.datetime.fromisoformat(cut)
    require(when.tzinfo is not None and minutes > 0, 'Invalid cut or age limit')
    age = (dt.datetime.now(dt.timezone.utc) - when).total_seconds()
    require(0 <= age <= minutes * 60, 'Backup out of date or clock mismatch')


def bundle_valid(path, max_age_minutes=None, *, check_images=True):
    path = secure_directory(path)
    manifest_path = path / 'manifest.json'
    require(manifest_path.is_file() and not manifest_path.is_symlink(), 'Incomplete recovery bundle')
    require(manifest_path.stat().st_mode & 0o077 == 0, 'Manifest must be private')
    manifest = json.loads(manifest_path.read_text())
    files = DB_FILES if manifest.get('format') == 2 else FILES
    require(manifest.get('format') in (1, 2) and set(manifest['files']) == set(files), 'Unknown bundle format')
    check_age(manifest['cut_utc'], max_age_minutes)
    for name in files:
        file = path / name
        require(file.is_file() and not file.is_symlink(), 'Missing or symlinked bundle file')
        require(file.stat().st_mode & 0o077 == 0, 'Bundle files must be private')
        require(file.stat().st_size == manifest['files'][name]['size'] and
                digest(file) == manifest['files'][name]['sha256'], 'Bundle integrity failure')
    for name in ('minio.tar', 'keycloak.tar'):
        archive_valid(path / name)
    runtime = json.loads((path / 'runtime.json').read_text())
    require(set(runtime) == set(CORE), 'Unexpected runtime configuration')
    identity = runtime['keycloak']
    require(identity_database(identity['environment'], runtime['postgres']['environment'], identity['command'])
            == (manifest['format'] == 2), 'Bundle does not match Keycloak storage')
    for row in runtime.values():
        require(bool(re.fullmatch(r'sha256:[a-f0-9]{64}', row['image'])), 'Images must use captured immutable IDs')
        require(isinstance(row['environment'], dict), 'Invalid runtime environment')
    if check_images:
        for image in sorted({row['image'] for row in runtime.values()}):
            docker('image', 'inspect', '--format', '{{.Id}}', image)
    return manifest, runtime


def helper(image, mount, *args, output=None, input_file=None, read_only=True):
    # An ephemeral offline utility; only the explicit data volume is accessible.
    return docker('run', '--rm', '-i', '--network', 'none', '--read-only',
                  '--user', '0:0', '--cap-drop', 'ALL', '--cap-add', 'DAC_OVERRIDE',
                  *([] if read_only else ['--cap-add', 'CHOWN', '--cap-add', 'FOWNER']),
                  '--security-opt', 'no-new-privileges:true',
                  '--mount', f'type=volume,src={mount},dst=/volume' + (',readonly' if read_only else ''),
                  '--entrypoint', 'tar', image, *args, output=output, input_file=input_file)


def wait_running(ids, timeout=120):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        rows = inspect(ids)
        require(all(r['State']['Running'] for r in rows), 'Container failed during startup')
        if all(r['State'].get('Health', {}).get('Status', 'healthy') == 'healthy' for r in rows):
            return
        time.sleep(1)
    raise ValueError('Recovery startup timeout')


def backup(args):
    live = args.project in ('polka', 'polka-dev')
    name = args.project if live else project(args.project)
    require(not live or args.allow_live_stop or args.preflight_only, 'Live backup requires explicit --allow-live-stop maintenance window')
    rows = inventory(name)
    require(all(s in rows and rows[s]['State']['Running'] for s in CORE), 'All core source services must be running')
    server_file = str(ROOT / 'infra/server/compose.server.yml')
    server_profile = name == 'polka' or server_file in rows['api']['Config']['Labels'].get(
        'com.docker.compose.project.config_files', '').split(',')
    if server_profile:
        # The project name alone could match an unrelated install on this Docker host.
        for service in CORE:
            labels = rows[service]['Config']['Labels']
            require(server_file in labels.get('com.docker.compose.project.config_files', '').split(','),
                    'Server container does not belong to the Compose installation in this directory')
        db_name = environment(rows['postgres']).get('POSTGRES_DB')
        for service in ('api', 'worker', 'collab'):
            db = urlsplit(environment(rows[service]).get('DATABASE_URL', ''))
            require(db.hostname == 'postgres' and db.port in (None, 5432) and unquote(db.path) == '/' + str(db_name),
                    'App database differs from the local PostgreSQL database selected for backup')
        for service in ('api', 'worker'):
            endpoint = urlsplit(environment(rows[service]).get('S3_ENDPOINT', ''))
            require(endpoint.hostname == 'minio' and endpoint.port == 9000,
                    'App object storage differs from the local MinIO selected for backup')
    require(not any(row['State']['Running'] and s not in (*CORE, 'mail', 'proxy', 'clamav')
                    for s, row in rows.items()), 'Stop other source writers before backup')
    require(rows['minio']['Config']['Cmd'] == ['server', '/data', '--console-address', ':9001'],
            'Only the baseline single-node MinIO layout is supported')
    identity_pg = identity_database(environment(rows['keycloak']), environment(rows['postgres']),
                                    rows['keycloak']['Config']['Cmd'])
    if identity_pg:
        require(server_profile, 'PostgreSQL identity requires a verified server installation')
        for service in ('api', 'worker', 'collab'):
            db = urlsplit(environment(rows[service])['DATABASE_URL'])
            require(db.username == 'polka_' + service and
                    db.password == environment(rows['postgres'])[service.upper() + '_DB_PASSWORD'],
                    'Server database credentials differ from recovery roles')
    require(not any(k.startswith(('MINIO_KMS_', 'MINIO_KES_')) and v
                    for k, v in environment(rows['minio']).items()), 'External/encrypted KMS needs a separate recovery procedure')
    for s in ('api', 'collab', 'worker', 'web'):
        require(not rows[s]['Mounts'], 'Bind-mounted development runtime unsupported; use immutable build')
    data_paths = {**DATA, 'postgres': '/var/lib/postgresql'} if server_profile else DATA
    volumes = {s: volume(rows[s], destination) for s, destination in data_paths.items()}
    owners = {v: rows[s]['Id'] for s, v in volumes.items()}
    require(len(owners) == len(volumes), 'Data volumes must be distinct')
    other_ids = docker('ps', '-q').split()
    for container in mounted_volumes(other_ids):
        for mount in container['Mounts']:
            if mount.get('Name') in owners and mount.get('RW'):
                require(container['Id'] == owners[mount['Name']],
                        'Data volume has another active writer')
    for s, v in volumes.items():
        info = json.loads(docker('volume', 'inspect', v))[0]
        require(info.get('Driver') == 'local' and not info.get('Options'), 'Only local single-node volumes supported')
        if server_profile:
            labels = info.get('Labels') or {}
            require(labels.get('com.docker.compose.project') == name and
                    labels.get('com.docker.compose.volume') == s + '_data',
                    'Volume does not belong to the expected server project and service')
    theme_mounts = [m for m in rows['keycloak']['Mounts'] if m['Destination'] == '/opt/keycloak/themes/polka']
    if theme_mounts:
        require(len(theme_mounts) == 1 and theme_mounts[0]['Type'] == 'bind' and
                Path(theme_mounts[0]['Source']).resolve() == ROOT / 'infra/keycloak/themes/polka',
                'Custom Keycloak theme source needs its own recovery procedure')
    if args.preflight_only:
        print(json.dumps({'source_project': name, 'preflight': 'PASS', 'services': list(CORE), 'stopped': False}))
        return
    path = STATE / (dt.datetime.now(dt.timezone.utc).strftime('%Y%m%dT%H%M%SZ') + '-' + uuid.uuid4().hex[:8])
    secure_directory(path, create=True)
    runtime = {s: {'image': r['Image'], 'environment': environment(r),
                   'command': r['Config']['Cmd'], 'entrypoint': r['Config']['Entrypoint'],
                   'user': r['Config']['User'], 'working_dir': r['Config']['WorkingDir']}
               for s, r in rows.items() if s in CORE}
    if theme_mounts:
        runtime['keycloak']['polka_theme'] = True
    write_json(path / 'runtime.json', runtime)
    stopped = []
    begin = time.monotonic()
    try:
        # No API/collab/worker writer during the DB + offline object/IdP cut.
        for service in ('web', 'api', 'collab', 'worker', 'minio', 'keycloak'):
            stopped.append(service)  # Resume even if stop fails after performing its side effect.
            docker('stop', '--time', '60', rows[service]['Id'])
        for s in stopped:
            row = inspect([rows[s]['Id']])[0]
            require(not row['State']['Running'] and row['State']['ExitCode'] != 137,
                    'Source did not stop gracefully; backup refused')
        cut = dt.datetime.now(dt.timezone.utc).isoformat()
        pg = environment(rows['postgres'])
        databases = {'app.dump': pg['POSTGRES_DB']}
        if identity_pg:
            databases['identity.dump'] = 'polka_identity'
        for filename, database in databases.items():
            with (path / filename).open('xb') as handle:
                docker('exec', rows['postgres']['Id'], 'pg_dump', '-U', pg['POSTGRES_USER'],
                       '-d', database, '--format=custom', '--no-owner', '--no-acl', output=handle)
        for s in DATA:
            with (path / (s + '.tar')).open('xb') as handle:
                helper(rows['api']['Image'], volumes[s], '-C', '/volume', '-cf', '-', '.', output=handle)
            archive_valid(path / (s + '.tar'))
        files = DB_FILES if identity_pg else FILES
        write_json(path / 'manifest.json', {'format': 2 if identity_pg else 1, 'source_project': name,
                   'cut_utc': cut, 'backup_seconds': round(time.monotonic() - begin, 3),
                   'scope': 'single-node cold application, MinIO and Keycloak',
                   'files': {f: {'size': (path / f).stat().st_size, 'sha256': digest(path / f)} for f in files}})
    finally:
        # Never remove source containers/volumes. Restore original services, data services first.
        failures = []
        for s in ('minio', 'keycloak', 'worker', 'collab', 'api', 'web'):
            if s in stopped:
                try:
                    docker('start', rows[s]['Id'])
                except (ValueError, OSError):
                    failures.append(s)
        require(not failures, 'Source resume failed for: ' + ','.join(failures))
        wait_running([rows[s]['Id'] for s in CORE], timeout=360 if identity_pg else 120)
    print(json.dumps({'bundle': str(path), 'source_resumed': True, 'backup_seconds': round(time.monotonic() - begin, 3)}))
    return path


def restore(args):
    name = project(args.project, restore=True)
    require(bool(re.fullmatch(r'172\.29\.(?:[1-9][0-9]?|1[0-9]{2}|2[0-4][0-9]|25[0-4])\.0/24', args.subnet)),
            'Expected explicit isolated 172.29.N.0/24 subnet')
    manifest, runtime = bundle_valid(args.bundle)
    require(not inventory(name), 'Target already has containers; never restore in-place')
    require(not docker('volume', 'ls', '-q', '--filter', f'label=com.docker.compose.project={name}').split(), 'Target has existing volumes')
    for v in ('postgres_data', 'minio_data', 'keycloak_data'):
        require(name + '_' + v not in docker('volume', 'ls', '-q').split(), 'Target volume already exists')
    require(name + '_default' not in docker('network', 'ls', '--format', '{{.Name}}').split(), 'Target network already exists')
    path = secure_directory(STATE / name, create=True)
    require(not list(path.iterdir()), 'Target recovery state is not empty')
    config = {'name': name, 'services': {}, 'volumes': {v: {} for v in ('postgres_data', 'minio_data', 'keycloak_data')},
              'networks': {'default': {'internal': True, 'ipam': {'config': [{'subnet': args.subnet}]}}}}
    for s, row in runtime.items():
        config['services'][s] = {'image': row['image'], 'environment': row['environment'],
                                'command': row['command'], 'entrypoint': row['entrypoint'],
                                'user': row['user'], 'working_dir': row['working_dir'],
                                'init': True, 'restart': 'no', 'security_opt': ['no-new-privileges:true'],
                                'cap_drop': ['ALL'] if s != 'postgres' else []}
    for s, v in [('postgres', '/var/lib/postgresql'), *DATA.items()]:
        config['services'][s]['volumes'] = [s + '_data:' + v]
    if runtime['keycloak'].get('polka_theme'):
        theme = ROOT / 'infra/keycloak/themes/polka'
        require((theme / 'login/theme.properties').is_file(), 'Keycloak login theme missing from recovery release')
        config['services']['keycloak']['volumes'].append({
            'type': 'bind', 'source': str(theme), 'target': '/opt/keycloak/themes/polka',
            'read_only': True, 'bind': {'create_host_path': False},
        })
    pg = runtime['postgres']['environment']
    # During initdb Postgres briefly accepts local sockets and then stops that bootstrap server.
    # TCP opens only on the final instance, where the restore can actually run.
    config['services']['postgres']['healthcheck'] = {'test': ['CMD', 'pg_isready', '-h', '127.0.0.1', '-U', pg['POSTGRES_USER'], '-d', pg['POSTGRES_DB']],
                                                   'interval': '2s', 'timeout': '3s', 'retries': 60}
    # Quarantine: no published ports, outbound network, worker, migrations or seed.
    config['services']['worker']['profiles'] = ['release-after-review']
    write_json(path / 'compose.json', compose_literal(config))
    compose = ('compose', '-p', name, '-f', str(path / 'compose.json'))
    begin = time.monotonic()
    docker(*compose, 'create', 'postgres', 'minio', 'keycloak', 'api', 'collab', 'web')
    rows = inventory(name)
    for s in DATA:
        with (Path(args.bundle) / (s + '.tar')).open('rb') as handle:
            helper(runtime['api']['image'], volume(rows[s], DATA[s]), '-C', '/volume', '-xpf', '-', input_file=handle, read_only=False)
    docker(*compose, 'start', 'postgres')
    wait_running([rows['postgres']['Id']])
    schemas = docker('exec', rows['postgres']['Id'], 'psql', '-XAt', '-U', pg['POSTGRES_USER'], '-d', pg['POSTGRES_DB'],
                     '-c', "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%'")
    require(schemas.strip() == '0', 'PostgreSQL target is not empty')
    with (Path(args.bundle) / 'app.dump').open('rb') as handle:
        docker('exec', '-i', rows['postgres']['Id'], 'pg_restore', '-U', pg['POSTGRES_USER'],
               '-d', pg['POSTGRES_DB'], '--exit-on-error', '--single-transaction', '--no-owner', '--no-acl', input_file=handle)
    if manifest['format'] == 2:
        with ACCESS_SQL.open('rb') as handle:
            docker('exec', '-i', rows['postgres']['Id'], 'psql', '-Xq', '-U', pg['POSTGRES_USER'],
                   '-d', pg['POSTGRES_DB'], input_file=handle)
        with (Path(args.bundle) / 'identity.dump').open('rb') as handle:
            docker('exec', '-i', rows['postgres']['Id'], 'pg_restore', '-U', pg['POSTGRES_USER'],
                   '-d', 'polka_identity', '--role=polka_identity', '--exit-on-error', '--single-transaction',
                   '--no-owner', '--no-acl', input_file=handle)
    docker(*compose, 'start', 'minio', 'keycloak')
    docker(*compose, 'start', 'api', 'collab', 'web')
    result = {'target': name, 'compose_file': str(path / 'compose.json'), 'quarantined': True,
              'restore_seconds_until_process_start': round(time.monotonic() - begin, 3),
              'cut_utc': manifest['cut_utc'], 'application_verification': 'required'}
    write_json(path / 'restore-result.json', result)
    print(json.dumps(result))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='action', required=True)
    b = commands.add_parser('backup')
    b.add_argument('project')
    b.add_argument('--allow-live-stop', action='store_true')
    b.add_argument('--preflight-only', action='store_true')
    r = commands.add_parser('restore')
    r.add_argument('bundle', type=Path)
    r.add_argument('project')
    r.add_argument('--subnet', required=True)
    v = commands.add_parser('verify-bundle')
    v.add_argument('bundle', type=Path)
    v.add_argument('--max-age-minutes', type=int)
    args = parser.parse_args()
    os.umask(0o077)
    secure_directory(STATE, create=True)
    # One local cold operation at a time; no parallel duplicate target/source jobs.
    with (STATE / 'operation.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        def interrupted(signum, _frame):
            raise InterruptedError('Interrupted; backup attempts to resume its source')
        signal.signal(signal.SIGTERM, interrupted)
        if args.action == 'backup':
            backup(args)
        elif args.action == 'restore':
            restore(args)
        else:
            bundle_valid(args.bundle, args.max_age_minutes)
            print('Bundle integrity and pinned images: PASS')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, KeyError, tarfile.TarError) as error:
        print(f'Recovery stopped: {error}', file=sys.stderr)
        sys.exit(2)
