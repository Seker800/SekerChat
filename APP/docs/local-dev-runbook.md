# Local Dev Runbook

这份说明只描述当前正式开发口径：

- 本机是纯开发
- 前后端在本机裸跑
- PostgreSQL 和 MinIO 也在本机运行
- 开发环境绝不直连群晖生产数据面

完整边界定义见 [Environment Model](./environment-model.md)。

## Dev Topology

本机开发环境由两部分组成：

1. 代码进程
   - `npm run dev:backend`
   - `npm run dev:frontend`
2. 本机数据面
   - PostgreSQL
   - MinIO

本机数据面模板位于：

- [APP/deploy/local-dev/docker-compose.yml](../deploy/local-dev/docker-compose.yml)
- [APP/deploy/local-dev/.env.example](../deploy/local-dev/.env.example)

本机 backend 配置入口现在固定分成两份并存：

- `APP/apps/backend/.env.development.local`
- `APP/apps/backend/.env.production.reference.local`

`npm run dev:backend` 会自动读取开发配置，不再要求你手工改同一个 `.env`。

## Hard Rules

- 本机开发环境绝不直连群晖生产数据库
- 本机开发环境绝不直连群晖生产 MinIO bucket
- 需要真实样本时，只允许“生产导出 -> 本机恢复”

不要把开发和生产参考都塞进同一个 `apps/backend/.env` 来回覆盖。

## Current local defaults

以仓库里的实际文件为准：

- backend dev env: `APP/apps/backend/.env.development.local`
- backend reference env: `APP/apps/backend/.env.production.reference.local`
- frontend env: [`APP/apps/frontend-react/.env`](../apps/frontend-react/.env)

常见本机默认值：

- backend host: `127.0.0.1`
- backend port: `3100`
- frontend preferred port: `5173`
- postgres: `localhost:5432`
- minio api: `localhost:9000`
- minio console: `localhost:9001`

## Startup order

推荐顺序：

1. 检查端口，避免重复实例
2. 启动本机 Postgres 和 MinIO
3. 检查 Prisma 可连本机数据库
4. 启动 backend
5. 启动 frontend
6. 做 health check 和最小 smoke

## Startup safety

每次启动前先检查端口，不要直接 `npm run dev`。

检查 backend：

```bash
lsof -nP -iTCP:3100 -sTCP:LISTEN
```

检查 frontend：

```bash
lsof -nP -iTCP:5173 -sTCP:LISTEN
```

如果出现旧实例，先清掉：

```bash
pkill -f "nest start"
pkill -f "apps/backend/dist"
pkill -f "node.*vite"
```

## Start local data plane

```bash
cd APP/deploy/local-dev
cp .env.example .env
mkdir -p runtime/postgres runtime/minio
docker compose up -d
```

检查状态：

```bash
docker compose ps
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
```

## Configure local env

开发环境下，后端至少要确保这些值来自开发配置而且指向本机：

- `DATABASE_URL`
- `S3_ENDPOINT`
- `S3_PUBLIC_ENDPOINT`
- `S3_BUCKET`
- `S3_ACCESS_KEY_ID`
- `S3_SECRET_ACCESS_KEY`
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `FILE_ACCESS_SECRET`

开发配置示例：

```env
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/sekerchat_dev?schema=public"
S3_ENDPOINT=http://127.0.0.1:9000
S3_BUCKET=sekerchat-dev
S3_ACCESS_KEY_ID=minioadmin
S3_SECRET_ACCESS_KEY=minioadmin
```

上传默认走同源 API 代理：浏览器把分片 `PUT` 到当前页面同源的 `/api/uploads/:sessionId/parts/:partNumber`，后端再通过 `S3_ENDPOINT` 写入 MinIO。因此从 `localhost`、局域网 IP 或外网域名访问同一套前端时，上传不依赖固定的 `S3_PUBLIC_ENDPOINT`。

上传进度按浏览器实时发送的字节汇总，并分别显示已确认分片、重试次数、已用时间、完成上传和发送消息阶段。100% 只表示请求体已经发出，仍需等待服务端确认。

