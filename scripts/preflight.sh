#!/usr/bin/env sh
# Read-only checks shared by the demo and the single-server installer.
set -eu
cd "$(dirname "$0")/.."
fail() { printf '%s\n' "$1" >&2; exit 2; }
[ "$#" -eq 1 ] || fail "Usage: sh scripts/preflight.sh demo|server"
[ -f package.json ] && [ -f infra/keycloak/realm.template.json ] || fail "Incomplete source directory."
[ -w . ] || fail "Run from a writable checkout."
for item in .env .local .local/keycloak .local/server .local/keycloak/realm.json; do
  [ ! -L "$item" ] || fail "Use regular, private installation files. Found a symbolic link."
done
if [ -e .env ]; then
  [ -f .env ] && [ -r .env ] || fail "Cannot read .env in this installation."
fi
case "$1" in
  demo)
    if [ -e .local/server ] || { [ -f .env ] && grep -Eq '^(IDENTITY_DB_PASSWORD|API_DB_PASSWORD)=|^MINIO_ROOT_USER=polka-admin$' .env; }; then
      fail "Server configuration found. Start the demo in a separate clean directory."
    fi
    project=${COMPOSE_PROJECT_NAME:-polka-dev}
    [ "$project" != polka ] || fail "The Compose project polka is reserved for the server."
    engine() { sh scripts/docker.sh "$@"; }
    ;;
  server)
    if [ -e .local/keycloak/realm.json ] || { [ -f .env ] && grep -q '^MINIO_ROOT_USER=polka-local-admin$' .env; }; then
      fail "Demo configuration found. Use a separate clean directory for the server."
    fi
    command -v ip >/dev/null || fail "Install iproute2 to check the server address."
    command -v python3 >/dev/null || fail "Install Python 3 for the server profile."
    project=polka
    engine() { docker "$@"; }
    ;;
  *) fail "Usage: sh scripts/preflight.sh demo|server" ;;
esac
if [ -f .env ]; then
  for key in POSTGRES_PASSWORD MINIO_ROOT_USER MINIO_ROOT_PASSWORD POLKA_DEMO_PASSWORD KC_BOOTSTRAP_ADMIN_USERNAME KC_BOOTSTRAP_ADMIN_PASSWORD; do
    grep -Eq "^${key}=.+" .env || fail "Incomplete .env. Restore the original configuration or start in a clean directory."
  done
fi
command -v docker >/dev/null || fail "Install Docker Engine and its Compose plugin."
engine info --format '{{.ServerVersion}}' >/dev/null || fail "Cannot reach Docker. Check that the engine is running and accessible."
engine compose version --short >/dev/null || fail "Install the Docker Compose plugin."
# Test the merge syntax used by the server, without creating any containers or networks.
if [ "$1" = server ]; then
  engine compose -p polka-preflight --env-file /dev/null -f - config --quiet <<'YAML' || fail "Update Compose to a version with !override support."
services:
  probe:
    image: scratch
    ports: !override []
YAML
fi
if [ ! -f .env ]; then
  volumes=$(engine volume ls -q --filter "label=com.docker.compose.project=$project")
  [ -z "$volumes" ] || fail "Existing data volumes found without .env. Restore the original configuration first."
fi
printf 'Polka %s prerequisites checked. No services started.\n' "$1"
