# 生产部署手册（应用在 2080，数据在 DS920+）

本文是 SekerChat 生产发布的唯一操作手册。自 2026-12-04 起生产是**双主机存算分离**：
应用容器跑在 2080 NAS，PostgreSQL 与 MinIO 留在 DS920+（下文 `.89`）。两台主机的 SSH 别名、
目录和 Docker 入口都不同，发布前先读“主机角色”，不要按旧单机流程在 `.89` 上执行发布。

环境边界以 [`environment-model.md`](./environment-model.md) 为准，数据库迁移安全规则以
[`database-migration-runbook.md`](./database-migration-runbook.md) 为准。

最近一次生产发布为 2026-12-13 的 [v0.9.40](./production-release-v0.9.40.md)（工作区、文件处理与实时同步优化）。
2026-12-04 的 `v0.9.39`（相册工具栏修复、多文件上传许可、成员删除自己的照片），
来源、回滚及验收证据见 [`production-release-v0.9.39.md`](./production-release-v0.9.39.md)。
此前的 `v0.9.38`（相册性能改造、全员上传、网盘默认 30G）、`v0.9.37`（个人网盘）均为双主机发布，
`v0.9.36` 仍在 `.89` 单机执行，之后按本文的双主机流程操作。

## 主机角色与固定拓扑

| 主机 | 本机 SSH 别名 | 系统 | 生产目录 | 运行内容 | Docker 入口 |
| --- | --- | --- | --- | --- | --- |
| 2080 NAS（应用主机） | `2080nas` | Ubuntu 24.04 | `~/sekerchat` | `sekerchat-frontend`、`sekerchat-backend`，以及一次性 `migrate` job | `docker compose`（v2）、`/usr/bin/docker`；普通用户直接执行，不需要 `sudo` |
| DS920+ `YUNTAI_DEISGN`（数据主机） | `nas` | DSM 7 | `/volume1/docker/sekerchat` | `sekerchat-postgres`（`:5433`）、`sekerchat-minio`（`:9000/9001`）；frontend/backend 已停，作冷备 | `/usr/local/bin/docker`、`/usr/local/bin/docker-compose`，需要 `sudo` |

- 真实地址只保存在维护者本机 SSH 配置里，不写入版本库；文档用别名指代。
- 正式应用入口：`deploy/synology/docker-compose.yml`，只有 `frontend`、`backend` 和显式 profile 下的 `migrate`。
- PostgreSQL、MinIO 是长期数据面，不属于正常应用发布；数据面定义只保存在
  `deploy/synology/maintenance/docker-compose.yml`，仅用于人工维护。
- 2080 的 `.env`：`DATABASE_URL` 指向数据主机的 `:5433`，`S3_ENDPOINT` 指向数据主机的 `:9000`，
  `APP_NETWORK_NAME` 是 2080 上单独创建的 external network（示例名 `sekerchat_sekerchat`，
  两台的网段可以不同，2080 实际使用 `172.20.0.0/24`）。
- 应用容器经路由器 DNAT 访问，看到的直接上游是路由器的 LAN 地址，所以 2080 的
  `FRONTEND_TRUSTED_EDGE_PROXY` 必须是 `<路由器 LAN 地址>/32`；不能沿用 `.89` 上的 Docker 网关地址。

硬规则：

- **应用发布只在 2080 执行。** `.89` 上的 frontend/backend 是冷备，不得 `up -d`：那会起一套
  指向本地数据库的旧拓扑，而公网入口仍在 2080，故障会静默发生。
- 正常发布不得停止、删除或重建 `sekerchat-postgres`、`sekerchat-minio`，不得修改其数据目录。
- `verify-app-compose.sh` 会先检查本机是否存在数据面容器；在 `.89` 上执行时直接拒绝。
  只有灾备回切才允许用 `SEKERCHAT_ALLOW_APP_ON_DATA_HOST=1` 显式覆盖。
