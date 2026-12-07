# Android 原生客户端 · 总体计划

> 本文件是 SekerChat 安卓客户端的**唯一计划与边界来源**。
> 它只定义范围、结构、边界和验收标准，不定义时间点，也不定义可以提前收工的阶段。
> 与既有文档冲突时的优先级：架构规则以 [architecture.md](../architecture.md) 为准，接口与事件以
> `contracts/openapi.json` 和 `packages/contracts` 为准，认证边界以
> [auth-client-contracts.md](../auth-client-contracts.md) 为准。本文件只覆盖安卓客户端特有的部分。

## 1. 目标

用 Kotlin + Jetpack Compose 从零做一个**安卓原生客户端**，覆盖日常聊天、文件分享、频道属性维护和打卡；
交互按手机直觉设计，不沿用网页版四栏布局，不沿用已废弃的 Capacitor 壳。

完成标准（缺一条都不算完成）：

1. 在一台真实小米设备上，日常使用可以不打开网页版完成：登录、看频道、收发消息、传文件、改频道设置、打卡。
2. 通知点开能直达对应消息；应用在前台、后台、被杀掉重启之间，消息不丢、不重复。
3. 断网恢复后，本地消息与未读状态能和服务器收敛一致。
4. 网页版 `apps/frontend-react` 的生产行为零变化。

## 2. 边界

### 2.1 做

- 首次启动的服务器地址配置（地址写在 BuildConfig，允许用户改并持久化，因为外网端口会变）
- 邮箱验证码登录、登出、会话续期
- 服务器与频道列表、未读、静音
- 消息流：历史分页、实时接收、发送文字/图片/文件、编辑、撤回、@提及、已读游标
- 文件：分片上传、下载、缩略图预览、系统分享、保存到本地
- 频道属性：重命名、图标、归档、成员与角色、邀请/加入、退出、通知偏好
- 打卡：签到、签退、今日状态、月度视图
- 通知：前台服务长连接、通知渠道、点击直达、通知内直接回复、应用内提示音（普通单音 / @ 三连音）、开机与升级后自动恢复连接、15 分钟级看门狗兜底（依赖关闭电池优化）、设置页电池优化入口
- 设置：通知开关、主题、账号与设备管理

### 2.2 不做

- 报表与考勤统计后台、文章订阅、相册、管理后台、机器人配置、QQ 桥接、公开文件分享管理页
- iOS 客户端、平板与折叠屏专项适配
- 厂商推送通道（小米 / 极光 / 个推 / FCM）第一版不接，只留接口
- 除消息发送队列以外的离线写操作，一律要求在线

### 2.3 禁止触碰

| 路径                              | 规则                                                                          |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `apps/frontend-react/**`          | 一行不改                                                                      |
| `apps/backend/src/**`             | 只允许新增 `auth/app/` 相关路由与服务，以及配套测试；不改动现有业务模块行为   |
| `packages/contracts/src/index.ts` | 只允许新增导出；不得修改已有事件的字段语义                                    |
| `scripts/**`                      | 只允许新增安卓相关脚本，以及更新 `open-source-boundaries.test.mjs` 的文件清单 |
| `deploy/**`                       | 不改                                                                          |
| 生产环境                          | 不部署、不迁移、不推送；依据根 [AGENTS.md](../../../AGENTS.md)                |

## 3. 唯一真相

这五条是在项目里避免"两个说法"的硬约束。

1. **契约唯一**：`contracts/openapi.json` 与 `packages/contracts` 是唯一来源。Kotlin 侧只允许"生成 + 镜像 + 门禁"，
   禁止手写第二份 REST 模型，禁止另外维护一套事件名。
2. **消息唯一**：服务端 PostgreSQL 是事实来源；Room 只是缓存；WebSocket 只是投递优化，
   断线、丢事件、版本不认识，一律 HTTP 回源。这条直接沿用 [architecture.md](../architecture.md)。
3. **鉴权唯一**：浏览器那套 HttpOnly Cookie 契约不适用于 App。App 只走 token 族，
   不得在客户端模拟 Cookie 会话，也不得把长期凭据放进 URL 或日志。
4. **文档唯一**：本文件是安卓客户端的唯一计划。旧 `apps/mobile-shell` 的说明随代码一起删除，
   仓库里不允许同时存在两份"安卓客户端说明"。
5. **代码唯一**：新工程落地的同一批改动里删除旧壳。仓库里不允许同时存在两个安卓客户端。

## 4. 工程位置

新工程放在 **`APP/android/`**。

理由是实测过的，不是审美：

- `apps/` 会被 `scripts/check-module-boundaries.mjs` 的 TS 导入图扫描（`buildTypeScriptImportGraph(appRoot, ['apps', 'packages'])`），
  把 Kotlin 工程放进去属于给现有检查添不必要的变量。