分片请求连续 45 秒没有新增发送字节会中止并提示网络停滞；请求体发送完成后，最多等待 120 秒的分片确认。慢速但持续有新增字节的上传不会触发停滞判断，仍受原有 55 分钟单次请求上限约束。网络错误、408、429 和服务端错误沿用最多 3 次重试，间隔为 2、8、30 秒；其他 4xx 错误直接展示。完成上传接口最多等待 120 秒，超时会明确提示。失败时保留会话以便重新选择原文件后续传；主动取消则清理会话。

不要只修改共享分片常量来缩小分片：当前服务端根据固定的 32 MiB 校验分片数量，且上传会话没有持久化各自的分片大小。调整它需要先设计已有会话的兼容方式；S3 非末尾分片还有 [至少 5 MiB 的限制](https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html)。实时进度采用浏览器原生的 [XHR upload 事件](https://developer.mozilla.org/en-US/docs/Web/API/XMLHttpRequest/upload)，认证刷新继续由统一 API 层负责。

排查上传停滞时，先用浏览器 Network 确认失败阶段，再按 upload session ID 对照代理和后端日志。经授权只读检查生产会话状态与 MinIO 已确认分片，可以区分第一片尚未完成、文件合并和消息创建问题；不要用未认证请求返回 401 来证明对象写入正常。nginx 当前已设置 `proxy_request_buffering off`，仍需核对实际运行配置，含义见 [nginx 官方文档](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_request_buffering)。Node HTTP 服务另有请求体总接收时限，当前 Node 22 默认 300 秒，见 [Node 文档](https://nodejs.org/docs/latest-v22.x/api/http.html#serverrequesttimeout)；浏览器的停滞超时不代表这一服务端时限被延长。

`S3_PUBLIC_ENDPOINT` 只用于可选的对象存储直连下载/预览优化。只有当 MinIO 对所有目标客户端都有同一个稳定可达地址时才设置它；否则留空，让前端回退到后端代理下载/预览。

前端默认继续通过：

```env
VITE_PROXY_API_TARGET=http://127.0.0.1:3100
```

Vite 默认允许 localhost、`.localhost` 和 IP 地址访问。使用自定义开发域名时，通过
Vite 官方变量显式添加自己控制的主机名，不要在源码中写死维护者域名：

```env
__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS=chat.example.test,.chat.example.test
```

## Database check

不要从仓库根目录直接跑 Prisma 检查。

正确方式：

```bash
cd APP/apps/backend
npx prisma migrate status --schema prisma/schema.prisma
```

如需生成 Prisma Client：

```bash
cd APP
npm run prisma:generate --workspace @sekerchat/backend
```

如需执行迁移：

```bash
cd APP
npm run prisma:migrate --workspace @sekerchat/backend
```

## Start backend

```bash
cd APP
npm run dev:backend
```

这条命令会自动加载：

`apps/backend/.env.development.local`

成功后检查：

```bash
curl -sS http://127.0.0.1:3100/api/health
```

预期：

```json
{ "status": "ok" }
```

## Start frontend

```bash
cd APP
npm run dev:frontend
```

Vite 如因冲突切到别的端口，以实际输出为准。

多个项目并行开发时，启动日志显示 ready 仍不能证明浏览器连到了预期项目。2026-10-18 本机曾同时出现另一个项目监听 `127.0.0.1:5173`、Chat 监听通配地址 `*:5173`，访问回环地址实际串到另一项目。不要为了夺回端口关闭其他项目；选择空闲端口并显式启动，例如 `npm run dev:frontend -- --host 127.0.0.1 --port 5174 --strictPort`，再核对页面标题和同源 `/api/health`。临时端口不改变生产入口或数据库配置。

启动后至少检查：

```bash
curl -I http://127.0.0.1:5173
curl -sS http://127.0.0.1:5173/api/health
```

## Real-sample import rule

需要真实样本时：

1. 先从生产导出 dump
2. 复制到本机导入目录
3. 恢复到本机开发库
4. 必要时脱敏
5. 只让本机后端连接恢复后的本机库

不要为了图快把开发配置里的 `DATABASE_URL` 或 `S3_ENDPOINT` 临时指回群晖。

## Large image previews

Large artwork uses the configured attachment upload limit; there is no additional
40-million-pixel or 50-MiB image restriction. Corrupt/unsupported files still fail
media processing explicitly without redefining a completed upload.

Chat image uploads create a `FilePreviewJob` in the same transaction as the file.
The preview worker copies one original at a time to a private temporary file,
extracts dimensions and generates a small JPEG, then commits metadata and READY
state together. Chat and album native processing share this serialization boundary;
original bytes are streamed to disk rather than concatenated in backend memory.
The runtime requires writable temporary disk space large enough for an original.
This coordination assumes the single active production backend described in
`architecture.md`.

Jobs retain status, attempts and the last error after failures. Retries use UTC
scheduling, heartbeat leases and version-guarded completion. A stopped worker's
lease can be reclaimed after five minutes; five repeated failures/crashes leave an
inspectable FAILED job. Historical images are queued by the additive migration,
so no production repair script or manual database edit is required. Migration and
worker execution in production still require explicit deployment authorization.

Message reads serialize stored dimensions; they never fetch originals to repair
missing metadata. The message list shows thumbnail progress/failure and an explicit
original-view action. It does not fall back to an original automatically. Visible
pending thumbnails refresh their status, and members can retry a failed preview
through the authenticated file route. Error details stay in the job record; public
responses show a user-facing error without internal storage paths.

Local verification (the integration test refuses non-loopback data services and
creates/removes its own isolated database and object fixtures):

```bash
cd APP/apps/backend
SEKERCHAT_PREVIEW_INTEGRATION=1 node --require ts-node/register --test src/files/file-preview.integration.test.ts
```

Browser regression: `cd APP && npx playwright test tests/e2e/workspace-image-preview.spec.ts`.
This covers explicit failure, retry completion without fetching the original,
and reuse of an already opened original.

全屏原图预览沿用私有媒体缓存和同源下载链路，按响应流接收的实际字节更新进度。
有可靠的 Content-Length 时显示百分比和已下载/总大小；未知长度或压缩响应只显示已接收大小，
不会猜测百分比。下载结束后仍保留“正在解析图片”状态，直到浏览器完成图片加载。
关闭预览移除该观察者；多个预览共享下载，最后一个观察者关闭时才取消请求。
加载浮层在桌面和窄屏使用同一套布局，并支持系统减少动态效果偏好。

聊天中已有缩略图时，打开原图会复用缩略图缓存作为等待画面，同时显示原图下载进度，
直到原图加载完成后替换。预览独立持有缩略图租约，消息行离屏卸载不会释放预览的资源；
缩略图失败也不会阻断原图。此优化缩短空白等待，不改变原图传输大小和网络带宽。

排查“有提交但看不到进度条”时，除核对 Git 提交，还要检查实际运行前端的静态资源。
2026-10-26 只读检查发现 NAS 的 v0.9.22 前端资源包含旧加载文案，却不包含
`48d436b` 新增的图片解析阶段文案；当前运行资源未包含这次进度条修改。
镜像标签本身不足以证明具体提交已上线。本地修复不构成生产部署授权。

## Refresh efficiency regression

Run from `APP/`:

```bash
npm run test --workspace @sekerchat/frontend-react -- src/components/workspace/refresh-efficiency.test.tsx src/lib/realtime-refresh-queue.test.ts src/components/workspace/attendance-live.test.ts
npx playwright test tests/e2e/workspace-refresh-efficiency.spec.ts tests/e2e/workspace-data-consistency.spec.ts
```

The browser test advances a controlled clock through ten foreground minutes and
ten hidden minutes, simulates a check-out on another device, counts history and
today requests, and captures the resulting UI. It uses HTTP fixtures, not a real
second device. Cache tests additionally cover twelve loaded article pages, slow
reads, duplicate observers and trailing realtime refreshes. The backend worker
suite verifies idle backoff, immediate hints, serialization and persisted failures.

On 2026-11-01, direct service reads against the existing small local development
fixture executed 11 SELECTs for the former pair of historical panel refreshes and
6 SELECTs for the current-day snapshot, with no transaction or mutation statements
in either measurement. This excludes HTTP authentication and is not a production
latency or large-data benchmark. Do not extrapolate the local duration to Synology.

For `npm run smoke:groups`, set `SMOKE_API_BASE_URL` to the local API including
`/api`, `SMOKE_GROUPS_EMAIL` to the local fixture account, and
`SMOKE_GROUPS_PASSWORD` in the environment. An existing `SMOKE_EMAIL_CODE`
takes precedence. The script never requests a replacement code. Use a fixture
account with at least one channel to exercise both the list and detail requests.