- 迁移与 schema 预检统一调用镜像内 workspace 根目录安装的 `/app/node_modules/.bin/prisma`，
  不能假设 CLI 被安装在 backend 子目录。后端镜像构建会检查这一可执行入口；发布前还须用实际镜像运行预检。

发布前 30 秒自检（确认没有跑错主机）：

```bash
ssh 2080nas "hostname; docker ps --format '{{.Names}}\t{{.Status}}'"   # 应看到 frontend/backend
ssh nas "sudo /usr/local/bin/docker ps --format '{{.Names}}'"          # 只应有 postgres/minio
```

## 版本与产物

发布版本必须同时匹配：

- `APP/package.json` 与 backend、frontend、reminder、contracts、shared 发布 workspace 的 version
- Docker tag `v<version>`
- 验证成功后创建的 Git tag

本机在 `APP/` 构建：

```bash
npm run build:synology-images -- v0.9.37
```

`.deploy-artifacts/` 会包含两个镜像压缩包、SHA-256 清单和记录 Git SHA/镜像 ID 的
release metadata。CI 同时为两个镜像生成 SPDX JSON SBOM。上传后先执行：

```bash
sha256sum -c sekerchat-v0.9.37.sha256
```

### 离线基础镜像

`build:synology-images` 不联网拉基础镜像，而是从 `~/.sekerchat-base-images/` 载入这两份离线包：

- `node-22-bookworm-slim-amd64.tar.gz`（前后端构建与运行都用它）
- `nginx-1.27-alpine-amd64.tar.gz`（frontend 运行镜像）

缺少任何一份脚本都会直接退出并列出缺项，不会静默改用其他版本。离线包里的镜像必须与两个 Dockerfile
里 `FROM ...@sha256:...` 固定的摘要一致；升级 Node/nginx 时，先在本机
`docker pull --platform linux/amd64 <image>`，再 `docker save <image> | gzip >` 覆盖对应离线包，
并同步更新 Dockerfile 摘要与这两份文件的命名。不要为了绕过构建失败随手换基础镜像。

不要复用已经构建过的 tag。

`android` 是独立分发的原生客户端，使用自己的版本号，不参与服务端镜像 tag；
`npm run deployment:check` 会校验所有服务端发布 workspace 的版本一致性和 compose 边界。

## 首次准备（两台主机分别准备）

2080 应用主机（`~/sekerchat`）：

- `docker-compose.yml`（本仓库 `deploy/synology/docker-compose.yml`）
- `.env`：从数据主机的私有 `.env` 复制后改这几项——`DATABASE_URL` 指向数据主机 `:5433`、
  `S3_ENDPOINT` 指向数据主机 `:9000`、`FRONTEND_TRUSTED_EDGE_PROXY=<路由器 LAN 地址>/32`、
  `BACKEND_IP`/`FRONTEND_PROXY_IP` 与 2080 自己创建的 external network 网段一致
- `app-release-lib.sh`、`release.sh`、`verify-app-compose.sh`、`rollback-app.sh`
- `backup.sh`：2080 上是**转发到数据主机的薄封装**（SSH 到 `.89` 执行真正的 `pg_dump` 备份），
  不是仓库里的 `deploy/synology/backup.sh`
- 目录：`images/`、`monitoring/`

```bash
ssh 2080nas "chmod +x ~/sekerchat/{backup,verify-app-compose,release,rollback-app}.sh"
```

数据主机（`/volume1/docker/sekerchat`）：

- `backup.sh`：仓库 `deploy/synology/backup.sh` 原样部署，只在这台执行 `pg_dump`
- `maintenance/`、`.env`（`DATABASE_URL` 指向本机容器、MinIO 数据目录、`APP_IMAGE_TAG` 保留给冷备）
- 应用 cold standby 的 `docker-compose.yml` 与旧 frontend/backend 容器保留；观察期结束后把它们的
  `restart` 设为 `no`，避免数据主机重启后自动起一套旧应用

