# CineFlow

极简影视自动刮削器 · 监控下载目录 → AI 预清洗 → TMDB 匹配 → TMM 标准命名 → 自动转移入库 → 消息通知。

苹果极简风 Web UI，单容器部署，适配 x86 NAS / 小主机。

---

## 功能

| 模块 | 说明 |
| --- | --- |
| 目录监控 | chokidar 实时监听（含写入稳定性检测），定时补扫兜底，支持多目录 / 递归 / 类型提示 |
| 文件名解析 | 内置启发式解析器，支持 scene 命名、字幕组命名、`第01集`、`1x02`、`S01E02` 等风格 |
| AI 预清洗（可选） | 对接任意 OpenAI 兼容接口（llama.cpp / Ollama / LM Studio / OpenAI），本地解析置信度不足时规范化片名再检索；未启用则完全跳过 |
| TMDB 刮削 | 支持 v3 API Key 与 v4 Read Token，多语言回退、中英混排拆分检索、置信度打分，低分转「待确认」可人工指定 |
| TMM 命名 | tinyMediaManager 标准模板，含季目录、单集标题、可选 TMDB/TVDB ID 与规格信息，模板 token 可自定义 |
| 转移入库 | 移动 / 硬链接 / 复制 / 软链接，跨设备自动降级，冲突自动改名，外挂字幕同步，空目录清理 |
| 元数据 | 写入 Kodi/Emby/Jellyfin 兼容 NFO（电影 / 剧集 / tvshow），下载 poster、fanart、logo、单集剧照 |
| 基础过滤 | 样本/预告片跳过、最小体积、忽略目录 |
| 通知 | Bark、Telegram、Server酱、PushPlus、Gotify、ntfy、企业微信、钉钉、自定义 Webhook，可单独测试 |
| 媒体服务器 | Emby / Jellyfin 影片数、剧集数、在线会话、继续观看、最近入库、用户数；媒体库磁盘用量 |
| 网络诊断 | DNS、TMDB API、图片 CDN、TMDB 官网、代理、AI 服务、媒体服务器逐项测试，显示延迟与代理命中 |
| 代理 | HTTP / SOCKS 代理，可分别作用于 TMDB / AI / 通知 / 媒体服务器，支持 no-proxy 白名单 |
| 访问保护 | 首次启动强制设置管理员账号，全部接口需登录；scrypt 加盐哈希 + HMAC 签名 HttpOnly Cookie；登录失败锁定、改密自动踢掉其他设备 |

---

## 离线镜像部署（NAS 推荐）

x86-64 NAS 用发布页的 `cineflow-image-1.3.4-amd64.tar`（linux/amd64）直接导入。

```bash
# 1. 下载镜像包到 NAS
docker load -i cineflow-image-1.3.4-amd64.tar
docker images | grep cineflow

# 2. 写 docker-compose.yml
# 3. 启动
docker compose up -d

# 4. 打开 http://<NAS-IP>:8266，先初始化管理员账号
```

最小 `docker-compose.yml`：

```yaml
services:
  cineflow:
    image: ghcr.io/apadn/cineflow:1.3.4
    container_name: cineflow
    restart: unless-stopped
    ports:
      - "8266:8266"
    environment:
      - TZ=Asia/Shanghai
      - PUID=1026        # 群晖常见 1026，其他机型用 id 用户名 查
      - PGID=100
    volumes:
      - ./config:/data
      - /volume1/downloads:/downloads
      - /volume1/media/movies:/media/movies
      - /volume1/media/tv:/media/tv
```

图形界面：DSM 7.x 的 Container Manager →「映像 → 导入」选这个 tar，创建容器时映射 8266 并挂载上述目录。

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
  --build-arg NPM_MIRROR=https://registry.npmmirror.com/-/binary \
  --build-arg APT_MIRROR=mirrors.aliyun.com \
  -t ghcr.io/apadn/cineflow:1.3.4 .
```

- `NODE_IMAGE` 换前缀即可（`dockerpull.org`、`hub.rat.dev` 同理）
- `NPM_MIRROR` 是**关键参数**：`better-sqlite3` 默认要从 GitHub Releases 拉预编译包、失败再 `node-gyp` 编译并从 nodejs.org 下载头文件，这两步在国内基本必卡。指向镜像后直接命中预编译二进制
- `APT_MIRROR` 只影响构建阶段的编译依赖，不进运行镜像

### 首次配置（4 步）

1. **初始化管理员账号**：首次打开网页会自动进入设置页，填用户名和密码（至少 8 位）。**在此之前所有接口都不可用**
2. **设置 → TMDB**：填入 API Key，点「测试连接」
3. **媒体库**：添加「监控目录」（如 `/downloads`）和「媒体库目标」。两种建法都支持：
   - 每个大类一个库（如 `/media/movies`），库内按分类建子目录：电影库下是 `华语电影`、`外语电影`、`动画电影`、`纪录片`，剧集库下是 `国产剧`、`欧美剧`、`日韩剧`、`综艺`
   - 每个分类一个库（如 `/media/外语电影` 与 `/media/华语电影` 并列），程序按目录名直接命中，不再叠一层

   不想要子目录就把库上的「分类子目录」关掉
4. 丢一个视频文件到监控目录，任务页即可看到全流程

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
电影：/media/movies/蓝轨 (1999)/蓝轨 (1999).mkv
剧集：/media/tv/北港 (2022)/Season 03/北港 - S03E05 - 启程.mkv
```

