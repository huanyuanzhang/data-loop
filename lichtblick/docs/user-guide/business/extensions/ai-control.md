---
title: AI Control 与 lichtblick-ai 控制
feature_id: ai-control
order: 1
last_updated: 2026-09-23
source_paths:
  - packages/lichtblick-ai/
  - packages/lichtblick-ai-contracts/src/registry.ts
  - packages/suite-desktop/src/main/aiControl.ts
  - packages/suite-desktop/src/renderer/AIControlBridge.tsx
  - packages/suite-desktop/src/renderer/aiControlCapabilities.ts
  - packages/suite-desktop/src/renderer/aiLayoutPlanner.ts
  - packages/suite-desktop/resources/mac/pkg-scripts/
  - packages/suite-desktop/resources/windows/
ai:
  capabilities:
    - capabilities
    - app.status
    - data-source.list
    - data-source.status
    - data-source.connect
    - topic.list
    - topic.schema
    - topic.sample
    - topic.latest
    - topic.query-range
    - topic.aggregate
    - playback.status
    - layout.plan
    - layout.validate
    - layout.diff
    - layout.apply-plan
    - diagnostics.visibility.explain
---

# AI Control 与 lichtblick-ai 控制

![CLI 驱动的 Lichtblick 业务工作区](../../images/workspace-overview.png)

## 功能是什么

AI Control 通过随桌面端安装包提供的 `lichtblick-ai` CLI，以及本机 stdio MCP 入口，访问**正在运行的**桌面实例。CLI 输出 JSON；MCP 可供本机 Agent 客户端调用。两种入口共用 capability registry 和 renderer bridge。

## 入口与按钮位置

安装桌面端后可直接在终端使用；无需图形界面操作。Linux `.deb`、macOS `.pkg` 和 Windows NSIS 安装包会提供全局 `lichtblick-ai` 命令：

```bash
lichtblick-ai doctor            # 检查与桌面实例的连通性
lichtblick-ai capabilities      # 当前构建支持的命令清单
lichtblick-ai status            # 应用与数据源状态
lichtblick-ai topics            # 列 topic
lichtblick-ai topic sample /pnc/control.speed '{"limit":5}'   # 有限条消息样本
lichtblick-ai topic latest /pnc/control.speed                 # 最新一条
lichtblick-ai topic query-range /pnc/control.speed '{"start":{"sec":12,"nsec":0},"end":{"sec":13,"nsec":0},"maxMessages":20}'
lichtblick-ai open ./demo.mcap  # 让运行中的窗口打开本地文件
lichtblick-ai playback seek 12.5
lichtblick-ai playback speed 2
lichtblick-ai panel create-for-topic /pnc/control.speed
lichtblick-ai layout quick-create "调试" '[{"type":"Image","topic":"/cam/front"},{"topic":"/speed"}]'
```

macOS 如果使用 DMG 拖拽安装，应用资源中仍包含完整 CLI 和 MCP 入口，但 DMG 不会执行安装脚本。此时可直接调用：

```bash
node "/Applications/Dviz.app/Contents/Resources/lichtblick-ai.js" doctor
node "/Applications/Dviz.app/Contents/Resources/lichtblick-ai.js" capabilities
node "/Applications/Dviz.app/Contents/Resources/lichtblick-ai.js" topics
```

如果希望 DMG 安装也提供全局命令，可创建链接：

```bash
sudo mkdir -p /usr/local/bin
sudo ln -sfn "/Applications/Dviz.app/Contents/Resources/lichtblick-ai.js" /usr/local/bin/lichtblick-ai
```

MCP 入口位于 `Contents/Resources/lichtblick-ai/mcp.js`。macOS `.pkg` 安装后可直接把它配置为 MCP 客户端的 `node` 参数；DMG 安装使用同一应用资源路径。

Windows 安装器会把应用的 `resources` 目录加入当前用户 PATH，并提供 `lichtblick-ai.cmd` 启动器。安装完成后重新打开终端，再运行上面的命令；Windows 也需要 Node.js 20 或更高版本在 PATH 中。

面板级配置：`panel describe <id>` 看实时设置树、`panel settings-fields <id>` 列可写字段、`panel settings-set <id> '["general","showLegend"]' 'true'` 直改。多步串联动用 `run` workflow。

## 展示逻辑与"为什么看不到"排查