```bash
ssh nas "chmod +x /volume1/docker/sekerchat/backup.sh"
```

2080 的 `.env` 至少包含 `APP_IMAGE_TAG`、数据库、认证、对象存储和真实访问入口配置。
如果存在外网和局域网两个前端入口，`CORS_ORIGINS` 必须同时列出。数据主机的 `.env` 保持
数据面配置（本机数据库、MinIO 凭据），不要把 2080 的凭据回写过去。

MinIO 由 2080 的 backend 通过内网 `http://<数据主机>:9000` 访问，不再走“本机 Docker 网络”。
`9000` 必须在局域网可达，但**不要**在路由器上做公网转发；`9001` 控制台只应内网访问。
文件分享、预览和下载都走 `https://<入口>/api/...` 的同源代理，不依赖对象存储公网端口。
升级 MinIO 前先备份 `runtime/minio`，再更新带 sha256 digest 的 `MINIO_IMAGE`。

## 固定发布顺序

0. 本机门禁：`npm run typecheck`、`npm run test:unit`、`npm run lint`、`npm run deployment:check`。
   本次有 Prisma 迁移时，再在**本机隔离库**上跑一次 `prisma migrate deploy`，并用
   `TEST_DATABASE_URL` 指向该库跑相关集成测试；不要拿生产库做这一步。
1. 本机构建、验证 checksum/SBOM，把镜像上传到 **2080** 并在 2080 `docker load`。
2. 2080 上旧 frontend/backend 保持运行；数据主机全程不参与应用发布。
3. `release.sh`（在 2080）验证 app-only compose 与主机角色，数据库备份成功后才继续——备份由
   2080 的薄封装 SSH 到数据主机执行。
4. 用新 backend 镜像做 Prisma schema preflight（连接数据主机的 PostgreSQL）。
5. 单独运行一次 `migrate deploy`；这是 2080 上的一次性 job，写的是数据主机的库。失败立即停止，
   旧应用继续运行，新应用不启动。
6. 迁移成功后替换 backend，等待 `/api/health/ready`（readiness 同时检查数据主机上的 PG 与 MinIO bucket）。
7. 替换 frontend，记录 image ID/digest。
8. 执行登录、消息、文件上传和 realtime smoke，再从公网入口复核一次。
9. 验证通过后，把 2080 `.env` 的 `APP_IMAGE_TAG` 改成新版本并保持 `600` 权限，
   再打 annotated Git tag；这两步都不能省，否则回滚或冷备启动会拿到旧 tag。

上传及加载示例：

```bash
scp .deploy-artifacts/sekerchat-{frontend,backend}-v0.9.37.tar.gz 2080nas:~/sekerchat/images/
scp .deploy-artifacts/sekerchat-v0.9.37.sha256 2080nas:~/sekerchat/images/
ssh 2080nas "cd ~/sekerchat/images && sha256sum -c sekerchat-v0.9.37.sha256"
ssh 2080nas "gzip -dc ~/sekerchat/images/sekerchat-backend-v0.9.37.tar.gz | docker load"
ssh 2080nas "gzip -dc ~/sekerchat/images/sekerchat-frontend-v0.9.37.tar.gz | docker load"
```

执行发布：

```bash
ssh 2080nas "cd ~/sekerchat && APP_IMAGE_TAG=v0.9.37 bash ./release.sh"
```

2080 上使用 Docker Compose v2（`docker compose`），不需要 `sudo`，也不需要指定 `SEKERCHAT_COMPOSE_BIN`。
只有回切到数据主机、使用群晖独立的 `/usr/local/bin/docker-compose` 时，才需要同时给
`SEKERCHAT_ALLOW_APP_ON_DATA_HOST=1` 和 `SEKERCHAT_COMPOSE_BIN=/usr/local/bin/docker-compose`。

