import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]


class ServerProfile(unittest.TestCase):
    def test_server_realm_is_safe_on_explicit_repeated_updates(self):
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / 'realm.json'
            template = ROOT / 'infra/keycloak/realm.template.json'
            for origin in ('https://first.example', 'https://updated.example'):
                subprocess.run([sys.executable, ROOT / 'infra/server/realm.py', template, origin, path], check=True)
                realm = json.loads(path.read_text())
                self.assertNotIn('users', realm)
                self.assertNotIn('smtpServer', realm)
                self.assertEqual(realm['sslRequired'], 'external')
                password = next(item for item in realm['requiredActions'] if item['alias'] == 'UPDATE_PASSWORD')
                self.assertEqual(password['providerId'], 'UPDATE_PASSWORD')
                self.assertTrue(password['enabled'])
                self.assertFalse(password['defaultAction'])
                client = next(item for item in realm['clients'] if item['clientId'] == 'polka-web')
                self.assertEqual(client['redirectUris'], [origin + '/*'])
                self.assertEqual(client['webOrigins'], [origin])
                self.assertFalse(client['directAccessGrantsEnabled'])
            rejected = subprocess.run([sys.executable, ROOT / 'infra/lan/sync_realm.py', template, origin,
                                       Path(work) / 'unused', '--server'], capture_output=True)
            self.assertNotEqual(rejected.returncode, 0)
            self.assertIn(b'generated server realm', rejected.stderr)

    def test_service_credentials_are_stable_across_updates(self):
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / '.env'
            path.write_text('POSTGRES_DB=polka')
            path.chmod(0o600)
            command = [sys.executable, ROOT / 'infra/server/credentials.py', path]
            subprocess.run(command, check=True)
            before = path.read_text()
            subprocess.run(command, check=True)
            self.assertTrue(before == path.read_text())
            config = dict(line.split('=', 1) for line in before.splitlines())
            self.assertEqual(config['POSTGRES_DB'], 'polka')
            self.assertEqual(len({value for key, value in config.items() if key.endswith('_PASSWORD')}), 6)
            self.assertNotEqual(config['API_S3_USER'], config['WORKER_S3_USER'])
            with path.open('a') as output:
                output.write('SMTP_HOST=smtp.example\n')
            self.assertNotEqual(subprocess.run(command, capture_output=True).returncode, 0)
