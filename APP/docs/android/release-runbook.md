# 安卓正式版发布手册（维护窗口执行）

代码已就绪，**生产环境尚未部署**。此文档描述维护窗口要做的事，以及出现问题时怎么回滚。

## 一、上线前的状态

| 部分             | 状态                                                                                               |
| ---------------- | -------------------------------------------------------------------------------------------------- |
| 安卓 release 包  | 已可构建并签名，R8 混淆通过，真机启动确认无崩溃                                                    |
| 后端设备授权接口 | 代码已就绪：`/api/auth/app/devices`、`/api/auth/app/realtime-ticket`、`/api/auth/app/devices/{id}` |
| 数据库迁移       | `20261127090000_app_device_credentials`（新增 `clientType` 列与索引）                              |
| 生产环境         | **未部署**，仍是 v0.9.32                                                                           |

## 二、后端部署（维护窗口）

1. **备份数据库**（必做）
   ```bash
   ssh nas "sudo /usr/local/bin/docker exec sekerchat-postgres pg_dump -U postgres sekerchat | gzip > /backup/sekerchat-$(date +%F-%H%M).sql.gz"
   ```
2. 构建并推送新镜像（沿用既有流水线；本次改动包含 `clientType` 迁移与 app 授权接口）。
3. 执行数据库迁移（容器内）：
   ```bash
   ssh nas "sudo /usr/local/bin/docker exec sekerchat-backend npx prisma migrate deploy --schema prisma/schema.prisma"
   ```
4. 重启后端与前端容器，等待健康检查通过：
   ```bash
   ssh nas "sudo /usr/local/bin/docker restart sekerchat-backend sekerchat-frontend"
   curl -fsS https://<对外域名>/api/health
   ```
5. 验证接口存在（应返回 401 而不是 404）：
   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<对外域名>/api/auth/app/devices
   curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<对外域名>/api/auth/app/realtime-ticket
   ```

**回滚**：镜像回退到上一个 tag，数据库迁移保持（新增列是纯增量，旧版本代码不读它，兼容）。

## 三、安卓侧（部署完成后再做）

1. 确认对外地址为 **HTTPS**：release 包禁止明文 HTTP，`http://` 地址会直接连不上。
2. 打包（二选一）：
   ```bash
   # 地址内置，装完即用
   cd APP/android && ./gradlew :app:assembleRelease -Psekerchat.baseUrl=https://<对外域名>
   # 或留空，首次打开手动填写地址
   cd APP/android && ./gradlew :app:assembleRelease
   ```
3. 产物路径：`APP/android/app/build/outputs/apk/release/app-release.apk`。
4. 安装（首次从 debug 切到 release 必须先卸载，签名不同）：
   ```bash
   adb uninstall com.sekerchat.android
   adb install -r app-release.apk
   ```

## 四、装机后的验收清单

- [ ] 首次打开能进入服务器地址页（或已内置地址）
- [ ] 邮箱验证码登录成功
- [ ] 频道列表能拉到真实数据
- [ ] 别人发消息，**手机通知栏**能收到并可直接回复
- [ ] 杀掉 App 后重新打开，能补收期间的消息
- [ ] 打卡页显示真实签到状态
- [ ] 文件长按 → 分享链接能生成并复制

## 五、已知限制

- 没接厂商推送：小米/HyperOS 省电策略杀掉进程后，通知会延迟到下次打开。
- 没有崩溃上报：出问题需要 `adb logcat` 抓日志。
- 升级必须覆盖安装同一签名；**keystore 丢失将无法升级**，需备份 `APP/android/keystore/` 与 `keystore.properties`。
