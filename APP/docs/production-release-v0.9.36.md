# v0.9.36 生产发布记录

2026-12-04 按本次用户明确授权完成生产部署和上线后健康验收。

> 本记录描述的是迁移前的单机拓扑（发布在群晖 `.89` 执行）。同日晚间应用层已迁到 2080 NAS，
> 之后的发布按 [生产部署手册](./synology-deployment.md) 的双主机流程执行：应用在 2080、
> 数据在群晖，发布只在 2080 跑。

## 发布来源和行为

- 发布源码为 `78f07fec12b157ef6582692b919fb38501287090` 所在提交（版本号提升），附注标签 `v0.9.36` 在生产验收通过后创建。根包及六个发布 workspace 版本统一为 `0.9.36`。
- 相对 `v0.9.35` 共 4 个功能提交加 1 个版本号提交：对象存储调用无上界、对象存储超时与切片复制补齐、频道详情按钮闪烁、图文混合粘贴读取修复。
- 图文混合粘贴的真因：生产 nginx 下发的 CSP 只有 `connect-src 'self' ws: wss:`。第三方平台（本次为网易 POPO CDN）的图片地址本身公开可读且带 `Access-Control-Allow-Origin: *`，但图文粘贴用 `fetch` 下载图片字节，被 CSP 在连接阶段拦下，界面表现为“剪贴板图片无法读取”，整批 0 条发送。
  - 生产 CSP 改为 `connect-src 'self' https: ws: wss: ${SEKERCHAT_CSP_OBJECT_SOURCE}`，与既有的 `img-src https:` 口径一致；`script-src` 仍为 `'self'`，`frame-ancestors` 规则不变。
  - 粘贴解析同步增强：接受任意 `image/*` 的 `data:` 地址（含 `image/jpg` 等非标准 MIME）、按字节魔数纠正 MIME、同源图片带登录态回读、剪贴板自带图片文件优先。
  - 确实读不到的图片（如 WPS 给出的 `file://` 本地路径）不再整批卡死：展示数量与原因，并提供“跳过 N 张图片并继续”，其余内容照常发送。
- 同批进入生产的既有修复：对象存储调用统一超时上界与存在性检查（`3d9eb38`）、大对象复制与 304 分支的响应头写入（`f770cfc`，消除 `ERR_HTTP_HEADERS_SENT` 造成的图片 500）、频道详情加载完成前不再误闪加入按钮（`4c67987`）。
- 无数据库迁移；`migrate deploy` 输出 `No pending migrations to apply.`，共 118 个迁移。

## 产物和生产状态

| 项目                   | 已验证结果                                                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| backend 镜像包 SHA256  | `10b10c1c1b22db3457a0642bfed9358f65abc316cddd5d063c9c02fc27aa4654`                                                                                               |
| frontend 镜像包 SHA256 | `f0f5e7ba68b47370479bc7d52290b5d8d2274df7bef75ddafff451a3b106b843`                                                                                               |
| NAS backend 镜像 ID    | `sha256:239728742ab90fee9487c7107e24ea1c96e846640d585a1154cbd72fc94d991e`                                                                                        |
| NAS frontend 镜像 ID   | `sha256:5a1545b4f91810015417c9ce1288050fb6500c56d71cd42fe98a3600c802c43c`                                                                                        |
| 本机构建镜像 ID        | backend `sha256:461c5a86…`、frontend `sha256:bbf02ea0…`；buildx 多平台清单在 `docker load` 后重算，已用 `docker run` 核对镜像内 CSP 与新前端产物                 |
| 上传完整性             | NAS 上 `sha256sum -c sekerchat-v0.9.36.sha256` 两项均 OK                                                                                                         |
| 数据库备份             | `sekerchat-auto-2026-12-04_154335.sql.gz`，压缩 2,127,473 字节，未压缩 8,468,092 字节，SHA256 `730847c6737c9bb41f4c0f0e0b18bbbe4b550b7ee0da52245f608c6e1e976381` |
| 迁移                   | 118 个既有迁移，无待应用迁移；schema 预检通过                                                                                                                    |
| 前后端                 | 均为 `v0.9.36`、healthy（backend 约 1 分钟内起步完成，frontend 33 秒 healthy）                                                                                   |
| 健康检查               | `/api/health` 200、`/api/health/ready` 200、未认证 `/api/network/status` 401                                                                                     |
| 生产 CSP               | 响应头已为 `connect-src 'self' https: ws: wss: `；`script-src 'self'` 未放宽                                                                                     |
| 前端产物               | 首页 `assets/main-DfcgJUsv.js`；懒加载 `WorkspaceShell-DZ-QXhaC.js` 含新增粘贴逻辑（`暂不支持 SVG 图片`、`来源平台禁止跨站读取图片`）                            |
| 跨站图片验证           | 在 `https://im.example.com:5173` 文档内直接 `fetch` POPO 图片返回 200、575,675 字节、`image/png`，CSP 不再拦截                                                    |
| PostgreSQL / MinIO     | 容器与启动时间未变（持续运行 6 天），未重建或重启                                                                                                                |
| 持久配置               | 私有 `.env` 的 `APP_IMAGE_TAG` 已更新为 `v0.9.36`，权限仍为 `600`                                                                                                |
| 发布前快照             | `releases/v0.9.36/docker-compose.pre-release.yml` 与 `.env.pre-release`（`APP_IMAGE_TAG=v0.9.35`）                                                               |

