# 用户帮助中心（文档站）需求与集成方案 Brief

> 状态：方案已定，待执行（本文档供第三方 AI 复核判断用）
> 日期：2026-09-11
> AI SDK、Skill 与机器可读文档的配套方案见 [ai-sdk-and-docs-brief.md](./ai-sdk-and-docs-brief.md)
> 涉及仓库：
> - 主仓库 `lichtblick`（机器人可视化与诊断工具，React 18 + TypeScript monorepo，yarn workspaces，支持 Electron 桌面端 / Web 端）
> - 文档仓库 `foxglove-docs`（实际 name 为 `lichtblick-documentation`，Docusaurus 3 站，计划内容一次性并入后废弃）

---

## 1. 原始需求

用户原话要点：

1. 当前项目缺乏面向使用者的业务说明文档。
2. 希望增加一个"业务说明"入口，把开发出来的**每个模块和每个按钮**都介绍一遍。
3. 顺便把**展示逻辑**写进去：让人能快速查找"在哪里看什么"，以及"某个东西没有出现（看不到）的原因"。
4. 参考 `/Users/dell12/work/foxglove-docs` 已有文档，需要把它里面的东西也一并整合进来。

目标读者：**内部运营/测试人员 + 内部开发者**（两者都有），因此每篇文档采用双层结构（操作说明 + 技术备注）。

## 2. 需求细化（已与用户逐轮确认）

| 决策点 | 结论 |
|---|---|
| 入口形态 | Web 端点击「帮助 → 文档」新开浏览器标签页；Electron 端打开随安装包内置的帮助窗口 |
| 站点构建工具 | **Rspress**（React + Rspack），用户明确否决 Vue 栈的 VitePress、认为过重的 Docusaurus |
| 文档源存放 | **同仓双目录**：内容源放 lichtblick 仓库 `docs/user-guide/`，站点壳放仓库根 `docs-site/` |
| workspaces 处理 | `docs-site/` **不注册进 yarn workspaces**（避免 Rspress 依赖与应用 React 18 hoisting 冲突；Yarn Berry 不支持 nohoist），独立 lockfile、独立安装构建 |
| 发布方式 | Web 与文档分别构建到独立产物目录；云端由 Nginx 将 `/data/web/` 作为主应用、`/data/help/` 映射为**同域 `/help/` 子路径** |
| 上游同步 | foxglove-docs **断源**：一次性迁入后自主维护，不再跟 Foxglove 官方文档同步；旧仓库并入后废弃（仓库归档由用户平台侧操作） |
| 内容范围 | **全部 40+ 个自研 feature** 全覆盖 + foxglove-docs 106 篇全量迁移 |
| 语言 | 自研业务说明以**中文**为主；迁移的 Foxglove 文档与指南**保留英文原文**入 `docs/`、`guides/` 分区，后续按需翻译；站点预留 i18n 能力 |
| 内容治理 | "开发 feature 时顺手把使用文档写完"通过流程固化：AGENTS.md 规则 + `scripts/check-feature-docs.sh` 扩展校验，feature PR 必须带 `docs/user-guide/` 条目 |
| AI 友好交付 | 用户文档同时作为 AI 知识源，通过统一 frontmatter 关联 feature、源码、SDK symbol、AI capability 与 workflow；站点构建产出机器可读索引，不在 SDK 内复制整套文档 |
| 执行节奏 | 一次性全量完成（框架 + 迁移 + 新写内容），不分轮次交付 |

## 3. 决策演进过程（供复核判断是否走弯路）

1. 最初方案：应用内 AppSettingsDialog 加"文档"Tab，md 随 bundle 打包（离线、版本一致）→ 用户否决："框架不对"（UI 载体不对 + 文档源位置不对）。
2. 转为：内容独立 package + Web 新开浏览器标签页 / Electron 内置帮助窗口 → 定 Rspress + 同域 `/help/`。
3. 用户追问"是否单独仓库更好，但想在开发 feature 时顺手写完文档"→ 讨论出"内容源与代码同仓同 PR，站点壳可以分离"的原则 → 用户仍选同仓双目录 + 独立 `user-guide` 内容区。
4. 用户提出 foxglove-docs 内容也要整合，并问 VitePress 是否更好 → 量化迁移成本（见 §4.2）后讨论：断源场景下 VitePress 可行 → 用户因"VitePress 是 Vue 栈"改选 Rspress（React 阵营对标物，内置 MDX 组件 Tabs/Card/Steps、内置中文本地搜索、Rspack 构建快）。
5. 已知妥协点：桌面端 Electron 用户若在无网络环境，`/help/` 不可达 → 应用侧 fallback 到可配置的在线地址；"桌面端离线内置文档"被推迟，不在本期范围。