可选预设：

- **TMM + TMDB/TVDB ID**：`蓝轨 (1999) {tmdb-9001}.mkv`、`北港 (2022) {tvdb-9101}/`
- **TMM + 规格信息**：`蓝轨 (1999) - 1080p BluRay x264 5.1.mkv`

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

默认先跑本地解析，只有解析失败或置信度低于设置里的触发阈值（默认 `0.7`）时才调用模型。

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
{"title":"","titleAlt":null,"year":null,"mediaType":"movie","season":null,"episode":null,"confidence":0.9}
```

**模型建议**：本地跑推荐 3B 以上的 Instruct 模型（Qwen2.5-3B / 7B、Llama-3.1-8B）。Base 与 1B 级模型常不守 JSON 格式，准确率明显下降。

### 提示词与输出容错

内置提示词针对本地小模型做了裁剪：只留 8 条核心规则 + 6 个短示例，把输出格式写死在示例里。
设置页可以展开查看全文；自定义提示词追加在内置提示词之后，而不是替换。

剧集拆成剧名、季、集三段：`长风录.第二季.第05集` → `title=长风录`、`season=2`、`episode=5`。
没写第几季的一律按第一季处理；模型把季集编号留在标题里时，解析侧会从末尾剥出来。

解析侧四层兜底：

1. 标准 JSON
2. 从夹杂解释的文本里截取括号平衡的对象
3. 修复常见变形后重试（单引号键值、尾逗号、中文引号、无引号键名、代码块包裹）
4. 逐行 `key: value`

拿到结果后还会做标题规范化：剔除 `(www.xxx.com)` 这类站点水印、书名号，以及点号/下划线分隔。
`雾城.Mist.City` 会被还原成 `雾城 Mist City`，再拆成中英两个查询去搜 TMDB。

`titleAlt` 专供二次检索：中英文都出现时 `title` 存中文名、`titleAlt` 存英文名，
中文匹配不到会自动用英文名重搜。

失败或超时会自动回退到内置启发式解析，不影响主流程。

---

## 基础过滤

进入队列前只挡三种情况：样本/预告片、小于设定体积、位于忽略目录（`@eaDir`、`#recycle` 等）。

被挡下的文件不会被移动，任务页留一条「已跳过」记录。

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

## 账号与访问保护

默认开启登录，首次启动必须先初始化管理员账号。

### 保护范围

| 公开 | 需要登录 |
| --- | --- |
| `/api/health`（健康检查，容器探活用） | 其余全部 `/api/*`，含任务、设置、媒体库、文件浏览、SSE |
| `/api/auth/me`、`/api/auth/login`、`/api/auth/setup` | |

前端静态资源本身公开（不含任何业务数据），但任何接口调用都会被拦。

### 安全机制

- **口令存储**：scrypt 加盐哈希（16 字节 salt / 64 字节摘要），不落明文
- **会话**：HMAC-SHA256 签名的 HttpOnly + SameSite=Lax Cookie，脚本读不到；默认 7 天有效，使用中自动滑动续期
- **防爆破**：同一 IP + 用户名连续失败 5 次锁定 5 分钟，之后每次翻倍（10 / 20 / 60 分钟封顶）；同一 IP 15 分钟内失败 20 次锁 15 分钟，防止换用户名撞库
- **恒定时间比较**：用户名与口令校验都走 `timingSafeEqual`，无法通过响应时间探测
- **改密即失效**：改密码会轮换签名密钥，其他设备上的旧会话立刻作废，当前设备自动续签
- **改安全设置需原密码**：改用户名、改密码、关闭登录都必须输入当前密码，防止会话被盗后直接夺取控制权
- **安全响应头**：CSP（`script-src 'self'`，禁外链脚本）、`X-Frame-Options: DENY`、`nosniff`、`Referrer-Policy`
- **反代场景**：若前面挂了 HTTPS 反代，设置 `TRUST_PROXY=1`，Cookie 会自动加上 `Secure` 并按 `X-Forwarded-For` 识别真实 IP

### 忘记密码

```bash
docker run ... -e RESET_AUTH=1 cineflow   # 启动一次即可
```

启动后密码被清空、鉴权自动开启，打开网页会重新进入初始化流程。清掉该环境变量再正常启动即可。

### 不建议关闭登录

设置 → 网络 → 访问保护里可以关闭，但需要输入当前密码，且关闭后同网段任何人都能操作（包括删任务、改媒体库路径）。仅在本机调试时临时关闭。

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
npm run test:parse     # 文件名解析 / 命名模板 / 基础过滤
npm run test:auth      # 初始化 / 登录 / 防爆破 / 改密失效 / 权限开关 / 旧配置迁移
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

- 默认强制登录，首次启动必须初始化账号；但**没有 HTTPS 时密码是明文传输**，暴露公网请务必挂反向代理加 TLS
- API Key 以明文保存在 `/data/cineflow.db`，请妥善保护 `./config` 目录（含数据库与日志）
- 管理员密码忘记时用 `RESET_AUTH=1` 重置，不要图省事把鉴权关掉

---

## 许可

MIT，见 [LICENSE](LICENSE)。
