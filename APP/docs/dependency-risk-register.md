# 依赖风险登记

2026-12-13 本地复核。当前没有高危例外。CI 对全部依赖执行高危门禁，对运行时依赖从低危开始拦截，并运行兼容性测试。

| 风险 | 处理 | 移除覆盖的条件 |
|---|---|---|
| [Prisma 配置合并](https://github.com/advisories/GHSA-ggr8-5vv4-36mx) | 限定 @prisma/config 6.19.3 使用 deepmerge-ts 8.0.2，移除旧例外。验证配置加载、迁移和客户端生成 | 升级父依赖后检查锁文件、运行时审计和配置加载 |
| [数学公式渲染](https://github.com/advisories/GHSA-238p-pmpm-9mq7) | micromark-extension-math 3.1.0 与编辑器共用 KaTeX 0.19.1，验证行内和块级公式 | 父依赖原生支持修复版，编辑器及公式回归通过 |

覆盖限定在上述父依赖版本。升级后如果再次引入旧版本，运行时审计会失败。全量审计从 22 个中危包降至 11 个中危、1 个低危，均来自开发依赖。ESLint、typescript-eslint 和 vue-tsc 已更新，lint、类型检查与 UI 实验室构建通过。Nest CLI 12.0.15 依赖固定的 minimatch 11.0.9，Electron 构建链仍使用 glob 7 及旧版 minimatch。后续优先升级父包并复查构建和桌面端打包。不要用全局跨主版本覆盖替换旧式调用接口。
