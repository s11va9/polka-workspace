#!/usr/bin/env sh
# POLKA uses the host's system Docker daemon; never select a temporary daemon.
set -eu
case "${DOCKER_HOST:-unix:///var/run/docker.sock}" in
  unix:///var/run/docker.sock) ;;
  *) echo "POLKA requires system Docker at /var/run/docker.sock; unset DOCKER_HOST." >&2; exit 2 ;;
esac
exec docker --host unix:///var/run/docker.sock "$@"