首次执行发布时按默认 `docker compose` 调用，群晖只提供独立的 `docker-compose`，脚本在验证阶段中止、未改动任何容器；按 [群晖部署手册](./synology-deployment.md) 改用 `SEKERCHAT_COMPOSE_BIN=/usr/local/bin/docker-compose` 后完成。Compose 仍提示既有 PostgreSQL 为 orphan，属应用与数据服务拆分后的既有标签状态，未执行 `--remove-orphans`。

发布脚本自动完成备份、schema 预检、`migrate deploy`、后端替换和前端替换；任一阶段失败会恢复旧镜像。

## 验收和限制

- 本机检查通过：`typecheck`、`bundle:check`、`architecture:check`、`deployment:check`、eslint、前端构建。
- 单元测试：backend 589（583 通过、6 项既有集成测试按配置跳过）；frontend 481 通过。
- Playwright：`workspace-clipboard.spec.ts` 3 项通过（含不可读图片跳过续发）。
- 生产验收：容器 healthy、健康检查 200、未认证接口 401、发布后日志无 ERROR/FATAL（401 属受控拒绝）、CSP 响应头已更新、跨站图片 `fetch` 不再被拦截。
- 未做：真实账号登录后的粘贴端到端人工验收；本轮没有生产登录凭据，需要用户刷新页面后用自己的账号粘贴一次第三方图文确认。CSP 随文档下发，旧标签页仍是旧策略，必须刷新后才生效。
- 未推送 Git 远端：`origin/main` 仍停在旧提交，本轮提交和 `v0.9.36` 标签都在本地。

## 应用回滚

本次无数据库迁移，可直接回滚：

```sh
ssh nas "cd /volume1/docker/sekerchat && APP_ROLLBACK_TAG=v0.9.35 SEKERCHAT_COMPOSE_BIN=/usr/local/bin/docker-compose bash ./rollback-app.sh"
```

回滚后同步私有 `.env` 的 `APP_IMAGE_TAG` 为 `v0.9.35` 并核对健康。回滚脚本不回退数据库，也不替换或重启数据容器。日常操作见 [群晖部署手册](./synology-deployment.md)。

## 后续观察

- 粘贴链路：观察第三方图片的下载成功率与失败原因；CORS 不通或需要登录的平台仍会走“跳过图片”分支，属预期行为。
- CSP 放宽到 `connect-src https:` 后，前端可发起任意 https 请求；`script-src 'self'` 未变，若后续引入第三方脚本需重新评估。
- 对象存储超时修复上线后，关注是否还有 `object_storage_operation_failed` 与图片 500 反复出现。