- `apps/*` 在 CI 里对应 npm workspace 与审计 job；安卓工程不参与 npm、不参与 Docker、不参与前端构建。
- `native/` 放的是旁支工具（桌面宠物），安卓客户端是一等产品，不该混在一起。

## 5. 模块骨架

```text
APP/android/
  settings.gradle.kts
  gradle/libs.versions.toml          # version catalog，版本只在这里出现
  app/                               # 单 Activity + 导航图 + 启动
  core/model/                        # 领域模型，纯 Kotlin
  core/network/                      # Retrofit + OkHttp + 鉴权拦截 + 刷新
  core/realtime/                     # WebSocket + 事件解析 + 重连 + 换票
  core/database/                     # Room + DAO + 迁移
  core/data/                         # 仓库层：接口纯 Kotlin，实现落 Android
  core/ui/                           # Material3 主题 + 共享组件 + Markdown + 图片查看器
  core/notifications/                # 通知渠道 + 前台服务 + 推送接口占位
  feature/auth/
  feature/channels/
  feature/messages/
  feature/files/
  feature/attendance/
  feature/settings/
```

依赖方向只有一条：`feature/* → core/data → core/network|core/realtime|core/database → core/model`。
任何反向依赖都是错误。

**纯 JVM 约束**：`core/model`、`core/network`、`core/realtime` 不依赖 Android SDK。
将来若要复用逻辑到别的平台，这几个模块可以整体转成 KMP；现在不付额外成本，只是别写死 `Context`。

## 6. 技术栈

版本为 2026-11 实测的最新稳定版，统一进 version catalog。

| 层          | 选型                                                       |
| ----------- | ---------------------------------------------------------- |
| 语言 / 构建 | Kotlin 2.4.21、AGP 9.5.3、Gradle KTS                       |
| UI          | Compose BOM 2026.11.01、Material 3、单 Activity            |
| 导航        | Navigation Compose 2.10.2（Navigation 3 仍是 alpha，不用） |
| 网络        | OkHttp 5.5.1 + Retrofit + kotlinx.serialization 1.13.0     |
| 实时        | OkHttp 原生 WebSocket                                      |
| 本地        | Room 2.8.5、DataStore、Keystore 加密存 token               |
| 分页        | Paging 3.5.3                                               |
| 图片        | Coil 3.6.3                                                 |
| 后台        | WorkManager 2.12.0 + 前台服务                              |
| 依赖注入    | Hilt 2.60.1                                                |
| 测试        | JUnit + Turbine + MockWebServer + Compose UI Test          |

包名沿用 `com.sekerchat.android`，应用名 `SekerChat`。签名用本机 keystore，
`keystore.properties` 与 `*.jks` 一律 gitignore。旧包与新包签名不同，装机前先卸载旧版。

## 7. 数据与状态规则

- **Room 表**：`servers`、`groups`、`messages`、`pending_sends`、`users`、`read_cursors`、`attachments`。
- **发送队列**：发送先写 `pending_sends` 并生成 `clientMessageId` 作为幂等键；服务器回显同一 id 时合并，
  不产生重复行；失败保留可重试状态，重启后继续。
- **分页**：游标由后端给，客户端不自己拼；向上加载历史时保持滚动锚点不跳动。
- **未读**：以 `message.read-cursor.changed.v1` 与 HTTP 的 read-cursor 为准，只允许前进，不允许回退。
- **实时**：连接前换 60 秒一次性 ticket；收到未知事件类型直接忽略；`4401` 重新换票；
  连续失败或事件缺口超过阈值，走 HTTP 补齐。
- **缓存清理**：超出保留窗口的历史消息按群淘汰，图片与文件缩略图走磁盘 LRU，不无限增长。

## 8. 后端改动面（唯一增量）

这是全项目唯一需要动后端的地方，且必须是可测试、可回滚的增量。

| 改动         | 内容                                                                                    |
| ------------ | --------------------------------------------------------------------------------------- |
| 设备凭据泛化 | `DeviceToken` 增加 `clientType` 列（默认 `reminder`），expand 迁移，旧路径行为不变      |
| App 路由族   | 新增 `/api/auth/app/devices`（注册/列表/撤销）、`/api/auth/app/realtime-ticket`（换票） |
| 测试         | 新增路由的集成测试，并补一条"reminder 路径行为未变"的回归测试                           |

不做推送登记表、不改业务模块、不改数据库现有列语义。

所有改动只在本机开发库验证，不推生产。

## 9. 能力清单

L1–L4 只用于内部排序和并行安排，**不是交付边界**：四层全部完成才算完成。

