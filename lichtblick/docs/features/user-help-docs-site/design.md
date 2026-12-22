# 设计

> 技术实现见 [README.md](./README.md) · 具体落地细节见 [impl.md](./impl.md)

## 解决了什么问题

Lichtblick 只有面向开发者的 `docs/features/`（架构与实现），缺少面向使用者的一手业务说明：某个功能在哪个菜单打开、什么条件下才显示、"我要看的东西为什么没出来"。运营、测试和新人只能反复问开发者。同时仓库外另有一份 Foxglove 派生的 Docusaurus 文档站（`foxglove-docs`），内容分散、需要跟上游同步、且与应用脱钩。

本功能把两块合一：一个**同域、随代码演进、人/AI 共用**的帮助中心。

## 为什么这样设计

| 决策         | 选择                                                          | 理由                                                                                                |
| ------------ | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 站点构建工具 | Rspress                                                       | 用户否决 Vue 栈 VitePress、认为 Docusaurus 过重；Rspress 内置 MDX 组件、中文本地搜索、Rspack 构建快 |
| 内容存放     | 同仓双目录：内容源 `docs/user-guide/`，站点壳 `docs-site/`    | "开发 feature 时顺手写完文档"必须与代码同 PR 评审；壳独立才能隔离依赖                               |
| workspaces   | `docs-site/` 不进 yarn workspaces，独立 lockfile              | 避免 Rspress 的 React 与应用 React 18 hoisting 冲突；Yarn Berry 不支持 nohoist                      |
| 入口形态     | Web 新开浏览器标签；Electron 新开内置帮助窗口                  | Web 保持外部浏览器行为；桌面端帮助随安装包离线可用，不依赖系统浏览器或网络                           |
| 发布方式     | Web 与文档各自构建；桌面端额外内置文档                          | Web 使用 Nginx 同域 `/help/`；Electron 将 `doc_build/` 放入安装包并通过本地协议访问                  |
| 上游         | foxglove-docs 一次性迁入后断源，`docs/` 与 `guides/` 保留英文 | 自主维护，不再跟 Foxglove 官方同步                                                                  |
| 读者分层     | 每篇四段（操作说明 + 技术备注）                               | 运营/测试读前三段，开发者读第四段直达源码路径                                                       |
| AI 交付      | frontmatter 关联 feature/source/capability，派生机器可读索引  | 内容只维护一次，网页与 AI 视图同源，不在 SDK 内复制整套文档                                         |
| 版本发布     | 每个正式版本一份 Markdown，构建期生成倒序列表                 | 发布内容可审查、可追溯，不依赖外部代码托管平台运行时 API                                            |

## 与 `docs/features/` 的双体系边界

- `docs/features/`：开发者向，讲**为什么这样实现**；`docs/user-guide/`：使用者向，讲**在哪看、怎么看、看不到怎么办**。
- 单向依赖：user-guide 条目用 `feature_id` 反查 features；features README 用一行 user-guide 反链指向站点分区。
- 防漂移：`check-feature-docs.sh` 强制每个 feature 在覆盖矩阵登记 `page`（有用户条目 + README 反链）或 `skip`（写明排除理由）；缺条目或缺反链直接失败。

## 局限与方向

- 桌面端通过 `lichtblick-help://help/help/` 访问安装包内的 Rspress 产物；帮助内容仍需在打包前由 `yarn docs:build` 生成。
- Foxglove 的 `docs/` 与 `guides/` 保留英文，i18n 能力（Rspress locales + `en/` 内容源）已预留但未启用；Lichtblick 业务内容位于独立的 `business/` Tab。
- capability registry 由 AI SDK brief 统一管理，本文档只做交叉校验引用，不定义 SDK 内部实现。
