#!/bin/sh
# 导出离线镜像包：版本标签 + latest 必须同时写入 manifest
set -eu

cd "$(dirname "$0")/.."

VERSION=${1:-$(node -p "require('./package.json').version")}
IMAGE=${IMAGE_NAME:-ghcr.io/apadn/cineflow}
OUT="dist/cineflow-image-${VERSION}-amd64.tar"

mkdir -p dist

# docker save 只保存显式传入的标签，不传 latest 会导致 NAS 上 cineflow:latest 找不到
docker tag "${IMAGE}:${VERSION}" "${IMAGE}:latest"
docker save "${IMAGE}:${VERSION}" "${IMAGE}:latest" -o "$OUT"

# 验证双标签确实写进了 manifest，失败则直接退出，避免上传残缺包
if ! tar -xOf "$OUT" manifest.json | grep -q ":latest"; then
  echo "错误：镜像包缺少 latest 标签" >&2
  exit 1
fi

echo "$OUT"
ls -lh "$OUT"
