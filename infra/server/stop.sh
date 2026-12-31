#!/usr/bin/env sh
# Use the same Compose files, installation name and saved settings as up.sh.
set -eu
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/common.sh"
[ -n "$POLKA_SERVER_HOST" ] || { echo "No saved server installation" >&2; exit 1; }
export_settings
compose stop -t 60
