---
status: in-progress
owner: AI
source_paths:
  - packages/lichtblick-ai/
  - packages/lichtblick-ai-contracts/
  - packages/lichtblick-ai-contracts/generated/
  - packages/lichtblick-ai-contracts/scripts/
  - packages/lichtblick-headless-sdk/
  - packages/lichtblick-ai/assets/
  - packages/lichtblick-ai/src/
  - packages/suite-base/src/App.tsx
  - packages/suite-base/src/Workspace.tsx
  - packages/suite-base/src/types.ts
  - packages/suite-base/src/services/LayoutManager/
  - packages/suite-base/src/providers/CurrentLayoutProvider/
  - packages/suite-base/src/components/CurrentLayoutSyncAdapter.tsx
  - packages/suite-base/src/components/CurrentLayoutLocalStorageSyncAdapter.tsx
  - packages/suite-base/src/context/CurrentLayoutContext/
  - packages/suite-base/src/PanelAPI/
  - packages/suite-base/src/players/
  - packages/suite-base/src/panels/
  - packages/suite-base/src/panels/AiControl/
  - packages/suite-base/src/i18n/en/panels.ts
  - packages/suite-base/src/i18n/zh-CN/panels.ts
  - packages/suite-desktop/src/main/aiControl.ts
  - packages/suite-desktop/src/main/index.ts
  - packages/suite-desktop/src/preload/index.ts
  - packages/suite-desktop/src/common/types.ts
  - packages/suite-desktop/src/renderer/AIControlBridge.tsx
  - packages/suite-desktop/src/renderer/aiControlCapabilities.ts
  - packages/suite-desktop/src/renderer/aiLayoutPlanner.ts
  - packages/suite-desktop/src/electronBuilderConfig.js
  - packages/suite-desktop/resources/linux/deb/postinst
  - packages/suite-desktop/resources/linux/deb/prerm
  - packages/suite-desktop/resources/windows/
  - packages/suite-desktop/resources/mac/pkg-scripts/
  - scripts/check-ai-distribution.mjs
  - packages/ws-protocol/
  - docs/features/layout/
last_updated: 2026-09-23
---

# AI Control

> 用户帮助文档：[ai-control 使用说明](../../user-guide/business/extensions/ai-control.md)

> 产品思考见 [design.md](./design.md)
> 实现细节见 [impl.md](./impl.md)
> 后续开发任务见 [development-plan.md](./development-plan.md)

Lichtblick 的 AI 控制面，面向“语义排障、快速定位问题、自动生成布局、自动订阅关键 topic、快速复现和核查调试场景”等需求。`feat/ai_sdk` 已合入 CLI、只读 MCP、capability registry、运行时桥和应用内面板初版；应用内面板现已从添加面板列表隐藏，CLI 与 MCP 是当前受支持的入口。完整的外部 AI 能力、安装包与真实来源验收按 [development-plan.md](./development-plan.md) 继续实施。

这个 feature 的目标不是做一个会点按钮的脚本，而是建立一层稳定的、可扩展的、可分发给终端用户的 AI 操作接口。后续可同时承载：

- CLI 入口，供 AI / skill / 自动化脚本调用
- MCP stdio 入口，供本机 MCP 客户端接入
- 运行时控制核心，直接驱动当前 Lichtblick 实例的 layout、panel、topic 和 inspection 能力
- 遗留 `AiControl` 面板实现保留用于加载已有布局，但已从新建面板列表隐藏；新使用流程以 CLI / MCP 为准

## 架构图

```
用户语义 / AI 任务描述
        │
        ▼
  ┌────────────────────────────────────────────────────┐
  │          AI Control Interface Layer                │
  │  - CLI commands                                   │
  │  - MCP stdio tools                                 │
  │  - batch/run mode                                  │
  └────────────────────────────────────────────────────┘
        │
        ▼
  ┌────────────────────────────────────────────────────┐
  │            Semantic Planning Layer                 │
  │  - topic 解析与归类                                │
  │  - layout 方案生成                                 │
  │  - panel 编排                                      │
  │  - subscription 计划                              │
  │  - fallback / confidence / validation              │
  └────────────────────────────────────────────────────┘
        │
        ▼
  ┌────────────────────────────────────────────────────┐
  │              Runtime Control Layer                 │
  │  LayoutManager / CurrentLayoutProvider / panels   │
  │  - 新建/切换/保存布局                               │
  │  - 增删改 panel                                     │
  │  - 修改 panel config                               │
  │  - 触发 topic 订阅与消息管线刷新                   │
  └────────────────────────────────────────────────────┘
        │
        ▼
  当前运行中的 Lichtblick 实例
```

