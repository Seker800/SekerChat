# 图文混合粘贴

工作区输入框收到含图片的剪贴板内容时，会直接按原有图文顺序发送多条消息，无需再点发送。纯文字粘贴仍进入草稿；原有草稿不会混入自动发送的内容。

## 实现边界

- 使用浏览器原生 `paste` 事件同步读取 `text/html`、`text/plain` 和图片文件，不增加编辑器依赖。
- HTML 只在脱离页面的文档中遍历，提取文字、换行和图片，不执行或插入源 HTML。
- 有 HTML 时按文档顺序分段；只有纯文字和图片文件时，采用文字在前、图片按文件列表顺序在后的降级方式。
- 图片来源按优先级依次尝试：剪贴板自带图片文件、任意 `image/*` 的 `data:` 内嵌地址（按魔数纠正错误的 MIME，拒绝 SVG）、同源地址（带登录态和 token）、跨站 `http(s)`/`blob:` 地址（不带凭据和 referrer）。中文平台常用 `image/jpg` 等非标准 MIME，或把图片伪装成 `application/octet-stream`，这两种都按真实字节识别。
- 同源附件走当前会话，因此从 SekerChat 自己的聊天窗口复制图片到另一个频道可以重新读回；跨站地址仍受浏览器 CORS 约束，不通过后端代理任意图片地址。
- 生产 CSP 由 `apps/frontend-react/nginx.conf.template` 下发，`connect-src` 必须包含 `https:`，否则 `fetch` 会在 CSP 层被拦下（表现为“图片无法读取”，而 WPS 这类桌面软件不受 CSP 限制）。该断言由 `scripts/open-source-boundaries.test.mjs` 守护。
- 原平台只提供 `file://` 本地路径、私有剪贴板格式或需要登录的跨站地址时，浏览器沙箱本身无法读取（WPS 等桌面软件能读是因为它有文件系统权限和不受 CORS 限制的网络栈，不是同一类实现）。这类图片不静默丢弃：发送前如实列出数量与原因，并允许用户选择“跳过 N 张图片并继续”，其余文字和可读图片照常发送。
- 发送前读取并校验全部图片大小；下载同时检查实际字节数。长文字按现有消息接口的 10,000 字符限制拆分，不切断 UTF-16 代理对。
- 沿用现有分片上传和消息创建接口，单批逐项等待确认。同一频道的连续粘贴排队，切换频道不会改变原批次的发送目标。
- 失败暂停该频道的粘贴队列，输入区展示已发送数量、错误、继续发送、跳过读不到的图片和丢弃剩余内容。继续发送复用失败项的消息幂等标识和已完成上传，已成功项不重发；重试会重新解析图片，已成功项不重复上传。
- 队列保存在当前工作区内存中。刷新、登出或离开工作区会中止后续操作并丢失尚未发送内容；已经提交的消息保留，不承诺整批原子提交。普通手动发送不加入粘贴队列。

## 本地验证

```bash
npm run test --workspace @sekerchat/frontend-react -- src/components/workspace/clipboard-content.test.ts src/components/workspace/useClipboardBatch.test.tsx src/components/workspace/Composer.test.tsx src/components/workspace/useComposer.test.tsx
npx playwright test tests/e2e/workspace-clipboard.spec.ts
npm run build --workspace @sekerchat/frontend-react
```

浏览器测试使用隔离的 API fixtures，覆盖按序自动发送、保留草稿、失败续发、不可读取图片及其跳过续发，不访问生产数据面。
