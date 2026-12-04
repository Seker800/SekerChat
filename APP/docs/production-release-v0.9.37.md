# v0.9.37 生产发布记录（个人网盘）

2026-12-04 按用户在当前任务中的明确授权（“现在按 v0.9.37 推送”）完成生产发布。
本次是应用层迁到 2080 之后的第一轮正式发布，按[生产部署手册](./synology-deployment.md)的双主机流程执行：
应用在 2080，数据面在群晖，发布只在 2080 跑。

## 发布来源和行为

- 发布源码为 `d753b84`（版本号提升提交），附注标签 `v0.9.37` 在验收通过后创建，未推送 Git 远端。
- 相对 `v0.9.36` 共 5 个功能提交、2 个文档提交、1 个版本号提交：
  - 新增个人网盘：`DriveEntry` / `DrivePurgeJob` 存储、上传链路、分页、配额、级联删除、清理任务。
  - 网盘前端页面、侧栏入口与人均配额配置；内容端点沿用附件的 CSP 沙箱与权限策略。
  - 修复：删除后恢复上传卡死、大目录分页与深层目录边界、失败会话重试、永久失败立即回收对象、
    终态失败不再重试对象存储、文件名边界与内容端点安全对齐。
- 无新增环境变量；网盘配额来自系统配置（数据库），不依赖 2080 的 `.env` 改动。

## 数据库变更

两条迁移，均为 expand-contract 中的 expand，不改动既有数据：

- `20261204084717_add_personal_drive`：新增 `DriveEntryKind` 枚举、`UploadKind` 增加 `DRIVE_FILE`、
  `UploadSession.driveParentId` 与 `User.driveQuotaBytes` 可空列、两张新表及其索引和外键。
- `20261204084800_allow_drive_upload_session_target`：替换 `UploadSession_target_check`，在原三条分支上
  增加 `DRIVE_FILE` 分支；旧行仍然满足新约束（超集），不会阻断既有上传会话。

生产 `migrate deploy` 输出：120 个迁移，应用上述 2 条，`All migrations have been successfully applied.`；
发布后容器内 `prisma migrate status` 返回 `Database schema is up to date!`。

## 产物和生产状态

| 项目                   | 已验证结果                                                                                                    |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| backend 镜像包 SHA256  | `2eb7e34b7d2f1a095f0e4dfcb3338bcc4d124785540d38639246ea13423ab838`                                            |
| frontend 镜像包 SHA256 | `267895755d83900105241fa467e4b5a8a2dcf615a0be2c2d6197c717104978d4`                                            |
| 2080 镜像 ID           | backend `sha256:96241896175d…`、frontend `sha256:0bca773ddb4c…`（与镜像清单一致）                              |
| 上传完整性             | 2080 上 `sha256sum -c sekerchat-v0.9.37.sha256` 两项 OK                                                        |
| 数据库备份             | `sekerchat-auto-2026-12-04_184717.sql.gz`，压缩 2,142,408 字节，未压缩 8,519,299 字节，SHA256 `5ad3ed65212f…` |
| 迁移                   | 120 个迁移全部应用，无失败                                                                                     |
| 前后端                 | 均为 `v0.9.37`、healthy                                                                                        |
| 健康检查               | 内网 `ready` 200、`health` 200；公网 `ready` 200、首页 200                                                     |
| 网盘接口               | `/api/drive/entries` 未认证返回 401（路由已挂载）；`DriveEntry`/`DrivePurgeJob` 表存在，行数 0                |
| 数据面                 | `.89` 的 `sekerchat-postgres`、`sekerchat-minio` 启动时间未变（持续运行 6 天），未重启或重建                    |
| 日志                   | 后端启动后无非预期 ERROR/FATAL（唯一 ERROR 是未认证 401）；路由器 nginx 自 18:30 迁移窗口后无新增错误           |

## 本地验证

- `typecheck` 通过；单元测试 617 项（608 通过、9 项需要真实数据库的集成测试按配置跳过），无失败。
- `deployment:check` 14 项全过。
- 发布前在**本机隔离库**（`127.0.0.1` 上的临时 database）从零执行全部 120 条迁移，成功；
  用 `TEST_DATABASE_URL` 指向该库跑网盘 PostgreSQL 集成测试 3 项全过（平时默认 SKIP）。
  该临时库在验证后已删除，未接触生产数据。

## 执行细节和偏差

- 本次在 2080 上执行的 `release.sh` 仍是迁移当天复制的脚本副本（已把 Docker 路径改为 `/usr/bin/docker`、
  前端健康检查改为 `127.0.0.1`）；仓库新版新增的“数据主机拦截”尚未同步到 2080，两者发布行为一致。
  下次同步 `~/sekerchat` 脚本时一并覆盖即可。
- 镜像构建使用离线基础镜像（`~/.sekerchat-base-images/`），构建平台 `linux/amd64`，未联网拉取。
- 发布过程中 frontend/backend 各重建一次，公网入口有短暂不可用窗口；路由器 nginx 未产生新错误。

## 未完成和限制

- 没有生产登录凭据，未做浏览器级的“登录 → 打开网盘 → 上传/下载/删除”人工验收；
  接口与页面产物已随镜像上线，需用户用自己的账号实际走一遍。
- 跨机 PostgreSQL/MinIO 的 24 小时观察继续；MinIO 的 218G 数据仍无备份，属独立议题。

## 回滚

迁移是纯新增，旧版本可继续使用新 schema，应用回滚不需要回退数据库：

```bash
ssh 2080nas "cd ~/sekerchat && APP_ROLLBACK_TAG=v0.9.36 bash ./rollback-app.sh"
```

回滚后把 2080 `.env` 的 `APP_IMAGE_TAG` 改回 `v0.9.36` 并保持 `600` 权限。数据容器不参与回滚。