1. **`doctor` 连不上**：CLI 与桌面端通过本机回环 HTTP 通信，**必须先启动 Lichtblick 桌面应用**（本工具不自己开窗口）。macOS 使用 DMG 时先确认命令链接指向当前 `/Applications/Dviz.app`；Windows 安装或升级后重新打开终端刷新 PATH。
2. **某条命令不存在**：`capabilities` 是真相——功能随版本增量放开，以当前安装构建的能力清单为准。
3. **`panel describe` 报找不到面板**：面板 id（如 `Plot!abc123`）来自当前布局实例，切换布局/重启后要重新获取。
4. **写了设置但界面无变化**：确认目标字段属于 live settings tree；不在可写字段清单（`settings-fields`）里的项不可写。

## 技术备注

- 能力 ID 契约（与机器可读 capability registry 对齐）。**已实现**（`capabilities` 清单会返回）：`capabilities`、`app.status`、`data-source.list`、`data-source.status`、`topic.list`、`topic.schema`、`topic.sample`、`topic.latest`、`topic.query-range`、`topic.aggregate`、`playback.status`、`diagnostics.visibility.explain`、`layout.plan`、`layout.validate`、`layout.diff`、`layout.apply-plan`。**已声明未实现（planned，不会出现在清单里，调用返回 `NOT_IMPLEMENTED`）**：`data-source.connect`、`playback.seek`、`layout.create`、`panel.settings.set`。
- 布局计划闭环：`layout plan` 只读生成计划（含每个面板的 `rationale` 与 `sourceRevision`/`baseLayoutRevision`），`layout validate`/`layout diff` 校验与差异（Added/Removed/Changed），`layout apply-plan <plan> --confirm` 才会写入；计划过期（数据源或布局版本变化）会被拒绝，应用后回读面板数/订阅/topic 数。计划不携带 `userNodes`，不会写脚本。
- 诊断与证据：`topic aggregate <topic>` 给出 event-time 质量计数、乱序数、间隔均值/最大值、最后消息时间与 stale 判断；`diagnostics visibility-explain <topic> [fieldPath]` 区分 topic 不存在 / 未订阅 / 无消息 / schema 或字段不匹配 / 面板隐藏，无法验证的项放在 `unverified`。结果里带 `sourceRevision`，换数据源后旧证据判定失效。
- 判断某条命令当前是否可用，以 `lichtblick-ai capabilities` 返回的 `capabilities` 字段为准；旧 CLI 命令通过 capability-negotiation 调用新契约，失败时自动回退到旧 HTTP 路由，因此不会因迁移而不可用。
- 运行时桥：`packages/suite-desktop/src/main/aiControl.ts`（本地 HTTP 服务）+ renderer 侧 Bridge，驱动现有 Layout/Panel/Player 服务。
- 本地服务有会话凭证：桌面端启动时随机生成 token 和 `instanceId` 写到 `~/.lichtblick-suite/ai-control.json`（0600），CLI 自动读取；跨源请求、未知路径、超限/超时、错误实例会被拒绝（`AUTHORIZATION_REQUIRED`/`INSTANCE_MISMATCH`/`PAYLOAD_TOO_LARGE`/`TIMEOUT`/`RATE_LIMITED`）。服务只监听回环地址，退出时清理仍属于当前会话的文件；手动调用可用 `LICHTBLICK_AI_TOKEN`、`LICHTBLICK_AI_INSTANCE_ID`、`LICHTBLICK_AI_SESSION_FILE` 覆盖。
- 主进程与 renderer 通过白名单 IPC 消息传递结构化请求，按稳定的 webContents id 选择目标窗口，不使用聚焦窗口或任意 renderer JavaScript 字符串执行。
- `workflow` 中某步返回 `{ok:false}` 会算失败（可重试错误码才按 `retryCount` 重试）；普通命令业务失败时 CLI 退出码非 0，便于脚本判断。
- MCP：安装目录同时提供 `mcp.js`（`lichtblick-ai-mcp`），以 stdio MCP server 暴露只读工具，工具清单与 `capabilities` 一致；写操作需在应用内确认，MCP 首期不开放。
- 功能文档：`docs/features/ai-control/`（迁移矩阵见其 `impl-capability-migration.md`，分发细节见 `impl.md`「十二、分发」）
