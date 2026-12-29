# 依赖风险登记

2026-12-13 本地复核。当前没有高危例外。CI 对全部依赖执行高危门禁，对运行时依赖从低危开始拦截，并运行兼容性测试。

| 风险 | 处理 | 移除覆盖的条件 |
|---|---|---|
| [Prisma 配置合并](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) | 限定 @prisma/config 6.19.3 使用 deepmerge-ts 8.0.2，移除旧例外。验证配置加载、迁移和客户端生成 | 升级父依赖后检查锁文件、运行时审计和配置加载 |
| [数学公式渲染](https://github.com/advisories/GHSA-238p-pmpm-9mq7) | micromark-extension-math 3.1.0 与编辑器共用 KaTeX 0.19.1，验证行内和块级公式 | 父依赖原生支持修复版，编辑器及公式回归通过 |

覆盖限定在上述父依赖版本。升级后如果再次引入旧版本，运行时审计会失败。全量审计从 22 个中危包降至 11 个中危、1 个低危，均来自开发依赖。ESLint、typescript-eslint 和 vue-tsc 已更新，lint、类型检查与 UI 实验室构建通过。Nest CLI 12.0.15 依赖固定的 minimatch 11.0.9，Electron 构建链仍使用 glob 7 及旧版 minimatch。后续优先升级父包并复查构建和桌面端打包。不要用全局跨主版本覆盖替换旧式调用接口。

## 2026-12-29 复核

本机使用 Node 22、npm 10 全新安装后，全量与运行时审计均为零。Vite 8.3.8、
Nest 配置与 Swagger 均已更新，保留 Swagger 与后端共用 TypeScript 6.0.3 的约束。
两者的编译器版本不同会让插件把普通字符串错误地生成为枚举。更新后应同时运行
`npm run security:audit:ci` 和 `npm run contracts:check`。

Electron 构建链仍锁定旧版匹配器与版本解析器。仅对 app-builder-lib 26.15.3 和
@electron/universal 2.0.3 下的相关版本覆盖到 minimatch 11.0.30 与 semver 7.8.6。
旧版 asar 及 glob 仍需要可直接调用的 minimatch 3，不得全局替换。父包原生支持
修复版后可移除对应覆盖，复查提醒端文件匹配、打包与审计。
