#!/usr/bin/env sh
# Self-test for scripts/test/check.sh: hostile POLKA_CHECK_PROJECT values and state paths
# are refused before anything is created, started or deleted. Needs no Docker.
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$repo"
sentinel=.local/check-guard-sentinel
git_present=0
if [ -e .git ]; then git_present=1; fi
test -f scripts/test/check.sh
test -f package.json
test ! -e "$sentinel" || { echo "Refusing to overwrite an existing sentinel" >&2; exit 1; }
mkdir -p "$sentinel" .local/check
touch "$sentinel/keep"
failed=0

for name in 'polka-check-/../../..' 'polka-check-a/../../../apps' 'polka-check-..' 'polka-check/x' 'polka-check-a/../..' \
  'polka-check-a/b' 'polka-check-A' 'polka-check-a.b' 'polka-check-' 'polka-dev' 'x-polka-check' \
  "$(printf 'polka-check-a\n../..')"; do
  status=0
  POLKA_CHECK_PROJECT="$name" sh scripts/test/check.sh >/dev/null 2>&1 || status=$?
  if [ "$status" != 2 ]; then
    echo "FAIL: project name accepted or unexpected status $status: $name"
    failed=1
  fi
done

for path in .local/check/../check-guard-sentinel .local/check/polka-check-/.. \
  .local/check-guard-sentinel .local/check/polka-dev; do
  if python3 scripts/test/check_env.py "$path" >/dev/null 2>&1; then
    echo "FAIL: check_env.py accepted state path $path"
    failed=1
  fi
done

[ -f "$sentinel/keep" ] && [ -f package.json ] && [ -f scripts/test/check.sh ] && { [ "$git_present" = 0 ] || [ -e .git ]; } || {
  echo "FAIL: files outside the check state were removed"
  failed=1
}
unlink "$sentinel/keep"
rmdir "$sentinel"
[ "$failed" = 0 ] && echo "PASS: check.sh refuses unsafe project names and state paths"
exit "$failed"
