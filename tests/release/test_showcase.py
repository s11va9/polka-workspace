"""Checks for the public entry points. No network or running services required."""
import hashlib
from html.parser import HTMLParser
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import unittest
from urllib.parse import parse_qs, unquote, urlsplit
from xml.etree import ElementTree

from scripts.release import source

ROOT = source.ROOT
READMES = {
    "README.md": ("en", "Polka"),
    "README.ru.md": ("ru", "Полка"),
    "README.zh-CN.md": ("zh-CN", "波尔卡"),
}
METADATA = json.loads((ROOT / ".github/repository.json").read_text(encoding="utf-8"))
MANIFEST = set((ROOT / source.MANIFEST).read_text(encoding="utf-8").splitlines())


class Page(HTMLParser):
    def __init__(self, content):
        super().__init__()
        self.links, self.images, self.targets = [], [], set()
        self.feed(content)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "a":
            if "href" in attrs:
                self.links.append(attrs["href"])
            if "name" in attrs:
                self.targets.add(attrs["name"])
        if tag == "img":
            self.images.append((attrs["src"], attrs.get("alt", "")))


class PublicPackage(unittest.TestCase):
    def test_release_identity_and_topics(self):
        package = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
        release = METADATA["release"]
        self.assertEqual(release["tag"], "v" + package["version"])
        self.assertIn("## " + release["tag"] + "\n", (ROOT / release["notes"]).read_text(encoding="utf-8"))
        self.assertIn(release["tag"], (ROOT / "docs/brand/release.svg").read_text(encoding="utf-8"))
        topics = METADATA["topics"]
        self.assertTrue(1 <= len(set(topics)) == len(topics) <= 20)
        for topic in topics:
            self.assertRegex(topic, r"^[a-z0-9][a-z0-9-]{0,49}$")
        self.assertIn("source-available", topics)
        self.assertNotIn("open-source", topics)
        self.assertEqual(package["license"], "SEE LICENSE IN LICENSE")
        self.assertIn("LICENSE", MANIFEST)
        self.assertTrue(1 <= len(METADATA["description"]) <= 350)

    def test_localized_readme_names(self):
        fixtures = json.loads((ROOT / "scripts/dev/demo.json").read_text(encoding="utf-8"))
        for readme, (locale, display_name) in READMES.items():
            with self.subTest(readme=readme):
                content = (ROOT / readme).read_text(encoding="utf-8")
                headings = re.findall(r"<h1\b[^>]*>(.*?)</h1>", content, re.DOTALL)
                self.assertEqual(len(headings), 1)
                self.assertTrue(headings[0].startswith(display_name + " · "))
                self.assertIn(display_name, content.split("</h1>", 1)[1])
                self.assertNotIn("Shelf", content)
                self.assertNotIn("书架", content)
                for name in ("project", "task"):
                    self.assertIn(fixtures[locale][name], content)
                self.assertIn(fixtures[locale]["people"]["bob"], content)
                self.assertIn(f"POLKA_DEMO_LANGUAGE={locale} sh scripts/dev/bootstrap.sh", content)

    def test_localized_readme_covers(self):
        covers = METADATA["readmeCovers"]
        self.assertEqual(set(covers), {locale for locale, _ in READMES.values()})
        self.assertEqual(METADATA["socialPreview"], covers["en"])
        hashes = set()
        for readme, (locale, title) in READMES.items():
            with self.subTest(readme=readme):
                name = covers[locale]
                self.assertIn(name, MANIFEST)
                self.assertIn(name, source.BINARY)
                page = Page((ROOT / readme).read_text(encoding="utf-8"))
                src, alt = page.images[0]
                self.assertEqual(src, name)
                self.assertIn(title, alt)
                data = (ROOT / name).read_bytes()
                digest = hashlib.sha256(data).hexdigest()
                self.assertEqual(digest, source.BINARY[name])
                self.assertNotIn(digest, hashes)
                hashes.add(digest)
                self.assertLess(len(data), 1_000_000)
                self.assertTrue(data.startswith(b"\xff\xd8"))
                self.assertNotIn(b"Exif\x00\x00", data)
                self.assertNotIn(b"http://ns.adobe.com/xap/", data)
                self.assertEqual(data[data.index(b"\xff\xc0") + 5:][:4], b"\x02\x80\x05\x00")

    def test_screenshot_tours(self):
        names = {path for path in MANIFEST if path.startswith("docs/screenshots/")}
        self.assertEqual(len(names), 8)
        for name in names:
            data = (ROOT / name).read_bytes()
            self.assertEqual(hashlib.sha256(data).hexdigest(), source.BINARY[name])
            self.assertLess(len(data), 500_000)
            self.assertTrue(data.startswith(b"\xff\xd8") and data.endswith(b"\xff\xd9"))
            self.assertNotIn(b"Exif\x00\x00", data)
            self.assertNotIn(b"http://ns.adobe.com/xap/", data)
        for readme in READMES:
            suffix = readme.removeprefix("README")
            guide = "docs/guides/pulse" + suffix
            self.assertIn(guide, MANIFEST)
            self.assertIn(guide, Page((ROOT / readme).read_text(encoding="utf-8")).links)
            index = (ROOT / ("docs/guides/index" + suffix)).read_text(encoding="utf-8")
            self.assertIn(f"](pulse{suffix})", index)
            body = (ROOT / guide).read_text(encoding="utf-8")
            images = re.findall(r"!\[[^\]]+\]\((\.\./screenshots/[^)]+)\)", body)
            self.assertEqual({"docs" + path[2:] for path in images}, names)
            self.assertEqual(len(images), len(names))
            for other in READMES.keys() - {readme}:
                self.assertIn("](pulse" + other.removeprefix("README") + ")", body)

    def test_local_widgets(self):
        labels = {"en": "Internal use", "ru": "Для внутренних нужд", "zh-CN": "内部使用"}
        for readme, (language, _) in READMES.items():
            with self.subTest(readme=readme):
                page = Page((ROOT / readme).read_text(encoding="utf-8"))
                badges = [path for path, _ in page.images if path.startswith("docs/brand/license")]
                self.assertEqual(len(badges), 1)
                badge = ElementTree.parse(ROOT / badges[0])
                self.assertEqual(badge.getroot().get("aria-label"), labels[language])
                self.assertEqual(badge.findtext("{*}text"), labels[language])
                self.assertEqual(sum(link.startswith("docs/guides/index") for link in page.links), 1)
        for svg in (ROOT / "docs/brand").glob("*.svg"):
            doc = ElementTree.parse(svg)
            for item in doc.iter():
                self.assertIn(item.tag.split("}")[-1], {"svg", "title", "rect", "g", "path", "circle", "text"})
                for key, value in item.attrib.items():
                    self.assertFalse(key.lower().startswith("on"))
                    self.assertNotIn("href", key)
                    self.assertNotIn("url(", value)

    def test_github_counters(self):
        labels = {"en": ("Stars", "Downloads"), "ru": ("Звёзды", "Скачивания"), "zh-CN": ("星标", "下载量")}
        for readme, (language, _) in READMES.items():
            with self.subTest(readme=readme):
                content = (ROOT / readme).read_text(encoding="utf-8")
                page = Page(content)
                rows = re.findall(r'<p align="center">(.*?)</p>', content, re.S)
                counters = [Page(row).images for row in rows if "img.shields.io/" in row]
                self.assertEqual(len(counters), 1)
                self.assertEqual(len(counters[0]), 2)
                links = [url for url in page.links if url.endswith("/stargazers")]
                self.assertEqual(len(links), 1)
                repo = urlsplit(links[0]).path.removesuffix("/stargazers")
                self.assertRegex(repo, r"^/[\w.-]+/[\w.-]+$")
                self.assertIn("https://github.com" + repo + "/releases", page.links)
                badges = [urlsplit(src) for src, _ in page.images if src.startswith("https://img.shields.io/")]
                self.assertEqual(len(badges), 2)
                self.assertEqual(badges[0].path, "/github/stars" + repo)
                self.assertEqual(badges[1].path, "/badge/dynamic/xml")
                for badge, label in zip(badges, labels[language]):
                    self.assertEqual(parse_qs(badge.query)["label"], [label])
                    self.assertEqual(parse_qs(badge.query)["style"], ["for-the-badge"])
                query = parse_qs(badges[1].query)
                # Count the source archive only, never its checksum. There are no public downloads
                # while the first release is a draft. Other errors should remain visible.
                self.assertEqual(query["url"], [
                    f"https://img.shields.io/github/downloads{repo}/polka-source.tar.gz.svg?displayAssetName=false&label=x"
                ])
                self.assertIn("no releases found", query["query"][0])

    def test_readmes_agree_and_every_local_link_ships(self):
        for name in sorted(MANIFEST):
            if not name.endswith(".md"):
                continue
            content = (ROOT / name).read_text(encoding="utf-8")
            page = Page(content)
            if name in READMES:
                self.assertEqual(set(page.links) & READMES.keys(), READMES.keys() - {name})
                self.assertEqual(len(page.images), 7)
                self.assertEqual(len({path for path, _ in page.images}), 7)
                for path, alt in page.images:
                    self.assertTrue(alt and path.startswith(("docs/brand/", "https://img.shields.io/")))
                for token in ("scripts/dev/bootstrap.sh", "POLKA_DEMO_PASSWORD", "localhost:4173",
                              "alice", "bob", "Codex", "CHANGELOG.md", "LICENSE"):
                    self.assertIn(token, content)
                for href in page.links:
                    if href.startswith("#"):
                        self.assertIn(href[1:], page.targets)
            local = page.links + [src for src, _ in page.images] + re.findall(r"\[[^\]]*\]\(([^)]+)\)", content)
            for link in local:
                if link.startswith(("https:", "http:", "mailto:", "#")):
                    continue
                dest = (ROOT / Path(name).parent / unquote(link.partition("#")[0])).resolve()
                rel = dest.relative_to(ROOT).as_posix()
                included = rel in MANIFEST or (dest.is_dir() and any(p.startswith(rel + "/") for p in MANIFEST))
                self.assertTrue(included, name + " -> " + link)


