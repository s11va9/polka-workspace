"""Exercise the actual up.sh with isolated fake Docker, IP and Keycloak admin commands."""
import json
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[2]
DOCKER = r"""
set -eu
case "$1" in
  info) echo "test-engine"; exit 0 ;;
  compose) if [ "$2" = version ]; then echo "test-compose"; exit 0; fi; shift ;;
  volume) if [ -e legacy ]; then echo polka_keycloak_data; fi; exit 0 ;;
  image) case "$*" in *polka/keycloak*) echo kc ;; *) echo app ;; esac; exit 0 ;;
  inspect)
    case "$*" in
      *Config.Cmd*) if [ -e h2-running ]; then echo start-dev; else echo start; fi ;;
      *keycloak) echo kc ;;
      *worker) if [ -e old-worker ]; then echo old; else echo app; fi ;;
      *) echo app ;;
    esac
    exit 0 ;;
  *) exit 99 ;;
esac
while [ "${1#-}" != "$1" ]; do shift 2; done
echo "$*" >> calls
case "$*" in
  "ps -q") if [ -e running ]; then echo running; fi ;;
  "ps -q keycloak") if [ -e running ]; then echo keycloak; fi ;;
  "ps -q "*) echo "$3" ;;
  *"SELECT EXISTS"*) if [ -e imported ]; then echo t; else echo f; fi ;;
  *"SELECT json_object_agg"*) cat imported ;;
  *"SELECT count(*) FROM realm"*) if [ -e missing-realm ]; then echo 1; else echo 2; fi ;;
  *"kc.sh import "*)
    if [ -e fail-import ]; then echo "private diagnostic" >&2; exit 1; fi
    [ ! -e imported ]; cat source > imported ;;
  "up "*keycloak) touch running ;;
  "up "*proxy) [ -e .local/server/identity-postgres ] ;;
  "exec -T proxy "*) echo certificate ;;
esac
"""


