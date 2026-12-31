#!/usr/bin/env sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$repo"
if [ -e .local/server ] || { [ -f .env ] && grep -Eq '^(IDENTITY_DB_PASSWORD|API_DB_PASSWORD)=|^MINIO_ROOT_USER=polka-admin$' .env; }; then
  echo "This is a server installation. Use infra/server/up.sh or infra/server/stop.sh." >&2
  exit 2
fi
if [ "${COMPOSE_PROJECT_NAME:-}" = polka ]; then
  echo "The Compose project polka is reserved for the server." >&2
  exit 2
fi
exec sh scripts/docker.sh compose --env-file .env -f infra/compose/compose.yml -f infra/compose/compose.files.yml "$@"