## 4. 资料与目录清单

### 4.1 lichtblick 仓库内素材（内容提炼来源）

`docs/features/` 下 40+ 个 feature 文档目录（每目录含 README.md frontmatter + design.md + impl.md），是业务说明的素材源：

```
ai-control, autodrive-layouts, autonomy-version-indicator, baidumap-panel, cece,
custom-db3-msgs, data-collection-debug, data-socket, dynamic-charts, ebag-local,
grid, h265, i18n-zh-CN, introduce, layout, lead-vehicle-layer, login,
multi-board-visualization, native-h265-video-surface, nn-monitor-layout,
perception-3d-visualization, perception-visualization.md, playback-performance, pnc,
proto-update, radar-lidar, raw-messages-perf, schema-type-display,
sensorparams-calibration, three-dee-camera-frame-view, three-dee-info-overlay,
three-dee-legend, three-dee-topic-staleness, threepro, timeline, toll-gate-state,
topic-list-raw-message, track_history.md, track-history, traffic-light-state,
url-playback, visualconfig
```

应用代码接线点（实测）：

| 位置 | 作用 |
|---|---|
| `packages/suite-base/src/constants/documentation.ts:5` | 现帮助外链硬编码 `https://lichtblick-suite.github.io/docs/` |
| `packages/suite-base/src/components/AppBar/AppMenu.tsx`（约 203-218 行） | 帮助菜单 `onDocsClick` = `window.open(LICHTBLICK_DOCUMENTATION_LINK)`（新标签页逻辑已存在，只需换 URL 来源）；同常量还被 `components/DataSourceDialog/SidebarItems.tsx`、`components/AppSettingsDialog/constants.ts` 引用 |
| 根 `package.json` | `workspaces.packages = ["desktop", "packages/*", "packages/@types/*", "web", "benchmark"]` → 仓库根 `docs-site/` 天然不被收录 |
| `Dockerfile` | 现有容器链路使用 `caddy file-server` 服务 `web/.webpack`；文档站云端发布不复用该产物目录 |
| `nginx.conf` | 生产 Nginx：主应用使用 `/data/web/`，新增 `/help/` location 映射独立的 `/data/help/` 文档产物，并分别处理 SPA 与静态文档路由 |
| `scripts/check-feature-docs.sh` | 现有 feature 文档结构校验脚本，将扩展以强制 user-guide 条目 |

### 4.2 foxglove-docs 仓库（迁移源，只读）

Docusaurus 3 站，实测迁移成本画像：

- 内容文件：106 篇 `.md/.mdx`（`docs/` + `guides/`），含图片共约 204 个文件
- `docs/visualization/`（panels、message-schemas、images 等）、`docs/connecting-to-data/`、`docs/extensions/`、`docs/experimental-features/`、`core-concepts.md`、`settings.md`、`browser-support.md`、`initial-information.md`
- `guides/`：6 篇开发者向（custom panel / camera model / websocket server / message converter / topic alias）
- 转换工作量：49 篇含 `:::` admonition；17 篇含 MDX import / `<Tabs>` / `<details>` / `require()`；129 处 `sidebar_position/sidebar_label` frontmatter；1 个 `docs/_partials/_foxglove-note.mdx` include
- 非内容资产（实施时确认一并迁入，落在 `docs/user-guide/public/`，经 `docs/sample-data.md` 提供下载索引）：`sample-data/` 13 个文件（7 示例数据 + 3 布局 JSON + 3 .foxe 扩展包）、`static/videos/sync-demonstration.mp4`、`static/img/`（favicon 用作文档站 icon，logo/首页图作历史资产保留）；`src/` 为 Docusaurus 站点壳代码，不迁移

### 4.3 新建目录（本期产出）

```
lichtblick/
├── docs/user-guide/            ← 站点内容唯一源（与代码同仓、同 PR 评审）
│   ├── business/               ← 业务 Tab 的完整侧栏
│   │   ├── getting-started/    ← 界面总览/导览（tour.md 等）
│   │   ├── panels/             ← 面板类功能业务说明
│   │   ├── 3d-visualization/   ← 3D 视图相关（multi-board、legend、staleness…）
│   │   ├── playback-and-timeline/、layouts/、data-connectivity/、extensions/
│   │   └── troubleshooting.md  ← "看不到某东西"排查总表
│   ├── docs/                   ← foxglove-docs docs/ 迁入内容（英文原样）
│   ├── guides/                 ← foxglove-docs guides/ 迁入内容（英文原样）
│   └── <各 feature>.md         ← 四段结构业务说明，按上面分区归置
└── docs-site/                  ← Rspress 站点壳（不进 workspaces，独立 lockfile）
    ├── doc/                    ← 构建时由脚本从 ../docs/user-guide/ 同步（gitignore）
    ├── theme/                  ← 自定义主题（如需）
    └── rspress.config.ts       ← base: "/help/"、本地搜索、i18n locales
```