发布脚本不会引用 maintenance compose，也不会对 postgres/minio 执行 `up`、`stop` 或 `rm`。

## MinIO 应用权限

应用的分片上传需要 `s3:ListMultipartUploadParts` 和 `s3:AbortMultipartUpload`。首次部署或策略更新后，
在**数据主机**的生产目录执行（MinIO 容器在 `.89`，2080 上没有它）：

```bash
ssh nas "cd /volume1/docker/sekerchat && sudo bash ./apply-minio-app-policy.sh"
```

脚本读取同目录 `.env`，只覆盖 `sekerchat-app-policy` 并重新附加给 `S3_ACCESS_KEY_ID` 对应的应用用户；
不会轮换凭据、重启容器或修改 bucket 数据。`mc admin policy create` 失败时脚本会直接退出，避免继续使用旧策略。

## 健康与验证

- `/api/health`：旧客户端兼容的轻量存活检查
- `/api/health/live`：只判断 Node 进程可响应
- `/api/health/ready`：带 2 秒超时检查关键配置、PostgreSQL 和 MinIO bucket

发布后检查（应用在 2080，数据在 `.89`）：

```bash
ssh 2080nas "docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Image}}'"
ssh nas "sudo /usr/local/bin/docker ps --format 'table {{.Names}}\t{{.Status}}'"
curl -fsS "http://<应用主机>:8080/api/health/ready"     # 内网回源
curl -fsS "https://<正式域名>:5173/api/health/ready"    # 公网入口
curl -fsS "https://<正式域名>:5173/api/health"
```

数据主机上不应出现 frontend/backend 容器（只应有 postgres、minio 以及无关的其他服务）；
如果在那里看到它们正在运行，说明主机角色被弄反了。然后验证登录、发送消息、文件上传/预览、server 切换和 WebSocket 重连，
并复核公网用户的真实 IP 与账号是否正常记录（见下面的入口说明）。

## 公网入口（当前：路由器 nginx）

当前链路：公网/内网回流 TCP `5173` → 路由器 nginx（TLS 终结）→ `<应用主机>:8080`
（2080 的 frontend）→ 同源 API / WebSocket 代理 → backend。

- 路由器 `/etc/nginx/proxy_chat.conf` 的 `proxy_pass` 必须指向 2080 的应用主机，改这里才是切换落点。
- 路由器用 `X-Real-IP $remote_addr`、`X-Forwarded-For $remote_addr` 覆盖请求头，后端据此记录真实 IP。
- 改入口只需 `nginx -t && /etc/init.d/nginx reload`，不需要重启应用容器。

### 前端必须知道对外协议（SEKERCHAT_PUBLIC_SCHEME）

TLS 在路由器 nginx 终结，frontend 容器看到的是 `http://<应用主机>:8080`，nginx 会把
`X-Forwarded-Proto: http` 传给 backend。backend 的设备凭据接口
（`/api/auth/app/realtime-ticket`、`/api/realtime/events` 等）由
`ReminderSecureTransportGuard` 强制 HTTPS，于是这一类请求在 `NODE_ENV=production`
下恒定返回 `403 Reminder device credentials require HTTPS.`，安卓端就永远换不到
realtime ticket，界面一直显示"实时连接已断开"，通知也不会推送。

因此生产私有 `.env` 必须显式声明对外协议：

```env
SEKERCHAT_PUBLIC_SCHEME=https
```

compose 会把该值传给 frontend 容器，容器启动时校验取值只能是 `http` / `https` / 留空，
再由 nginx 用真实协议设置 `X-Forwarded-Proto`。留空时退回 `$scheme`（nginx 自己看到的协议），
适用于 nginx 前面没有 TLS 终结的部署。改动只涉及 frontend 镜像与容器，不需要重建 backend
或迁移数据库；验证方式是对换票接口发一次空请求，返回 `401`（缺少 token）说明已恢复，
仍是 `403` 说明该变量没生效。

