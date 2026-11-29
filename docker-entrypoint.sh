#!/bin/sh
# 容器入口：以 root 启动时按 PUID/PGID 调整 node 用户，再降权执行。
set -e

if [ "$(id -u)" != "0" ]; then
  exec "$@"
fi

PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

if [ "$PGID" != "1000" ] || [ "$PUID" != "1000" ]; then
  groupmod -o -g "$PGID" node 2>/dev/null || true
  usermod -o -u "$PUID" node 2>/dev/null || true
  echo "[entrypoint] node -> ${PUID}:${PGID}"
fi

: "${DATA_DIR:=/data}"
mkdir -p "$DATA_DIR"
chown -R node:node "$DATA_DIR" 2>/dev/null || true

exec setpriv --reuid=node --regid=node --init-groups "$@"
