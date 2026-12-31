"""Portable snapshot tests exercise age and OpenSSH with throwaway keys, never real services."""
import datetime as dt
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from contextlib import redirect_stdout

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'scripts/backup'))
import offsite as transfer
import recovery as r
sys.path.pop(0)


class OffsiteGuards(unittest.TestCase):
    def test_explicit_maintenance_window_including_midnight(self):
        time = dt.datetime.fromisoformat('2026-12-12T00:15:00+00:00')
        for allowed in ('23:50-00:30', '00:15-00:16'):
            transfer.window(allowed, time)
        for denied in ('25:00-03:00', '00:00-00:15', '00:15-00:15', '01:00-03:00'):
            with self.subTest(window=denied), self.assertRaises(ValueError):
                transfer.window(denied, time)

    def test_private_local_path_not_a_live_backup_drive(self):
        # A fresh source package has no private recovery directory.
        with tempfile.TemporaryDirectory(dir=Path.cwd()) as temp, patch.object(r, 'STATE', Path(temp) / 'state'):
            r.STATE.mkdir(mode=0o700)
            path = Path(temp) / 'destination'
            path.mkdir(mode=0o700)
            with self.assertRaisesRegex(ValueError, 'source filesystem'):
                transfer.destination(path, 'polka', False)
            for name in ('polka-dev', 'polka'):
                with self.assertRaises(ValueError):
                    transfer.destination(path, name, True)
            self.assertEqual(transfer.destination(path, 'polka-check-drill', True), path)
            path.chmod(0o755)
            with self.assertRaises(ValueError):
                transfer.destination(path, 'polka-check', True)

    def test_unexpected_tar_members_and_duplicates_are_rejected(self):
        for names in (('../other',), ('runtime.json', 'runtime.json'), ('unknown',)):
            with self.subTest(names=names), tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / 'payload.tar'
                with tarfile.open(path, 'w') as archive:
                    for name in names:
                        archive.addfile(tarfile.TarInfo(name))
                with self.assertRaises(ValueError):
                    transfer.unpack(path, Path(tmp))

    def test_other_project_inspection_is_limited_to_mounts(self):
        with patch.object(r, 'docker', return_value='container []\n') as docker:
            self.assertEqual(r.mounted_volumes(['container']), [{'Id': 'container', 'Mounts': []}])
            self.assertEqual(docker.call_args.args[2], '{{.Id}} {{json .Mounts}}')

    def test_refuses_to_replace_named_images(self):
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / 'images.tar'
            data = b'[{"RepoTags":["local:stable"]}]'
            entry = tarfile.TarInfo('manifest.json')
            entry.size = len(data)
            with tarfile.open(path, 'w') as archive:
                archive.addfile(entry, io.BytesIO(data))
            with self.assertRaisesRegex(ValueError, 'Named Docker'):
                transfer.untagged(path)