生产私有 `.env` 的入口配置如下（域名为占位示例，真实值仅保留在私有配置）：

```env
APP_BASE_URL=https://chat.example.com:5173
API_BASE_URL=https://chat.example.com:5173/api
CORS_ORIGINS=https://chat.example.com:5173
OIDC_REDIRECT_URI=https://chat.example.com:5173/api/auth/oidc/callback
S3_PUBLIC_ENDPOINT=
```

浏览器统一使用域名 HTTPS；旧 HTTP/IP 页面不再作为登录入口。`APP_BASE_URL` 决定会话
Cookie 的 Secure 属性，不能只改路由器或浏览器地址。文件继续通过同源代理，不新增
MinIO 公网端口。OIDC 回调地址已同步，但 DSM SSO 提供方的回调注册和完整 OIDC 登录尚未验收；
其 5001 入口的旧证书绑定已在后续授权的证书维护中修复，域名 HTTPS 校验通过。

## 历史：DSM 反向代理与 NAS 证书维护（2026-10-23）

> 这一节记录 2026-10-23 的 DSM 反向代理改造。2026-12-01 起 Chat 公网入口改由路由器 nginx
> 终结 TLS，DSM 已不是 Chat 的回源代理；当前落点以“公网入口（当前：路由器 nginx）”为准。
> 本节保留给 DSM 自身证书续期与旧链路回滚参考，不要照着它去改 Chat 的入口。

本次复用 v0.9.22 镜像，仅重建 backend 使环境变量生效；无源码、镜像、schema 变更，
未运行迁移、重建或手工修改 PostgreSQL/MinIO。先通过 app-only 边界校验与 Compose
`config --quiet`，再重建 backend，待健康后切换路由映射。

已验证：NAS 直达及域名 NAT 回流证书校验成功、首页 200、ready；全新 Chrome 无痕窗口显示
“连接是安全的”及登录表单；正确来源的合成错误登录为 401，外部来源为 403；WSS 代理
返回 101，未认证连接按应用规则以 4401 关闭。运行镜像中的会话服务用惰性测试令牌调用，
两枚 Cookie 配置均为 Secure、HttpOnly、SameSite Lax（未生成真实会话或写入数据库）；
本机会话与来源校验测试 6 项通过。已有浏览器会话下相册缩略图和全屏大图预览均正常显示。
尚未验收全新账号登录、真实上传、消息发送或家庭外移动网络；未认证接口响应不能代替这些验收。

原 DSM 5001 的过期证书在局域网直连和域名回流下均可重现，并非局域网本身不支持 HTTPS。
Chrome 常规窗口曾允许该域名的证书错误内容，安全面板因此显示 broken HTTPS，
同时确认 5173 主站证书有效。修复 DSM 绑定并经用户同意重启 Chrome 后，
普通窗口中 5001 和 5173 均已显示“连接是安全的”，无需关闭证书校验或清除网站数据。
重启后浏览器会话已过期，需要用户重新登录。

### 证书自动续期与服务更新

> Chat 入口已不在 DSM，但 DSM 自身 `5001` 与内网服务仍使用这张证书，续期流程照旧有效。

沿用 NAS 的 `acme-sh-syno`，不安装第二套续期器。已核实其使用阿里云 DNS-01、ZeroSSL、
`synology_dsm` 部署钩子和 supercronic。原有问题是续期部署目标与服务绑定分属两张
同域名证书对象：部署会更新有效对象，DSM 等服务却仍引用过期对象。现在目标对象、
系统默认及全部相关服务绑定已一致，后续部署会原位更新相同对象。

NAS 私有 acme compose 和已保存的 deploy 配置均使用正式域名作为 `SYNO_HOSTNAME`，
保持 HTTPS 5001。该容器使用 host 网络，通过 `extra_hosts` 将正式域名解析到
NAS 自身 `127.0.0.1`，同时保留域名证书身份校验，避免依赖公网 DNS/NAT。
启动脚本已移除 `--insecure`；`SYNO_CERTIFICATE` 精确匹配现有证书描述，
`SYNO_CREATE` 留空，找不到既有对象时失败而不静默创建新对象。

