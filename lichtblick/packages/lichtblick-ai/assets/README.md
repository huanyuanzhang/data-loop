# lichtblick-ai CLI

通过命令行控制运行中的 Lichtblick 桌面应用。

## 前置要求

- **Node.js** >= 20
- **Lichtblick 桌面应用** 正在运行

## 快速开始

```bash
# 检查连接
node cli.js doctor

# 查看状态
node cli.js status

# 查看当前实现了哪些 AI 能力
node cli.js capabilities

# 查看可连接的数据源
node cli.js sources

# 查看当前正在使用哪个数据源、连接态和 topic 概览
node cli.js source status

# 直连 Rosbridge
node cli.js source connect rosbridge-websocket '{"url":"ws://localhost:9090"}'

# 查看某个已打开 panel 的 live settings tree
node cli.js panel describe Plot!abc123

# 列出 AI 可直接写入的细粒度设置字段
node cli.js panel settings-fields Plot!abc123

# 直接修改一个设置字段
node cli.js panel settings-set Plot!abc123 '["general","showLegend"]' 'true'

# 对 panel 应用 settings-tree action
node cli.js panel settings-action Plot!abc123 '{"action":"update","payload":{"path":["general","showLegend"],"value":true}}'

# 播放控制
node cli.js playback seek 12.5
node cli.js playback speed 2

# 控制工作区 UI
node cli.js workspace sidebar left '{"open":true,"item":"layouts"}'

# 用单个 workflow 串起多步自动化
node cli.js run '{"steps":[{"label":"status","command":"status"},{"label":"source","command":"source status"},{"label":"sidebar","command":"workspace sidebar","args":["left",{"open":true,"item":"layouts"}]}]}'

# 列出所有 topic
node cli.js topics

# 为 topic 自动创建面板
node cli.js panel create-for-topic /pnc/control.speed

# 快速创建布局
node cli.js layout quick-create "调试布局" '[{"type":"Image","topic":"/cam/front"},{"topic":"/speed"}]'

# 打开本地文件（交给桌面端原生文件链路）
node cli.js open ./demo.mcap
```

## AI 工具集成

### Claude Code

将 `skill.md` 复制到项目的 `.claude/commands/lichtblick-ai.md`：

```bash
mkdir -p .claude/commands
cp skill.md .claude/commands/lichtblick-ai.md
```

然后在 Claude Code 中使用 `/lichtblick-ai` 命令：

```
/lichtblick-ai status
/lichtblick-ai topics
/lichtblick-ai panel create-for-topic /some/topic
```

### Cursor / Cline / 其他 AI 工具

将 `skill.md` 的内容添加到项目的 AI 指令中（如 `.cursorrules`、`CLAUDE.md` 等），AI 即可通过 shell exec 调用 `node cli.js` 操控 Lichtblick。

如果要把它作为标准 Codex skill 使用，请使用同目录下的 `SKILL.md` 作为入口；`skill.md` 主要保留给 Claude/Cline 这类按小写文件名接入的场景。

### MCP 客户端

同目录的 `mcp.js` 是一个 stdio MCP server，工具直接从 capability registry 生成（首批只读）：

```json
{
  "mcpServers": {
    "lichtblick-ai": { "command": "node", "args": ["/path/to/mcp.js"] }
  }
}
```

先调用 `tools/list` 确认可用工具，再用 `tools/call` 调用；写工具在应用内审查闭环完成后开放。

## 完整命令列表

| 命令 | 说明 |
|------|------|
| `doctor` | 健康检查 |
| `status` | 当前布局、选中面板 |
| `capabilities` | 查看当前已实现的 AI 控制端点与能力范围 |
| `topics` | 列出所有 topic |
| `topic schema <name>` | 查看 topic 的 schema 结构 |
| `topic describe <name>` | 查看 topic 的字段、语义分类和推荐 panel |
| `topic sample <name> [options]` | 读取有限条消息样本（limit/maxBytes/maxDepth，二进制只给元数据） |
| `topic latest <name>` | 读取最新一条消息 |
| `topic query-range <name> <range>` | 录制数据按时间范围有界查询 |
| `topic aggregate <name>` | event-time 质量、乱序、间隔、最后时间与 stale |
| `diagnostics visibility-explain <name> [field]` | 解释 topic/字段为什么看不到 |
| `layouts` | 列出所有布局 |
| `inspect` | 探查面板目录和数据源 |
| `sources` | 列出可用数据源及其连接/文件能力 |
| `source status` | 查看当前激活数据源、连接状态、profile 和 topic 概览 |
| `source schema <id>` | 查看某个数据源的参数 schema |
| `source connect <id> [params]` | 直接发起数据源连接 |
| `open <file...>` | 打开本地文件并让桌面端自动选择合适 source |
| `playback status` | 查看播放状态、时间范围、速度、告警、订阅 |
| `playback play/pause` | 控制播放与暂停 |
| `playback seek <time>` | 跳到绝对时间 |
| `playback play-until <time>` | 播放到指定时间 |
| `playback speed <n>` | 修改播放速度 |
| `workspace state` | 查看侧边栏、对话框、播放开关等 UI 状态 |
| `workspace sidebar <side> [params]` | 控制左右侧边栏 |
| `workspace dialog <dialog> <open|close> [params]` | 控制数据源/首选项对话框 |
| `workspace open-panel-settings` | 打开 panel settings |
| `workspace open-layout-browser` | 打开 layout browser |
| `run <workflowJson\|@file>` | 一次执行多步 workflow，方便 AI 自动串联操作 |
| `layout data` | 导出完整布局数据 |
| `layout create <name>` | 另存为新布局 |
| `layout apply <id>` | 切换布局 |
| `layout import <json\|@file>` | 导入布局 |
| `layout quick-create <name> <panels> [dir]` | 快速创建布局 |
| `layout plan <name> <panels> [dir]` | 只读生成布局计划 |
| `layout validate <plan>` | 校验布局计划 |
| `layout diff <plan>` | 与当前布局对比差异 |
| `layout apply-plan <plan> --confirm` | 校验并应用计划（写） |
| `mcp` | 以 stdio 方式启动 MCP server |
| `panel add <type> [config]` | 添加面板 |
| `panel remove <id>` | 移除面板 |
| `panel select <id...>` | 选中一个或多个已存在 panel |
| `panel config <id> [config]` | 读取/设置面板配置 |
| `panel schema <type>` | 查看某类 panel 的默认配置与元信息 |
| `panel describe <id>` | 查看某个已打开 panel 的当前配置和 live settings tree |
| `panel settings-fields <id>` | 将 live settings tree 展平成 AI 更容易消费的字段列表 |
| `panel settings-set <id> <path> <value> [input]` | 按字段路径直接修改一个设置项 |
| `panel settings-action <id> <action>` | 通过 panel 自己的 actionHandler 修改复杂设置 |
| `panel templates` | 查看所有面板模板 |
| `panel create-for-topic <topic> [type]` | 根据 topic 自动创建面板 |