## 设计决策

| 决策                                   | 说明                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| AI 控制面作为独立 feature              | 这不是零散脚本，而是跨 layout、panel、topic、消息管线的稳定平台能力                              |
| 先定义语义中间表示                     | AI 先产出受限 plan，再由执行器落地，避免模型直接操作 UI 细节                                     |
| CLI 作为主入口                         | 随 `deb` 分发最自然，便于终端用户、AI agent 和自动化脚本调用                                     |
| MCP 作为外部入口                       | 与 CLI 共用 capability 契约和 handler；安装后由本机 MCP 客户端启动 stdio 服务                    |
| 能力按“可验证动作”组织                 | 以 `status`、`layout`、`topic`、`inspect`、`screenshot` 等可审计操作为主                         |
| 运行时改动优先复用现有状态模型         | 直接调用 `LayoutManager` / `CurrentLayoutProvider` / panel config 逻辑，而不是新造一套 UI 状态树 |
| topic 列表和 schema 元信息作为核心输入 | 让 AI 真正能“理解当前数据源”，而不是只靠模糊自然语言猜测                                         |
| 输出必须结构化                         | 默认输出 JSON，便于 AI 读取、校验、重试和串联下一步动作                                          |
| 支持模板化布局                         | 先从高质量排障模板开始，再让 AI 做补全和重排，避免从零生成不稳定布局                             |

## 快速开始

Linux `.deb`、macOS `.pkg` 和 Windows NSIS 安装包配置了 `lichtblick-ai` 命令入口；macOS DMG/ZIP 仍可直接调用应用资源中的包装器。以下是源码已有 CLI 命令示例，安装后的真实可用性按 [开发计划](./development-plan.md) 验收：

```bash
# 检查连接
lichtblick-ai doctor

# 查看当前 build 已实现哪些端点
lichtblick-ai capabilities

# 查看状态
lichtblick-ai status

# 查看可连接的数据源
lichtblick-ai sources

# 查看当前正在用的数据源及连接状态
lichtblick-ai source status

# 直接连接 Rosbridge
lichtblick-ai source connect rosbridge-websocket '{"url":"ws://localhost:9090"}'

# 查看某个已打开 panel 的 live settings tree
lichtblick-ai panel describe Plot!abc123

# 列出该 panel 可直接写入的设置字段
lichtblick-ai panel settings-fields Plot!abc123

# 直接写一个设置字段
lichtblick-ai panel settings-set Plot!abc123 '["general","showLegend"]' 'true'

# 对 panel 应用 settings-tree action
lichtblick-ai panel settings-action Plot!abc123 '{"action":"update","payload":{"path":["general","showLegend"],"value":true}}'

# 播放 / 跳转
lichtblick-ai playback seek 12.5
lichtblick-ai playback speed 2

# 控制工作区 UI
lichtblick-ai workspace sidebar left '{"open":true,"item":"layouts"}'

# 用单个 workflow 串起多步自动化
lichtblick-ai run '{"steps":[{"label":"status","command":"status"},{"label":"source","command":"source status"},{"label":"sidebar","command":"workspace sidebar","args":["left",{"open":true,"item":"layouts"}]}]}'

# 打开本地文件
lichtblick-ai open ./demo.mcap

# 列出 topic
lichtblick-ai topics

# 为 topic 自动创建最佳面板
lichtblick-ai panel create-for-topic /pnc/control.speed

# 快速创建多面板布局
lichtblick-ai layout quick-create "调试" '[{"type":"Image","topic":"/cam/front"},{"topic":"/speed"}]'
```

所有输出为 JSON，AI 工具可直接通过 shell exec 调用。详见 [impl.md](./impl.md) 十二、分发。

## 当前源码已有的能力

以下清单描述当前源码和契约，不代表所有平台安装包或真实数据来源均已验收。具体可调用能力以运行中客户端的 `capabilities` 为准；完整交付判据见 [development-plan.md](./development-plan.md)。

