# ---------- 构建阶段 ----------
# 国内网络可加 --build-arg NODE_IMAGE=docker.1ms.run/library/node:22-bookworm-slim
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS builder

ARG NPM_REGISTRY=https://registry.npmjs.org
# 预编译二进制 / node 头文件的镜像基址；国内构建设为 https://registry.npmmirror.com/-/binary
# 不设的话 better-sqlite3 会去 GitHub Releases 拉预编译包、失败再走 node-gyp 编译，
# 这两步在无外网环境下都会卡住
ARG NPM_MIRROR=
ARG APT_MIRROR=
WORKDIR /app

# 编译 better-sqlite3 依赖（部分架构 / 无预编译包时需要）
RUN if [ -n "$APT_MIRROR" ]; then \
      sed -i "s|deb.debian.org|$APT_MIRROR|g" /etc/apt/sources.list 2>/dev/null || true; \
      sed -i "s|deb.debian.org|$APT_MIRROR|g" /etc/apt/sources.list.d/debian.sources 2>/dev/null || true; \
    fi \
    && apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
# npm 11 会拒绝 `npm config set <未知键>`，这里改用 npm_config_* 环境变量，
# prebuild-install / node-gyp 都是直接读环境变量的
RUN set -e; \
    if [ "$NPM_REGISTRY" != "https://registry.npmjs.org" ]; then \
      npm config set registry "$NPM_REGISTRY"; \
    fi; \
    if [ -n "$NPM_MIRROR" ]; then \
      export npm_config_better_sqlite3_binary_host_mirror="$NPM_MIRROR/better-sqlite3"; \
      export npm_config_disturl="$NPM_MIRROR/node"; \
    fi; \
    npm install --no-audit --no-fund

COPY tailwind.config.js postcss.config.js vite.config.js ./
COPY web ./web
COPY server ./server

RUN npm run build \
    && npm prune --omit=dev

# ---------- 运行阶段 ----------
FROM ${NODE_IMAGE} AS runtime

ARG NPM_REGISTRY

ENV NODE_ENV=production \
    PORT=8266 \
    DATA_DIR=/data \
    HOME=/home/node \
    TZ=Asia/Shanghai

WORKDIR /app

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/web-dist ./web-dist
COPY --from=builder /app/server ./server
COPY --from=builder /app/package.json ./package.json

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
    && mkdir -p /data && chown -R node:node /app /data

EXPOSE 8266

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8266)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server/src/index.js"]