复用了原有 acme 镜像，仅重建该维护容器，未拉取或升级镜像。启动时跳过重新签发，
已有证书部署成功且服务重载完成；部署前后证书对象 ID 与 12 个服务绑定均保持一致。
5001、5173、8181、11200、11858 实际返回的证书指纹一致，链校验全部通过；
续期容器直接访问 DSM 的 HTTPS 校验也通过。

定时检查的实际命令为：

```sh
/acmebin/acme.sh --cron --home /acmebin --config-home /acme.sh
```

脚本目录 `/acmebin` 与持久配置目录 `/acme.sh` 必须区分。该命令已实跑返回 0，
因证书尚未到期而正常跳过；supercronic 与 `unless-stopped` 均正常。
当前 cron 为 UTC 每日 02:56（北京时间 10:56）；配置的下次续期判断时间是
北京时间 2026-11-25 11:33，实际续期将在到期后的定时检查中进行。
本次没有强制重新签发，未来 CA/DNS 的实际续期仍需在发生后核验；
续期后检查证书日期和服务绑定，而非仅看容器处于 running。

证书维护前的绑定清单、acme compose、启动脚本、域名及账号配置已在 NAS 的
AI 用户私有状态目录 `sekerchat/certificates-20261023/` 保存备份（含秘密，不提交或公开）。
回滚时依据清单恢复必要的服务绑定和维护配置，不删除仍被引用的证书对象。

回滚资料：NAS `backups/https-20261023/` 保存切换前 `.env` 与 compose（私有，勿提交）；
本机 `.omx/backups/openwrt-pre-sekerchat-https-20261023.tar.gz` 保存路由器完整配置
（含秘密，勿公开）。回滚时先恢复生产入口配置、用当前镜像仅重建 backend 并验证健康，
再将 `pf_sekerchat.dest_port` 恢复 `8080`，经 `fw4 check` 后提交并重载防火墙。
只撤销本次代理时必须先恢复映射；不要整机覆盖旧路由备份或触碰数据面。

## 生产内存趋势监控

后端容器预算为 1 GiB RAM、RAM 与 swap 合计 1536 MiB。共享图像策略关闭 libvips 操作缓存，运行镜像设置 `MALLOC_ARENA_MAX=2`，避免串行历史预览任务仍保留原生解码内存。约 94 MP 的渐进式 JPEG 单次解码需要约 550 MiB，不能以压缩文件大小或普通 PNG 的占用估计。报告按每条采样的实际容器限额判断内存余量。

发布涉及图片处理时，在本机使用实际候选镜像验证连续解码；输入为至少 90 MP 的渐进式 JPEG，可使用私有导出样本，不提交图片。该检查禁用网络与 swap，限制 1 GiB，并预留 220 MiB 模拟 API 占用：

```bash
node scripts/smoke-image-memory.mjs sekerchat-backend:v<version> /absolute/path/to/progressive-sample.jpg
```

此检查必须在独立临时容器运行，不能通过 `docker exec` 把额外的 Node/Prisma/解码验收进程塞入线上后端配额。图片处理仍复用串行任务队列与持久化重试状态；该预算覆盖已验证样本，不表示任意尺寸文件都有固定内存上限。

`memory-monitor.sh` 在**2080 应用主机**上运行（它采样的是应用容器的内存），只读取 `/proc` 和
Docker 容器状态，不读取 `.env`、数据库内容或对象存储文件，也不会重启容器。默认每分钟采样一次，
连续运行 48 小时，结果保存在 2080 的 `~/sekerchat/monitoring/data/`。

在本机上传并启动：