### L1 骨架与登录

工程骨架、版本目录、主题、导航、网络层、token 存储与刷新、登录页、服务器地址配置、启动落地页。

### L2 聊天核心

| 能力                         | 依赖接口                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------- |
| 服务器与频道列表、未读、静音 | `GET /api/servers`、`GET /api/groups`、`PATCH /api/groups/{id}/notifications` |
| 消息历史分页                 | `GET /api/groups/{id}/messages`                                               |
| 发送文字                     | `POST /api/groups/{id}/messages`                                              |
| 编辑、撤回                   | `PATCH /api/groups/{id}/messages/{messageId}`、`.../revoke`                   |
| 实时接收                     | `GET /realtime?ticket=`，回源 `GET /api/realtime/events`                      |
| 已读与未读                   | `PATCH /api/groups/{id}/read-cursor`、`POST /api/groups/{id}/mark-read`       |

### L3 文件与频道属性

| 能力                   | 依赖接口                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| 图片与文件上传         | `POST /api/uploads/initiate` → `PUT /api/uploads/{id}/parts/{n}` → `POST /api/uploads/{id}/complete`     |
| 下载、缩略图、预览     | `GET /api/groups/{id}/files/{fileId}/content`、`.../thumbnail`                                           |
| 系统分享与保存         | 本地 FileProvider + `ACTION_SEND`                                                                        |
| 频道改名、图标、归档   | `PATCH /api/groups/{id}`、`POST /api/avatars/servers/by-id/{serverId}`、`PATCH /api/groups/{id}/archive` |
| 成员与角色、邀请、退出 | `/api/groups/{id}/members*`、`/invite-candidates`、`/leave`                                              |
| 频道更新实时同步       | `group.updated.v1`                                                                                       |

### L4 打卡、通知与打磨

| 能力                           | 依赖接口                                                                               |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| 签到、签退、今日状态           | `POST /api/attendance/me/checkin`、`/checkout`、`GET /api/attendance/me/checkin/panel` |
| 月度视图                       | `GET /api/attendance/me/monthly`、`/monthly/{month}`                                   |
| 通知渠道与前台服务             | 现有 realtime ticket + WebSocket                                                       |
| 通知直接回复、点击直达         | 本地通知 + `RemoteInput`                                                               |
| 设置页、无障碍、深色与动态取色 | 本地                                                                                   |

## 10. 交互原则

用户直觉优先于"和网页一致"。三条铁律：

1. **一眼看到未读**：进入应用先看到有未读的频道，不让人翻找。
2. **一步可达**：常用操作长按就能出菜单，不做多层跳转。
3. **返回永远可预期**：系统返回手势的结果和屏幕上的返回键一致，不出现"返回了但不知道去了哪"。

具体规则：

- 首页是"全部会话"混排：频道与私聊同一列表，按最后发言时间排序，服务器不是导航层级。
- 服务器只以两种形式出现：顶部筛选下拉（默认"全部频道"），以及每行预览末尾的浅色小字；
  筛选到单个服务器时，行内服务器名隐藏。
- 频道名是每行的主角（16sp），服务器名是脚注（11sp 浅灰）；只有两个频道重名时，
  才把服务器名提到预览前面。
- 频道用 `#` 方块图标，私聊用头像，两者永远不同形。
- 附件动作是**贴在消息上的深色浮层**（图标 + 文字），不是底部弹层；附件入口是**输入框下方的图标面板**
  （相册 / 文件），没有标题、没有遮罩。
- 消息列表：下拉刷新，上滑加载历史，保持滚动位置；长按出操作菜单。
- 输入：键盘弹起时输入框跟随，不遮挡最后一条消息；图片与文件选择走系统选择器。
- 通知：点开直达对应会话与消息；支持通知内直接回复。
- 触控目标不小于 48dp；所有图标与图片有内容描述；跟随系统字体放大不破版。

## 11. 质量门禁

每个能力层合并前都要过：

- 安卓侧：`./gradlew :app:assembleDebug :app:testDebugUnitTest :app:lintDebug`
- 仓库侧：`npm run lint`、`npm run typecheck`、`npm run test:unit`、`npm run build`、
  `npm run architecture:check`、`npm run open-source:check`、`npm run ci:check`、
  `npm run contracts:check`、变更文件 `prettier --check`（全仓库 `format:check` 在本次改动前
  就存在历史未格式化文件，不作为本客户端门禁）
- 契约漂移：`contracts/openapi.json` 变化后，Kotlin DTO 未重新生成时构建必须失败
- 真机验收：通知、后台保活、系统分享、文件保存必须在真机上验证，不接受模拟器结论

## 12. 风险与对策

