#!/usr/bin/env python3
"""Check or package a reviewed list of public files without using the Git history."""
import argparse
import gzip
import hashlib
import io
from pathlib import Path, PurePosixPath
import re
import tarfile
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = "scripts/release/source-files.txt"
# Review pixels and metadata before accepting replacement artwork.
BINARY = {
    "apps/web/src/app/login-desk.webp": "96a144bb12dce58953a9354989233692a85b79087ac46e66818b31e5fcc6d29f",
    "docs/brand/polka.en.jpg": "cbb244be54d2b58d6b0310ad439a035059793d76dd942d6926a075fda8c96203",
    "docs/brand/polka.jpg": "4935e427243c4d0337d4129dbd1de46b85ebf80f8fe7add1a3f80b6da510ff39",
    "docs/brand/polka.zh-CN.jpg": "d34ba81deeabb5a43158942464066cc8b82173b86cb1b76a3750fb4480d5d9e5",
    "docs/screenshots/pulse-board.jpg": "add9000f1933d2d0c07a4cf9606a4dad65e3bac0ea44a4be0488e2c1e3afdab1",
    "docs/screenshots/pulse-calendar.jpg": "28e19e0755937d6c8e31e1be54a1e6b082e52a113039f4065075e23f4d6ef2f4",
    "docs/screenshots/pulse-card.jpg": "2d88d68cc71abdf07594883dd9950ab42459547db7bdd0633ef8d1829e3668bd",
    "docs/screenshots/pulse-discussion-mobile.jpg": "4ad05af9bce87c7401989c236f744e62b091852d5c016eacbad4bc82e6cf3db3",
    "docs/screenshots/pulse-documents.jpg": "8b8a3cd1744752fffca328aaafeca5748a284ec255b4c67274f41501e8665fac",
    "docs/screenshots/pulse-gantt.jpg": "8bd3f0c3c337e37b5eec400a103a64ac6702a23ae0d72c9ac46d492a95416822",
    "docs/screenshots/pulse-list.jpg": "ab6b182fc2783aded0fffcf6c35e5ca95d9cf45dbaacdec60110b014eef92687",
    "docs/screenshots/pulse-members.jpg": "a1f2c52ce7fc951200b604b276c0f6673d6caf59937bc3c40608c647e4856db2",
}
DOTFILES = {
    ".env.example", ".dockerignore", ".gitignore", ".prettierignore", ".prettierrc.json",
    ".github/workflows/ci.yml", ".github/ISSUE_TEMPLATE/bug.yml",
    ".github/ISSUE_TEMPLATE/idea.yml", ".github/ISSUE_TEMPLATE/config.yml",
    ".github/pull_request_template.md", ".github/repository.json",
}
EXCLUDED = {
    "dist", "dist-keycloak", "node_modules", "coverage", "test-results", "__pycache__",
    "playwright-report", ".pnpm-store", ".worktrees", ".runtime", "realm.json", "storagestate.json",
    "storage-state.json", "id_ed25519", "id_ecdsa", "id_rsa",
}
PRIVATE_SUFFIXES = {
    ".log", ".har", ".dump", ".sqlite", ".sqlite3", ".bak", ".backup", ".pem", ".key",
    ".p12", ".pfx", ".tar", ".gz", ".xz", ".zip", ".7z", ".pyc", ".diff", ".patch",
    ".kdbx", ".tgz", ".bz2", ".zst", ".pyo",
}
KEY = re.compile(rb"-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY(?: BLOCK)?-----")
TOKEN = re.compile(
    rb"\b(?:gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[\w]{35,}|glpat-[\w-]{15,}|"
    rb"(?:AKIA|ASIA)[A-Z0-9]{16}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,})\b"
)


def normalize(value):
    value = unicodedata.normalize("NFKC", value).casefold()
    return value.translate(dict.fromkeys((0x200B, 0x200C, 0x200D, 0x2060, 0xFEFF)))


def read_terms(path, root):
    if path is None:
        return []
    if path.resolve().is_relative_to(root):
        raise ValueError("Keep the private terms outside the source tree")
    terms = [t.strip() for t in path.read_text(encoding="utf-8-sig").splitlines() if t.strip()]
    if not terms:
        raise ValueError("Private terms file is empty")
    return terms


def local_secrets(root):
    env = root / ".env"
    if env.is_symlink() or not env.is_file():
        return []
    secrets = []
    for line in env.read_bytes().splitlines():
        name, sep, value = line.partition(b"=")
        value = value.strip().strip(b"'\"")
        if sep and len(value) >= 8 and re.search(rb"PASSWORD|SECRET|TOKEN|PRIVATE_KEY|PASSPHRASE", name, re.I):
            secrets.append(value)
    return secrets