```bash
ssh 2080nas "umask 077; dd of=~/sekerchat/memory-monitor.sh status=none; chmod 755 ~/sekerchat/memory-monitor.sh" < deploy/synology/memory-monitor.sh
ssh 2080nas "cd ~/sekerchat && bash ./memory-monitor.sh start --duration-hours 48 --interval-seconds 60"
```

查看状态或提前停止：

```bash
ssh 2080nas "cd ~/sekerchat && bash ./memory-monitor.sh status"
ssh 2080nas "cd ~/sekerchat && bash ./memory-monitor.sh stop"
```

监控完成后，把 CSV 拉回本机再生成 Markdown、SVG 趋势图和 JSON 摘要：

```bash
mkdir -p .local/production-memory
ssh 2080nas "tar -C ~/sekerchat/monitoring -czf - data" > .local/production-memory.tar.gz
tar -xzf .local/production-memory.tar.gz -C .local/production-memory --strip-components=1
npm run monitor:memory:report -- .local/production-memory/memory-*.csv
```

报告程序返回 `0` 表示正常、`1` 表示需要观察、`2` 表示高风险。已有 swap 占用不会因为应用重启立即消失；应结合 swap 增量、换入/换出页、容器重启次数和 OOM 标记一起判断。

## 应用回滚

应用回滚只切换 frontend/backend 镜像，不执行 migration，不碰数据容器。在 **2080** 上执行：

```bash
ssh 2080nas "cd ~/sekerchat && APP_ROLLBACK_TAG=v0.9.35 bash ./rollback-app.sh"
```

只有确认旧版本与当前 schema 兼容时才允许回滚。expand-contract 兼容窗口内通常可以直接回滚；
涉及 contract/drop 的版本必须先按数据库迁移手册恢复备份或执行经过演练的 forward fix。

## 从 2080 回切到数据主机（应急，非日常发布）

只有 2080 整机不可用且短期修不好时才这样做，而且要让两套应用串行，不能同时对外：

1. 在路由器把 `proxy_chat.conf` 的 `proxy_pass` 改回数据主机 `:8080`，`nginx -t` 后 reload。
2. 在数据主机起冷备：`ssh nas "cd /volume1/docker/sekerchat && sudo APP_IMAGE_TAG=<tag> SEKERCHAT_ALLOW_APP_ON_DATA_HOST=1 SEKERCHAT_COMPOSE_BIN=/usr/local/bin/docker-compose bash ./release.sh"`
   （或仅起容器：`/usr/local/bin/docker-compose --env-file .env -f docker-compose.yml up -d frontend backend`）。
   前提是数据主机 `.env` 仍指向本地 PG/MinIO，且镜像 tag 与当前 schema 兼容。
3. 2080 恢复后按相反顺序切回：先起 2080 应用并验证 health，再把路由器指回 2080，最后停数据主机应用。

回切期间不要做数据库迁移，也不要让两套应用同时接收写入。在数据主机上执行 `rollback-app.sh`
同样需要 `SEKERCHAT_ALLOW_APP_ON_DATA_HOST=1`，否则会被主机角色检查拦下。

## 数据恢复

`backup.sh` 只有在 `pg_dump`、gzip 完整性、非空大小和 PostgreSQL 完成标记全部通过后，才会把
`.partial` 原子改名为正式备份并生成 `.sha256`。它运行在数据主机上：2080 的 `release.sh` 通过
薄封装 SSH 调用，备份文件写到数据主机的 `/volume1/docker/sekerchat/backups/postgres/`。
数据库恢复是单独的人工事故流程，会覆盖数据，不能由应用回滚脚本自动触发。

生产数据如需用于测试，只允许“生产导出 → 拷贝到本机 → 本机恢复/脱敏”的单向路径。

## 2026-12-04 应用层迁移记录

