import hashlib
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import patch

from scripts.release import source
from scripts.test import secrets


class SourceRelease(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "src"
        self.root.mkdir()
        self.manifest = self.root / source.MANIFEST
        self.manifest.parent.mkdir(parents=True)
        self.put("apps/web/page.ts", "export {};\n")
        self.select("apps/web/page.ts")

    def put(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        return path

    def select(self, *names):
        self.put(source.MANIFEST, "".join(s + "\n" for s in sorted((*names, source.MANIFEST))))

    def test_only_reviewed_files_and_neutral_headers(self):
        for path in (".env", ".local/notes.md", "apps/web/notes.ts", "docs/evidence/test.png",
                     ".git/config", "backup.dump", "nested/release.tar.gz"):
            self.put(path, "unpublished")
        page = self.root / "apps/web/page.ts"
        before = self.root.parent / "first.tar.gz"
        after = self.root.parent / "second.tar.gz"
        first = source.write_archive(before, source.collect(self.root))
        page.chmod(0o700)
        os.utime(page, (123456, 123456))
        second = source.write_archive(after, source.collect(self.root))
        self.assertEqual(first, second)
        self.assertEqual(first, hashlib.sha256(before.read_bytes()).hexdigest())
        with tarfile.open(before) as archive:
            self.assertEqual(archive.getnames(), ["polka/apps/web/page.ts", "polka/" + source.MANIFEST])
            self.assertFalse(archive.pax_headers)
            for item in archive:
                self.assertTrue(item.isfile())
                self.assertEqual((item.uname, item.gname, item.uid, item.gid, item.mtime), ("", "", 0, 0, 0))
                self.assertFalse(item.pax_headers)
        with self.assertRaises(FileExistsError):
            source.write_archive(before, source.collect(self.root))

    def test_blocks_accidentally_listed_private_files(self):
        for name in (".env", ".env.prod", ".git/config", "apps/.local/notes.ts", "apps/api/realm.json",
                     "docs/evidence/log.txt", "planning/claims/item.json", "backup.dump", "id_rsa",
                     "prod.env", "deploy/app.env.test", "keys/id_ed25519", "auth/dev-realm.json",
                     "cache/db.sqlite-wal", "data.tar.zst", "dev-users-0.json", "secret.kdbx"):
            with self.subTest(path=name):
                self.put(name, "sample")
                self.select(name)
                with self.assertRaises(ValueError):
                    source.collect(self.root)

    def test_fails_closed_for_bad_list_or_missing_file(self):
        for names in (["../outside"], ["/anywhere"], ["one\\two"], ["missing"],
                      ["apps/web/page.ts", "apps/web/page.ts"]):
            self.select(*names)
            with self.assertRaises(ValueError):
                source.collect(self.root)
        self.manifest.write_text("apps/web/page.ts\n")
        with self.assertRaises(ValueError):
            source.collect(self.root)

    def test_rejects_file_directory_and_manifest_links(self):
        (self.root / "shortcut").symlink_to(self.root / "apps", target_is_directory=True)
        (self.root / "alias").symlink_to(self.root / "apps/web/page.ts")
        for path in ("shortcut/web/page.ts", "alias"):
            self.select(path)
            with self.assertRaises(ValueError):
                source.collect(self.root)
        self.manifest.unlink()
        self.manifest.symlink_to(self.root / "apps/web/page.ts")
        with self.assertRaises(ValueError):
            source.collect(self.root)

    def test_private_words_and_secrets_do_not_appear_in_errors(self):
        secret = "sample-" + os.urandom(16).hex()
        self.put(".env", 'DEMO_PASSWORD="' + secret + '"\n')
        for text, words in ((secret, ()), ("ВНУТРЕННИЙ", ["внутренний"]), ("Внут\u200bренний", ["внутренний"]),
                            ("-----BEGIN " + "PRIVATE KEY-----", ()), ("gh" + "p_" + "Z" * 36, ())):
            self.put("apps/web/page.ts", text)
            with self.assertRaises(ValueError) as error:
                source.collect(self.root, words)
            self.assertNotIn(text, str(error.exception))

    def test_external_terms_must_be_nonempty_and_outside_source(self):
        deny = self.root.parent / "terms.txt"
        deny.write_text("\ufeff  Пример  \n", encoding="utf-8")
        self.assertEqual(source.read_terms(deny, self.root), ["Пример"])
        deny.write_text("   \n")
        with self.assertRaises(ValueError):
            source.read_terms(deny, self.root)
        with self.assertRaises(ValueError):
            source.read_terms(self.manifest, self.root)
        with self.assertRaises(ValueError):
            source.collect(self.root, ["PAGE.TS"])

    def test_index_check_reads_staged_blob_and_detects_forced_private_files(self):
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
        with patch.dict(os.environ, env, clear=True):
            def git(*args):
                subprocess.run(["git", "-c", "core.hooksPath=" + os.devnull, *args], cwd=self.root, check=True)

            git("init", "--template=", "-q")
            page = "apps/web/page.ts"
            secret = os.urandom(16).hex()
            self.put(".env", 'DEMO_PASSPHRASE="' + secret + '"\n')
            self.put(page, secret)
            git("add", page)
            self.put(page, "safe")
            with self.assertRaises(ValueError) as error:
                secrets.check(self.root)
            self.assertNotIn(secret, str(error.exception))
            git("add", page)
            self.assertEqual(secrets.check(self.root), 1)
            with self.assertRaises(ValueError):
                secrets.check(self.root, deny=["SAFE"])
            with self.assertRaises(ValueError):
                secrets.check(self.root, archive=True)
            self.put("service.env", "example")
            git("add", "-f", "service.env")
            with self.assertRaises(ValueError):
                secrets.check(self.root)

    def test_requires_an_empty_environment_template_and_known_binary(self):
        self.select(".env.example")
        self.put(".env.example", "# Example\nTOKEN=\n")
        self.assertIn(".env.example", source.collect(self.root))
        self.put(".env.example", "TOKEN=nonempty")
        with self.assertRaises(ValueError):
            source.collect(self.root)
        for path in ("sample.png", next(iter(source.BINARY))):
            self.select(path)
            self.put(path, "binary\0")
            with self.assertRaises(ValueError):
                source.collect(self.root)


if __name__ == "__main__":
    unittest.main()