## 环境变量

- `LICHTBLICK_AI_PORT`：覆盖默认端口 52631
- `LICHTBLICK_AI_TOKEN`：覆盖会话 token（默认读取 `~/.lichtblick-suite/ai-control.json`，由桌面端启动时生成）
- `LICHTBLICK_AI_INSTANCE_ID`：覆盖目标桌面实例 ID（默认读取会话文件）
- `LICHTBLICK_AI_SESSION_FILE`：覆盖会话文件路径

> 桌面端启动时会把 `{port, token, instanceId, pid, startedAt}` 写入 `~/.lichtblick-suite/ai-control.json`（权限 0600）。新 CLI 请求同时带 `x-lichtblick-ai-token` 和 `x-lichtblick-instance-id`；跨源请求、未知实例、超限/超时会被拒绝。布局计划由外部服务签发短期 `planId + confirmationToken`，应用前必须回传同一计划。

## 输出格式

所有命令输出 JSON：

```json
{"ok": true, "data": {...}}
{"ok": false, "error": {"code": "...", "message": "..."}}
```

## Workflow 示例

适合让 AI 一次性完成“连源 -> 读状态 -> 调 UI -> 控播放”这类链式动作：

```json
{
  "vars": {
    "sourceId": "rosbridge-websocket",
    "sourceParams": { "url": "ws://localhost:9090" },
    "topic": "/pnc/control.speed"
  },
  "steps": [
    { "label": "health", "command": "doctor" },
    { "label": "source-status", "command": "source status" },
    {
      "label": "connect-rosbridge",
      "command": "source connect",
      "args": ["$vars[sourceId]", "$vars[sourceParams]"],
      "continueOnError": true
    },
    { "label": "describe-topic", "command": "topic describe", "args": ["$vars[topic]"] },
    { "label": "create-panel", "command": "panel create-for-topic", "args": ["$vars[topic]"] },
    { "label": "pause", "command": "playback pause" },
    { "label": "open-layouts", "command": "workspace sidebar", "args": ["left", { "open": true, "item": "layouts" }] }
  ]
}
```

也支持引用前一步结果，适合“创建 panel 后继续选中/描述它”：

```json
{
  "steps": [
    { "id": "createdPanel", "command": "panel create-for-topic", "args": ["/pnc/control.speed"] },
    { "command": "panel select", "args": ["$steps[createdPanel].result.data.panelId"] },
    { "command": "panel describe", "args": ["$steps[createdPanel].result.data.panelId"] }
  ]
}
```

变量引用示例：

```json
{
  "vars": {
    "topic": "/vehicle/speed",
    "sidebarItem": "layouts"
  },
  "steps": [
    { "command": "topic describe", "args": ["$vars[topic]"] },
    { "command": "workspace sidebar", "args": ["left", { "open": true, "item": "$vars[sidebarItem]" }] }
  ]
}
```

还支持简单轮询，适合等待 source / playback / workspace 进入目标状态：

```json
{
  "steps": [
    {
      "command": "source status",
      "retryCount": 10,
      "delayMs": 500,
      "expect": { "path": "ok", "equals": true }
    }
  ]
}
```

执行方式：

```bash
node cli.js run @workflow.json
```

内置模板位于 `workflows/` 目录，可直接复制改造：

- `workflows/source-status-and-layouts.json`
- `workflows/topic-to-panel-workflow.json`
- `workflows/playback-and-workspace.json`
- `workflows/full-debug-session.json`
- `workflows/open-file-debug-session.json`

其中 `full-debug-session.json` 会把 source、topic、panel、panel setting、playback、workspace 串成一条完整调试链，适合 AI 少交互自动执行。
`open-file-debug-session.json` 则覆盖本地文件打开后的 source/topic/panel/layout 调试链路。

如果通过桌面安装包分发，打包产物也会包含这一整套目录，安装后可直接在应用资源目录查看 `README.md`、`SKILL.md`、`skill.md`、`agents/` 和 `workflows/`。
