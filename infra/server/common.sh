# Shared by infra/server/up.sh and superuser.sh (sourced, not executed).
# Settings of this installation live in .local/server/settings; the environment overrides them.
dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(CDPATH= cd -- "$dir/../.." && pwd)
env="$root/.env"
settings="$root/.local/server/settings"
if [ -f "$settings" ]; then
  # Values from an earlier up.sh; explicit environment variables win.
  saved_host=$(sed -n 's/^POLKA_SERVER_HOST=//p' "$settings")
  saved_port=$(sed -n 's/^POLKA_SERVER_PORT=//p' "$settings")
  saved_keycloak=$(sed -n 's/^POLKA_KEYCLOAK_PORT=//p' "$settings")
  saved_mail=$(sed -n 's/^POLKA_MAIL_PORT=//p' "$settings")
  saved_extra=$(sed -n 's/^POLKA_EXTRA_COMPOSE=//p' "$settings")
fi
POLKA_SERVER_HOST=${POLKA_SERVER_HOST:-${saved_host:-}}
POLKA_SERVER_PORT=${POLKA_SERVER_PORT:-${saved_port:-443}}
POLKA_KEYCLOAK_PORT=${POLKA_KEYCLOAK_PORT:-${saved_keycloak:-8180}}
POLKA_MAIL_PORT=${POLKA_MAIL_PORT:-${saved_mail:-8025}}
POLKA_EXTRA_COMPOSE=${POLKA_EXTRA_COMPOSE:-${saved_extra:-}}
origin() {
  if [ "$POLKA_SERVER_PORT" = 443 ]; then echo "$1://$POLKA_SERVER_HOST"; else echo "$1://$POLKA_SERVER_HOST:$POLKA_SERVER_PORT"; fi
}
export_settings() {
  POLKA_ORIGIN=$(origin https)
  POLKA_WS_ORIGIN=$(origin wss)
  export POLKA_SERVER_HOST POLKA_SERVER_PORT POLKA_KEYCLOAK_PORT POLKA_MAIL_PORT POLKA_ORIGIN POLKA_WS_ORIGIN
  export POLKA_SERVER_DIR="$dir"
}
compose() {
  docker compose -p polka --project-directory "$root/infra/compose" --env-file "$env" \
    -f "$root/infra/compose/compose.yml" -f "$root/infra/compose/compose.files.yml" -f "$dir/compose.server.yml" \
    ${POLKA_EXTRA_COMPOSE:+-f "$POLKA_EXTRA_COMPOSE"} "$@"
}
