# v0.9.32 群晖生产发布记录

2026-11-26 按本次用户明确授权完成生产部署和上线后健康验收。

## 发布来源和行为

- 发布源码为 `4dceeb2403cd43d17290ae3c2dc2aa034bd4b146`，附注标签 `v0.9.32` 在生产验收通过后创建。根包及六个发布 workspace 版本统一为 `0.9.32`；`mobile-shell` 保持独立的 `0.5.2`。
- 相对 `v0.9.31` 共 19 个提交，其中 2 个是本轮发布准备新增的修复（加入频道后刷新频道详情、端到端用例同步）。
- 群列表默认按 `view=summary` 返回成员数、是否成员和当前用户角色；频道成员列表与成员操作改由频道详情接口提供，未加入频道的只读态在加入成功后立即解除。
- 缩略图支持带签名的对象存储直链（`thumbnailDirectUrl`）；签名过期或对象存储入口不可用时回退同源缩略图接口。`resolveApiResourceUrl` 只把 `/api` 命名空间下的地址重写到 API 源，保留签名 URL 与同源对象代理地址。
- 出勤：按 `timeZone` 缓存 `Intl.DateTimeFormat`；管理端平均值、个人考勤面板和 `/attendance/daily` 改为批量或聚合查询；配置变更重算保留非弹性模式，只替换受影响区间；保留清理分批执行。
- 消息与媒体链路：游标提交后重申本地已读状态，重复实时事件去重，广播不再附带已读回执；缩略图直链生成；保留清理和产出存在性检查按批处理。
- 前端：输入框高度不再每次按键强制同步重排；考勤热力图按需渲染；后台暂停展示性刷新并在恢复前台/重连后合并校准。
- QQ 桥接默认停用：连接器路由在边缘直接返回 410，消息写入不再做 QQ 投递判定，管理端接口保留。生产 `.env` 未设置 `QQ_BRIDGE_ENABLED`，实际生效为停用（用户已确认）。
- backend 健康检查调整为 `interval=20s`、`timeout=10s`、`retries=3`、`start_period=15s`；发布前已把新 compose 同步到 NAS。

## 产物和生产状态

| 项目 | 已验证结果 |
| --- | --- |
| backend 镜像包 SHA256 | `dde3078396a38315d92593f222fbafa76f77fbccf911b482fbbaaff72326fcac` |
| frontend 镜像包 SHA256 | `190799c5624811a16325dec03fcfd5d52beb1ef2130bc953d51cf85026760131` |
| NAS backend 镜像 ID | `sha256:5706669f56890efccfdf7ec5b2fc66dfde9f78442acca52ed7bf4eb8873e56d6` |
| NAS frontend 镜像 ID | `sha256:f13924edf6caa28c621c3c5e253d68d3d5c79a7e56c7136d9439fd2f751c3a45` |
| 本机镜像索引摘要 | backend `sha256:dbd38622656f439f35a84ccfa20ba3228f43e5f2e2e9746694d96277c191d723`，frontend `sha256:ce25d8944c19239532d9f14da0d20f4ad1f6cb51df5c7bf4ff4a57a564a93d8b` |
| 上传完整性 | NAS 上 `sha256sum -c sekerchat-v0.9.32.sha256` 两项均通过 |
| 数据库备份 | `sekerchat-auto-2026-11-26_231047.sql.gz`，压缩 1,996,538 字节，SHA256 `5898613bd620218f65c0ccf9d28f6b0333c7b17fbe7549eb1abfddbc9325f15d` |
| 迁移 | 116 → 117，新增 `20261126020000_message_external_avatar_index`，只建索引；生产 `Message` 约 6.6k 行，迁移秒级完成 |
| 前后端 | 均为 `v0.9.32`、healthy，重启计数 0，OOMKilled=false；backend 约 148 MiB / 1 GiB，frontend 约 6.5 MiB / 128 MiB |
| PostgreSQL / MinIO | 容器镜像与启动时间未变（持续运行 4 天），未重建或重启 |
| 持久配置 | 私有 `.env` 的 `APP_IMAGE_TAG` 已更新为 `v0.9.32`，权限仍为 `600` |
| Compose | NAS 上 compose 已更新（SHA256 `34b938bfdc5efc60fad6f7daa7e3aad852b1a84f89c4cddf6165482bfc331917`），发布前旧版本保存在 `releases/v0.9.32/docker-compose.pre-release.yml` |