class FirstRun(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for filename in ("package.json", "scripts/dev/bootstrap.sh", "scripts/preflight.sh",
                         "scripts/dev/setup.mjs", "scripts/dev/demo.json", "infra/keycloak/realm.template.json",
                         "infra/server/up.sh", "infra/server/common.sh", "scripts/compose.sh"):
            dest = self.root / filename
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / filename, dest)

    def test_wrong_profiles_stop_before_docker(self):
        for profile in [".local/server", ".local/keycloak/realm.json"]:
            path = self.root / profile
            path.parent.mkdir(parents=True, exist_ok=True)
            path.touch()
            commands = [["scripts/dev/bootstrap.sh"], ["scripts/compose.sh", "ps"]] if "server" in profile else [
                ["infra/server/up.sh", "192.0.2.10"]
            ]
            for args in commands:
                result = subprocess.run(["sh", *args], cwd=self.root, capture_output=True, env={"PATH": "/usr/bin:/bin"})
                self.assertEqual(result.returncode, 2)
                self.assertIn(b"server", result.stderr.lower())
                self.assertFalse((self.root / ".env").exists())
            path.unlink()

    def test_bad_arguments_do_not_initialize(self):
        for cmd in (["scripts/dev/bootstrap.sh", "typo"], ["infra/server/up.sh", "192.0.2.10", "0"],
                    ["infra/server/up.sh", "192.0.2.10", "65536"], ["scripts/preflight.sh", "unsupported"]):
            result = subprocess.run(["sh", *cmd], cwd=self.root, capture_output=True)
            self.assertEqual(result.returncode, 2)
            self.assertFalse((self.root / ".env").exists())

    def test_demo_instructions_match_the_selected_readme_without_echoing_passwords(self):
        # Run only the shell entry point. The stand-ins check the language handoff
        # and make the optional scanner fail so both output streams are covered.
        scripts = self.root / "scripts"
        (scripts / "preflight.sh").write_text("exit 0\n")
        (scripts / "docker.sh").write_text(
            'case "$1" in\n'
            '  info) echo rootless ;;\n'
            '  run) echo "$@" | grep -q "POLKA_DEMO_LANGUAGE=$EXPECTED" ;;\n'
            '  *) exit 2 ;;\n'
            'esac\n'
        )
        (scripts / "compose.sh").write_text(
            'test -z "${POLKA_DEMO_LANGUAGE+x}" || exit 2\n'
            'test "$*" != "up -d clamav"\n'
        )
        for language, welcome, failure in (
            ("en", "Open", "failed"), ("ru", "Откройте", "не запустился"), ("zh-CN", "打开", "启动失败")
        ):
            with self.subTest(language=language):
                env = {"PATH": os.environ["PATH"], "EXPECTED": language, "POLKA_DEMO_PASSWORD": "fake-secret"}
                if language != "en":
                    env["POLKA_DEMO_LANGUAGE"] = language
                result = subprocess.run(
                    ["sh", "scripts/dev/bootstrap.sh"], cwd=self.root, env=env,
                    capture_output=True, encoding="utf-8", check=True,
                )
                for phrase in (welcome, "http://localhost:4173", "alice", "POLKA_DEMO_PASSWORD"):
                    self.assertIn(phrase, result.stdout)
                self.assertIn(failure, result.stderr)
                self.assertNotIn("fake-secret", result.stdout + result.stderr)

    @unittest.skipUnless(shutil.which("node"), "Demo setup is also executed inside the Node container")
    def test_demo_uses_first_installation_language(self):
        samples = json.loads((self.root / "scripts/dev/demo.json").read_text(encoding="utf-8"))

        def setup(language):
            return subprocess.run(
                ["node", "scripts/dev/setup.mjs"], cwd=self.root, capture_output=True,
                env={"PATH": os.environ["PATH"], "POLKA_DEMO_LANGUAGE": language},
            )

        self.assertNotEqual(setup("invalid").returncode, 0)
        config = self.root / ".env"
        self.assertFalse(config.exists())
        realm = self.root / ".local/keycloak/realm.json"
        for locale, sample in samples.items():
            with self.subTest(locale=locale):
                self.assertEqual(setup(locale).returncode, 0)
                self.assertTrue(f"POLKA_DEMO_LANGUAGE={locale}" in config.read_text().splitlines())
                users = json.loads(realm.read_text(encoding="utf-8"))["users"]
                self.assertEqual({u["username"]: u["firstName"] for u in users}, sample["people"])
                self.assertEqual({u["lastName"] for u in users}, {sample["brand"]})
                previous = realm.read_bytes()
                realm.unlink()
                self.assertEqual(setup("en" if locale != "en" else "ru").returncode, 0)
                self.assertTrue(previous == realm.read_bytes())
                realm.unlink()
                config.unlink()

    @unittest.skipUnless(shutil.which("node"), "Demo setup is also executed inside the Node container")
    def test_demo_setup_preserves_credentials_and_can_resume(self):
        def setup():
            return subprocess.run(["node", "scripts/dev/setup.mjs"], cwd=self.root, capture_output=True, check=True)

        first = setup()
        env = self.root / ".env"
        realm = self.root / ".local/keycloak/realm.json"
        original, original_realm = env.read_bytes(), realm.read_bytes()
        self.assertEqual(env.stat().st_mode & 0o077, 0)
        self.assertTrue(json.loads(original_realm)["users"])
        secret = dict(line.split(b"=", 1) for line in original.splitlines())[b"POLKA_DEMO_PASSWORD"]
        self.assertTrue(secret and secret in original_realm)
        again = setup()
        self.assertTrue(original == env.read_bytes() and original_realm == realm.read_bytes())
        realm.unlink()
        resumed = setup()
        self.assertTrue(original == env.read_bytes() and original_realm == realm.read_bytes())
        for result in (first, again, resumed):
            self.assertNotIn(secret, result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main()
