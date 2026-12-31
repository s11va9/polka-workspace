#!/bin/sh
set -eu
export TZ=UTC
ping=$(printf 'zPING\000' | nc -w 2 127.0.0.1 3310 | tr -d '\000')
[ "$ping" = PONG ]
version=$(printf 'zVERSION\000' | nc -w 2 127.0.0.1 3310 | tr -d '\000')
case "$version" in ClamAV*/*/*) ;; *) exit 1 ;; esac
stamp=${version##*/}
built=$(date -D '%a %b %e %T %Y' -d "$stamp" +%s)
now=$(date +%s)
age=$((now-built))
# Reject stale definitions and impossible future timestamps (one hour tolerates clock skew).
[ "$age" -ge -3600 ] && [ "$age" -le 604800 ]
