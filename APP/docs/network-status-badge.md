# 网络出口徽标

登录后通过同源 `GET /api/network/status` 获取当前连接的出口 IP 与归属地。出口不在山东时，
页面右上角固定显示一枚红色徽标：IP 用等宽字体，后面跟归属地（如「英国 London」）。
徽标用 `position: fixed` 加最高层级渲染，窗口缩放、切换频道、打开弹窗都不会把它挤走；
它设置了 `pointer-events: none`，因此不会挡住任何按钮。

- 山东出口、内网地址、检测失败、未知地区：徽标完全不渲染。
- 每 30 分钟自动刷新一次；页面隐藏时跳过，回到前台且距上次成功超过 30 分钟才补刷。
- 刷新失败时保留上一次结果，不会闪烁或消失。
- 只对当前登录用户显示自己的出口，不展示任何其他用户的 IP。

## 判定规则

- 数据来自随镜像锁定的离线库 [ip2region](https://github.com/lionsoul2014/ip2region)，
  本地查询省 / 市 / 运营商，同时覆盖 IPv4 和 IPv6，不请求外部查询服务，不把访问者 IP 发给第三方。
- 出口国家不是 `CN` → 显示；国家是 `CN` 但省份不以「山东」开头（含港澳台）→ 显示。
- 国家是 `CN` 但库里没有省份数据时保持静默，避免把资料稀疏的本地用户误报成异地。
- `ipaddr.js` 统一处理 IPv4 映射地址与特殊用途地址；内网、回环、链路本地等一律不显示。

## 数据和信任边界

- 接口要求现有浏览器认证，只返回请求者自己的信息，不接受任何指定 IP 的参数；响应禁止缓存。
- 只读取 Express 已按 `TRUSTED_PROXY_CIDRS` 解析的 `request.ip`。
  路由器或代理若隐藏了来源地址，返回未知而非猜测。
- 不新增 IP 业务存储；既有全局请求日志仍按原规则记录来源 IP。
- 查询结果按 IP 缓存在进程内（上限 4096 条），每个公网地址只查一次库。

### DSM HTTPS 入口

DSM → frontend → backend 有两段独立的信任边界。`TRUSTED_PROXY_CIDRS` 仍只信任 frontend，
另外用生产私有配置中的 `FRONTEND_TRUSTED_EDGE_PROXY` 指定 DSM 请求到达 frontend 时的
确切来源 IP/CIDR。默认仅信任回环地址，禁止设置为所有地址，不自动信任整个 Docker 私有网段。
Docker 网桥下 DSM 的来源可能是网桥网关，必须核对实际拓扑后设置，不能照抄猜测的地址。
这一生产配置需在另行授权的发布时应用，本地开发不修改 NAS。

frontend 使用 Nginx 官方 `real_ip` 模块，只接收可信上一跳的 `X-Forwarded-For`，
递归取最后一个不可信地址，再覆盖发往 backend 的来源 IP 头。DSM 必须追加或覆盖真实来源，
不能原样透传浏览器自填的头。未经配置时宁可不显示，也不能把 NAS 内网地址误报成境外出口。
参见 [Nginx real_ip 文档](https://nginx.org/en/docs/http/ngx_http_realip_module.html)。

## 成本

- 单次查询约 0.5 微秒，数据常驻内存；首次加载约 20～60 毫秒，在启动预热阶段完成。
- 客户端每 30 分钟才请求一次，100 人在线约每分钟 3 次请求。
- 进程常驻内存约增加 75 MB（双栈数据约 48 MB）。

## 数据维护和署名

`ip2region` 代码与随包数据按 Apache-2.0 OR MIT 发布；数据快照来自
[lionsoul2014/ip2region](https://github.com/lionsoul2014/ip2region)，随 npm 包锁定，
运行时不下载、不更新。升级时检查上游数据版本后更新锁定快照：

```bash
cd APP
npm install --workspace @sekerchat/backend --save-exact ip2region@latest
cd apps/backend
node --require ts-node/register --test src/network/network-status.test.ts src/network/network.controller.test.ts
```

数据更新通过正常本地验证和另行授权的应用发布生效；不在生产容器里下载或修改数据。

## 本地验证

```bash
cd APP
npm run test --workspace @sekerchat/frontend-react -- src/components/workspace/NetworkStatusBadge.test.tsx
npx playwright test tests/e2e/network-status-badge.spec.ts tests/e2e/workspace.smoke.spec.ts
SEKERCHAT_PROXY_INTEGRATION=1 node --test scripts/network-proxy.integration.test.mjs
```

浏览器测试使用模拟数据，无需连接生产数据库或对象存储。
