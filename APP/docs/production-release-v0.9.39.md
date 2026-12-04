# v0.9.39 生产发布记录（相册工具栏修复、多文件上传许可、成员自删）

2026-12-04 按用户在当前任务中的明确授权
（“是不是其他人只能上传不能删除”并确认“发布 v0.9.39”“允许删除自己的”）
完成生产发布，沿用[生产部署手册](./synology-deployment.md)的双主机流程。

## 发布来源和行为

- 发布源码为 `1062426`（成员自删 + 版本 0.9.39），包含 `c717a45`（工具栏与并发许可修复）；
  附注标签 `v0.9.39` 在验收通过后创建，未推送 Git 远端。
- 相册工具栏改为随页面滚动（不再 sticky），去掉覆盖图片的黑色渐变条。
- 多文件上传：前端同时上传 2 个文件时，后端 `initiateUpload` / `completeUpload` 的每用户并发许可
  从 1 调整为 2，消除第二个文件的 `UPLOAD_BUSY` 失败。
- 相册删除权限：`manage_album` 仍可删除任意照片；普通成员新增“删除自己上传的照片”能力。
  列表返回 `uploaderId`，前端只对本人照片显示勾选圈；“管理”入口在有本人照片时出现。
  服务端 `softDelete` / `softDeleteMany` 按 `uploaderId` 校验，跨用户批量删除返回 403。
- 上传权限保持全员可用；标签修改仍仅 `manage_album`。

## 数据库变更

无新迁移。生产 `migrate deploy` 输出：121 个迁移，`No pending migrations to apply.`；
发布后容器内 schema 状态不变。

## 产物和生产状态

| 项目                   | 已验证结果                                                                 |
| ---------------------- | -------------------------------------------------------------------------- |
| backend 镜像包 SHA256  | `114dcce970d849014e86e1bc4123b1ac83934779f83d8f9934e8594f2ec0d959`         |
| frontend 镜像包 SHA256 | `9ab740d4b277a7f3c7b49f6b3e7e52ef94d9c22a150343e593ad0e09d4eeadcf`         |
| 2080 镜像 ID           | backend `sha256:982629ecf5bb…`、frontend `sha256:1e72255d1283…`（与发布元数据一致） |
| 上传完整性             | 2080 上 `sha256sum -c sekerchat-v0.9.39.sha256` 两项 OK                    |
| 数据库备份             | `sekerchat-auto-2026-12-04_201724.sql.gz`，压缩 2,146,176 字节，未压缩 8,539,163 字节 |
| 迁移                   | 121 个迁移，无待应用项                                                     |
| 前后端                 | 均为 `v0.9.39`、healthy                                                    |
| 健康检查               | 内网与公网 `ready`/`health` 200、公网首页 200                              |
| 部署代码核对           | 后端镜像包含“只能删除自己上传的照片”校验；前端 WorkspaceShell 产物包含 `uploaderId` 与“管理”入口 |
| 日志                   | 后端启动后无非预期 ERROR/FATAL                                             |

## 本地验证

- 使用本地 MEMBER 测试账号实际验证：工具栏滚动不再遮挡图片；一次选择 12 张图片全部上传成功
  （3 张重复被忽略），不再出现 `UPLOAD_BUSY`；“管理”只对本人 12 张照片显示勾选圈，
  其他用户的 3 张照片为“查看”；删除 1 张后数据库正确记录 `deletedById`。
- `typecheck` 全部通过；`lint` 通过；`deployment:check` 14 项全过。
- 单元测试：contracts 12、backend 611、frontend 496、reminder 3，全部通过（backend 9 项集成测试按配置跳过）。
- OpenAPI 契约已随 `uploaderId` 重新生成并通过 `contracts:check`。

## 未完成和限制

- 没有生产登录凭据，未在生产环境做浏览器级的多文件上传与成员自删人工验收；
  本地同版本代码已按 MEMBER 账号完整验证，建议用户在线上实际走一遍。
- 相册仍没有按用户存储配额；全员上传后建议观察 MinIO 容量。

## 回滚

本次无数据库变更，回滚只涉及应用镜像：

```bash
ssh 2080nas "cd ~/sekerchat && APP_ROLLBACK_TAG=v0.9.38 bash ./rollback-app.sh"
```

回滚后把 2080 `.env` 的 `APP_IMAGE_TAG` 改回 `v0.9.38` 并保持 `600` 权限。