@unittest.skipUnless(all(shutil.which(x) for x in ('age', 'age-keygen', 'ssh-keygen')), 'Requires age and OpenSSH')
class EncryptedDelivery(unittest.TestCase):
    def setUp(self):
        parent = tempfile.TemporaryDirectory()
        self.addCleanup(parent.cleanup)
        old = os.umask(0o077)
        self.addCleanup(os.umask, old)
        base = Path(parent.name)
        state = base / 'private'
        state.mkdir()
        state_patch = patch.object(r, 'STATE', state)
        state_patch.start()
        self.addCleanup(state_patch.stop)
        self.bundle = state / 'snapshot'
        self.bundle.mkdir()
        self.target = base / 'drive'
        self.target.mkdir()
        self.key = base / 'signkey'
        self.identity = base / 'decrypt'
        subprocess.run(['ssh-keygen', '-t', 'ed25519', '-N', '', '-f', self.key], capture_output=True, check=True)
        subprocess.run(['age-keygen', '-o', self.identity], capture_output=True, check=True)
        recipient = transfer.command('age-keygen', '-y', self.identity).decode().strip()
        self.args = SimpleNamespace(signing_key=self.key, destination=self.target, local_drill=True,
                                    project='polka-check-drill', max_age_minutes=15, identity=self.identity,
                                    recipient=recipient)
        self.target, self.public = transfer.preflight(self.args, self.args.project)
        image = 'sha256:' + '1' * 64
        runtime = {name: {'image': image, 'environment': {'TEST': 'test-only-fake-secret'},
                          'command': ['start-dev']} for name in r.CORE}
        r.write_json(self.bundle / 'runtime.json', runtime)
        (self.bundle / 'app.dump').write_bytes(b'test-only-db')
        for name in ('minio.tar', 'keycloak.tar'):
            with tarfile.open(self.bundle / name, 'w'):
                pass
        self.cut = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=5)).isoformat()
        r.write_json(self.bundle / 'manifest.json', {
            'format': 1, 'source_project': self.args.project, 'cut_utc': self.cut,
            'files': {name: {'size': (self.bundle / name).stat().st_size, 'sha256': r.digest(self.bundle / name)}
                      for name in r.FILES}})
        self.loaded = False

        def docker(*command, output=None, input_file=None):
            if command[:2] == ('image', 'save'):
                self.assertEqual(command[2:], (image,))
                with tarfile.open(fileobj=output, mode='w') as archive:
                    entry = tarfile.TarInfo('manifest.json')
                    entry.size = 4
                    archive.addfile(entry, io.BytesIO(b'[{}]'))
            elif command[:2] == ('image', 'load'):
                self.assertTrue(input_file.read().startswith(b'manifest.json'))
                self.loaded = True
            else:
                self.assertEqual(command[:2], ('image', 'inspect'))
        mock = patch.object(r, 'docker', docker)
        mock.start()
        self.addCleanup(mock.stop)
        with redirect_stdout(io.StringIO()):
            transfer.publish(self.args, self.bundle, self.args.project, self.target, self.public)
        self.args.archive, = self.target.iterdir()

    def verify(self, minutes=15):
        return transfer.verify(self.args.archive, self.public, self.args.project, minutes)

    def test_portable_receipt_retains_cut_and_does_not_refresh_live_status(self):
        record = self.verify()
        self.assertEqual(transfer.latest(self.target, self.args.project), self.args.archive)
        with self.assertRaises(ValueError):
            transfer.latest(self.target, 'polka')
        self.assertEqual(record['snapshot_at'], self.cut)
        self.assertNotIn(b'test-only-fake-secret', (self.args.archive / transfer.PAYLOAD).read_bytes())
        self.assertFalse((r.STATE / 'offsite.json').exists())
        with self.assertRaisesRegex(ValueError, 'out of date'):
            self.verify(minutes=1)
        with redirect_stdout(io.StringIO()) as output:
            transfer.receive(self.args, record)
        self.assertTrue(self.loaded)
        receipt = json.loads(output.getvalue())
        self.assertEqual(receipt['snapshot_at'], self.cut)
        self.assertEqual(r.bundle_valid(receipt['bundle'])[0]['cut_utc'], self.cut)
        self.assertEqual((Path(receipt['bundle']) / 'app.dump').read_bytes(), b'test-only-db')
        transfer.update_status(record)
        status = json.loads((r.STATE / 'offsite.json').read_text())
        self.assertEqual(status['snapshot_at'], self.cut)
        self.assertGreater(status['completed_at'], self.cut)
        self.assertEqual((r.STATE / 'offsite.json').stat().st_mode & 0o077, 0)

    def test_rejects_replaced_ciphertext_before_any_image_load(self):
        record = self.verify()
        with (self.args.archive / transfer.PAYLOAD).open('ab') as out:
            out.write(b'corrupt')
        with self.assertRaises(ValueError):
            self.verify()
        with self.assertRaises(ValueError):
            transfer.receive(self.args, record)
        self.assertFalse(self.loaded)

    def test_rejects_new_claimed_cut_invalid_key_and_project(self):
        with self.assertRaises(ValueError):
            transfer.verify(self.args.archive, self.public, 'polka', 15)
        with self.assertRaises(ValueError):
            transfer.verify(self.args.archive, b'ssh-ed25519 fake', self.args.project, 15)
        index = self.args.archive / transfer.INDEX
        record = json.loads(index.read_text())
        record['snapshot_at'] = dt.datetime.now(dt.timezone.utc).isoformat()
        index.write_text(json.dumps(record))
        with self.assertRaises(ValueError):
            self.verify()
        self.assertFalse(self.loaded)

    def test_wrong_decryption_identity_cannot_load_images(self):
        other = self.identity.parent / 'other'
        subprocess.run(['age-keygen', '-o', other], capture_output=True, check=True)
        self.args.identity = other
        with self.assertRaises(ValueError):
            transfer.receive(self.args, self.verify())
        self.assertFalse(self.loaded)
