# v0.9.35 群晖生产发布记录

2026-12-02 按本次用户明确授权完成生产部署和上线后健康验收。

## 发布来源和行为

- 发布源码为 `dcd8a953dcee76bc72626cd3ef39905eefa73c51`，附注标签 `v0.9.35` 在生产验收通过后创建。根包及六个发布 workspace 版本统一为 `0.9.35`。
- 相对 `v0.9.34` 共 3 个提交：新增右上角网络出口徽标、徽标改为随请求实时下发（去掉定时轮询）、版本号提升。
- 出口判定改用离线库 `ip2region`（Apache-2.0 OR MIT），可分辨到省 / 市 / 运营商；移除 `geolite2-country` 与 `mmdb-lib`。原 GeoLite2 只到国家，实测 14 个中国 IP 仅 1 个能给出省份，无法判定「山东」。
- 徽标固定在右上角，红底白字，`z-index` 最高且不接收点击；出口不在山东时显示 IP 与归属地，山东、内网、未知和检测失败一律不渲染。
- 后端在每个已登录响应上附带 `X-Sekerchat-Network-Exit: <ip>|<0|1>`；前端在 `fetchApi` 统一读取，出口变化时才额外请求一次详情，出口变回山东时立即隐藏。无定时器、无新增轮询。
- 无数据库迁移；`migrate deploy` 输出 `No pending migrations to apply.`，共 118 个迁移。

## 产物和生产状态

| 项目                   | 已验证结果                                                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| backend 镜像包 SHA256  | `0860156b06d8f38c1c1e25134857ff9ef9c9e9b4a60f7c8cd5fa4b9b211a4775`                                                                                               |
| frontend 镜像包 SHA256 | `930e19529f25024258b0eebb2d2a2a52be5678f122daa76e813660b9ed82b77a`                                                                                               |
| NAS backend 镜像 ID    | `sha256:73912d9a93f16e1981eedeff7a2b78088508e3a28886d11e3524688faa4176c4`                                                                                        |
| NAS frontend 镜像 ID   | `sha256:13355eef2efe330d74fda66463a2f3404e9baeec36d785961a3eddfde57b4974`                                                                                        |
| 上传完整性             | NAS 上 `sha256sum -c sekerchat-v0.9.35.sha256` 两项均通过                                                                                                        |
| 数据库备份             | `sekerchat-auto-2026-12-02_100633.sql.gz`，压缩 2,064,600 字节，未压缩 8,241,783 字节，SHA256 `5e2e93ed59eb99cd8f7929661b108013701c49eccfb531b85ca7bb2015bf5ae8` |
| 迁移                   | 118 个既有迁移，无待应用迁移；schema 预检通过                                                                                                                    |
| 前后端                 | 均为 `v0.9.35`、healthy；backend 约 174.8 MiB / 1 GiB，frontend 约 5.6 MiB / 128 MiB                                                                             |
| 健康检查               | `/api/health` 200、`/api/health/ready` 200、未认证 `/api/network/status` 401                                                                                     |
| 前端产物               | 首页引用 `assets/main-BoL5HQsP.js`，包内含 `x-sekerchat-network-exit`                                                                                            |
| 后端产物               | 镜像内含 `dist/src/network/network-exit.interceptor.js` 与 `node_modules/ip2region`                                                                              |
| PostgreSQL / MinIO     | 容器与启动时间未变（持续运行 4 天），未重建或重启                                                                                                                |
| 持久配置               | 私有 `.env` 的 `APP_IMAGE_TAG` 已更新为 `v0.9.35`，权限仍为 `600`                                                                                                |
| 发布前快照             | `releases/v0.9.35/docker-compose.pre-release.yml` 与 `.env.pre-release`                                                                                          |

本机构建的镜像 ID 为 backend `sha256:c649aafa…`、frontend `sha256:27af39dd…`，与 NAS 载入后的 ID 不同（buildx 多平台清单在 `docker load` 后重新计算配置摘要）；已用 `docker run --entrypoint sh` 直接核对镜像内容，确认是同一份源码产物。

Compose 提示既有 PostgreSQL 为 orphan，属于应用与数据服务拆分后的既有标签状态，未执行 `--remove-orphans`。发布脚本自动完成备份、schema 预检、`migrate deploy`、后端替换和前端替换；任一阶段失败会恢复旧镜像。

## 验收和限制

- 本机检查通过：`typecheck`、`build`、`bundle:check`、`architecture:check`、`deployment:check`、eslint。
- 单元测试：backend 579（573 通过、6 项既有集成测试按配置跳过）；frontend 473 通过。
- Playwright：徽标用例 3 项通过，`workspace.smoke.spec.ts` 18 项通过。
- 生产验收：容器 healthy、健康检查 200、未认证接口 401、发布后 3 分钟日志无 ERROR/FATAL（401 属受控拒绝）。
- 未做：真实账号登录、发消息、文件上传与实时收发的端到端人工验收；本轮没有生产登录凭据，需要用户用真实账号在浏览器里点一遍。山东出口下徽标按设计不显示，可用代理或浏览器开发者工具确认 `X-Sekerchat-Network-Exit` 响应头。
- 未推送 Git 远端：`origin/main` 仍停在旧提交，本轮三个提交和 `v0.9.35` 标签都在本地。

## 应用回滚

本次无数据库迁移，可直接回滚：

```sh
ssh nas "cd /volume1/docker/sekerchat && APP_ROLLBACK_TAG=v0.9.34 SEKERCHAT_COMPOSE_BIN=/usr/local/bin/docker-compose bash ./rollback-app.sh"
```

回滚后同步私有 `.env` 的 `APP_IMAGE_TAG` 为 `v0.9.34` 并核对健康。回滚脚本不回退数据库，也不替换或重启数据容器。日常操作见 [群晖部署手册](./synology-deployment.md)。

## 后续观察

- 观察 backend 内存：ip2region 双栈数据常驻，当前约 175 MiB，距离 1 GiB 上限仍有充裕空间。
- 徽标出现频率：统计非山东用户的徽标展示与日志中的出口地址是否一致；若中国地址缺少省份数据，按设计保持静默，需要时再补数据源。
