"""Check the operator instructions and optional LDAPS mount without starting any services."""
from pathlib import Path
import json
import os
import re
import secrets
import shutil
import subprocess
import tempfile
import unittest

from scripts.release.source import ROOT


GUIDES = ROOT / "docs/guides"
SECTIONS = ("index", "server", "directory", "operations", "recovery")
LANGUAGES = ("", ".ru", ".zh-CN")


class Guides(unittest.TestCase):
    def test_guides_are_connected_and_have_matching_commands(self):
        manifest = set((ROOT / "scripts/release/source-files.txt").read_text().splitlines())
        for section in SECTIONS:
            commands = None
            for suffix in LANGUAGES:
                with self.subTest(section=section, language=suffix):
                    path = GUIDES / f"{section}{suffix}.md"
                    self.assertIn(path.relative_to(ROOT).as_posix(), manifest)
                    content = path.read_text(encoding="utf-8")
                    for other in LANGUAGES:
                        if other != suffix:
                            self.assertIn(f"]({section}{other}.md)", content)
                    for other in SECTIONS:
                        if other != section:
                            self.assertIn(f"]({other}{suffix}.md)", content)
                    readme = f"README{suffix}.md"
                    self.assertIn(f"](../../{readme})", content)
                    self.assertIn(f"docs/guides/index{suffix}.md", (ROOT / readme).read_text(encoding="utf-8"))
                    blocks = re.findall(r"^```sh\n(.*?)^```", content, re.M | re.S)
                    if section != "index":
                        self.assertTrue(blocks)
                    if commands is None:
                        commands = blocks
                    self.assertEqual(blocks, commands)
                    for block in blocks:
                        subprocess.run(["sh", "-n"], input=block, text=True, capture_output=True, check=True)
                    if section == "directory":
                        for term in ("READ_ONLY", "objectGUID", "sAMAccountName", "Import Users", "636",
                                     "polka-dev", "compose.directory.yml", "email_verified", "polka-demo"):
                            self.assertIn(term, content)
                    if section == "operations":
                        for name in ("0052_profile_language.sql", "0053_delivery_language.sql"):
                            self.assertIn(name, content)
                            self.assertIn("packages/db/migrations/" + name, manifest)
                    if section == "recovery":
                        self.assertIn("backup polka --preflight-only", content)
                        self.assertIn("polka-restore-drill", content)

    @unittest.skipUnless(shutil.which("docker"), "Requires only the Docker Compose CLI")
    def test_optional_directory_trust_is_read_only_and_preserves_the_server(self):
        # Use generated values and an unreachable Docker socket. Never read installation secrets.
        with tempfile.TemporaryDirectory() as work:
            env = {
                "HOME": work,
                "PATH": os.environ["PATH"],
                "DOCKER_HOST": "unix://" + work + "/offline.sock",
                "POLKA_SERVER_HOST": "192.0.2.10",
                "POLKA_SERVER_PORT": "443",
                "POLKA_SERVER_DIR": str(ROOT / "infra/server"),
                "POLKA_ORIGIN": "https://192.0.2.10",
                "POLKA_WS_ORIGIN": "wss://192.0.2.10",
            }
            for key in ("POSTGRES_PASSWORD", "MINIO_ROOT_USER", "MINIO_ROOT_PASSWORD", "POLKA_DEMO_PASSWORD",
                        "KC_BOOTSTRAP_ADMIN_USERNAME", "KC_BOOTSTRAP_ADMIN_PASSWORD", "API_DB_PASSWORD",
                        "WORKER_DB_PASSWORD", "COLLAB_DB_PASSWORD", "IDENTITY_DB_PASSWORD",
                        "API_S3_USER", "API_S3_PASSWORD", "WORKER_S3_USER", "WORKER_S3_PASSWORD"):
                env[key] = secrets.token_hex(24)
            if subprocess.run(["docker", "compose", "version"], env=env, capture_output=True).returncode:
                self.skipTest("Compose plugin is unavailable")

            def compose(*extra):
                base = ["docker", "compose", "-p", "polka-doc-test", "--project-directory",
                        str(ROOT / "infra/compose"), "--env-file", os.devnull]
                for filename in ("infra/compose/compose.yml", "infra/compose/compose.files.yml",
                                 "infra/server/compose.server.yml", *extra):
                    base.extend(["-f", str(ROOT / filename)])
                result = subprocess.run([*base, "config", "--format", "json"], env=env,
                                        capture_output=True, check=True)
                return json.loads(result.stdout)["services"]

            original = compose()
            configured = compose("infra/server/compose.directory.yml")
            volumes = configured["keycloak"]["volumes"]
            mount, = [v for v in volumes if v["target"] == "/opt/keycloak/conf/truststores/polka-directory.pem"]
            self.assertEqual(mount["source"], str(ROOT / ".local/server/directory-ca.pem"))
            self.assertEqual(mount["type"], "bind")
            self.assertTrue(mount["read_only"])
            self.assertFalse(mount.get("bind", {}).get("create_host_path", False))
            volumes.remove(mount)
            for services in (original, configured):
                services["keycloak"]["volumes"].sort(key=lambda v: v["target"])
            self.assertTrue(original == configured, "The overlay should add only the trust anchor")
