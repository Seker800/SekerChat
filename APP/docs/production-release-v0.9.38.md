# v0.9.38 生产发布记录（相册性能改造、全员上传、网盘 30G）

2026-12-04 按用户在当前任务中的明确授权
（“按照最新版本帮我推送到生产环境，然后帮我把相册权限打开 允许所有人上传。并且把网盘容量限制改为每人30G”）
完成生产发布，按[生产部署手册](./synology-deployment.md)的双主机流程执行：应用在 2080，数据面在群晖。

## 发布来源和行为

- 发布源码为 `b64cbce`（相册权限 + 配额提交），包含 `f1e934f`（相册性能改造）；
  附注标签 `v0.9.38` 在验收通过后创建，未推送 Git 远端。
- 相册性能改造（对应评审报告全部 18 项）：
  - 上传分片改为流式转发对象存储，移除 32MB 整块内存缓冲；图片处理改为下载并发、解码串行。
  - 上传最终化一次下载产出 sha256、尺寸和 800px/320px 双尺寸缩略图；视频海报同批抽取。
  - 新增 `album.changed.v1` 实时事件，update-status 轮询降为 5 分钟兜底；前端只在滚动回顶部时刷新。
  - 配置 `S3_PUBLIC_ENDPOINT` 时缩略图/视频使用 presigned 直连；JWT 用户校验加 5 秒进程内缓存。
  - 新索引与队列优先级：`UploadSession(albumPhotoId)`、`AlbumPhoto(deletedById)`、
    `AlbumPhotoTag(tagId, photoCreatedAt, photoId)`、`AlbumMediaJob(status, priority, availableAt)`。
- 相册权限：上传对全部已登录用户开放；`manage_album` 仅保留标签修改与删除权限。
- 网盘配额：`DEFAULT_DRIVE_QUOTA_MB` 由 10 GB 提升到 30 GB。生产数据库无 `driveQuotaMB`
  配置行、无用户级 `driveQuotaBytes` 覆盖，因此新默认值立即生效。

## 数据库变更

一条 expand 迁移，不改动既有数据：

- `20261204112553_album_perf_pipeline`：新增 `AlbumPhoto` 小缩略图列、`AlbumPhotoTag.photoCreatedAt`
  （按 `AlbumPhoto.createdAt` 回填）、`AlbumMediaJob.priority`（按任务类型回填）；创建上述索引。
- 生产 `migrate deploy`：121 个迁移，应用上述 1 条，`All migrations have been successfully applied.`；
  发布后容器内 `prisma migrate status` 返回 `Database schema is up to date!`。

## 产物和生产状态

| 项目                   | 已验证结果                                                                 |
| ---------------------- | -------------------------------------------------------------------------- |
| backend 镜像包 SHA256  | `e1e7a40275fb49331520d47c4711be2223575dba90c290dab121fc31e14eb284`         |
| frontend 镜像包 SHA256 | `8b4dccca28d9f465c50bb94dfe9e9c6a600f5d4e1866a2101d64d346f9337a5f`         |
| 2080 镜像 ID           | backend `sha256:1fe8e1a8a321…`、frontend `sha256:16a75c736af6…`（与发布元数据一致） |
| 上传完整性             | 2080 上 `sha256sum -c sekerchat-v0.9.38.sha256` 两项 OK                    |
| 数据库备份             | `sekerchat-auto-2026-12-04_200224.sql.gz`，压缩 2,145,208 字节，未压缩 8,533,761 字节 |
| 迁移                   | 121 个迁移全部应用，无失败                                                 |
| 前后端                 | 均为 `v0.9.38`、healthy                                                    |
| 健康检查               | 内网 `ready`/`health` 200；公网 `https://im.example.com:5173` `ready`/`health` 200、首页 200 |
| 部署代码核对           | 容器内 `initiateAlbumUpload` 已无权限断言；`DEFAULT_DRIVE_QUOTA_MB = 30 * 1024` |
| 数据面                 | `sekerchat-postgres`、`sekerchat-minio` 启动时间未变（持续运行 6 天），未重启或重建 |
| 日志                   | 后端启动后无非预期 ERROR/FATAL                                             |

## 本地验证

- `typecheck`（contracts/backend/frontend/reminder）通过；`lint` 通过；`deployment:check` 14 项全过。
- 单元测试：contracts 12、backend 611、frontend 494、reminder 3，全部通过（backend 9 项集成测试按配置跳过）。
- 迁移已在本机开发库与生产库应用，`prisma validate` 通过。
- 相册/上传/驱动相关新增或更新的测试覆盖：分片流式转发与大小守卫、下载并发/解码串行、
  缩略图双尺寸回退、标签 keyset、队列优先级、全员上传 UI 与文件选择器。

## 未完成和限制

- 没有生产登录凭据，未做浏览器级的“登录 → 打开相册 → 上传/预览/删除”人工验收；
  接口与页面产物已随镜像上线，需要用户用自己的账号实际走一遍。
- 未做生产压测；相册上传目前没有按用户存储配额，全员上传后建议观察 MinIO 容量。
- 相册上传入口为工具栏“上传”按钮与拖拽；移动端可点按钮选择文件。

## 回滚

迁移是纯新增，旧版本可继续使用新 schema，应用回滚不需要回退数据库：

```bash
ssh 2080nas "cd ~/sekerchat && APP_ROLLBACK_TAG=v0.9.37 bash ./rollback-app.sh"
```

回滚后把 2080 `.env` 的 `APP_IMAGE_TAG` 改回 `v0.9.37` 并保持 `600` 权限。数据容器不参与回滚。