## 5. 内容规范（每篇业务说明固定四段）

1. **功能是什么** — 一句话定位 + 适用场景
2. **入口与按钮位置** — 在哪个菜单/面板/工具栏、如何开启（含默认显隐状态）
3. **展示逻辑与"为什么看不到"排查** — 可见性条件逐条列出：是否连接数据源、topic 是否有数据/是否超时、当前布局是否包含该面板、desktopOnly/HTTPS 限制、调试模式开关、设置项前置条件等
4. **技术备注** — 面向开发者：相关 topic 名、配置项、源码路径、对应 `docs/features/<name>/` 链接

配套全局页：`tour.md`（整体界面导览）、`troubleshooting.md`（跨功能可见性排查总表）。

### 5.1 面向 AI 的 frontmatter 契约

每篇自研业务说明除页面标题与排序外，还应声明机器可读关系：

```yaml
---
title: 3D 点云
feature_id: perception-3d-visualization
source_paths:
  - packages/suite-base/src/panels/ThreeDeeRender/
ai:
  capabilities:
    - topic.schema
    - topic.sample
    - panel.create
    - panel.settings.set
  workflows:
    - inspect-point-cloud
  sdk_symbols:
    - LichtblickClient.topics.sample
---
```

约束：

- `feature_id` 必须能反向定位 `docs/features/<feature_id>/README.md`
- `source_paths` 用于变更影响检查，不能只写过宽的仓库根目录
- `ai.capabilities` 必须来自统一 capability registry，不允许自由拼写
- `ai.workflows` 必须对应实际分发的 workflow 或明确标记为 planned
- `ai.sdk_symbols` 仅指向稳定公开接口，不引用 React Context、store 私有字段或 Renderer 内部函数
- 非用户功能（deprecated、内部性能优化、流程工具）可不生成独立用户页面，但必须在覆盖矩阵中写明排除理由

### 5.2 人与 AI 的交付物边界

`docs/user-guide/` 是内容单源，构建时派生以下产物：

| 产物 | 消费者 | 内容 |
|---|---|---|
| Rspress HTML | 用户 | 导览、操作、展示逻辑、排障、技术备注 |
| 页面 Markdown / `llms.txt` / `llms-full.txt` | AI | 与网页同源的可检索知识 |
| `capabilities.json` | CLI、MCP、Skill | 能力 ID、版本、风险等级、输入输出 schema、文档链接 |
| Skill references | AI agent | 从用户文档和 capability registry 生成或校验的紧凑操作参考 |
| 覆盖矩阵 | CI、维护者 | UI surface、feature、用户文档、SDK、AI tool 的对应关系 |

SDK 安装包只携带与当前版本匹配的 capability manifest、Skill 和必要的紧凑 reference；完整用户文档仍由 `docs/user-guide/` 构建，避免形成第二份人工维护副本。

## 6. 实施计划（五阶段，一次性全量）

### 阶段 1 — 站点壳与内容区骨架
- 初始化 `docs-site/`：Rspress + 独立 lockfile；`doc.base = "/help/"`；启用内置本地搜索（中文分词）；light/dark 主题
- 内容同步脚本：`docs/user-guide/**` → `docs-site/doc/`（避免 Rspress 跨目录 fs 配置复杂度）；侧边栏由各目录 `_meta.json` 约定，脚本从 frontmatter（title/order/section）自动生成/校验，免手工维护
- 根 package.json 新增脚本：`docs:dev` / `docs:build` / `docs:preview`（文档独立 install、sync、build，不写入 `web/.webpack`；部署阶段再分别收集 Web 与文档产物）

### 阶段 2 — foxglove-docs 全量迁移（106 篇）
- 内容按 Foxglove 主站结构映射进 `docs/` 与 `guides/`，images 随文拷贝、修正相对路径；业务内容单独进入 `business/`
- 批量转换：`:::` admonition → Rspress 语法；`<Tabs>` 等 → Rspress 内置组件；`_partials` include → 内联展开；`sidebar_position` → `_meta.json` 体系
- 分 5~6 批并行执行，抽查校对 + 自动化核对（文件计数、断链检查）