def sensitive_path(name):
    if name == ".env.example":
        return False
    parts = PurePosixPath(name.casefold()).parts
    for part in parts:
        if (part in EXCLUDED or part in {".local", ".aws", ".ssh", ".auth", ".npmrc", ".netrc", ".envrc"}
                or part == ".env" or part.startswith(".env.") or part.endswith(".env") or ".env." in part
                or part.endswith("-realm.json") or ("-users-" in part and part.endswith(".json"))
                or ".sqlite" in part or ".tar." in part or PurePosixPath(part).suffix in PRIVATE_SUFFIXES):
            return True
    return False


def check_content(name, data, secrets, terms, number):
    if KEY.search(data) or TOKEN.search(data) or any(value in data for value in secrets):
        raise ValueError(f"Potential secret in entry {number}")
    if name == ".env.example":
        for line in data.splitlines():
            line = line.strip()
            if line and not line.startswith(b"#") and not re.fullmatch(rb"[A-Z][A-Z_0-9]*=", line):
                raise ValueError("Environment template must contain empty values only")
    if terms:
        content = normalize(name + "\n" + data.decode("utf-8", "ignore"))
        if any(term in content for term in terms):
            raise ValueError(f"Private term in entry {number}")


def checked_file(root, name):
    rel = PurePosixPath(name)
    if (not name or rel.is_absolute() or name != rel.as_posix() or "\\" in name
            or ".." in rel.parts or not name.isprintable()):
        raise ValueError("Invalid relative file name in source list")
    if name not in DOTFILES and any(part.startswith(".") for part in rel.parts):
        raise ValueError("Unexpected hidden file or directory in source list")
    if (sensitive_path(name) or "evidence" in PurePosixPath(name.casefold()).parts
            or name.casefold().startswith(("docs/releases/", "tools/plan/", "planning/"))):
        raise ValueError("Private or generated path in source list")
    path = root
    for part in rel.parts:
        path /= part
        if path.is_symlink():
            raise ValueError("Links are not allowed in a source release")
    if not path.is_file():
        raise ValueError("Missing regular file in source list")
    return path


def collect(root, deny=()):
    manifest = checked_file(root, MANIFEST)
    names = manifest.read_text(encoding="utf-8").splitlines()
    if names != sorted(set(names)) or MANIFEST not in names:
        raise ValueError("Expected a sorted, unique source list including itself")
    secrets = local_secrets(root)
    terms = [normalize(t.strip()) for t in deny if t.strip()]
    entries = {}
    for number, name in enumerate(names, 1):
        path = checked_file(root, name)
        data = path.read_bytes()
        check_content(name, data, secrets, terms, number)
        if name in BINARY:
            if hashlib.sha256(data).hexdigest() != BINARY[name]:
                raise ValueError(f"Binary requires a new review: {name}")
        else:
            if b"\0" in data:
                raise ValueError(f"Unreviewed binary in source list entry {number}")
            data.decode("utf-8")
        entries[name] = data
    return entries


def write_archive(output, entries):
    # No filesystem ownership, path, creation time, executable bits or Git commit annotations.
    # Stage in memory so validation or serialization failures cannot leave a partial release.
    buffer = io.BytesIO()
    with gzip.GzipFile(fileobj=buffer, mode="wb", filename="", mtime=0) as compressed:
        with tarfile.open(fileobj=compressed, mode="w", format=tarfile.USTAR_FORMAT) as archive:
            for name, data in entries.items():
                member = tarfile.TarInfo("polka/" + name)
                member.mode = 0o755 if data.startswith(b"#!") else 0o644
                member.size = len(data)
                archive.addfile(member, io.BytesIO(data))
    with output.open("xb") as file:
        file.write(buffer.getbuffer())
    return hashlib.sha256(buffer.getbuffer()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", nargs="?", type=Path, help="new .tar.gz file outside the source tree")
    parser.add_argument("--check", action="store_true", help="only validate the source list and contents")
    parser.add_argument("--deny-file", type=Path, help="private terms, one per line, outside the source tree")
    args = parser.parse_args()
    if args.check == bool(args.output):
        parser.error("Choose --check or a new output file")
    if args.output and (args.output.resolve().is_relative_to(ROOT) or not args.output.name.endswith(".tar.gz")):
        parser.error("Use a .tar.gz path outside the source tree")
    try:
        deny = read_terms(args.deny_file, ROOT)
        entries = collect(ROOT, deny)
        if args.output:
            print("SHA256", write_archive(args.output, entries))
        print(f"Checked {len(entries)} source files")
    except OSError as error:
        parser.error(error.strerror or "Cannot read inputs or write archive")
    except (ValueError, tarfile.TarError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