| 风险                         | 对策                                                                                           |
| ---------------------------- | ---------------------------------------------------------------------------------------------- |
| 后台长连接被系统杀           | 前台服务用 `specialUse` 类型并在清单写理由；引导用户开自启动与关闭省电限制；推送接口留好可插拔 |
| 后端契约演进导致 Kotlin 漂移 | OpenAPI 生成 DTO + 构建门禁；事件只有 10 个类型，手写镜像并加固定样例测试                      |
| 消息重复或丢失               | `clientMessageId` 幂等 + Room 单行合并 + 断线全量回源                                          |
| 大文件上传中断               | 分片会话可恢复，按后端 parts 接口续传                                                          |
| 网页版被误伤                 | 改动范围只在新目录与少量清单文件；每次合并前核对 `apps/frontend-react` 零 diff                 |
| 单机验证盲区                 | 只在真机结论有效；模拟器结论不作为验收依据                                                     |

## 13. 删除旧壳的连带改动

旧 `apps/mobile-shell` 作废，删除时必须同批处理以下引用，否则 CI 会红：

| 文件                                          | 改动                                  |
| --------------------------------------------- | ------------------------------------- |
| `.github/workflows/ci.yml`                    | 删除 `mobile-shell-audit` job         |
| `.github/dependabot.yml`                      | 删除 `APP/apps/mobile-shell` 条目     |
| `APP/eslint.config.mjs`                       | 删除 mobile-shell 的两处 globals 配置 |
| `APP/.prettierignore`                         | 删除 mobile-shell 相关忽略项          |
| `APP/scripts/open-source-boundaries.test.mjs` | 从 package 清单移除 mobile-shell      |
| `APP/README.md`                               | 更新目录结构与描述                    |
| `APP/docs/synology-deployment.md`             | 移除旧壳相关说明                      |

**不动**历史发布记录（`production-release-v0.9.*`、`version-notes-*`）：那是历史事实，不参与当前真相。

## 14. 完成定义

同时满足以下全部条件才算交付：

1. 第 9 节 L1–L4 全部实现，`assembleDebug` 与 `lintDebug` 通过。
2. 真机上完整走通：登录 → 收消息 → 发文字/图片/文件 → 编辑 → 撤回 → 切频道 → 改频道设置 → 打卡 → 通知点开直达。
3. 断网、切后台、杀进程重启三种情况消息与未读状态可恢复且无重复。
4. 第 11 节所有仓库侧检查通过，且 `apps/frontend-react` 零 diff。
5. 旧 `apps/mobile-shell` 已删除，第 13 节引用已清理，CI 全绿。

## 15. 实现现状与偏差记录

本节记录"计划写成什么样"和"代码实际长什么样"的差异。**以本节为准**：栈表里被改写的行就是最终事实。

### 15.1 已实现

`:app`、`:core:model`、`:core:network`、`:core:realtime`、`:core:database`、`:core:data`、`:core:ui`、
`:core:notifications`、`:feature:auth`、`:feature:channels`、`:feature:messages`、`:feature:attendance`、
`:feature:settings` 共 13 个模块，`assembleDebug` 通过。

已实现能力：服务器地址配置与探测、邮箱验证码登录与 token 刷新、频道/服务器列表与未读、
消息历史分页与实时接收、发送文字/图片/文件、编辑、撤回、@提及、已读游标、频道改名/静音/归档/
成员与角色/邀请/退出、打卡签到签退与月报、通知（常驻前台服务 + 点击直达 + 通知内回复）、
设置（主题、通知开关、服务器、设备撤销、退出登录）。

### 15.2 与计划的偏差

| 计划                   | 实际                 | 原因                                                                    |
| ---------------------- | -------------------- | ----------------------------------------------------------------------- |
| Hilt 依赖注入          | 手写 `AppContainer`  | 依赖图很小，注解处理只增加构建故障面                                    |
| Paging 3               | 手写游标分页         | 时间线要与本地待发消息合并，Paging 的组合成本高于收益                   |
| Coil 图片加载          | 自带鉴权的加载器     | 私有附件必须带 Bearer 头，不能把 token 拼进图片 URL                     |
| 官方 kotlinx converter | 本地 40 行 converter | Retrofit 3.0.0 的工厂类在 Kotlin 侧无法解析                             |
| `feature:files` 模块   | 不单独建             | 文件仓库在 `core:data`，附件 UI 在 `feature:messages`，单独模块没有内容 |
| minSdk 24              | minSdk 26            | 自适应图标不需要额外位图资源                                            |
| compileSdk 36          | compileSdk 37.2      | 2026-11 的 AndroidX/Compose 要求 37.1+                                  |

### 15.3 真机验证记录

在 API 36 模拟器上验证过（真机验收仍需小米设备，见第 11 节）：

