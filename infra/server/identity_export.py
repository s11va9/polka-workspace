"""Check local Keycloak CLI export and compare user IDs without logging account data."""
import argparse
import json
import os
from pathlib import Path
import re
import sys

REALMS = ("master", "polka-dev")


def require(condition, message):
    if not condition:
        sys.exit(message)


def exported_users(directory, counts):
    require(re.fullmatch(r"[1-9][0-9]*,(0|[1-9][0-9]*)", counts),
            "Set POLKA_IDENTITY_COUNTS to the original master,polka-dev user counts")
    require(directory.is_absolute() and not directory.is_symlink() and directory.is_dir()
            and not directory.stat().st_mode & 0o077, "Expected an absolute private Keycloak export directory")
    files = set()
    for path in directory.iterdir():
        require(not path.is_symlink() and path.is_file(), "Unexpected entry in Keycloak export")
        files.add(path.name)
    expected = {}
    for realm, count in zip(REALMS, map(int, counts.split(","))):
        ids = set()
        regular = 0
        parts = sum(name.startswith(realm + "-users-") for name in files)
        names = [realm + "-realm.json", *(f"{realm}-users-{i}.json" for i in range(parts))]
        for name in names:
            require(name in files, "Missing realm or user file in Keycloak export")
            files.remove(name)
            data = json.loads((directory / name).read_text(encoding="utf-8"))
            require(isinstance(data, dict) and data.get("realm") == realm and not data.get("federatedUsers"),
                    "Expected the original realm with local accounts")
            users = data.get("users", [] if name == names[0] else None)
            require(isinstance(users, list), "Invalid Keycloak users file")
            for user in users:
                uid = user.get("id") if isinstance(user, dict) else None
                require(isinstance(uid, str) and uid.strip() and uid not in ids, "Invalid or duplicate user ID")
                ids.add(uid)
                if not user.get("serviceAccountClientId"):
                    regular += 1
        require(regular == count, f"Original and exported user counts differ for {realm}")
        expected[realm] = ids
    require(not files, "Only master and polka-dev exports with local accounts are supported")
    return expected


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--verify", action="store_true", help="Compare with user IDs returned by PostgreSQL on stdin")
    args = parser.parse_args()
    expected = exported_users(args.directory, os.environ.get("POLKA_IDENTITY_COUNTS", ""))
    if args.verify:
        actual = json.load(sys.stdin)
        require(isinstance(actual, dict) and actual.keys() == expected.keys() and
                all(isinstance(actual[k], list) and len(actual[k]) == len(ids) and set(actual[k]) == ids
                    for k, ids in expected.items()),
                "Identity database differs from export. Keep access closed and restore the verified backup.")


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, TypeError):
        sys.exit("Cannot read Keycloak export or database user IDs. Check private files and database state.")
