#!/usr/bin/env sh
# Start a LAN instance at https://$POLKA_LAN_HOST/ using the existing dev realm and volumes.
# Supply the address on first use. Later updates may reuse the last successful selection.
set -eu
lan=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(CDPATH= cd -- "$lan/../.." && pwd)
# A linked worktree shares the main checkout's local configuration. A source archive has no .git.
if [ -f "$root/.git" ] && common=$(git -C "$root" rev-parse --path-format=absolute --git-common-dir); then
  case "$common" in */.git) root=${common%/.git} ;; esac
fi
host=${POLKA_LAN_HOST:-}
if [ -z "$host" ] && [ -f "$root/.local/lan/host" ]; then
  IFS= read -r host <"$root/.local/lan/host"
fi
case "$host" in *[!0-9.]* | "") echo "Set POLKA_LAN_HOST to the IPv4 address of a local interface" >&2; exit 2 ;; esac
ip -4 -o addr show | grep -Fq " $host/" || { echo "$host is not an address of this machine" >&2; exit 1; }
export POLKA_LAN_HOST="$host" POLKA_LAN_DIR="$lan"
compose() {
  sh "$root/scripts/docker.sh" compose --project-directory "$root/infra/compose" --env-file "$root/.env" \
    -f "$root/infra/compose/compose.yml" -f "$root/infra/compose/compose.files.yml" -f "$lan/compose.lan.yml" "$@"
}

compose build api keycloak
compose up -d --wait --wait-timeout 420 proxy api worker collab web keycloak mail
compose up -d clamav || echo 'ClamAV startup failed. Attachments await scanning; inspect the clamav service.' >&2
# A bind-mounted Caddyfile can change without Compose recreating the container.
# Reload validates the replacement and retains the old configuration on failure.
compose exec -T proxy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile

# Keycloak imports the realm template only into an empty volume. Settings added to the template
# later (sign-in policy, second factor flows, demo-account role, polka-web client with this stand's
# HTTPS address, realm mail) reach the running realm through the admin API on loopback.
python3 "$lan/sync_realm.py" "$lan/../keycloak/realm.template.json" "https://$host" "$root/.env"

mkdir -p "$root/.local/lan"
compose exec -T proxy cat /data/caddy/pki/authorities/local/root.crt >"$root/.local/lan/polka-lan-root.crt"
printf '%s\n' "$host" >"$root/.local/lan/host"
echo "Стенд: https://$host/"
echo "Корневой сертификат для браузеров коллег: $root/.local/lan/polka-lan-root.crt"
echo "Почта стенда (только на этой машине): http://127.0.0.1:8025/"
