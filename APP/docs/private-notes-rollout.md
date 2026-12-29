# 从共享任务升级到私人备注

仅供获得生产发布授权后执行。普通发布脚本只建表，不转移旧任务，也不会替换已保存的角色权限。两个维护阶段均默认试跑，只有加上 `--apply` 才写入。命令在应用主机 2080nas 的 ~/sekerchat 运行。禁止从开发机连接生产数据库。

## 切换前

1. 审核新镜像、发布标签和回退镜像。记录当前配置，冻结任务和管理配置写入，确认已有可恢复的数据库和对象存储备份。切换期间暂停用户访问，直至归属和权限验收通过。
2. 核对迁移历史。本次预检有 124 条成功迁移，新增项仅为 20261229090000_private_notes。旧迁移 20260516000000_add_dm_key_unique 与 20260606000000_add_category_archived_at 的校验值有差异。已只读核实私聊键、唯一索引及归档字段存在。不要改写历史或重跑旧迁移。
3. 在当前 shell 导出获批的新镜像标签 APP_IMAGE_TAG。先备份，再以新镜像试跑，确认使用现有应用网络和配置。

```bash
: "${APP_IMAGE_TAG:?请导出本次发布标签}"
bash ./backup.sh
docker compose --profile migration run --rm --no-deps --entrypoint node migrate dist/src/maintenance/private-notes-rollout.js prepare
```

核对自动归档仅有暂停、完成、取消。普通成员应保留创建频道、邀请及移除成员、管理产出。若与预期不符，停止切换。文件已超过 200 GiB，必须在新版回收任务启动前上调至 500 GiB，图片维持 50 GiB。

```bash
docker compose --profile migration run --rm --no-deps --entrypoint node migrate dist/src/maintenance/private-notes-rollout.js prepare --apply
docker compose --profile migration run --rm --no-deps --entrypoint node migrate dist/src/maintenance/private-notes-rollout.js prepare
```

确认 previousQuota 为 500，再按既有流程运行 `bash ./release.sh`。检查新后端健康状态、版本和迁移结果。旧进程可能缓存权限，不要在旧进程仍可写入时开始导入。

## 导入与验收

重新核实所有作者的任务总数及唯一指定的已启用真人超级管理员。预检为 17 条，涉及 2 位作者、14 个频道，其中 7 条来自已归档频道，1 条已完成。通过维护会话安全导出 NOTE_OWNER_EMAIL，不把邮箱写进镜像或仓库。若数量、归属、成员关系或隐藏状态有变化，先重新核对，禁止直接跳过校验。

```bash
: "${NOTE_OWNER_EMAIL:?请导出已核实的目标邮箱}"
export EXPECTED_TASK_COUNT=17
docker exec -e NOTE_OWNER_EMAIL -e EXPECTED_TASK_COUNT sekerchat-backend node dist/src/maintenance/private-notes-rollout.js notes
```

首次应显示 pending 等于确认总数。确认后执行导入，再次试跑核对。

```bash
docker exec -e NOTE_OWNER_EMAIL -e EXPECTED_TASK_COUNT sekerchat-backend node dist/src/maintenance/private-notes-rollout.js notes --apply
docker exec -e NOTE_OWNER_EMAIL -e EXPECTED_TASK_COUNT sekerchat-backend node dist/src/maintenance/private-notes-rollout.js notes
unset NOTE_OWNER_EMAIL EXPECTED_TASK_COUNT
```

- 两次 verified 均须等于总数，复查 inserted 为 0。逐条比对原编号、频道、正文、完成情况及时间与目标账号。出现冲突或部分导入即停止，不覆盖修改过的备注。
- 目标账号能读归档备注，恢复后可编辑。另一超级管理员看不到这些备注。新增、编辑和删除均没有频道提示。历史系统消息保持原样，旧消息中出现过的任务文字仍可能可见。
- 用普通成员核对收件箱、归档列表、旧链接与管理接口。用管理员验证自动归档和手动恢复。归档使分享链接失效，恢复清空工作状态。不要用有真实分享的频道做演练。核对 5 个隐藏 Server 仍隐藏。
- 确认上传、预览、下载、配额与回收设置后再开放访问。记录验收计数，避免记录私人正文。

## 失败处理

任何一步失败均暂停后续步骤。两个阶段是独立事务，导入失败不会撤销配额和权限调整。保留原任务表和新备注表，禁止清库或直接降低文件配额。应用回退按原发布流程执行，旧版本会重新展示共享任务且不会同步新备注，评估可见性和期间新增数据后再开放访问。