- 服务器地址探测 → 登录 → 频道列表 → 消息列表 → 发送 → 实时接收
- 后台常驻服务弹出通知，通知内容含发送者与正文；前台正在看该会话时不打扰
- 通知携带群组 ID 深链，点开直达该会话
- 打卡页读取今日状态并成功签到
- 设置页展示主题、通知开关、服务器地址与设备列表
- 发图片：分片上传 → 消息落库 → 重新下载并渲染；发文件：附件卡片显示文件名与大小
- 编辑与撤回：编辑后显示「已编辑」，撤回后显示「这条消息已撤回」
- 离线启动：不清空会话，频道与消息从本地缓存恢复，并明确提示网络失败
- 网络恢复后重新同步：同一条消息只出现一次，不重复

2026-12-07 通知增强验证（API 36 模拟器，`core:notifications` 3 项单测通过）：

- 前台收到其他会话消息：日志确认执行普通提示音 / @提及三连音；同一消息的系统通知 `originalFlags` 含 `SILENT`，不会双重提醒
- 后台收到消息：不执行应用内提示音，通知 `originalFlags` 只有 `AUTO_CANCEL`，沿用 `messages` 渠道的系统默认通知音；`SILENT` 若出现仅由系统分组或限流追加
- 重启模拟器后不打开 App：`BootReceiver` 拉起前台服务，WebSocket 自动恢复（`onOpen code=101`）
- 看门狗：`dumpsys alarm` 可见 `REALTIME_WATCHDOG`；关闭电池优化后，真实闹钟触发可重新拉起前台服务并 `onOpen code=101`。未关闭电池优化时，系统拒绝后台启动前台服务（`Background started FGS: Disallowed`），看门狗停止续约，下次打开 App 或登录时重新挂链
- 设置页「后台运行保护」弹出系统电池优化授权框；授权后文案与按钮切换为已关闭状态

### 15.4 交付后评审修正

第一轮交付后又按"会不会出错、符合不符合直觉、需求有没有缺口"逐条过了一遍，改掉的问题：

| 问题                                 | 后果                                       | 修正                                                         |
| ------------------------------------ | ------------------------------------------ | ------------------------------------------------------------ |
| 退出登录不停止前台服务               | 退出后通知栏还挂着"正在接收消息"           | 服务生命周期交给 Application 观察会话，未登录直接 `stopSelf` |
| 通知跳转不消费意图                   | 同一个频道第二次点通知没反应               | 跳转后把意图置空；重复点击同一个会话也不叠加页面             |
| 切换服务器不重置会话                 | 换成新地址后仍拿旧服务器的 token，全部 401 | 换服成功即退出登录，回到登录页重新认证                       |
| 连点发送会丢消息                     | 发送中再发一条被静默丢弃                   | 去掉"一次只能发一条"的限制，改由发送队列保证顺序             |
| 回车/输入法发送无效                  | 聊天场景里最自然的动作没反应               | 输入法动作改为"发送"                                         |
| 别人消息长按出空菜单                 | 长按没反应的感觉                           | 所有消息都有"复制"，自己的消息额外有编辑/撤回                |
| 打开频道后未读不清零                 | 回列表还挂着红点                           | 进入会话即标记已读并清本地未读                               |
| 频道最后一条是文件时显示"还没有消息" | 看起来像空频道                             | 按类型显示 `[文件]` / `[图片]`                               |
| 归档频道和平常频道混在一起           | 分不清哪些已归档                           | 归档频道排在最后并标"已归档"                                 |
| 凭据保存失败被静默吞掉               | 登录看似成功，实际每一枪都 401             | 保存失败立即报错，不再"假登录"                               |
| 前台服务在未登录时被拉起             | 冷启动先弹一条无意义常驻通知               | 服务只在已登录状态下启动                                     |
| 切换服务器的失败回调可能被取消       | 会话只清了一半                             | 登出放到应用级作用域执行                                     |

评审同时补上计划里列过、但首版漏做的两项：**服务器图标设置**（`POST /api/avatars/servers/by-id/:serverId`，5MB 上限）与**成员移除**（管理员可见、二次确认）。

### 15.5 首页信息架构调整

首版把"服务器"和"频道"拍平在同一列表 + 一排筛选 chips，实际使用时分不清层级。最终定成微信式结构：

- 底部四个 tab：**频道 / 服务器 / 打卡 / 设置**。
- 「频道」= 全部会话混排：频道与私聊同一个列表，按最后发言时间倒序，归档频道不出现。
- 「服务器」= 只负责切换筛选：第一项是**私聊**（筛选出全部私聊），下面是服务器列表。
  点任一项**不跳转**，而是给「频道」套上筛选并切过去；再点同一项取消。
