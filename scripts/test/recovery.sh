#!/usr/bin/env sh
# The restart recovery scenario now runs inside the disposable check project,
# so it no longer restarts or writes to the development stack.
set -eu
exec sh "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/check.sh" "$@"
