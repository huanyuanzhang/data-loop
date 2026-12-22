---
status: done
owner: docs
source_paths:
  - docs/user-guide/
  - docs-site/
  - scripts/sync-docs-site.mjs
  - scripts/ensure-docs-site-deps.mjs
  - scripts/check-user-guide-links.mjs
  - scripts/release-notes.mjs
  - packages/suite-base/src/constants/documentation.ts
  - packages/suite-base/webpack.ts
  - packages/suite-desktop/src/main/helpDocs.ts
  - packages/suite-desktop/src/main/rosPackageResources.ts
  - packages/suite-desktop/src/main/index.ts
  - packages/suite-desktop/src/main/StudioWindow.ts
  - packages/suite-desktop/src/electronBuilderConfig.js
  - nginx.conf
last_updated: 2026-09-17
---

# 用户帮助中心文档站

> 产品思考见 [design.md](./design.md) · 技术实现见 [impl.md](./impl.md) · 覆盖矩阵见 [coverage.md](./coverage.md)

为 Lichtblick 提供面向使用者与内部测试/运营的帮助中心：`docs/user-guide/` 内容单源（自研中文业务说明 + Foxglove 英文参考文档全量迁移），`docs-site/` Rspress 站点壳，Web 端同域 `/help/` 子路径发布，应用「帮助 → 文档」直达。

## 架构图

```text
docs/user-guide/  (内容单源, 与代码同仓同 PR)
  ├─ business/              ← Lichtblick 业务说明与完整业务侧栏
  │   ├─ getting-started / panels / 3d-visualization / playback-and-timeline
  │   └─ layouts / data-connectivity / extensions / troubleshooting.md
  ├─ docs/                  ← foxglove-docs docs/ 105 篇 + 92 图片（断源迁移）
  ├─ guides/                ← foxglove-docs guides/ 开发指南
  ├─ releases/              ← 独立版本发布列表与版本详情
  └─ public/               ← foxglove-docs 二进制资产：sample-data 13 个（.mcap/.bag/.json/.foxe）
                              + media/（演示视频、旧站图）+ favicon（站点 icon）
        │
        │  scripts/sync-docs-site.mjs（拷贝 + 由 frontmatter/_meta.json 生成侧边栏）
        ▼
docs-site/doc/  (gitignored)
        │  Rspress build（独立 npm 安装，不进 yarn workspaces）
        ▼
docs-site/doc_build/  ──部署──▶  Nginx /data/help/  ──▶  同域 /help/

packages/suite-base/src/constants/documentation.ts
  web(http/https) → {origin}/help/     Electron → lichtblick-help://help/help/ → 安装包 resources/help/
```

## 内容契约（用户文档 frontmatter）

自研业务说明每篇四段结构：功能是什么 / 入口与按钮位置 / 展示逻辑与"为什么看不到"排查 / 技术备注。机器可读字段：

```yaml
---
title: 3D 点云
feature_id: perception-3d-visualization # 必须能反查 docs/features/<id>/README.md
source_paths: [packages/suite-base/src/panels/ThreeDeeRender/]
ai:
  capabilities: [topic.schema, topic.sample] # 必须来自 ai-sdk brief §5.1 capability registry（panel.create 为 brief §5.1 示例 id）
  workflows: [...] # 可选，首期从简
  sdk_symbols: [...] # 可选，仅稳定公开接口
---
```

侧边栏：Foxglove 的“文档”和“指南”保留为两个顶部 Tab，各自使用 `/docs/` 与 `/guides/` 的完整侧栏；新增“业务” Tab 使用 `/business/` 的完整业务侧栏。各目录可放 `_meta.json` 做 label/order 钉选（引用不存在的条目报错），未列出的页面自动追加；页面排序用 frontmatter `order`，标签用 `title`；需要在菜单标题下显示业务 topic 时，在页面 frontmatter 增加 `sidebar_topic`，例如 `sidebar_topic: /perception/nn/vld`。纯资源目录（images/）不进导航。

## 常用命令

| 命令                                           | 说明                                        |
| ---------------------------------------------- | ------------------------------------------- |
| `cd docs-site && npm install`                  | 站点壳独立安装（一次性）                    |
| `yarn release:notes`                           | 聚合待发布内容并更新站内版本索引            |
| `yarn release:notes:check`                     | 只读校验 release fragments 与版本索引       |
| `yarn docs:dev`                                | 版本聚合 + 同步 + 本地预览                  |
| `yarn docs:build`                              | 版本聚合 + 同步 + 构建到 `doc_build/`       |
| `yarn docs:preview`                            | 版本聚合 + 同步 + 预览构建产物              |
| `node scripts/check-user-guide-links.mjs`      | 全站断链检查（内容源层面）                  |
| `bash scripts/check-feature-docs.sh <feature>` | feature 文档 + user-guide 条目/覆盖矩阵校验 |

## 子文档路由

| 文档                         | 内容                                                              |
| ---------------------------- | ----------------------------------------------------------------- |
| [design.md](./design.md)     | 为什么这样组织、读者分层、与 foxglove-docs 的断源决策             |
| [impl.md](./impl.md)         | 同步/校验脚本约定、Rspress 配置、迁移转换规则、应用接线与发布链路 |
| [coverage.md](./coverage.md) | 全部 feature 的用户文档覆盖矩阵（page / skip + 理由）             |
