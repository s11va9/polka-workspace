#!/usr/bin/env python3
"""Check staged contents or an unpacked snapshot. Never print private names or values."""
import argparse
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from scripts.release import source


def index_files(root):
    # The worktree can differ from what the next commit would actually publish.
    git = ["git", "-c", f"safe.directory={root}", "-C", str(root)]
    entries = subprocess.check_output([*git, "ls-files", "--stage", "-z"]).split(b"\0")
    with subprocess.Popen([*git, "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as cat:
        for index, entry in enumerate(entries, 1):
            if not entry:
                continue
            info, path = entry.split(b"\t", 1)
            mode, oid, stage = info.split()
            if stage != b"0" or mode not in {b"100644", b"100755"}:
                raise ValueError(f"Unmerged or non-regular file in entry {index}")
            cat.stdin.write(oid + b"\n")
            cat.stdin.flush()
            header = cat.stdout.readline().split()
            if len(header) != 3 or header[:2] != [oid, b"blob"]:
                raise ValueError(f"Missing Git blob in entry {index}")
            size = int(header[2])
            data = cat.stdout.read(size)
            if len(data) != size or cat.stdout.read(1) != b"\n":
                raise ValueError(f"Incomplete Git blob in entry {index}")
            yield path.decode("utf-8"), data


def archive_files(root):
    skip = {".local", ".git", "node_modules", ".pnpm-store", ".worktrees", "__pycache__"}
    for folder, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d not in skip)
        for name in sorted(files):
            path = Path(folder) / name
            if path == root / ".env":
                continue
            if path.is_symlink() or not path.is_file():
                raise ValueError("Non-regular file in source snapshot")
            yield path.relative_to(root).as_posix(), path.read_bytes()


def check(root, archive=False, deny=()):
    secrets = source.local_secrets(root)
    terms = [source.normalize(t.strip()) for t in deny if t.strip()]
    if archive and (root / ".git").exists():
        raise ValueError("Use the index check inside Git")
    files = archive_files(root) if archive else index_files(root)
    count = 0
    try:
        for count, (name, data) in enumerate(files, 1):
            if source.sensitive_path(name):
                raise ValueError(f"Private or generated path in entry {count}")
            source.check_content(name, data, secrets, terms, count)
    finally:
        files.close()
    if not count:
        raise ValueError("No files to check")
    return count


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", action="store_true", help="Scan source files outside a Git checkout")
    parser.add_argument("--deny-file", type=Path, help="External list of private terms, one per line")
    args = parser.parse_args()
    try:
        count = check(ROOT, args.archive, source.read_terms(args.deny_file, ROOT))
    except (OSError, subprocess.SubprocessError):
        parser.error("Cannot read the input files or the Git index")
    except ValueError as error:
        parser.error(str(error))
    print(f"PASS: {count} {'source' if args.archive else 'indexed'} files checked")


if __name__ == "__main__":
    main()