class ServerUpdate(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.server = self.root / "infra/server"
        self.server.mkdir(parents=True)
        (self.root / "scripts").mkdir()
        shutil.copyfile(ROOT / "scripts/preflight.sh", self.root / "scripts/preflight.sh")
        (self.root / "package.json").write_text("{}")
        for name in ("common.sh", "up.sh", "identity_export.py", "credentials.py", "realm.py"):
            shutil.copyfile(ROOT / "infra/server" / name, self.server / name)
        (self.server / "access.sql").touch()
        template = self.root / "infra/keycloak/realm.template.json"
        template.parent.mkdir()
        shutil.copyfile(ROOT / "infra/keycloak/realm.template.json", template)
        sync = self.root / "infra/lan/sync_realm.py"
        sync.parent.mkdir()
        sync.write_text('from pathlib import Path\nopen("calls","a").write("sync\\n")\n'
                        'if Path("fail-sync").exists(): raise SystemExit(1)\n')
        (self.server / "master_frontend.py").write_text('open("calls","a").write("master\\n")\n')
        # No real Docker or host environment is reachable through this PATH.
        commands = self.root / "bin"
        commands.mkdir()
        for name in ("sh", "dirname", "grep", "sed", "touch", "cat", "mktemp"):
            (commands / name).symlink_to(shutil.which(name))
        (commands / "python3").symlink_to(sys.executable)
        for name, script in (("ip", 'echo "inet 192.0.2.10/24"'), ("docker", DOCKER)):
            (commands / name).write_text("#!/bin/sh\n" + script)
            (commands / name).chmod(0o700)
        self.env = {"PATH": str(commands), "PYTHONDONTWRITEBYTECODE": "1"}
        self.marker = self.root / ".local/server/identity-postgres"
        self.export = self.root / "export"
        self.calls = self.root / "calls"

    def legacy(self, employees=("user1", "user2")):
        (self.root / "legacy").touch()
        # A migration reuses the server's credentials. A lost .env must block even an explicit import.
        env = self.root / ".env"
        keys = ("POSTGRES_PASSWORD", "MINIO_ROOT_PASSWORD", "POLKA_DEMO_PASSWORD", "KC_BOOTSTRAP_ADMIN_PASSWORD")
        env.write_text("MINIO_ROOT_USER=polka-admin\nKC_BOOTSTRAP_ADMIN_USERNAME=polka-admin\n" +
                       "".join(f"{key}={secrets.token_hex(24)}\n" for key in keys))
        env.chmod(0o600)
        self.export.mkdir(mode=0o700)
        users = {"master": ["admin"], "polka-dev": list(employees)}
        (self.root / "source").write_text(json.dumps(users))
        for realm, ids in users.items():
            (self.export / f"{realm}-realm.json").write_text(json.dumps({"realm": realm}))
            for i, uid in enumerate(ids):
                (self.export / f"{realm}-users-{i}.json").write_text(
                    json.dumps({"realm": realm, "users": [{"id": uid}]}))
        self.env.update(POLKA_IDENTITY_IMPORT=str(self.export), POLKA_IDENTITY_COUNTS=f"1,{len(employees)}")

    def update(self, success):
        self.calls.write_text("")
        process = subprocess.run(["/bin/sh", self.server / "up.sh", "192.0.2.10"], cwd=self.root, env=self.env,
                                 capture_output=True, text=True, timeout=10)
        self.assertEqual(process.returncode == 0, success, process.stderr)
        self.assertNotIn("private diagnostic", process.stderr + process.stdout)
        calls = self.calls.read_text()
        if success:
            self.assertLess(calls.index("sync\n"), calls.index("master\n"))
            self.assertLess(calls.index("master\n"), calls.index("ps -q worker"))
            self.assertLess(calls.index("ps -q worker"), calls.index("--force-recreate proxy"))
            self.assertTrue(self.marker.exists())
        else:
            self.assertFalse(any(line.startswith("up ") and "proxy" in line for line in calls.splitlines()))
        return calls

    def test_existing_volume_without_credentials_never_generates_replacements(self):
        self.legacy()
        env = self.root / ".env"
        env.unlink()
        calls = self.update(False)
        self.assertIn("config --quiet", calls)
        self.assertNotIn("build api", calls)
        self.assertFalse(env.exists())
        self.assertFalse(self.marker.exists())

    def test_cold_install_and_missing_identity_on_update(self):
        self.assertNotIn(" import --dir ", self.update(True))
        self.assertIn("stop -t 60 proxy", self.update(True))
        (self.root / "missing-realm").touch()
        self.assertNotIn("migrate", self.update(False))

    def test_retry_after_sync_failure_checks_ids_without_another_import(self):
        self.legacy()
        fault = self.root / "fail-sync"
        fault.touch()
        first = self.update(False)
        self.assertIn("unset KC_BOOTSTRAP_ADMIN_USERNAME KC_BOOTSTRAP_ADMIN_PASSWORD", first)
        self.assertIn("kc.sh import --dir /migration --override false", first)
        self.assertNotIn("master\n", first)
        self.assertFalse(self.marker.exists())
        fault.unlink()
        retry = self.update(True)
        self.assertIn("SELECT json_object_agg", retry)
        self.assertNotIn(" import --dir ", retry)
        self.assertNotIn("build api", self.update(False))
        self.env.pop("POLKA_IDENTITY_IMPORT")
        self.assertNotIn(" import --dir ", self.update(True))

    def test_same_count_different_id_never_reimports_or_starts_login(self):
        self.legacy()
        (self.root / "imported").write_text(json.dumps({"master": ["admin"], "polka-dev": ["user1", "other"]}))
        calls = self.update(False)
        self.assertNotIn(" import --dir ", calls)
        self.assertNotIn("sync\n", calls)
        self.assertFalse(self.marker.exists())

    def test_import_error_stays_private_and_never_switches_traffic(self):
        self.legacy()
        (self.root / "fail-import").touch()
        self.assertNotIn("sync\n", self.update(False))
        logs = list(self.marker.parent.glob("keycloak-import.*"))
        self.assertEqual(len(logs), 1)
        self.assertEqual(logs[0].stat().st_mode & 0o077, 0)
        self.assertIn("private diagnostic", logs[0].read_text())
        self.assertFalse(self.marker.exists())

    def test_service_accounts_are_checked_separately_from_people(self):
        self.legacy()
        (self.export / "polka-dev-users-2.json").write_text(json.dumps({
            "realm": "polka-dev", "users": [{"id": "service1", "serviceAccountClientId": "client1"}],
        }))
        self.assertIn("SELECT json_object_agg", self.update(False))
        users = {"master": ["admin"], "polka-dev": ["user2", "service1", "user1"]}
        (self.root / "imported").write_text(json.dumps(users))
        self.assertNotIn(" import --dir ", self.update(True))

    def test_missing_shards_and_duplicate_id_rejected_before_update(self):
        self.legacy()
        path = self.export / "polka-dev-users-1.json"
        path.unlink()
        self.assertNotIn("build api", self.update(False))
        shutil.copyfile(self.export / "polka-dev-users-0.json", path)
        self.assertNotIn("build api", self.update(False))
        self.assertFalse(self.marker.exists())

    def test_known_empty_realm_and_image_mismatch(self):
        self.legacy(employees=())
        fault = self.root / "old-worker"
        fault.touch()
        self.assertIn("ps -q worker", self.update(False))
        self.assertFalse(self.marker.exists())
        fault.unlink()
        self.assertNotIn(" import --dir ", self.update(True))

    def test_running_h2_must_be_stopped_before_migration(self):
        self.legacy()
        for name in ("running", "h2-running"):
            (self.root / name).touch()
        self.assertNotIn("build api", self.update(False))