- 筛选态只在有筛选时占一行：顶部显示筛选项名字 + 「看全部」，**没有筛选时首页顶栏整条去掉**，
  列表紧贴状态栏开始。
- 每行图标用**所属服务器的头像**（方形圆角），私聊用圆形头像——方形=频道、圆形=人。
- 服务器名是副标题前缀（`本地功能验收 · [文件]`），11sp 浅灰；时间与未读固定在右侧一列，
  整列同宽，避免右侧像锯齿。
- 首页没有右上角设置按钮（底部已有设置 tab）。
- 主题默认**深色**（设置里仍可切浅色/跟随系统）；系统栏图标跟随 App 主题而不是系统主题，
  避免"浅色系统 + 深色 App"时状态栏图标看不清。

数据侧补了一处：`GET /groups` 按设计不返回私聊，首页需要额外调用 `GET /dm` 并合并；
私聊请求失败时保留本地缓存，避免一次部分失败就把私聊从列表里删掉。

### 15.6 与网页版的功能差距（当前清单）

网页版共 179 个后端接口，手机端目前调用 40 个。下表是"网页版能用、手机版还不行"的实际清单，
按是否影响日常使用排序。

#### A. 日常会用，建议优先补

| 能力                   | 网页 | 手机 | 说明                                                 |
| ---------------------- | ---- | ---- | ---------------------------------------------------- |
| 修改昵称 / 头像        | 有   | 无   | 接口 `PATCH /users/me` 已封装，缺界面                |
| 修改密码               | 有   | 无   | 接口存在，客户端未接                                 |
| 创建频道               | 有   | 无   | 接口 `POST /groups` 已封装，缺入口                   |
| 发起私聊               | 有   | 无   | `GET /users/dm-candidates`                           |
| 频道发现 / 加入        | 有   | 无   | `/groups/admin/discovery`、`/groups/{id}/admin/join` |
| 已读回执详情           | 有   | 无   | 消息里已有 `readReceipt` 字段，手机未展示            |
| 免打扰状态（DND）      | 有   | 无   | 手机只有频道静音，没有"忙碌/勿扰"状态                |
| 粘贴图片发送           | 有   | 无   | 网页支持剪贴板批量粘贴                               |
| 消息多选 / 收藏 / 提醒 | 有   | 无   | 手机只做了复制、编辑、撤回、引用                     |

#### B. 团队特有功能（网页有，手机缺）

| 能力                          | 手机状态                       |
| ----------------------------- | ------------------------------ |
| 出勤分析页（团队/每日/趋势）  | 只有个人签到面板与个人月度列表 |
| 月度报表明细页                | 缺                             |
| 文章订阅 / 阅读 / 已读        | 缺                             |
| 相册                          | 缺                             |
| 群产物（文件库）              | 缺                             |
| 任务清单                      | 缺                             |
| 工作状态（work state）        | 缺                             |
| 活跃日历                      | 缺                             |
| 公开文件分享链接（生成/撤销） | 缺                             |
| 网络出口提醒                  | 缺                             |

#### C. 管理后台与集成（明确不在手机范围）

用户管理、封禁、机器人、系统配置、存储统计、下载日志、QQ 桥接配置、公开分享页、多语言切换。

#### 已补齐（本轮）

引用回复、@提及补全、草稿保留、图片/文件保存与转发、离开会话后草稿仍在。

### 15.7 视觉与手势对标

- **固定配色**：弃用 Material You 动态取色，改成固定两套（浅色 `#EDEDED` 页 + 白色行 + `#1989FA` 蓝色强调
  - 浅蓝自己的气泡；深色 `#111111` 页 + `#191919` 行 + 深蓝气泡）。结构对齐微信，强调色是蓝色而不是绿色。
- **头像一律圆形**：服务器、频道、成员、私聊、自己的头像都用圆形，不再用圆角方形区分。
- **聊天气泡**：自己的绿色、对方白色/深灰，圆角 8dp；图片消息不再套气泡，图片本身就是气泡。
- **标题居中**：会话页用居中标题，和微信一致。
- **底部标签**：选中态绿色、无胶囊指示器；「频道」有未读时显示红点，「打卡」未签到当天也显示红点。
- **左右滑动返回**：从屏幕左缘滑入触发返回，页面跟随手指移动、超过 28% 宽度松手即返回；
  同时打开系统预测性返回（`enableOnBackInvokedCallback`）。
- **列表度量**：行高约 72dp、头像 48dp（频道取服务器头像为圆角方形、私聊为圆形），
  频道名 17sp、预览 14sp、时间 12sp，与微信列表一致。

### 15.8 技术债整改方案