Compose 提示既有 PostgreSQL 为 orphan，属于应用与数据服务拆分后的既有标签状态，未执行 `--remove-orphans`。发布脚本自动完成备份、schema 预检、`migrate deploy`、后端替换和前端替换；任一阶段失败会恢复旧镜像。

## 验收和限制

- 本机检查全部通过：`typecheck`、`lint`、`contracts:check`、`architecture:check`、`deployment:check`、`security:audit:ci`（沿用已登记例外 `GHSA-ggr8-5vv4-36mx`）和 `bundle:check`。
- 单元测试：backend 566 通过、6 项既有集成测试按配置跳过；frontend 468 通过；contracts 11 通过；reminder 2 通过。Playwright 72 项全部通过。
- 首次运行端到端套件时有 8 项失败，定位为四类：群列表改走 `?view=summary` 后用例的 `**/api/groups` 路由不再命中；资源地址改由 `/api` 命名空间重写后，用例里的 `http://assets.local/...` 被 CSP 拦截；加入频道后频道详情缓存未刷新，只读条不消失；成员列表改由详情接口提供，mention 用例仍只模拟列表接口。已修 1 处产品代码（加入成功后刷新频道详情）、更新 5 个用例的路由匹配和 2 个用例的资源地址，复跑通过。
- 候选镜像验收：重建后的 backend 镜像连接本机开发 PostgreSQL/MinIO 启动，`/api/health/ready` 200，镜像内 `prisma migrate status` 为 117/117；frontend 镜像首页 200，CSP/HSTS 头正常；QQ 桥接路由返回 410。
- 镜像扫描：本机用 syft 为两张镜像生成 SPDX JSON，grype 以 `--only-fixed --fail-on high` 通过。frontend 无适用匹配；backend 仅剩 KaTeX Low（与上一版一致），不代表漏洞为零。
- 生产验收：局域网 `8080` 与真实 HTTPS 入口的 `/api/health/ready` 均为 200，首页 200，未认证接口 401，QQ 桥接 410；发布后日志未见 ERROR、Unhandled 或 FATAL（401 属于受控拒绝日志）。
- 未做：真实账号登录、发消息、上传文件、缩略图/大图浏览、实时收发与重连的人工验收。本轮没有可用的登录凭据，也没有创建生产测试账号，需要用户用真实账号在浏览器里点一遍。
- 未推送 Git 远端：`origin/main` 仍停在 `8df07cd`，本轮版本提交、修复提交和 `v0.9.32` 标签都在本地。因此 CI 的 SBOM 流程没有触发，本次 SBOM 由本机 syft 生成。

## 应用回滚

本次迁移只新增索引，`v0.9.31` 不引用该索引，可直接回滚：

```sh
APP_ROLLBACK_TAG=v0.9.31 SEKERCHAT_COMPOSE_BIN=/usr/local/bin/docker-compose bash ./rollback-app.sh
```

回滚后同步私有 `.env` 的 `APP_IMAGE_TAG` 并核对健康。回滚脚本不回退数据库，也不替换或重启数据容器。日常操作见 [群晖部署手册](./synology-deployment.md)。

## 后续观察

- 连续使用 24 小时后对比 `/groups` 与 `/workspace/bootstrap` 的响应大小、工作区刷新次数和出勤页耗时，确认摘要列表和缓存改动的收益。
- 需要恢复 QQ 桥接时，在 NAS 私有 `.env` 设置 `QQ_BRIDGE_ENABLED=true` 并重启 backend；连接器程序需另行启动。
