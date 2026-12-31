"""Guard regressions: run with python3 -m unittest discover -s tests/backup."""
import importlib.util
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
from contextlib import redirect_stdout
from types import SimpleNamespace
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('recovery', Path(__file__).resolve().parents[2] / 'scripts/backup/recovery.py')
recovery = importlib.util.module_from_spec(spec)
spec.loader.exec_module(recovery)


class RecoveryGuards(unittest.TestCase):
    def test_identity_dump_requires_local_db_and_matching_credentials(self):
        pg = {'POSTGRES_DB': 'polka', 'POSTGRES_USER': 'polka',
              **{name + '_DB_PASSWORD': name for name in ('API', 'WORKER', 'COLLAB', 'IDENTITY')}}
        identity = {'KC_DB': 'postgres', 'KC_DB_URL': 'jdbc:postgresql://postgres:5432/polka_identity',
                    'KC_DB_USERNAME': 'polka_identity', 'KC_DB_PASSWORD': 'IDENTITY'}
        self.assertTrue(recovery.identity_database(identity, pg, ['start']))
        self.assertFalse(recovery.identity_database({}, {}, ['start-dev']))
        for change in ({'KC_DB': 'other'}, {'KC_DB_URL': 'jdbc:postgresql://elsewhere/polka_identity'},
                       {'KC_DB_PASSWORD': 'other'}, {'KC_DB_USERNAME': 'polka'}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                recovery.identity_database({**identity, **change}, pg, ['start'])
        with self.assertRaises(ValueError):
            recovery.identity_database(identity, pg, ['start', '--db-url=jdbc:postgresql://elsewhere'])

    def test_freshness_guard_measures_cut_and_rejects_clock_skew(self):
        now = recovery.dt.datetime.now(recovery.dt.timezone.utc)
        recovery.check_age(now.isoformat(), 15)
        for offset in (-16, 5):
            with self.subTest(offset=offset), self.assertRaises(ValueError):
                recovery.check_age((now + recovery.dt.timedelta(minutes=offset)).isoformat(), 15)

    def test_live_stop_requires_maintenance_before_contacting_docker(self):
        for name in ('polka', 'polka-dev'):
            with self.subTest(name=name), patch.object(recovery, 'inventory') as inventory:
                with self.assertRaisesRegex(ValueError, 'maintenance window'):
                    recovery.backup(SimpleNamespace(project=name, allow_live_stop=False, preflight_only=False))
                inventory.assert_not_called()

    def test_server_preflight_checks_installation_and_data_volumes_without_stopping(self):
        name = 'polka'
        labels = {'com.docker.compose.project.config_files': str(recovery.ROOT / 'infra/server/compose.server.yml')}
        paths = {**recovery.DATA, 'postgres': '/var/lib/postgresql'}
        rows = {s: {'Id': s, 'State': {'Running': True}, 'Config': {'Cmd': [], 'Labels': labels.copy()},
                    'Mounts': []} for s in recovery.CORE}
        labels_by_volume = {}
        for s, path in paths.items():
            logical = s + '_data'
            v = name + '_' + logical
            rows[s]['Mounts'] = [{'Name': v, 'Destination': path, 'Type': 'volume', 'RW': True}]
            labels_by_volume[v] = {'com.docker.compose.project': name, 'com.docker.compose.volume': logical}
        rows['minio']['Config']['Cmd'] = ['server', '/data', '--console-address', ':9001']
        rows['keycloak']['Config']['Cmd'] = ['start-dev']
        rows['postgres']['Config']['Env'] = ['POSTGRES_DB=polka']
        for service in ('api', 'collab', 'worker'):
            rows[service]['Config']['Env'] = ['DATABASE_URL=postgresql://postgres:5432/polka', 'S3_ENDPOINT=http://minio:9000']
        def docker(*args):
            if args == ('ps', '-q'):
                return ' '.join(rows)
            self.assertEqual(args[:2], ('volume', 'inspect'))
            return json.dumps([{'Driver': 'local', 'Labels': labels_by_volume[args[2]]}])
        options = SimpleNamespace(project=name, allow_live_stop=False, preflight_only=True)
        with patch.object(recovery, 'inventory', return_value=rows), patch.object(recovery, 'docker', docker), \
             patch.object(recovery, 'mounted_volumes', return_value=list(rows.values())), redirect_stdout(io.StringIO()) as output:
            recovery.backup(options)
            self.assertFalse(json.loads(output.getvalue())['stopped'])
            with patch.dict(labels_by_volume['polka_postgres_data'], {'com.docker.compose.project': 'elsewhere'}):
                with self.assertRaisesRegex(ValueError, 'expected server project'):
                    recovery.backup(options)
            with patch.dict(rows['worker']['Config']['Labels'], {'com.docker.compose.project.config_files': '/other/install'}):
                with self.assertRaisesRegex(ValueError, 'installation'):
                    recovery.backup(options)
            with patch.dict(rows['api']['Config'], {'Env': ['DATABASE_URL=postgresql://elsewhere/polka']}):
                with self.assertRaisesRegex(ValueError, 'App database differs'):
                    recovery.backup(options)
            foreign = {'Id': 'foreign', 'Mounts': list(rows['postgres']['Mounts'])}
            with patch.object(recovery, 'mounted_volumes', return_value=[*rows.values(), foreign]):
                with self.assertRaisesRegex(ValueError, 'another active writer'):
                    recovery.backup(options)

    def test_names_do_not_escape_or_select_live(self):
        for value in ('polka-restore-/../../..', 'polka-restore-x/..', 'polka-restore-../x', 'polka-dev', 'polka', 'polka-restore-x_2', 'polka-restore--x'):
            with self.subTest(value=value), self.assertRaises(ValueError):
                recovery.project(value, restore=True)
        self.assertEqual(recovery.project('polka-restore-f037-1', restore=True), 'polka-restore-f037-1')

    def test_archives_reject_traversal_links_devices(self):
        with tempfile.TemporaryDirectory() as directory:
            for name, kind in (('../../outside', tarfile.REGTYPE), ('/outside', tarfile.REGTYPE),
                               ('inside/link', tarfile.SYMTYPE), ('inside/hard', tarfile.LNKTYPE),
                               ('device', tarfile.CHRTYPE), ('pipe', tarfile.FIFOTYPE)):
                file = Path(directory) / 'bad.tar'
                with tarfile.open(file, 'w') as archive:
                    member = tarfile.TarInfo(name)
                    member.type = kind
                    member.linkname = '/outside'
                    archive.addfile(member, io.BytesIO(b''))
                with self.subTest(name=name, kind=kind), self.assertRaises(ValueError):
                    recovery.archive_valid(file)

    def test_regular_hidden_metadata_is_allowed(self):
        with tempfile.TemporaryDirectory() as directory:
            file = Path(directory) / 'good.tar'
            with tarfile.open(file, 'w') as archive:
                member = tarfile.TarInfo('./.minio.sys/config/config.json')
                data = b'{"metadata":true}'
                member.size = len(data)
                archive.addfile(member, io.BytesIO(data))
            recovery.archive_valid(file)

    def test_compose_preserves_dollar_secrets_and_commands(self):
        original = {'environment': {'PASSWORD': 'ab${HOME}$c'}, 'command': ['echo', '$HOME']}
        escaped = recovery.compose_literal(original)
        self.assertEqual(escaped['environment']['PASSWORD'], 'ab$${HOME}$$c')
        self.assertEqual(escaped['command'][1], '$$HOME')
        self.assertEqual(original['command'][1], '$HOME')

    def test_private_root_and_symlink(self):
        with tempfile.TemporaryDirectory() as directory:
            original = recovery.STATE
            recovery.STATE = Path(directory) / 'state'
            try:
                recovery.secure_directory(recovery.STATE, create=True)
                outside = Path(directory) / 'outside'
                outside.mkdir()
                with self.assertRaises(ValueError):
                    recovery.secure_directory(outside)
                (recovery.STATE / 'link').symlink_to(outside, target_is_directory=True)
                with self.assertRaises(ValueError):
                    recovery.secure_directory(recovery.STATE / 'link')
                recovery.STATE.chmod(0o755)
                with self.assertRaises(ValueError):
                    recovery.secure_directory(recovery.STATE)
            finally:
                recovery.STATE = original


if __name__ == '__main__':
    unittest.main()
