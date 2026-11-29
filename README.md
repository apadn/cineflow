# CineFlow

极简影视自动刮削器 · 监控下载目录 → AI 预清洗 → TMDB 匹配 → TMM 标准命名 → 自动转移入库 → 消息通知。

苹果极简风 Web UI，单容器部署，适配 x86 NAS / 小主机。

---

## 功能

| 模块 | 说明 |
| --- | --- |
| 目录监控 | chokidar 实时监听（含写入稳定性检测），定时补扫兜底，支持多目录 / 递归 / 类型提示 |
| 文件名解析 | 内置启发式解析器，支持 scene 命名、字幕组命名、`第01集`、`1x02`、`S01E02` 等风格 |
| AI 预清洗（可选） | 对接任意 OpenAI 兼容接口（llama.cpp / Ollama / LM Studio / OpenAI），先规范化片名再检索；未启用则完全跳过 |
| TMDB 刮削 | 支持 v3 API Key 与 v4 Read Token，多语言回退、中英混排拆分检索、置信度打分，低分转「待确认」可人工指定 |
| TMM 命名 | tinyMediaManager 标准模板，含季目录、单集标题、可选 TMDB/TVDB ID 与规格信息，模板 token 可自定义 |
| 转移入库 | 移动 / 硬链接 / 复制 / 软链接，跨设备自动降级，冲突自动改名，外挂字幕同步，空目录清理 |
| 元数据 | 写入 Kodi/Emby/Jellyfin 兼容 NFO（电影 / 剧集 / tvshow），下载 poster、fanart、logo、单集剧照 |
| 过滤规则 | 正则排除（内置你常用的 REMUX / UHD BluRay HEVC / DIY / 3D / MiniBD 等规则）、样本过滤、最小体积、忽略目录，支持一键预设 |
| 通知 | Bark、Telegram、Server酱、PushPlus、Gotify、ntfy、企业微信、钉钉、自定义 Webhook，可单独测试 |
| 媒体服务器 | Emby / Jellyfin 影片数、剧集数、在线会话、继续观看、最近入库、用户数；媒体库磁盘用量 |
| 网络诊断 | DNS、TMDB API、图片 CDN、TMDB 官网、代理、AI 服务、媒体服务器逐项测试，显示延迟与代理命中 |
| 代理 | HTTP / SOCKS 代理，可分别作用于 TMDB / AI / 通知 / 媒体服务器，支持 no-proxy 白名单 |
| 访问保护 | 可选单用户登录（scrypt 密码哈希 + HMAC 签名 Cookie） |

---

## 快速开始（Docker）

```bash
git clone <repo> cineflow && cd cineflow

# 按需修改卷映射：下载目录、媒体库目录
vim docker-compose.yml

docker compose up -d --build
```

打开 `http://<NAS-IP>:8266`。

### 国内网络加速构建

Docker Hub / npm 官方源 / Debian 源拉不动时，用镜像站作为构建参数（无需改 Dockerfile）：

```bash
docker build \
  --build-arg NODE_IMAGE=docker.1ms.run/library/node:22-bookworm-slim \
  --build-arg NPM_REGISTRY=https://registry.npmmirror.com \
  --build-arg APT_MIRROR=mirrors.aliyun.com \
  -t cineflow:1.0.0 .
```

`NODE_IMAGE` 换前缀即可（`dockerpull.org`、`hub.rat.dev` 同理）；`APT_MIRROR` 只影响构建阶段的编译依赖，不进运行镜像。

### 首次配置（3 步）

1. **设置 → TMDB**：填入 API Key，点「测试连接」
2. **媒体库**：添加「监控目录」（如 `/downloads`）和「媒体库目标」（电影库 / 剧集库各一个）
3. 丢一个视频文件到监控目录，任务页即可看到全流程

> TMDB Key 申请：<https://www.themoviedb.org/settings/api>（免费）。国内网络需要代理时到 **设置 → 代理与安全** 配置。

### 目录约定

容器内路径必须与 compose 中的挂载点一致：

```yaml
volumes:
  - ./config:/data                 # 配置 / SQLite / 日志
  - /volume1/downloads:/downloads  # 监控源
  - /volume1/media/movies:/media/movies
  - /volume1/media/tv:/media/tv
```

---

## 非 Docker 运行

```bash
npm install
npm run build
DATA_DIR=./data PORT=8266 npm start
# 开发模式（前后端热更新）
npm run dev
```

要求 Node.js ≥ 20（推荐 22）。

---

## 命名规则（TMM 标准）

默认（`TMM 默认` 预设）：

```
电影：/media/movies/黑客帝国 (1999)/黑客帝国 (1999).mkv
剧集：/media/tv/熊家餐馆 (2022)/Season 03/熊家餐馆 - S03E05 - 明天.mkv
```

可选预设：