### 阶段 3 — 自研 40+ feature 业务说明（中文新写）
- 从 `docs/features/*` README/design 提炼，按 §5 四段结构成文，覆盖 §4.1 全部目录
- 分 4~5 批并行起草 + 逐篇校对统一术语；写 `tour.md`、`troubleshooting.md`

### 阶段 4 — 应用接线
- `constants/documentation.ts`：web 端 → `new URL("/help/", location.origin).href`；Electron → `lichtblick-help://help/help/`，由主进程映射安装包内 `resources/help/`
- 核对全部 `LICHTBLICK_DOCUMENTATION_LINK` 引用点（AppMenu / DataSourceDialog / AppSettingsDialog constants），统一走新 URL 逻辑，保持新标签页打开
- 发布链路：Web 产物部署到 `/data/web/`，Rspress 产物部署到 `/data/help/`；Nginx 使用独立的 `/help/` location 对外提供同域访问
- Nginx 路由：`/help` 统一重定向到 `/help/`；`/help/` 下依次匹配原文件、`.html` 页面、目录索引和 `/help/404.html`，不得回退到主应用 `/index.html`

### 阶段 5 — 流程固化与收尾
- AGENTS.md 增规则：新功能交付必须包含 `docs/user-guide/` 条目
- 扩展 `scripts/check-feature-docs.sh`：校验 user-guide 条目与各 feature README 反链存在
- 各 `docs/features/*/README.md` 批量补 user-guide 反链
- 本次方案本身落档 `docs/features/user-help-docs-site/`（README/design/impl）+ `docs/INDEX.md` 登记
- 增加 capability registry 与文档 frontmatter 的交叉校验：公开 AI 能力必须有文档，文档引用的能力必须真实存在
- 构建机器可读文档索引和 Skill references；具体 SDK、MCP 与 Electron Adapter 设计遵循 [AI SDK 配套 Brief](./ai-sdk-and-docs-brief.md)

## 7. 验证方案

- `docs-site`：独立安装 + `docs:build` 成功；本地 preview 全站断链检查；搜索可命中中英文标题
- Nginx：分别部署 `/data/web/` 与 `/data/help/`，验证 `/help/` 首页、文档深层链接直接刷新、静态资源及 404 均不会落入主应用 SPA
- 应用侧：`tsc --noEmit` 定向通过；web dev 下帮助菜单点击新开 `/help/`
- 内容：迁移文件数对账（106 篇 + 静态资源）；40+ feature 覆盖清单逐项勾选
- AI 文档：frontmatter schema 校验通过；feature/source path/capability/workflow/SDK symbol 不存在悬空引用；机器可读索引可由 `lichtblick-ai` 查询
- 不跑 jest；不修改 foxglove-docs 原仓库（只读取材）

## 8. 请第三方 AI 重点复核的问题

1. **Rspress 选型**在"同仓双目录 + 静态子路径 `/help/` + 中文搜索 + 大量迁移内容"场景下是否有已知坑（如 base 子路径下资源引用、MDX 对上游 Docusaurus 语法的兼容盲区、`_meta.json` 在大规模目录下的维护性）？
2. **内容单源治理**：`docs/user-guide/`（使用者向）与 `docs/features/`（开发者向）双体系并存，边界与反链机制是否足以防止内容漂移？是否需要更强的自动化校验？
3. **桌面端离线**：已采用文档产物打进安装包，并通过自定义协议加载静态站；后续只需关注帮助站点资源体积和协议兼容性。
4. **迁移规模**：106 篇 + 40 余篇新写的批量生成质量控制方式是否合理？有无遗漏的 foxglove-docs 特性（版本化文档、代码块语言、图片懒加载等）需要处理？
5. **发布链路**：Nginx 使用 `/data/web/` 与 `/data/help/` 两个独立目录时，`/help/` 的静态路由、缓存策略和安全响应头是否需要与主应用分别配置？
6. 其他你认为方案中不成立或有更优解的点。

## 9. 与 AI SDK 方案的边界

本文只负责“用户帮助内容如何成为人与 AI 共用的知识源”，不负责定义运行时 SDK 的内部实现。以下事项由 [ai-sdk-and-docs-brief.md](./ai-sdk-and-docs-brief.md) 管理：

- Headless SDK 的包边界和稳定 API
- MessagePipeline、Player、Layout、Panel 的 Adapter
- Electron 本地控制服务、CLI 与 MCP 的统一契约
- capability negotiation、权限、安全和资源限制
- Skill、workflow 与 SDK reference 的生成和分发

两份方案共同遵守一个原则：内容只维护一次，接口契约只定义一次，再为网页、SDK、CLI、MCP 和 Skill 生成适合各自消费者的视图。
