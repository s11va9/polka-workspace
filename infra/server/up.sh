#!/usr/bin/env sh
# Installs or updates ПОЛКА on one server, opened at https://<IPv4>[:port]/:
#   sh infra/server/up.sh 192.0.2.10          (HTTPS on 443)
#   sh infra/server/up.sh 192.0.2.10 8445     (HTTPS on 8445, when 443 belongs to something else)
# The first run creates .env with random secrets and a Keycloak realm without demo accounts. Later runs
# (also without arguments) keep them and the saved address, rebuild the application image from this
# checkout, apply migrations and restart services. Only the one HTTPS port is published to the network.
set -eu
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/common.sh"
if [ "${1:-}" = --check ] && [ "$#" -eq 1 ]; then
  exec sh "$root/scripts/preflight.sh" server
fi
[ "$#" -le 2 ] || { echo "Usage: sh infra/server/up.sh [--check | IPv4 [port]]" >&2; exit 2; }
[ $# -ge 1 ] && POLKA_SERVER_HOST=$1
[ $# -ge 2 ] && POLKA_SERVER_PORT=$2
case "$POLKA_SERVER_HOST" in
  "" | *[!0-9.]*) echo "usage: sh infra/server/up.sh <IPv4 address of this server> [HTTPS port]" >&2; exit 2 ;;
esac
for port in "$POLKA_SERVER_PORT" "$POLKA_KEYCLOAK_PORT" "$POLKA_MAIL_PORT"; do
  case "$port" in "" | 0* | *[!0-9]*) echo "Use a port between 1 and 65535" >&2; exit 2 ;; esac
  [ "$port" -le 65535 ] || { echo "Port out of range" >&2; exit 2; }
done
sh "$root/scripts/preflight.sh" server
ip -4 -o addr show | grep -Fq " $POLKA_SERVER_HOST/" ||
  { echo "Choose an IPv4 address assigned to this server" >&2; exit 1; }
export_settings
realm="$root/.local/server/import/polka-dev-realm.json"

if [ ! -f "$env" ]; then
  # Random secrets, written once and never printed. POLKA_DEMO_PASSWORD only satisfies the test
  # services of the shared Compose file; no account uses it here.
  (umask 077 && python3 - "$env" <<'PY'
import secrets, sys
values = {
    "POSTGRES_PASSWORD": secrets.token_hex(24),
    "MINIO_ROOT_USER": "polka-admin",
    "MINIO_ROOT_PASSWORD": secrets.token_hex(24),
    "POLKA_DEMO_PASSWORD": secrets.token_hex(24),
    "KC_BOOTSTRAP_ADMIN_USERNAME": "polka-admin",
    "KC_BOOTSTRAP_ADMIN_PASSWORD": secrets.token_hex(24),
}
with open(sys.argv[1], "x", encoding="utf-8") as file:
    file.writelines(f"{key}={value}\n" for key, value in values.items())
PY
  )
  echo "Созданы секреты: $env (права 0600, не пересылайте этот файл)"
fi
python3 "$dir/credentials.py" "$env"
python3 "$dir/realm.py" "$root/infra/keycloak/realm.template.json" "$POLKA_ORIGIN" "$realm"

compose config --quiet
legacy=$(docker volume ls -q --filter name='^polka_keycloak_data$')
identity_import=${POLKA_IDENTITY_IMPORT:-}
identity_ready="$root/.local/server/identity-postgres"
if [ -n "$legacy" ] && [ ! -f "$identity_ready" ]; then
  if [ -z "$identity_import" ]; then
    echo "Existing Keycloak data detected. Complete the offline identity migration in docs/runbooks/server-install.md first." >&2
    exit 1
  fi
  python3 "$dir/identity_export.py" "$identity_import"
  # A previous attempt may already have started the PostgreSQL-backed service.
  current_login=$(compose ps -q keycloak)
  if [ -n "$current_login" ] && [ "$(docker inspect --format '{{index .Config.Cmd 0}}' "$current_login")" != start ]; then
    echo "Stop the legacy Keycloak before exporting its data in a maintenance window" >&2
    exit 1
  fi
elif [ -n "$identity_import" ]; then
  echo "Identity import requires an unmigrated legacy installation. For ordinary updates omit POLKA_IDENTITY_IMPORT." >&2
  exit 1
fi
compose build api minio storage-setup keycloak
app_build=$(docker image inspect --format '{{.Id}}' polka/app:server)
login_build=$(docker image inspect --format '{{.Id}}' polka/keycloak:26.6.0)
# Close the public endpoint before migrations. A failed update must leave it closed.
running=$(compose ps -q)
if [ -n "$running" ]; then
  compose stop -t 60 proxy
  compose stop -t 60 web api collab worker keycloak