体检发现的问题按"先加接缝、再搬东西"的顺序处理：每一步只动一个边界，改完可独立验证，
行为不变的重构与功能改动分开提交。不引入新框架，新增抽象必须至少被两处使用。

#### 一、统一数据访问层（解决"新页面绕过仓库"与"断网即废"）

现状：7 个新页面在 feature 模块里自建 `client.service(...)` 接口，共 8 个；聊天链路走
`core:data` 仓库 + Room 缓存，两条路径行为不一致。

做法：在 `core:data` 里补一层薄的 **`RemoteCache`**：一张 `RemoteSnapshot(url, body, fetchedAt)`
表 + 一个 `cached(key) { apiCall { ... } }` 帮助函数。每加一个只读页面只需一行即可获得
"在线刷新、离线回退上一份快照"；随后为每个域补 30～60 行的仓库（Artifacts/Tasks/WorkState/
Activity/Subscriptions/Album/Share/AttendanceReport），页面改为依赖 `container.xxx`。

收益：断网可用、错误处理统一、ViewModel 可以注入假仓库做单测。

#### 二、收敛 JSON 解析（现在有三套）

现状：主链路 kotlinx.serialization；考勤模块与 `feature:extra` 用手写 `org.json`，且 extra 里
还有两份重复的解析工具。

做法：给 `feature:attendance` 加 kotlin-serialization 插件（extra 已加），把
`ExtraJson`、`ExtraWire` 与考勤里的手写解析全部替换成 `@Serializable` DTO；DTO 统一放进
`core:model`，与其它模型同源。

收益：一份解析规则，字段契约由编译期保证。

#### 三、拆 `MessageScreen`（1161 行）

做法：纯提取，不改行为——`MessageList.kt`（时间线 + 气泡）、`ComposerArea.kt`（输入框、附件面板、
引用条、提及候选）、`MessageActions.kt`（编辑/撤回/已读/大图弹窗），`MessageScreen.kt` 只保留接线。
每个文件控制在 300 行上下。

#### 四、Room 改成真实迁移

做法：开启 schema 导出，写 `MIGRATION_3_4`（加列），此后每次改表都写迁移，不再用
`fallbackToDestructiveMigration`。

#### 五、模块收敛

`feature:extra` 目前 25 个文件装 7 个互不相关的功能。先在模块内按 `workspace/`（产物/任务/
工作状态/活跃日历）与 `content/`（订阅/相册/分享）分目录；等第三处复用出现再拆成两个 Gradle 模块。

#### 六、小改动清单

| 问题                        | 做法                                                           |
| --------------------------- | -------------------------------------------------------------- |
| 分享链接没有撤销            | 补 `DELETE .../share` 的调用与"撤销"入口                       |
| 相册视频无法播放            | 不再假装内置播放，改为交给系统播放器（`ACTION_VIEW`）          |
| 考勤"请假"永远不出现        | 后端没有该字段，先从枚举里去掉，等后端补齐再加回               |
| @提及只在光标末尾生效       | 输入框状态改为 `TextFieldValue`，用 `selection.start` 计算查询 |
| 左滑返回与转场叠加          | 滑动过阈值后不再把偏移归零，交给 NavHost 的 pop 动画收尾       |
| 导出的启动页接受任意会话 id | 导航前校验为 UUID，否则忽略                                    |
| 分享链接进剪贴板            | Android 13+ 标记为敏感内容，系统不显示预览                     |
| 草稿进程被杀即丢            | `Draft` 表持久化，启动时回填现有的内存 `DraftStore`            |

### 15.9 架构债的修法（设计稿）

原则：**只加接缝，不改形状**。每一项都要求"新增的机制只有一处实现"，不产生并行方案。

#### 一、离线：一个 `RemoteCache` 接缝，而不是每页各写缓存

现状：7 个只读页面直连接口，断网即报错；聊天走 Room 有缓存，两条路径行为不一致。

做法：`core:data` 加一张表和一个函数。

```kotlin
@Entity(tableName = "RemoteSnapshot")
data class RemoteSnapshotEntity(
    @PrimaryKey val key: String,   // "artifacts:<groupId>" / "album:page1"
    val body: String,
    val fetchedAt: Long,
)

class RemoteCache(db: SekerChatDatabase, private val json: Json) {
    /** 先给缓存，再尝试刷新；刷新失败时保留旧快照。 */
    suspend fun <T> load(
        key: String,
        serializer: KSerializer<T>,
        fetch: suspend () -> T,
    ): Cached<T> {
        val fresh = runCatching { fetch() }
        return if (fresh.isSuccess) {
            db.remoteSnapshotDao().put(key, json.encodeToString(serializer, fresh.getOrThrow()))
            Cached(fresh.getOrThrow(), stale = false)
        } else {
            val cached = db.remoteSnapshotDao().get(key)
                ?: throw fresh.exceptionOrNull()!!
            Cached(json.decodeFromString(serializer, cached.body), stale = true)
        }
    }
}
```