- 应用层（frontend/backend）从数据主机迁到 2080；PostgreSQL、MinIO 与 218G 对象数据未移动。
- 公网入口不变：`https://<正式域名>:5173` → 2080 的 `:8080`；只改路由器 `proxy_chat.conf` 的
  `proxy_pass`，应用容器不需要知道自己被迁移。
- 切换瞬间 nginx 有过约 3 秒的连接拒绝（停旧应用与 reload 之间），之后零新增错误。
- 偏差一：2080 的 Docker 出站经路由器 DNAT，容器看到的源地址是路由器 LAN 地址，不是数据主机上的
  Docker 网关；`FRONTEND_TRUSTED_EDGE_PROXY` 因此写路由器的 `/32`，已用伪造 `X-Forwarded-For` 实测被拒。
- 偏差二：2080 上前端容器里的 `localhost` 会解析到 `::1`，健康检查误报 unhealthy；compose 的
  frontend 健康检查已固定为 `127.0.0.1`。
- 两台主机上的镜像 ID 不同，但 `RootFS.Layers` 逐层哈希一致、构建时间相同，属镜像存储的重新压缩，内容等价。
- 数据主机上的 frontend/backend 容器保留为冷备；观察期结束后把它们设为 `restart: no`，避免随主机自启。
- 尚未完成：浏览器级完整验收、跨机 PostgreSQL/MinIO 连接稳定性与大文件上传速度的 24 小时观察；
  MinIO 的 218G 数据仍无备份，属独立议题。

## 审查整改的本地准备（2026-10-22）

本轮只在本机修改和验证，没有更新 NAS 配置、创建生产计划任务、上传镜像或执行发布。

### 数据镜像与日志

三份 Compose 为所有服务显式设置 `json-file` 的 `10m × 3` 轮转。本机数据服务只绑定回环地址；生产 MinIO API 端口保持既有访问拓扑，控制台绑定回环地址。

maintenance Compose 不再提供浮动数据镜像默认值。未来人工维护前，先从**当时运行的数据镜像**取得 RepoDigest，将 `POSTGRES_IMAGE` 和 `MINIO_IMAGE` 加入生产 `.env`；模板见 `maintenance/data-images.env.example`。不要借此升级版本或直接重建数据容器。执行任何数据面操作前先运行 `maintenance/verify-data-images.sh`；它只读取这两个配置字段，不执行 `.env` 内容。Compose 使用父目录配置时必须显式传 `--env-file`。普通 app-only release 不读取这两个变量，也不触碰数据容器。

### 对象备份与恢复验收

`backup-objects.sh` 提供独立对象备份入口，依赖已安装的 `mc` 和 Python 3；凭据由维护者预先配置的 mc alias 管理，脚本不读取或打印凭据。

必填环境变量：

- `SEKERCHAT_OBJECT_BACKUP_SOURCE`：预先配置的 `alias/bucket`。
- `SEKERCHAT_OBJECT_BACKUP_DIR`：独立磁盘、远端挂载或灾备目录的绝对路径，不能指向活动 MinIO 数据目录。

脚本先记录对象清单，再复制对象、检查大小并生成 SHA-256 清单，校验通过后才原子发布带 `COMPLETE` 的目录。失败只留下 `.partial`，不得用它恢复；不自动删除旧备份。复验命令为 `python3 verify-object-backup.py verify <备份目录>`。

该备份不是 PostgreSQL 与 MinIO 的跨系统原子快照。第一次生产启用和恢复演练需要在维护窗口暂停写入、保留清理任务停止状态，生成数据库备份与对象备份，再恢复到隔离环境，核对消息附件、相册、产出和订阅文件均可读取。只有完成配对恢复演练后才能认定灾备闭环成立。后续由 NAS 计划任务定期执行数据库和对象备份，并对失败告警；本次未创建生产计划任务。

本机已验证成功备份、复制失败不发布和备份损坏检出；NAS 上的实际调度、独立存储和恢复演练仍需在明确授权的生产维护任务中执行。
