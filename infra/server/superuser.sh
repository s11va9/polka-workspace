#!/usr/bin/env sh
# Creates the organization and names its first superuser (one time, on a fresh installation):
#   sh infra/server/superuser.sh --email admin@example.org --name "Имя Фамилия" --organization "Компания"
# The role is granted at the person's first sign-in with this email (marked verified in Keycloak).
set -eu
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/common.sh"
[ -n "$POLKA_SERVER_HOST" ] || { echo "Run sh infra/server/up.sh <IPv4> first" >&2; exit 1; }
export_settings
compose exec -T api node scripts/admin/bootstrap-superuser.js "$@"
