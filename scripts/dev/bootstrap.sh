#!/usr/bin/env sh
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
cd "$repo"
case "${1:-}" in
  "") [ "$#" -eq 0 ] || exit 2 ;;
  --check) [ "$#" -eq 1 ] || exit 2; exec sh scripts/preflight.sh demo ;;
  *) echo "Usage: sh scripts/dev/bootstrap.sh [--check]" >&2; exit 2 ;;
esac
sh scripts/preflight.sh demo
docker_security=$(sh scripts/docker.sh info --format '{{json .SecurityOptions}}')
case "$docker_security" in
  *rootless*) setup_user="0:0" ;;
  *) setup_user="$(id -u):$(id -g)" ;;
esac
language=${POLKA_DEMO_LANGUAGE:-en}
sh scripts/docker.sh run --rm --user "$setup_user" -e POLKA_DEMO_LANGUAGE="$language" -v "$repo:/workspace" -w /workspace node:24-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20 node scripts/dev/setup.mjs
# Compose reads the language saved at first setup, even when resuming from a different shell.
unset POLKA_DEMO_LANGUAGE
sh scripts/compose.sh config --quiet
sh scripts/compose.sh build api minio keycloak
sh scripts/compose.sh up -d --wait --wait-timeout 420 api worker collab web keycloak
sh scripts/compose.sh exec -T api node scripts/dev/ready.mjs
case "$language" in
  ru)
    warning='ClamAV не запустился. Вложения останутся недоступны до проверки.'
    login='Откройте http://localhost:4173 и войдите под именем alice.'
    password_hint='Пароль указан в POLKA_DEMO_PASSWORD в локальном файле .env. Не передавайте этот файл другим.'
    status='Для проверки вложений нужен ClamAV. Состояние сервисов покажет команда sh scripts/compose.sh ps.'
    ;;
  zh-CN)
    warning='ClamAV 启动失败。附件在扫描完成前不可用。'
    login='打开 http://localhost:4173 并以 alice 身份登录。'
    password_hint='请在本地 .env 文件中查看 POLKA_DEMO_PASSWORD。切勿分享此文件。'
    status='扫描附件需要 ClamAV。运行 sh scripts/compose.sh ps 查看服务状态。'
    ;;
  *)
    warning='ClamAV failed to start. Attachments stay unavailable until scanned.'
    login='Open http://localhost:4173 and sign in as alice.'
    password_hint='Use POLKA_DEMO_PASSWORD in the local .env file. Keep this file private.'
    status='Attachments require a healthy scanner. Check services with sh scripts/compose.sh ps.'
    ;;
esac
sh scripts/compose.sh up -d clamav || printf '%s\n' "$warning" >&2
printf '%s\n' "$login" "$password_hint" "$status"