fi
compose up -d --wait --wait-timeout 120 postgres
identity_query() {
  compose exec -T postgres psql -XAt -v ON_ERROR_STOP=1 -U polka -d polka_identity -c "$1"
}
if [ -f "$identity_ready" ]; then
  [ "$(identity_query "SELECT count(*) FROM realm WHERE name IN ('master','polka-dev')")" = 2 ] ||
    { echo "Installed identity database missing or incomplete. Restore the verified backup." >&2; exit 1; }
fi
compose run --rm --no-deps migrate
compose exec -T postgres psql -Xq -U polka -d polka <"$dir/access.sql"
if [ -n "$identity_import" ]; then
  # A retry after a complete import must never run import against the existing database.
  populated=$(identity_query "SELECT EXISTS(SELECT FROM pg_tables WHERE schemaname='public')")
  if [ "$populated" = f ]; then
    # The exported master already contains its administrator. Keycloak 26.6 otherwise
    # tries to bootstrap the same name again and aborts the import. Keep any SQL errors private.
    import_log=$(mktemp "$root/.local/server/keycloak-import.XXXXXX")
    if ! compose run --rm --no-deps -v "$identity_import:/migration:ro" --entrypoint /bin/bash keycloak -ec \
      'unset KC_BOOTSTRAP_ADMIN_USERNAME KC_BOOTSTRAP_ADMIN_PASSWORD; exec /opt/keycloak/bin/kc.sh import --dir /migration --override false' \
      >"$import_log" 2>&1; then
      echo "Keycloak import failed. Check the private log $import_log and the migration runbook." >&2
      exit 1
    fi
  fi
  identity_query "SELECT json_object_agg(r.name, ARRAY(SELECT u.id FROM user_entity u WHERE u.realm_id=r.id)) FROM realm r" |
    python3 "$dir/identity_export.py" "$identity_import" --verify
fi
check_build() {
  actual=$(docker inspect --format '{{.Image}}' "$(compose ps -q "$1")")
  [ "$actual" = "$2" ] || { echo "Unexpected image for $1, deployment incomplete" >&2; exit 1; }
}
compose up -d --wait --wait-timeout 1200 keycloak
check_build keycloak "$login_build"

# Later realm settings (sign-in policy, second factor flows, polka-web client) reach an existing
# installation through the admin API on loopback; accounts and passwords stay untouched.
KC_URL="http://127.0.0.1:$POLKA_KEYCLOAK_PORT" \
  python3 "$root/infra/lan/sync_realm.py" "$realm" "$POLKA_ORIGIN" "$env" --server
python3 "$dir/master_frontend.py" "$env" "http://127.0.0.1:$POLKA_KEYCLOAK_PORT"

compose up -d --wait --wait-timeout 1200 api worker collab web
for service in api worker collab web; do
  check_build "$service" "$app_build"
done
printf 'Application image %s, login image %s\n' "$app_build" "$login_build"
compose up -d clamav || echo 'ClamAV startup failed. Attachments await scanning; inspect the clamav service.' >&2
cat >"$settings" <<SETTINGS
POLKA_SERVER_HOST=$POLKA_SERVER_HOST
POLKA_SERVER_PORT=$POLKA_SERVER_PORT
POLKA_KEYCLOAK_PORT=$POLKA_KEYCLOAK_PORT
POLKA_MAIL_PORT=$POLKA_MAIL_PORT
POLKA_EXTRA_COMPOSE=$POLKA_EXTRA_COMPOSE
SETTINGS
touch "$identity_ready"
# Rebind the current Caddyfile without recreating any verified dependency.
compose up -d --no-deps --force-recreate proxy
# On a new volume Caddy generates the CA after the container starts.
attempt=0
until certificate=$(compose exec -T proxy cat /data/caddy/pki/authorities/local/root.crt 2>/dev/null) && [ -n "$certificate" ]; do
  attempt=$((attempt + 1))
  [ "$attempt" -lt 30 ] || { echo "Caddy did not publish its root certificate" >&2; exit 1; }
  sleep 1
done
printf '%s\n' "$certificate" >"$root/.local/server/polka-root.crt"
echo "ПОЛКА: $POLKA_ORIGIN/"
echo "Корневой сертификат для браузеров: $root/.local/server/polka-root.crt"
echo "Консоль учётных записей (только через SSH-туннель на порт $POLKA_KEYCLOAK_PORT):"
echo "  ssh -L $POLKA_KEYCLOAK_PORT:127.0.0.1:$POLKA_KEYCLOAK_PORT <пользователь>@$POLKA_SERVER_HOST"
echo "  затем http://127.0.0.1:$POLKA_KEYCLOAK_PORT/admin/master/console/#/polka-dev"
grep -q '^SMTP_HOST=.' "$env" || echo "Для отправки писем настройте SMTP в .env" >&2