- Desktop 原生文件打开：CLI 可将一个或多个本地路径注入运行中的 Electron 窗口，复用现有 open-file 链路
- Data source 枚举与状态感知：可列出当前 build 支持的数据源、读取参数 schema，并通过 capability 读取当前来源状态；旧 CLI 保留 source connect 路由，但统一 capability 中仍标记为 planned
- Data source 状态感知：除枚举和直连外，还可读取当前激活 source、profile、presence、topic 概览，便于 AI 判断切换是否生效
- Layout / panel 自动化：旧 CLI 支持读取/导入 layout、创建/切换 layout、增删面板、根据 topic 自动创建面板；统一 capability 对布局写入采用 plan/diff/confirm 闭环
- Panel 详细配置：支持读取面板类型默认配置、查看已打开面板的 live settings tree、展平出可写字段，并可按字段路径或 actionHandler 两种方式修改设置
- Playback / workspace 控制：旧 CLI 支持播放、暂停、跳转、倍速及工作区 UI 动作；统一 capability 首期公开 playback.status，seek 等写能力仍按迁移矩阵标记为 planned
- Topic / proto 语义说明：除字段树外，还支持输出 topic 的语义分类、推荐 panel 和解释理由
- 有界消息读取：`topic.sample` / `topic.latest` / `topic.query-range` 在订阅窗口或录制范围迭代上读取消息，按条数、字节、深度限幅，二进制字段只回元数据与截断原因。
- 诊断与证据：`topic.aggregate` 输出 event-time 质量计数、乱序数、间隔统计、最后消息时间与 stale 判断；`diagnostics.visibility.explain` 区分缺少 topic、未订阅、无消息、schema/字段不匹配、时间/TF 告警、面板隐藏，未验证项单列；结果带统一 `EvidenceRef` 与 `sourceRevision`。
- 布局计划闭环：`layout.plan` / `layout.validate` / `layout.diff` 只读，外部 `layout.apply-plan` 需主进程签发的 `planId + confirmationToken` 并校验 `sourceRevision`/`baseLayoutRevision`，过期拒绝；应用内用户确认走内部确认路径；应用后回读，且不写入 `userNodes`。
- 遗留应用内 `AiControl` 面板仍复用同一 capability 契约，但已从添加面板列表隐藏；保留注册用于兼容已有布局，不再作为推荐入口。
- MCP 入口：`mcp.js` / `lichtblick-ai-mcp` / `lichtblick-ai mcp` 提供 stdio MCP server，工具由 capability registry 生成，首批只读并带 hint 注解。
- 能力自描述：`capabilities` 端点返回 contractVersion / appVersion / 已实现能力版本 / 资源上限；`sources` / `source status` 与 `status` 已纳入统一 capability 契约（`app.status`、`data-source.list`、`data-source.status`），CLI 先协商 manifest 再调用，失败回退旧路由。已实现 / planned 的边界见 [impl-capability-migration.md](./impl-capability-migration.md)。
- Workflow 自动化：支持把多条 CLI 操作打包成一个 `run` workflow，便于 AI 执行连续任务并获得逐步结果
- Workflow 结果引用：后续步骤可直接引用前一步输出，支持 create panel 后继续 select/describe/config 该实例
- Workflow 等待/断言：单步支持 `retryCount` / `delayMs` / `expect`，便于 AI 轮询 source、playback、workspace 等状态
- 内置 workflow 模板：`packages/lichtblick-ai/assets/workflows/` 提供 source/layout、topic/panel、playback/workspace、open-file，以及完整 debug session 模板
- 安装产物可见：桌面打包时会把 `dist/lichtblick-ai/` 整个目录随应用资源一起带上，便于安装后直接查看 README、skill 和 workflows
- 标准 skill 包结构：`ai:build` 现在会产出标准 `SKILL.md` 入口，同时保留 `skill.md` 兼容文件和 `agents/openai.yaml`

统一 capability registry 中，只有 `status: implemented` 的能力进入 manifest、MCP 和应用内工具列表；旧 CLI 路由的兼容性不等同于 capability 已实现。资源上限、输入 schema、错误码和 legacy 路由映射以 `packages/lichtblick-ai-contracts/src/registry.ts` 为准。

## 路由

| 文档                                                           | 内容                                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| [design.md](./design.md)                                       | 为什么做、解决什么问题、边界与约束                                       |
| [impl.md](./impl.md)                                           | 具体能力拆分、执行链路、CLI / MCP / runtime 关系                         |
| [impl-capability-migration.md](./impl-capability-migration.md) | capability 契约分层、静态校验与旧路由 → capability ID 迁移矩阵（任务 A） |
| [development-plan.md](./development-plan.md)                   | 完整 AI 能力路线图、分包依赖、安装验收与交接规则                         |