页面侧只改一行：

```kotlin
val result = container.remoteCache.load("artifacts:$groupId", ArtifactList.serializer()) {
    api.artifacts(groupId)
}
```

**为什么优雅**：缓存逻辑只有一份、与页面数量无关；页面不需要变成仓库，也不需要各自的 DAO；
未来任何只读接口都是同一行代码。附带好处：`Cached.stale` 可以让 UI 显示"离线数据"角标。

#### 二、`MessageScreen` 拆分：按"是否持有状态"切

1200+ 行里混了三类东西，切分依据不是行数而是**状态所有权**：

| 新文件             | 内容                               | 是否持有 ViewModel                  |
| ------------------ | ---------------------------------- | ----------------------------------- |
| `MessageList.kt`   | 时间线 + 气泡 + 日期分隔           | 否（纯参数 + 回调）                 |
| `ComposerBar.kt`   | 输入框、附件面板、引用条、提及候选 | 否（状态由 `ComposerUiState` 传入） |
| `MessageSheets.kt` | 编辑/撤回/已读/大图                | 否（`visible` 与回调）              |
| `MessageScreen.kt` | 只保留 VM 接线与"当前显示哪个弹层" | 是                                  |

**为什么优雅**：状态只有一个所有者，抽出去的都是无状态 UI，不会再出现"两处都能改状态"的裂缝。

#### 三、JSON 收敛：DTO 进 `core:model`，解析器只留一份

- 给 `feature:attendance`、`feature:extra` 补 `kotlin-serialization` 插件（extra 已有）。
- 所有 DTO 放进 `core:model`，与现有模型同源；删除 `ExtraJson.kt`、`ExtraWire.kt`
  和 `AttendanceReportApi.kt` 里的手写解析。
- `core:model` 把 `kotlinx-serialization-json` 从 `implementation` 改成 `api`，
  下游模块不需要各自声明依赖。

**为什么优雅**：契约由编译期保证，字段改名会同时暴露所有使用点，而不是运行时静默变成默认值。

#### 四、数据库：基线上线一次，此后只做增量迁移

1. 开启 schema 导出（Room Gradle 插件，`schemaDirectory` 指向 `core/database/schemas`），把 schema 提交进仓库。
2. 当前 v4 已经清过数据，所以把 v5 定为**新基线**，`fallbackToDestructiveMigration` 只对"升级到未记录版本"保留一次。
3. 之后每次改表写 4~6 行 `ALTER TABLE ... ADD COLUMN` 的 `Migration`。

**为什么优雅**：迁移文件随 schema 一起受版本控制，破坏性迁移从"常态"变成"一次性例外"。

#### 五、隐藏功能与死代码：交给 R8，而不是手工删

`AppFeatures` 用 `const val` 声明，Kotlin 会内联常量，release 构建在 `isMinifyEnabled=true`
且无反射引用时会整体裁掉分支与被引用的类。因此：

- 保留开关，release 包体积不受影响；
- 只需要在 release 构建配置里确认 `isMinifyEnabled = true` + `isShrinkResources = true`。

**为什么优雅**：功能"关着"与"删掉"的差别只剩一行常量，重开成本为零。

#### 六、@提及光标：输入框用 `TextFieldValue`，草稿仍是 `String`

- `ComposerBar` 内部持有 `TextFieldValue`（光标位置只有它知道）。
- 草稿仍以 `String` 存进 `DraftStore`，两者用 `LaunchedEffect` 单向同步。
- 提及查询改用 `value.selection.start` 之前的那段文本。

**为什么优雅**：光标状态留在它该在的地方，草稿层不需要理解光标。

#### 落地顺序

先做 **四（迁移基线）** 和 **三（JSON 收敛）**——它们只动数据层、不改 UI，风险最低；
再做 **一（RemoteCache）**，页面逐个受益；最后做 **二（拆分 MessageScreen）**，
纯移动代码、可独立验证。**五、六** 随时可插。

### 15.10 发布状态

- 安卓 release 构建：签名（本地 keystore，不入库）、R8 混淆、`proguard-rules.pro` 保留规则齐备，
  真机启动验证通过；产物约 2.3MB。
- 后端 app 授权接口（`/api/auth/app/*`）与迁移 `20261127090000_app_device_credentials` 已就绪。
- **生产尚未部署**；部署与回滚步骤见 `docs/android/release-runbook.md`。
- release 包禁止明文 HTTP，因此手机端必须指向 HTTPS 地址。
