#!/usr/bin/env sh
# Runs all application checks in a disposable Compose project with fresh volumes,
# fresh secrets and no published ports. The development stack is never touched.
#
#   sh scripts/test/check.sh          static checks, unit, integration, storage, restart recovery
#   sh scripts/test/check.sh --e2e    the same plus Chromium scenarios
#
# POLKA_CHECK_PROJECT=polka-check-<name>  parallel runs (default polka-check)
# POLKA_CHECK_TOKEN_LIFESPAN=<seconds>    shorter access tokens in the throwaway realm
# POLKA_CHECK_KEEP=1                      leave the stack running for debugging
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$repo"

project=${POLKA_CHECK_PROJECT:-polka-check}
# The name becomes a Compose project and a directory that is deleted afterwards:
# only lowercase letters, digits and hyphens, so it can never contain "/" or "..".
case "$project" in
  polka-check | polka-check-[a-z0-9]*) ;;
  *) project= ;;
esac
case "$project" in
  "" | *[!a-z0-9-]*) echo "POLKA_CHECK_PROJECT must be polka-check or polka-check-<a-z0-9->" >&2; exit 2 ;;
esac
e2e=0
for arg in "$@"; do
  case "$arg" in
    --e2e) e2e=1 ;;
    *) echo "usage: sh scripts/test/check.sh [--e2e]" >&2; exit 2 ;;
  esac
done

state=.local/check/$project
network=${project}_default
worker_stopped=0
# Delete only the per-run directory inside this repository, never a resolved parent.
remove_state() {
  case "$(realpath -m -- "$state")" in
    "$(realpath -- "$repo")/.local/check/$project") rm -rf -- "$state" ;;
    *) echo "refusing to delete unexpected path $state" >&2; return 1 ;;
  esac
}
compose() {
  sh scripts/docker.sh compose -p "$project" --env-file "$state/.env" \
    -f infra/compose/compose.yml -f infra/compose/compose.files.yml -f infra/compose/compose.check.yml "$@"
}
finish() {
  status=$?
  trap - EXIT INT TERM
  if [ "$worker_stopped" = 1 ]; then compose start worker >/dev/null 2>&1 || true; fi
  if [ "${POLKA_CHECK_KEEP:-0}" = 1 ]; then
    echo "Kept $project. Stop it with: sh scripts/docker.sh compose -p $project down -v --remove-orphans"
  else
    compose down -v --remove-orphans >/dev/null 2>&1 || true
    sh scripts/docker.sh network rm "$network" >/dev/null 2>&1 || true
    remove_state
  fi
  exit "$status"
}

# Remove leftovers of an interrupted run of this same disposable project only.
if [ -f "$state/.env" ]; then compose down -v --remove-orphans >/dev/null 2>&1 || true; fi
python3 scripts/test/check_env.py "$state"
echo "POLKA_CHECK_NETWORK=$network" >>"$state/.env"
trap finish EXIT INT TERM

# Select a free subnet explicitly, even when automatic allocation is unavailable.
# Creating the network is atomic, so parallel runs simply move on to the next free /24.
sh scripts/docker.sh network rm "$network" >/dev/null 2>&1 || true
subnet=
for n in $(seq 20 250); do
  if sh scripts/docker.sh network create --subnet "172.29.$n.0/24" --label polka.check="$project" \
    "$network" >/dev/null 2>&1; then
    subnet=172.29.$n.0/24
    break
  fi
done
[ -n "$subnet" ] || { echo "no free 172.29.x.0/24 subnet for $project" >&2; exit 1; }
echo "Network $network uses $subnet"
compose config --quiet
compose build api keycloak
compose up -d --wait --wait-timeout 420 api worker collab web keycloak mail clamav
# Direct job fault tests run separately, so the background worker cannot consume their leases.
compose run --rm --no-deps check sh -c 'pnpm format:check && node scripts/test/contracts.mjs && pnpm lint && pnpm typecheck && pnpm test && POLKA_TEST_JOB_PHASE=ordinary pnpm exec vitest run --project integration && pnpm test:storage'
worker_stopped=1
compose stop -t 30 worker
compose run --rm --no-deps -e POLKA_TEST_JOB_PHASE=jobs check pnpm exec vitest run --project integration
compose start worker
worker_stopped=0

# A real collab restart between writing and reading the same durable document.
run=$(python3 -c 'import uuid; print(uuid.uuid4())')
compose run --rm --no-deps -e POLKA_RECOVERY_RUN="$run" -e POLKA_RECOVERY_PHASE=prepare \
  check pnpm exec vitest run --project recovery
compose restart collab
compose run --rm --no-deps -e POLKA_RECOVERY_RUN="$run" -e POLKA_RECOVERY_PHASE=verify \
  check pnpm exec vitest run --project recovery

if [ "$e2e" = 1 ]; then
  compose build e2e
  compose run --rm --no-deps e2e
fi
echo "PASS: isolated checks in Compose project $project"