- **TMM + TMDB/TVDB ID**：`黑客帝国 (1999) {tmdb-603}.mkv`、`熊家餐馆 (2022) {tvdb-421385}/`
- **TMM + 规格信息**：`黑客帝国 (1999) - 1080p BluRay x264 5.1.mkv`

可用 token：

```
${title} ${originalTitle} ${year} ${season:02} ${episode:02} ${episodeTitle}
${resolution} ${videoFormat} ${videoCodec} ${audioCodec} ${audioChannels}
${hdr} ${group} ${tmdbId} ${tvdbId} ${imdbId} ${collection}
```

`${season:02}` 表示补零两位。模板留空时回落到预设默认值，设置页有实时预览。

---

## AI 预清洗

支持任何 OpenAI 兼容的 `/v1/chat/completions` 接口。

**llama.cpp**

```bash
llama-server -m Qwen2.5-7B-Instruct-Q4_K_M.gguf \
  --host 0.0.0.0 --port 8080 -c 4096 -ngl 99
```

设置里填 `http://<IP>:8080/v1`，模型名可随便填（如 `local`）。

**Ollama**

```bash
ollama serve && ollama pull qwen2.5:7b
```

设置里填 `http://<IP>:11434/v1`，模型名 `qwen2.5:7b`。

模型只需做一件事：把文件名解析成

```json
{"title":"","year":null,"mediaType":"movie","season":null,"episode":null,"episodeTitle":null,"confidence":0.9}
```

失败或超时会自动回退到内置解析器，不影响主流程。

---

## 过滤规则

默认内置（对应常见「不想要高码率/特殊版本」需求）：

```
Blu-?Ray.+VC-?1        Blu-?Ray.+AVC        UHD.+blu-?ray.+HEVC
\Wsdr\W                minibd               [\W_]diy[\W_]
[\W_]3d[\W_]           REMUX                sample/trailer/preview
```

另有预设可一键添加：枪版/偷拍、低画质、广告/推广、重复副本、预告花絮、蓝光原盘结构。

命中规则的文件**不会**被移动，只在任务页留下一条「已跳过」记录（可选通知）。

---

## 通知示例（Bark）

1. iOS 安装 Bark，复制设备地址里的 Key
2. 设置 → 通知 → 添加渠道 → Bark，填入 Device Key
3. 点「测试」，手机应立刻收到

支持按成功 / 失败 / 跳过分别开关，避免刷屏。

---

## 媒体服务器

设置 → 媒体服务器：填 Emby/Jellyfin 地址与 API Key（控制台 → API 密钥）。

概览页会展示：影片数、剧集数、单集数、在线会话与进度、最近入库、媒体库磁盘剩余。海报通过后端代理，前端无需直连内网。

---

## 架构

```
server/src
├── index.js              # Express 入口 / SPA 托管 / SSE
├── lib/                  # db, settings, http(代理), parser, naming, filters, tasks, auth, events
├── services/             # tmdb, ai, scraper(流水线), queue, watcher, transfer, nfo, notify, mediaServer, nettest
└── routes/               # settings, tasks, media(含媒体库/图片代理/fs 浏览/系统状态)
web/src                   # React + Vite + Tailwind 前端
scripts/                  # 解析单测 + 端到端流水线测试（mock TMDB）
```

- 数据：SQLite（`/data/cineflow.db`），配置为 key-value JSON 分节存储
- 实时：SSE `/api/events` 推送任务、队列、日志变化
- 外网请求统一走 `lib/http.js`，按 scope 应用代理

### 测试

```bash
npm run test:parse     # 文件名解析 / 命名模板 / 过滤规则语法
npm run test:pipeline  # 端到端：mock TMDB → 监控 → 转移 → NFO/图片
```

---

## 常见问题

**刮削失败：TMDB 没有找到匹配结果**
片名解析不准或译名不同。到任务页「手动匹配」，输入正确片名搜索后选择结果，系统会用你选的结果重新命名并转移。

**匹配度偏低，任务卡在「待确认」**
阈值默认 62%，可在 TMDB 设置里调整；或直接手动匹配。

**移动/硬链接失败**
硬链接要求源与目标在同一文件系统（同一块盘），否则自动降级为复制。跨盘请用「移动」或「复制」。

**媒体服务器连不上**
若使用 bridge 网络且服务在宿主机，`127.0.0.1` 指向容器自身，请填宿主机内网 IP 或改用 `network_mode: host`。

**权限问题导致无法写入媒体库**
镜像默认以 `node`（1000:1000）运行。可在 compose 中改 `user: "1026:100"`（群晖常见）以匹配宿主目录属主。

**日志在哪**
Web「系统 → 运行日志」，或宿主机 `./config/logs/app.log`。

---

## 安全提示

- 默认无登录，请勿直接暴露到公网；需要时在「代理与安全」开启访问保护
- API Key 保存在 `/data/cineflow.db`，请妥善保护该目录
