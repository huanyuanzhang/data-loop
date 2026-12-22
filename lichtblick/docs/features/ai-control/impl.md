# AI Control - 实现细节

> 技术实现见 [README.md](./README.md)，产品思考见 [design.md](./design.md)

## 一、架构总览

AI Control 分为三层，分别位于不同的进程和包中：

```
┌─────────────────────────────────────────────────────────────┐
│  CLI 进程 (packages/lichtblick-ai)                         │
│  ┌───────────────────────────────────────────────────────┐  │
│  │  cli.ts + client.ts + workflow runner                 │  │
│  │  HTTP POST → 127.0.0.1:52631                          │  │
│  └───────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
                            │ HTTP (JSON)
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  Electron 主进程 (packages/suite-desktop/src/main)          │
│  ┌───────────────────────────────────────────────────────┐  │
│  │  aiControl.ts                                         │  │
│  │  http.createServer → structured IPC                   │  │
│  └───────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
                            │ structured IPC
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  Electron 渲染进程 (packages/suite-desktop/src/renderer)    │
│  ┌───────────────────────────────────────────────────────┐  │
│  │  AIControlBridge.tsx (React 组件)                     │  │
│  │  preload whitelist → AIControlBridge handler          │  │
│  │                                                       │  │
│  │  调用: LayoutManager / CurrentLayoutActions /         │  │
│  │        PanelCatalog / DataSourceInfo                  │  │
│  └───────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

**关键设计决策：**

1. **通信链路**：CLI → HTTP → Electron 主进程 → preload 白名单 IPC → 渲染进程 AIControlBridge
2. **状态读写**：不新造状态树，直接复用 `LayoutManager`、`CurrentLayoutActions`、`PanelCatalog`
3. **模板系统**：将 `autodrive-layouts.json` 的配置模式提取为 `PANEL_TEMPLATES`，在渲染进程中直接生成面板配置
4. **布局树**：`buildLayoutTree` 递归二分构建 Mosaic 布局树
5. **稳定 facade**：`packages/lichtblick-headless-sdk/src/client.ts` 只依赖 capability transport 和可序列化契约类型；Renderer adapter 通过注入 `executeCapability` 实例化，不向 SDK 暴露 React、Electron、store 或 MessagePipeline 类型。
6. **契约与 handler 校验**：`packages/lichtblick-ai-contracts/scripts/check-runtime-handlers.ts` 解析 Renderer 的 `CAPABILITY_HANDLERS`，与 registry 中 `implemented` capability 做双向差集检查；新增或迁移 capability 时必须运行该检查。

## 二、通信协议

### 2.1 传输层

- **协议**：HTTP/1.1
- **地址**：`127.0.0.1:52631`（可通过 `LICHTBLICK_AI_PORT` 环境变量覆盖），仅绑定本机回环
- **鉴权**：所有请求（含 `GET /health`）需带 `x-lichtblick-ai-token`（值来自 `~/.lichtblick-suite/ai-control.json`）
- **方法**：全部 POST（除 `/health` 为 GET）
- **格式**：请求体和响应体均为 JSON

### 2.2 主进程桥接

`aiControl.ts` 生成 request id，将 `{ requestId, request }` 作为结构化对象发送到目标窗口的 `ai-control-request` IPC 通道，并只接受同一个 webContents id 返回的 `ai-control-response`。目标窗口按 webContents id 稳定选择，不依赖当前焦点；请求超时会移除 pending entry，迟到的响应被丢弃。

**启动时机**：在 `app.whenReady()` 回调中，创建第一个窗口后启动。使用 `aiControlServerStarted` 标志确保只启动一次。

### 2.3 渲染进程桥接

```ts
// packages/suite-desktop/src/renderer/AIControlBridge.tsx
// 是一个 React 组件，渲染 null，在 useEffect 中挂载到 window
export default function AIControlBridge(): null {
  useEffect(
    () => {
      window.__lichtblickAIControl = {
        handle: async (request) => {
          /* switch on request.path */
        },
      };
      return () => {
        delete window.__lichtblickAIControl;
      };
    },
    [
      /* deps */
    ],
  );
  return null;
}
```

在 `Root.tsx` 中作为 `<App>` 的 children 挂载：

```tsx
<App ...>
  <AIControlBridge />
</App>
```

**注意**：`AIControlBridge` 不仅依赖 `PanelCatalogProvider`、`CurrentLayoutProvider`，
还依赖 `WorkspaceContextProvider` 和 `PanelStateContextProvider`。因此它虽然仍然通过
`<App>` 的 `children` 注入，但最终必须被渲染在 `<Workspace>` 内部，而不能只和
`<Workspace>` 同级。当前关键层级是：

```tsx
<MultiProvider providers={providers}>
  <DndProvider>
    <Suspense>
      <PanelCatalogProvider>
        <Workspace>{children} ← AIControlBridge 在此</Workspace>
      </PanelCatalogProvider>
    </Suspense>
  </DndProvider>
</MultiProvider>
```

这样 `AIControlBridge` 才能安全访问：

- `usePanelCatalog()`
- `useCurrentLayoutActions()`
- `useWorkspaceStore()` / `useWorkspaceActions()`
- `usePanelStateStore()`

### 2.4 响应格式

旧路由（`/status`、`/topics` 等）仍使用简单格式，HTTP 状态码为 200（成功）或 500（异常）：

**成功：**

```json
{
  "ok": true,
  "data": {
    /* 端点特定数据 */
  }
}
```

**错误：**

```json
{
  "ok": false,
  "error": "具体错误信息"
}
```

契约通道 `POST /rpc` 使用统一 envelope，错误码映射到 HTTP 状态（`httpStatusForErrorCode`）：

```json
{
  "ok": true,
  "data": {
    /* capability 输出 */
  }
}
```

```json
{
  "ok": false,
  "error": {
    "code": "TOPIC_NOT_FOUND",
    "message": "...",
    "retryable": false,
    "details": { "availableCandidates": ["..."] },
    "documentation": "docs/features/ai-control/README.md"
  }
}
```

### 2.5 Capability 契约与协商

- 契约定义在 `packages/lichtblick-ai-contracts/src/registry.ts`：capability ID、版本、mode/risk、input/output schema、稳定错误码、资源上限和 `transports`（含 `legacyHttpPaths` / `legacyCliCommands`）。
- `POST /rpc` 的 renderer 分发在 `packages/suite-desktop/src/renderer/aiControlCapabilities.ts`，用 `CAPABILITY_HANDLERS` 映射 ID → handler，并导出 `HANDLED_CAPABILITY_IDS` 供校验。
- `capabilities` 返回 `implementedCapabilityVersions()`，只包含 `status: "implemented"` 的能力；`planned` 能力会返回 `NOT_IMPLEMENTED`。
- CLI 用 `runCapabilityWithFallback`（`packages/lichtblick-ai/src/capabilityNegotiation.ts`）先读 manifest，能力已声明则走 `/rpc`，否则回退旧路由，并在结果里附加 `negotiation` 字段。
- `cd packages/lichtblick-ai-contracts && yarn generate` 会做静态校验并重新生成 `generated/capabilities.json` 与 `generated/api-reference.md`。
- 完整的旧路由 → capability ID 迁移矩阵见 [impl-capability-migration.md](./impl-capability-migration.md)。

### 2.6 CLI Workflow Runner

CLI 除了单命令模式，还支持：

```bash
lichtblick-ai run @workflow.json
```

workflow 输入可以是：

- JSON 数组：`[{ "command": "status" }, ...]`
- 或对象：`{ "steps": [...] }`

每一步支持：

- `id`: 可选，供后续步骤引用；约束为 `^[A-Za-z0-9_]+$`
- `command`: 必填，等同于 CLI 子命令字符串，如 `panel settings-set`
- `args`: 可选，按数组传参；对象/数组/数字/布尔会自动序列化为 JSON 参数
- `label`: 可选，便于 AI 和人类阅读结果
- `continueOnError`: 可选，默认 `false`
- `retryCount`: 可选，失败后重试次数
- `delayMs`: 可选，重试间隔
- `expect`: 可选，按结果路径做轻量断言

返回值会包含逐步结果；如果某一步失败且未设置 `continueOnError`，workflow 会立即停止并返回 `stoppedAt`。

workflow 还支持引用前序结果，例如：

```json
{
  "steps": [
    { "id": "createdPanel", "command": "panel create-for-topic", "args": ["/pnc/control.speed"] },
    { "command": "panel select", "args": ["$steps[createdPanel].result.data.panelId"] },
    { "command": "panel describe", "args": ["$steps[createdPanel].result.data.panelId"] }
  ]
}
```

这使得 AI 可以在一条 workflow 内消费运行时返回值，而不是人工复制 panelId 再执行下一条命令。

`expect` 当前支持：

- `equals`
- `truthy`
- `defined`
- `notEmpty`

典型用途是：

1. `source connect`
2. 轮询 `source status`，直到 `data.presence == "PRESENT"`
3. 再执行 `topics` / `topic describe` / `panel create-for-topic`

目前随 skill 一起提供 5 份模板：

- `assets/workflows/source-status-and-layouts.json`
- `assets/workflows/topic-to-panel-workflow.json`
- `assets/workflows/playback-and-workspace.json`
- `assets/workflows/full-debug-session.json`
- `assets/workflows/open-file-debug-session.json`

### 2.7 传输安全与可靠性

`packages/suite-desktop/src/main/aiControl.ts` 在旧行为之上增加了以下边界，全部由
`CapabilityLimits` 声明并实际生效：

| 项          | 行为                                                                                                                                                                                                                                                                                                                                                                        |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 会话凭证    | 每次启动生成随机 token，写入 `~/.lichtblick-suite/ai-control.json`（权限 0600，含 port/pid/startedAt）。所有请求（含 `GET /health`）都要带 `x-lichtblick-ai-token`，缺失/错误返回 `AUTHORIZATION_REQUIRED`（401）。轮换 = 每次重启重新生成。                                                                                                                                |
| Origin/Host | `Host` 必须是 `127.0.0.1:<port>` / `localhost:<port>` / `[::1]:<port>`；带 http(s) `Origin` 的跨源请求一律拒绝。仅绑定 `127.0.0.1`。                                                                                                                                                                                                                                        |
| 请求体上限  | `maxRequestBytes`（默认 5 MiB），超限在读取过程中即返回 `PAYLOAD_TOO_LARGE`（413）。                                                                                                                                                                                                                                                                                        |
| 响应体上限  | `maxResponseBytes`（默认 4 MiB），超限替换为 `PAYLOAD_TOO_LARGE`。                                                                                                                                                                                                                                                                                                          |
| 并发上限    | `maxConcurrentRequests`（默认 8），超限返回 `RATE_LIMITED`（429，retryable）。                                                                                                                                                                                                                                                                                              |
| 超时        | `requestTimeoutMs`（默认 10s），超时返回 `TIMEOUT`（504），使用 `@lichtblick/den/async` 的 `promiseTimeout` 避免悬挂。                                                                                                                                                                                                                                                      |
| 路由白名单  | 只允许已知旧路由与 `/rpc`，未知路径返回 `CAPABILITY_UNAVAILABLE`。                                                                                                                                                                                                                                                                                                          |
| 写操作幂等  | 写能力可带 `x-lichtblick-request-id`：以 `capability:requestId` 为键，并把**请求内容的 sha256** 绑定到条目上。在调用渲染进程**之前**登记，进行中的重复请求共享同一次执行；超时后继续跟踪该执行，重试不会重复写入；完成后 5 分钟内复用结果并回 `x-lichtblick-deduplicated: true`。若同一 requestId 携带不同内容，返回 `INVALID_REQUEST`（400），既不重复执行也不返回旧结果。 |
| 审计        | 每次 `/rpc` 记录 capability、成功/失败、耗时；失败记录错误码。不记录请求体、token。                                                                                                                                                                                                                                                                                         |

CLI 侧（`packages/lichtblick-ai/src/client.ts`）从 `LICHTBLICK_AI_TOKEN` / `LICHTBLICK_AI_SESSION_FILE`
/ 默认会话文件读取凭证与端口；`runCapabilityWithFallback` 对写能力自动生成 request id。
`workflow` 现在把 `{ok:false}` 当失败，只有可重试错误码才会重试；普通 CLI 在业务失败时返回非零退出码。

### 2.8 有界消息读取

任务 C 新增三个已实现能力，均由 `packages/suite-desktop/src/renderer/aiControlCapabilities.ts`
的序列化器限幅后再返回，保证 AI 文本上下文不夹带大二进制：

| 能力                | 数据来源                                              | 说明                                                                                                                                                                            |
| ------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `topic.sample`      | `MessagePipeline` 订阅窗口                            | `topic` 必填；`limit`（默认 20，上限 `maxSamples`）、`maxBytes`、`maxDepth` 可选。用独立 subscriber id 订阅、跨帧累积到 `limit` 或超时后自动退订。                              |
| `topic.latest`      | 同上，`limit=1`                                       | 订阅时会拿到该 topic 的最新一条（pipeline 对新订阅注入 last message），适合“现在这个字段是多少”。                                                                               |
| `topic.query-range` | `MessagePipeline.getBatchIterator(topic,{start,end})` | 录制数据按时间范围迭代；迭代中即按 `maxMessages`、`maxBytes` 与 `requestTimeoutMs` 预算提前停止并标记截断，实时 Player 不支持时返回 `UNSUPPORTED_BY_SOURCE`，不会伪装成空数组。 |

序列化规则（`serializeValue`）：

- 深度超过 `maxDepth` → `<max-depth>`，记 `depth` 原因。
- 数组最多 1000 项，超出记 `array-elided`。
- `ArrayBuffer` / TypedArray → `{$type:"binary",byteLength}`，字段路径写入 `binaryFields`，记 `binary-elided`。
- 循环引用 → `<cyclic>`；`NaN`/`Infinity` → 字符串标记，记 `non-finite`。
- 单条消息超过 `maxBytes` 预算时停止累积，记 `bytes`；范围查询达到 `maxMessages` 记 `count`。
- 每个结果带 `sourceRevision`（playerId + sourceId），换数据源后旧证据可判定失效。

### 2.9 诊断与证据

任务 D 新增两个已实现只读能力，复用 `MessagePipeline` 的 `eventTimeStats`、`subscriptions`、`playerState.alerts` 与当前布局：

- `topic.aggregate`：输出 `qualityCounts`（valid/missing/invalid 等窗口计数）、`outOfOrderCount`、`intervalMeanMs`/`intervalMaxMs`（由 `bigint` 纳秒换算）、`lastEventTime`/`lastTimelineTime`、`stale`（与 `activeData.currentTime` 比较，阈值 2s）。无法计算的指标（如没有 stats、没有 activeData）写入 `unsupported`，不会伪造数值。
- `diagnostics.visibility.explain`：按可验证事实给出 `reasons`：`TOPIC_NOT_FOUND`、`NOT_SUBSCRIBED`、`NO_MESSAGES_OBSERVED`、`SCHEMA_MISSING`、`FIELD_NOT_FOUND`、`PLAYER_ALERT_TIME_OR_TF`、`PANEL_HIDDEN`；其余（TF 可用性、时间基准对齐）放入 `unverified`。`panelId` 可见性由 bridge 用“panel 在 configById 但不在 layout tree”判定。

证据引用统一为 `EvidenceRef`（`packages/lichtblick-ai-contracts/src/payloads.ts`）：
`{ capability, topic?, fieldPath?, time?, value?, sourceRevision?, truncated? }`，随聚合/可见性/采样结果一起返回，供应用内侧栏跳转。

### 2.10 布局计划、校验、差异与应用

任务 E 新增四个能力，规划逻辑在 `packages/suite-desktop/src/renderer/aiLayoutPlanner.ts`（纯函数，便于校验）：

- `layout.plan`（read）：输入 `panels: [{type?, topic?, config?}]` + `name`/`direction`，输出 `LayoutPlan`。面板选择顺序：显式 `type` → schema 命中的面板（`extensionSettings[panelType][schemaName]`）→ topic 名正则兜底；每个面板带 `rationale`。`warnings` 记录缺失 topic / 未知面板类型。
- `layout.validate`（read）：检查空计划、未知面板类型、**重复面板 id**（`DUPLICATE_PANEL_ID`）、缺失 topic、面板数（上限 24）与单个面板 config 体积（上限 200 KB），返回 `valid/problems/panelCount/oversized`。
- `layout.diff`（read）：与当前工作布局对比，输出 `added/removed/changed/unchanged`，`changed` 列出 `type`/`topic`/`config` 字段；配置比较按**每一层**排序键做稳定序列化，嵌套键（如 `imageMode.imageTopic`）变化不会被漏报。
- `layout.apply-plan`（write，`requiresConfirmation`）：外部请求必须携带服务端签发的 `planId + confirmationToken`；主进程先校验计划内容哈希和 token 有效期，renderer 再 validate 并比对 `sourceRevision` 与 `baseLayoutRevision`，过期即拒绝；应用时**独立构造新布局数据**（`configById` 来自计划、`layout` 由计划树构建）后 `saveNewLayout`，不先改写当前布局，随后回读面板数/选中面板/topic 数。**不复制 `userNodes`**，避免生成布局夹带脚本写入。应用内点击确认使用同一 handler 的内部确认路径。

`baseLayoutRevision` 由 `stableHash({ layoutId, data })` 计算（`aiLayoutPlanner.ts`）：递归、每层排序键、带环检测的规范 JSON 做双 32 位哈希，任何嵌套配置或布局树变化都会改变 revision；不再使用 JSON 长度这种不敏感的比较。

### 2.11 MCP stdio 入口

`packages/lichtblick-ai/src/mcp.ts` 使用官方 TypeScript SDK v2 的 `McpServer`、`fromJsonSchema` 和 `serveStdio`，目标协议锁定为 MCP `2026-07-28`。`fromJsonSchema` 直接复用 registry 的 JSON Schema，SDK 会在工具注册和调用时验证 schema；stdio 入口设置 `legacy: "reject"`，要求客户端走现代 discovery 生命周期：

- 支持的目标 method：`server/discover`、`tools/list`、`tools/call`。
- 工具由 `CAPABILITY_REGISTRY` 生成（`transports.mcpTool`），**只暴露 `status: "implemented"` 且 `mode: "read"` 的能力**；`tools/call` 也只解析这些，避免绕过写操作的审查闭环。
- 每个工具带 `readOnlyHint` / `destructiveHint` / `idempotentHint` 注解；错误以 `{ isError: true, content:[{type:"text",text}] }` 返回并附 `nextStep`。
- 入口：`node mcp.js`、`lichtblick-ai-mcp`，或 CLI 的 `lichtblick-ai mcp`。
- 打包：根 `ai:build` 同时产出 `dist/cli.js` 与 `dist/mcp.js`，并复制进 `dist/lichtblick-ai/`。
- 已验证：无桌面实例时调用 `lichtblick_get_capabilities` 返回 `BRIDGE_NOT_READY`，不会把传输失败伪装成工具成功。

### 2.12 遗留应用内 AI 侧栏（已从添加列表隐藏）

`packages/suite-base/src/panels/AiControl/index.tsx` 实现内建面板 `AiControl`。该面板现标记为 `hideFromPanelList`，不会出现在添加面板列表；保留 `getPanelByType("AiControl")` 加载能力以支持已有布局：

- 模型提供方在面板顶部配置（OpenAI 兼容 `baseUrl` / `model` / `apiKey`），存入 panel state；未配置时禁用提问并提示。
- 工具来自 `window.__lichtblickAIControl.listTools()`（同一 capability registry 的只读 `implemented` 能力，工具名做 `.`→`_` 映射），通过 OpenAI 兼容的 `chat/completions` function-calling 循环调用；每次工具调用经 `window.__lichtblickAIControl.call(capability, input)` 走同一 `executeCapability`。
- Agent 循环最多 6 步，展示工具调用顺序、参数、状态与截断后的结果；支持停止（AbortController）与多轮上下文（保留最近 20 条）。
- 证据可跳转：结果里的 `EvidenceRef`（`evidence` 数组，或从 `samples`/`lastEventTime` 推导）渲染为可点击项，时间调用 legacy `/playback/seek` 定位录制时刻，topic 调用 `topic.schema` 复核字段。
- 布局写入仍走审查闭环：`生成布局计划` 先 `layout.plan` + `layout.diff` 展示差异，用户点“应用”才以内部确认调用 `layout.apply-plan`，点“拒绝”不改工作区；模型本身只有只读工具。外部 CLI 还需回传服务端的计划 receipt。
- 数据范围提示只发送有界摘要/元数据，二进制不上传；会话“清空”不清布局。
- i18n key 在 `packages/suite-base/src/i18n/{en,zh-CN}/panels.ts`；不再提供应用内面板的用户操作说明。
- 已知限制：跨数据源切换目前依赖用户清空会话，尚未自动失效。

### 2.13 输入校验与资源上限一致性

- `packages/lichtblick-ai-contracts/src/validateJsonSchema.ts` 提供 draft-07 子集校验器（type/required/enum/minimum/maximum/minLength/maxLength/items/properties/additionalProperties，忽略 `$ref`）。`executeCapability` 在调用 handler 前按 descriptor 的 `inputSchema` 校验，CLI、MCP、应用内三条入口共享同一运行时边界；不通过返回 `INVALID_REQUEST` 并附 `problems`。
- `topic.sample` / `topic.latest` / `topic.query-range` 的 `maxDepth` 现在严格以 manifest 的 `maxSchemaDepth` 为上界（默认 3），不再放宽到 5；schema 读取同理。声明的资源上限与实际行为一致。

## 三、API 端点参考

### 3.1 查询类

#### `GET /health`

健康检查，会额外返回当前窗口和 AI bridge 是否真正就绪。

```json
// 响应
{
  "ok": true,
  "data": {
    "bridgeReady": true,
    "hasWindow": true,
    "windowCount": 1
  }
}
```

#### `POST /status`

返回当前运行状态。

**响应：**

```json
{
  "ok": true,
  "data": {
    "currentLayout": { "id": "...", "name": "Drive", "loading": false },
    "selectedPanelIds": ["3D!drive3d", "Plot!nmopwr"],
    "layoutCount": 5,
    "isBusy": false,
    "source": { "currentSourceId": "rosbridge-websocket", "presence": "PRESENT", "topicCount": 42 },
    "playback": { "presence": "PRESENT", "activeData": { "isPlaying": false, "speed": 1 } },
    "workspace": { "sidebars": { "left": { "open": true, "item": "layouts" } } }
  }
}
```

#### `POST /topics`

返回当前数据源的全部 topic。

**响应：**

```json
{
  "ok": true,
  "data": [
    { "name": "/pnc/control.speed", "schemaName": "std_msgs/Float64" },
    { "name": "/perception/em/obstacles", "schemaName": "..." }
  ]
}
```

#### `POST /topic/describe`

在 `topic schema` 的基础上，额外返回：

- 语义分类（如 `image` / `spatial` / `control` / `diagnostic`）
- 推荐 panel type
- 推断理由

这是一个启发式解释层，目的是帮助 AI 更快理解原始 proto/topic 的用途，而不是替代严格的 schema 定义。

#### `POST /layouts`

返回所有已保存的布局列表。

**响应：**

```json
{
  "ok": true,
  "data": [{ "id": "...", "name": "Drive", "permission": "CREATOR_WRITE", "edited": false }]
}
```

#### `POST /inspect`

返回当前布局探查信息（选中面板、面板目录、数据源）。

**响应：**

```json
{
  "ok": true,
  "data": {
    "selectedPanelIds": ["3D!drive3d"],
    "panels": [
      { "type": "3D", "title": "3D Panel", "description": "..." },
      { "type": "Plot", "title": "Plot", "description": "..." }
    ],
    "dataSource": {
      "playerId": "rosbag",
      "topics": 42,
      "capabilities": ["playback", "seek"]
    }
  }
}
```

#### `POST /capabilities`

返回当前 build 已实现的 AI 控制端点、面板类型和数据源 id。

#### `POST /sources`

返回当前桌面 build 注册的全部数据源，包括：

- `id` / `legacyIds`
- `type`（`file` / `connection` / `sample`）
- `displayName` / `description`
- `supportedFileTypes`
- `formConfig.fields`

#### `POST /source/status`

返回当前激活的数据源状态，重点给 AI 一个“切换后是否真的生效”的判据，包括：

- `currentSourceId`
- `source`（匹配到的 source descriptor）
- `presence`
- `playerId` / `playerName`
- `profile`
- `urlState`
- `topicCount`
- `topicsPreview`
- `capabilities`
- `alerts`

这个端点和 `/sources` 的区别是：

- `/sources` 说明“当前 build 能选什么”
- `/source/status` 说明“当前实例 正在用什么、连得怎么样”

#### `POST /source/schema`

按 `sourceId` 返回某个数据源的完整元信息和参数字段定义。

#### `POST /source/connect`

直接通过 `PlayerSelection.selectSource()` 发起连接型数据源切换。

**请求示例：**

```json
{
  "sourceId": "rosbridge-websocket",
  "params": {
    "url": "ws://localhost:9090"
  }
}
```

执行前会先根据 `formConfig.fields[].validate` 做一次参数校验，避免 AI 直接发出明显非法的 URL。

成功后响应会附带最新 `status` 快照，便于 AI 继续判断后续是否要：

1. 等待 topics 出现
2. 创建 panel
3. 打开数据源对话框辅助用户处理异常

结合 CLI workflow，AI 可以把以下动作作为一段原子化排障流程执行：

1. `source status`
2. `source connect`
3. `topic describe`
4. `panel create-for-topic`
5. `panel settings-set`
6. `playback seek`
7. `workspace sidebar`

#### `POST /desktop/open-files`

直接在主进程复用 Electron 的原生 open-file 链路，将文件路径注入隐藏 `<input>`，由 `Workspace`
现有的 `useElectronFilesToOpen() -> useHandleFiles()` 流程继续处理。

**请求示例：**

```json
{
  "paths": ["/data/demo.mcap", "/data/demo2.mcap"]
}
```

这条链路不会新造文件解析逻辑：

1. 主进程 `injectFilesToOpen()` 用 debugger API 设置 `<input type="file">`
2. 渲染进程 `useElectronFilesToOpen()` 监听文件变化
3. `useHandleFiles()` 根据扩展名选择已有 file source 或 layout/extension 导入逻辑

#### `POST /playback/status`

返回当前 player 的会话状态，包括：

- `presence`
- `playerId` / `name`
- `capabilities`
- `activeData`（`currentTime` / `startTime` / `endTime` / `isPlaying` / `speed` / `topics` 等）
- `alerts`
- `subscriptions`

#### `POST /playback/play`

调用 `MessagePipelineContext.startPlayback()`

#### `POST /playback/pause`

调用 `MessagePipelineContext.pausePlayback()`

#### `POST /playback/seek`

调用 `MessagePipelineContext.seekPlayback(time)`

支持两种时间输入：

```json
{ "time": 12.5 }
{ "time": { "sec": 12, "nsec": 500000000 } }
```

#### `POST /playback/play-until`

调用 `MessagePipelineContext.playUntil(time)`，适合逐段推进排障。

#### `POST /playback/speed`

调用 `MessagePipelineContext.setPlaybackSpeed(speed)`。

#### `POST /workspace/state`

返回当前工作区 UI 状态：

- `dialogs`
- `sidebars`
- `playbackControls.repeat`
- `playbackControls.syncInstances`

#### `POST /workspace/sidebar`

通过 `useWorkspaceActions().sidebarActions` 控制左右侧边栏的：

- `open`
- `item`
- `size`

#### `POST /workspace/dialog`

通过 `useWorkspaceActions().dialogActions` 控制：

- `dataSource` dialog
- `preferences` dialog

#### `POST /workspace/open-panel-settings`

调用 `openPanelSettings()`，让 AI 将焦点切到当前 panel 设置侧边栏。

#### `POST /workspace/open-layout-browser`

调用 `openLayoutBrowser()`，让 AI 将焦点切到布局浏览器。

### 3.2 布局数据读写

#### `POST /layout/data`

获取当前完整 `LayoutData`。

**响应：**

```json
{
  "ok": true,
  "data": {
    "configById": {
      "3D!drive3d": {
        "cameraState": { "perspective": true, "distance": 215, ... },
        "followMode": "follow-pose",
        "fixedFrame": "vehicle",
        "topics": { "/perception/em/obstacles": { "visible": true } },
        "transforms": {},
        "layers": { "egoVehicle": { "visible": true, ... } }
      },
      "Plot!nmopwr": {
        "paths": [{ "timestampMethod": "receiveTime", "value": "/cpu_resmon.sys_master_cpu_usage", "enabled": true }],
        "isSynced": true,
        "xAxisVal": "timestamp"
      }
    },
    "layout": {
      "first": "3D!drive3d",
      "second": "Plot!nmopwr",
      "direction": "row",
      "splitPercentage": 66.56
    },
    "globalVariables": {},
    "playbackConfig": { "speed": 1 },
    "userNodes": {},
    "version": 19
  }
}
```

`layout` 字段是 `MosaicNode<string>`，有两种形态：

- **叶子节点**：字符串 `"PanelType!panelId"`
- **分割节点**：`{ first, second, direction: "row"|"column", splitPercentage: number }`

#### `POST /layout/import`

导入完整 `LayoutData`（如 `autodrive-layouts.json` 的内容）。

**请求体：** 完整的 `LayoutData` JSON（同 `/layout/data` 响应格式）。

**内部执行顺序：**

1. `savePanelConfigs` — 写入所有面板配置（configById），`override: true`
2. `changePanelLayout` — 设置布局树结构
3. `overwriteGlobalVariables` — 覆盖全局变量
4. `setPlaybackConfig` — 设置回放速度
5. `setUserScripts` — 设置用户脚本

**响应：**

```json
{
  "ok": true,
  "data": { "imported": true, "panelCount": 15 }
}
```

#### `POST /layout/apply`

切换到指定布局。

**请求：** `{ "layoutId": "..." }`
**响应：** `{ "layoutId": "..." }`

#### `POST /layout/create`

将当前布局另存为新的持久化布局。

**请求：** `{ "name": "My Debug Layout" }`
**响应：** `{ "layoutId": "...", "name": "My Debug Layout" }`

### 3.3 Panel 操作

#### `POST /panel/add`

添加一个面板到当前布局。

**请求：** `{ "type": "Plot", "config": { "paths": [...] } }`
**响应：** `{ "panelId": "Plot!abc123", "type": "Plot" }`

面板 ID 格式：`{PanelType}!{random36}`，由 `getPanelIdForType` 生成。

#### `POST /panel/remove`

从当前布局中移除面板。

**请求：** `{ "panelId": "Plot!abc123" }`

内部实现：递归遍历 Mosaic 布局树找到面板路径，调用 `closePanel`。

**响应：** `{ "removed": "Plot!abc123" }`

#### `POST /panel/config`

读取或设置面板配置。省略 `config` 字段为 GET，传入为 SET。

**GET 请求：** `{ "panelId": "Plot!abc123" }`
**GET 响应：** `{ "panelId": "Plot!abc123", "config": { "paths": [...], ... }, "type": "Plot" }`

**SET 请求：** `{ "panelId": "Plot!abc123", "config": { "isSynced": false } }`
**SET 响应：** `{ "panelId": "Plot!abc123", "config": { ...合并后的完整配置... } }`

SET 时执行 `merge(existingConfig, newConfig)`，然后 `savePanelConfigs({ override: true })`。

#### `POST /panel/schema`

返回某个 panel type 的类型级元信息：

- `title`
- `description`
- `defaultConfig`
- `templateConfig`（AI Control 自己的快速创建模板，如存在）

这解决的是“这个 panel 大概有哪些默认配置块”。

#### `POST /panel/describe`

返回某个已打开 panel 实例的：

- 类型级元信息
- 当前完整 config
- `hasLiveSettingsTree`
- `settingsTree`

其中 `settingsTree` 直接复用 `PanelSettings` 页面的构造逻辑：

1. 从 `PanelStateStore.settingsTrees[panelId]` 读取该实例发布的 live tree
2. 结合 `ExtensionCatalog.panelSettings`
3. 结合当前 `MessagePipelineContext`
4. 通过 `components/PanelSettings/buildSettingsTree()` 得到最终树

这解决的是“当前这个实例到底还能调什么”。

#### `POST /panel/settings-fields`

将 live settings tree 展平成一组更适合 AI 消费的字段描述，每项至少包含：

- `path`
- `pathString`
- `label`
- `input`
- `value`
- `readonly`
- `disabled`
- `options`

这解决的是“从 settings tree 里找出哪些字段能直接写，以及应该按什么路径写”。

#### `POST /panel/settings-set`

将一次字段写入转换成标准的 settings-tree `update` 动作，然后交给该 panel 的
`settingsTree.actionHandler`。

**请求示例：**

```json
{
  "panelId": "Plot!abc123",
  "path": ["general", "showLegend"],
  "value": true
}
```

可选 `input` 字段允许调用方显式声明输入类型，避免布尔/枚举/数字字段在推断时出错。

#### `POST /panel/settings-action`

将 action 直接交给该 panel 实例发布出来的 `settingsTree.actionHandler`。

这不是简单改 JSON，而是复用 panel 自己已经支持的设置语义。对于复杂 panel
（如 Plot、3D、RawMessages、DiagnosticSummary 等），AI 可以沿着 settings tree
发出 update / perform / reorder 等动作，而不是盲猜配置字段。

推荐执行顺序：

1. `panel describe` 或 `panel settings-fields`
2. 普通字段修改优先用 `panel settings-set`
3. 只有遇到 add/remove/reorder/custom action 时才退回 `panel settings-action`

#### `POST /panel/select`

设置当前选中的 panel id 列表，对后续 `panel settings`、`workspace open-panel-settings`
等动作有帮助。

### 3.4 模板与自动布局（核心）

#### `POST /panel/templates`

返回全部 26 种面板的默认配置模板及 topic 推断规则。

```json
{
  "ok": true,
  "data": {
    "templates": {
      "3D": { "cameraState": {...}, "followMode": "follow-pose", ... },
      "Plot": { "paths": [...], "isSynced": true, ... },
      "Image": { "cameraState": {...}, "imageMode": {}, ... },
      ...
    },
    "typeHints": {
      "image": "Image", "camera": "Image", "speed": "Plot",
      "pointcloud": "3D", "lidar": "3D", "steering": "Plot", ...
    }
  }
}
```

#### `POST /panel/create-for-topic`

根据 topic 自动创建面板。核心流程：

```
topicName → guessPanelType(topicName) → 选择模板
                                       → buildDefaultConfig(type, topic, overrides)
                                       → addPanel(id, config)
```

**请求：** `{ "topic": "/pnc/control.speed" }`
**响应：**

```json
{
  "ok": true,
  "data": {
    "panelId": "Plot!xyz789",
    "type": "Plot",
    "topic": "/pnc/control.speed",
    "config": { "paths": [{ "value": "/pnc/control.speed", ... }], ... }
  }
}
```

可指定面板类型覆盖推断：`{ "topic": "/pnc/control.speed", "type": "Gauge" }`

#### `POST /layout/quick-create`

一步创建完整布局。核心流程：

```
panelDefs[] → for each: buildDefaultConfig + getPanelIdForType
            → buildLayoutTree(panelIds, direction)
            → savePanelConfigs + changePanelLayout
            → saveNewLayout + setSelectedLayoutId
```

**请求：**

```json
{
  "name": "前视+速度",
  "panels": [
    { "type": "Image", "topic": "/cam/front" },
    { "topic": "/pnc/control.speed" },
    { "topic": "/pnc/control.decelerate" }
  ],
  "direction": "column"
}
```

**响应：**

```json
{
  "ok": true,
  "data": {
    "layoutId": "...",
    "name": "前视+速度",
    "panelCount": 3,
    "panels": [
      { "id": "Image!abc", "type": "Image" },
      { "id": "Plot!def", "type": "Plot" },
      { "id": "Plot!ghi", "type": "Plot" }
    ]
  }
}
```

## 四、模板系统

### 4.1 设计思路

`autodrive-layouts.json` 中每种面板类型都有特定的配置模式。例如 3D 面板有 `cameraState`/`followMode`/`fixedFrame`/`topics`/`transforms`/`layers`，Plot 面板有 `paths`/`isSynced`/`xAxisVal`。这些模式被提取为 `DEFAULT_*_CONFIG` 常量，形成 `PANEL_TEMPLATES` 映射。

### 4.2 模板定义

全部 26 种面板类型都有模板，分为三类：

**有完整配置模板的（12 种）：** 3D、Image、Plot、Table、DynamicCharts、Tab、Gauge、Indicator、RawMessages、RawMessagesVirtual、RosOut、StateTransitions、Publish、PieChart、DiagnosticStatusPanel、DiagnosticSummary、Teleop、Parameters

**无 topic 配置的（8 种）：** SourceInfo、PlaybackPerformance、TopicGraph、BMap、CallService、GlobalVariableSliderPanel、NodePlayground、map

### 4.3 topic 推断

`guessPanelType(topicName)` 按优先级匹配：

1. **摄像头**：`/image|compressed|camera|h265|h264|mjpeg|raw_image/` → `Image`
2. **点云/激光雷达**：`/pointcloud|points_raw|lidar|sonar/` → `3D`
3. **毫米波雷达**：`/radar/`（非 diagnostic）→ `3D`
4. **调试图表**：`/\.charts$/` → `DynamicCharts`
5. **诊断**：`/\/diagnostics/`（叶子节点无点号）→ `DiagnosticStatusPanel`
6. **错误/故障**：`/error|fault|warning/`（非 debug）→ `Table`
7. **状态机**：`/state|transition|status/`（非 debug）→ `StateTransitions`
8. **日志**：`/rosout|log|diag/` → `RosOut`
9. **默认**：→ `Plot`

### 4.4 配置生成

`buildDefaultConfig(panelType, topicName, overrides?)` 的工作流程：

1. 从 `PANEL_TEMPLATES` 取模板，深拷贝
2. 根据面板类型将 topic 填入正确字段（`topics[topicName]`、`imageMode.imageTopic`、`paths[0].value`、`topicPath`、`path`、`topicToRender` 等）
3. 合并 `overrides`（调用方传入的额外配置）

## 五、布局树构建

`buildLayoutTree(panelIds, direction)` 将面板 ID 列表递归二分构建为 Mosaic 布局树：

```
输入: ["A", "B", "C", "D"], direction="column"
输出:
  {
    first: {
      first: "A",
      second: "B",
      direction: "row",
      splitPercentage: 50
    },
    second: {
      first: "C",
      second: "D",
      direction: "row",
      splitPercentage: 50
    },
    direction: "column",
    splitPercentage: 25
  }
```

每层交替方向（row↔column），确保多面板排列均匀。

## 六、CLI 实现

### 6.1 包结构

```
packages/lichtblick-ai/
  src/
    cli.ts       # CLI 入口，命令解析
    client.ts    # HTTP 客户端，封装所有端点调用
    index.ts     # 类型定义
```

### 6.2 client.ts

每个端点一个函数，统一调用 `request(path, body)`：

```ts
// 所有函数返回 Promise<unknown>
export async function getStatus(): Promise<unknown>
export async function listTopics(): Promise<unknown>
export async function listLayouts(): Promise<unknown>
export async function getLayoutData(): Promise<unknown>
export async function importLayout(layoutData: unknown): Promise<unknown>
export async function createLayout(name: string): Promise<unknown>
export async function applyLayout(layoutId: string): Promise<unknown>
export async function addPanel(type: string, config?: Record<string, unknown>): Promise<unknown>
export async function removePanel(panelId: string): Promise<unknown>
export async function getPanelConfig(panelId: string): Promise<unknown>
export async function setPanelConfig(panelId: string, config: Record<string, unknown>): Promise<unknown>
export async function getPanelTemplates(): Promise<unknown>
export async function createPanelForTopic(topic: string, type?: string, config?: Record<string, unknown>): Promise<unknown>
export async function quickCreateLayout(params: { name?: string; panels: Array<...>; direction?: "row"|"column" }): Promise<unknown>
export async function inspect(): Promise<unknown>
export async function getHealth(): Promise<unknown>
```

**错误处理：** `formatClientError` 将 `ECONNREFUSED` 映射为 `AI_CONTROL_OFFLINE`，其他错误为 `AI_CONTROL_ERROR`。

### 6.3 cli.ts

命令解析基于 `process.argv`，支持以下命令：

```
lichtblick-ai status
lichtblick-ai topics
lichtblick-ai layouts
lichtblick-ai inspect
lichtblick-ai doctor

# 布局
lichtblick-ai layout data
lichtblick-ai layout create <name>
lichtblick-ai layout apply <layoutId>
lichtblick-ai layout import <json | @file.json>
lichtblick-ai layout quick-create <name> <panelsJson> [direction]

# 面板
lichtblick-ai panel add <type> [configJson]
lichtblick-ai panel remove <panelId>
lichtblick-ai panel config <panelId> [configJson]
lichtblick-ai panel templates
lichtblick-ai panel create-for-topic <topic> [type] [configJson]
```

`layout import` 支持 `@file.json` 语法从文件读取 JSON。

## 七、面板模板完整列表

| 面板类型                    | 用途             | 关键配置字段                                                                       | topic 填入方式                       |
| --------------------------- | ---------------- | ---------------------------------------------------------------------------------- | ------------------------------------ |
| `3D`                        | 3D 场景可视化    | cameraState, followMode, fixedFrame, topics, transforms, layers, followTf          | `topics[topicName] = {visible:true}` |
| `Image`                     | 摄像头图像       | cameraState, followMode, imageMode                                                 | `imageMode.imageTopic`               |
| `Plot`                      | 数值时序曲线     | paths[{value, enabled, label, showLine}], isSynced, xAxisVal, lichtblickPanelTitle | `paths[0].value` + title             |
| `Table`                     | 表格数据         | topicPath                                                                          | `topicPath`                          |
| `DynamicCharts`             | 动态调试图表     | topicPath, chartHeight, maxChartsPerRow, showPolygons                              | `topicPath`                          |
| `Tab`                       | Tab 容器         | activeTabIdx, tabs[{title, layout}]                                                | —                                    |
| `Gauge`                     | 仪表盘（单值）   | path, minValue, maxValue, colorMap, colorMode                                      | `path`                               |
| `Indicator`                 | 布尔状态指示     | path, style, rules, fallbackColor, fallbackLabel                                   | `path`                               |
| `RawMessages`               | 原始消息查看     | topicPath, diffEnabled, diffMethod, diffTopicPath                                  | `topicPath`                          |
| `RawMessagesVirtual`        | 虚拟滚动原始消息 | 同 RawMessages                                                                     | `topicPath`                          |
| `RosOut`                    | 日志查看         | searchTerms, minLogLevel                                                           | —                                    |
| `StateTransitions`          | 状态机监控       | paths[{value, enabled, label}], isSynced                                           | `paths[0].value`                     |
| `Publish`                   | 消息发布         | topicName, datatype, buttonText, value                                             | `topicName`                          |
| `PieChart`                  | 饼图分布         | topic, field                                                                       | `topic`                              |
| `DiagnosticStatusPanel`     | 诊断状态面板     | topicToRender                                                                      | `topicToRender`                      |
| `DiagnosticSummary`         | 诊断摘要         | topicToRender                                                                      | `topicToRender`                      |
| `Teleop`                    | 远程操控         | topic, publishTopic                                                                | `topic`                              |
| `Parameters`                | ROS 参数         | parameters                                                                         | —                                    |
| `SourceInfo`                | 数据源信息       | —                                                                                  | —                                    |
| `PlaybackPerformance`       | 回放性能         | —                                                                                  | —                                    |
| `TopicGraph`                | Topic 拓扑图     | —                                                                                  | —                                    |
| `BMap`                      | 百度地图         | —                                                                                  | —                                    |
| `CallService`               | 服务调用         | —                                                                                  | —                                    |
| `GlobalVariableSliderPanel` | 全局变量滑块     | —                                                                                  | —                                    |
| `NodePlayground`            | 脚本节点         | —                                                                                  | —                                    |
| `map`                       | 地图             | —                                                                                  | —                                    |

## 八、数据流

### 8.1 单面板创建流程

```
用户输入 "show /pnc/control.speed"
  │
  ▼
CLI: panel create-for-topic /pnc/control.speed
  │
  ▼
client.ts: createPanelForTopic("/pnc/control.speed")
  │  POST /panel/create-for-topic { "topic": "/pnc/control.speed" }
  ▼
aiControl.ts: invokeRenderer({ path: "/panel/create-for-topic", ... })
  │  structured IPC request/response
  ▼
AIControlBridge.tsx:
  1. guessPanelType("/pnc/control.speed") → "Plot"
  2. buildDefaultConfig("Plot", "/pnc/control.speed", undefined)
     → 深拷贝 DEFAULT_PLOT_CONFIG
     → 填充 paths[0].value = "/pnc/control.speed"
     → 填充 lichtblickPanelTitle = "control.speed"
  3. getPanelIdForType("Plot") → "Plot!random36"
  4. actions.addPanel({ id, config })
  │
  ▼
CurrentLayoutProvider: 执行 ADD_PANEL action → 更新 state
  │
  ▼
React 重新渲染 → 新 Plot 面板出现在 UI 中
```

### 8.2 布局创建流程

```
用户输入 "创建调试布局: 前摄像头 + 速度 + 减速度"
  │
  ▼
CLI: layout quick-create "调试布局" '[{"type":"Image","topic":"/cam/front"},{"topic":"/pnc/control.speed"},{"topic":"/pnc/control.decelerate"}]'
  │
  ▼
AIControlBridge.tsx:
  1. 遍历 panelDefs:
     - Image: buildDefaultConfig("Image", "/cam/front") → configById["Image!xxx"]
     - Plot:  buildDefaultConfig("Plot", "/pnc/control.speed") → configById["Plot!yyy"]
     - Plot:  buildDefaultConfig("Plot", "/pnc/control.decelerate") → configById["Plot!zzz"]
  2. buildLayoutTree(["Image!xxx", "Plot!yyy", "Plot!zzz"], "column")
     → { first: "Image!xxx", second: { first: "Plot!yyy", second: "Plot!zzz", direction: "column", splitPercentage: 50 }, direction: "column", splitPercentage: 33 }
  3. actions.savePanelConfigs({ configs })  — 写入所有面板配置
  4. actions.changePanelLayout({ layout })   — 设置布局树
  5. layoutManager.saveNewLayout({ name, data })  — 持久化
  6. actions.setSelectedLayoutId(layout.id)  — 切换到新布局
  │
  ▼
React 重新渲染 → 三个面板按布局树排列显示
```

### 8.3 导入 autodrive-layouts.json 流程

```
用户: layout import @autodrive-layouts.json
  │
  ▼
CLI: 读取文件 → JSON.parse → importLayout(data)
  │
  ▼
AIControlBridge.tsx:
  1. savePanelConfigs({ configs: Object.entries(configById).map(...) })
     — 逐个写入所有面板配置，override: true
  2. changePanelLayout({ layout }) — 设置完整布局树
  3. overwriteGlobalVariables(globalVariables)
  4. setPlaybackConfig(playbackConfig)
  5. setUserScripts(userNodes)
```

## 九、错误处理

### 9.1 渲染进程错误

AIControlBridge 中所有错误通过 `throw new Error(...)` 抛出，被 `aiControl.ts` 的 try-catch 捕获，转换为：

```json
{ "ok": false, "error": "具体错误信息" }
```

### 9.2 CLI 错误

`formatClientError` 提供两层错误码：

- `ECONNREFUSED` → `AI_CONTROL_OFFLINE`：Lichtblick 未运行或 AI Control 服务未启动
- 其他 → `AI_CONTROL_ERROR`：业务错误

### 9.3 常见错误

| 错误信息                                        | 原因                                                                                    | 解决                                                                                     |
| ----------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `AI control bridge is not ready`                | AIControlBridge 组件未挂载                                                              | 等待 Lichtblick 完全加载                                                                 |
| `A PanelCatalogContext provider is required`    | AIControlBridge 被渲染在 PanelCatalogProvider 之外                                      | 确保 App.tsx 中 `{children}` 在 `<PanelCatalogProvider>` 内部                            |
| `useGuaranteedContext got null for contextType` | AIControlBridge 被渲染在 `WorkspaceContextProvider` 或 `PanelStateContextProvider` 之外 | 确保 `{children}` 最终作为 `<Workspace>` 的 children 渲染，而不是仅与 `<Workspace>` 同级 |
| `No current layout data available`              | 当前没有选中布局                                                                        | 先创建或切换布局                                                                         |
| `Missing layoutId`                              | 请求缺少 layoutId                                                                       | 使用 `/layouts` 获取可用 ID                                                              |
| `Panel xxx not found in layout`                 | 面板 ID 不存在于当前布局中                                                              | 使用 `/inspect` 确认面板 ID                                                              |

## 十、已知坑

1. **panel 订阅不是布局文件的直接字段**：panel 内实际订阅由 message pipeline 根据 panel config 间接驱动，修改 config 后订阅可能有延迟
2. **layout 变更和 panel 内部状态一致性**：`/layout/import` 按 configById → layout 顺序执行，先写配置再改树结构，避免"布局已变但订阅没变"
3. **多窗口场景**：主进程不再取 `getFocusedWindow()`；请求通过实例会话绑定，并按 webContents id 稳定选择目标窗口。未来若需要用户逐窗口控制，应在会话契约中增加显式 window id。
4. **能力协商缺失**：CLI 命令不检查 Lichtblick 版本，旧版本可能不支持某些端点
5. **`/layout/import` 幂等性**：重复导入同一 layout 会覆盖当前状态，但不会自动保存为持久化布局（需额外调用 `/layout/create`）
6. **`buildLayoutTree` 简单二分**：不优化面板尺寸，复杂布局需手动通过 `/layout/import` 指定完整布局树
7. **`guessPanelType` 启发式匹配**：可能误判，可通过 `type` 参数覆盖
8. **Provider 层级依赖**：`AIControlBridge` 依赖 `PanelCatalogProvider`、`CurrentLayoutProvider`、`LayoutManagerProvider`、`WorkspaceContextProvider`、`PanelStateContextProvider` 等 context。它作为 `<App>` 的 children 注入，但必须最终落在 `<Workspace>` 内部。如果后续重构 App.tsx / Workspace.tsx 的层级，务必确保 `{children}` 仍在这些 Provider 的包裹范围内

## 十一、维护要点

1. **新增面板类型**：在 `PANEL_TEMPLATES` 中添加 `DEFAULT_*_CONFIG`，在 `buildDefaultConfig` 的 switch 中添加 topic 填入逻辑，在 `guessPanelType` 中添加推断规则
2. **新增端点**：在 `AIControlBridge.tsx` 的 switch 中添加 case，在 `client.ts` 中添加对应函数，在 `cli.ts` 中添加命令
3. **模板配置变更**：如果 `autodrive-layouts.json` 的配置模式有变，同步更新 `DEFAULT_*_CONFIG`
4. **文档同步**：任何 API 变更必须同步更新本文档的"API 端点参考"和"面板模板完整列表"章节
5. **端口冲突**：如果 52631 被占用，通过 `LICHTBLICK_AI_PORT` 环境变量调整

## 十二、分发

### 12.1 构建

CLI 使用 esbuild 打包为单文件，已集成到根 `package.json` 的 `desktop:build:dev` / `desktop:build:prod` 流程中：

```bash
# 单独构建 CLI
yarn ai:build

# 输出
packages/lichtblick-ai/dist/cli.js   # 9KB, 单文件, 含 shebang
```

构建参数：

- 入口：`packages/lichtblick-ai/src/cli.ts`
- 格式：CJS（CommonJS），`--platform=node`
- 所有依赖（`@lichtblick/log`、`http`）全部 bundle 进单文件
- 头部添加 `#!/usr/bin/env node`，支持直接执行

### 12.2 随 .deb 安装

electron-builder 配置（`electronBuilderConfig.js`）通过 `extraResources` 将以下内容打包进 deb：

```
/opt/LichtblickDev/resources/lichtblick-ai.js
/opt/LichtblickDev/resources/lichtblick-ai/
  ├── cli.js
  ├── README.md
  ├── SKILL.md
  ├── skill.md
  ├── agents/openai.yaml
  └── workflows/*.json
```

`postinst` 脚本自动创建 symlink：

```bash
/usr/bin/lichtblick-ai → /opt/LichtblickDev/resources/lichtblick-ai.js
```

`prerm` 脚本在卸载时清理 symlink。

这意味着安装后的机器上，AI 或用户不必回仓库找说明，直接查看安装目录下的：

- `resources/lichtblick-ai/README.md`
- `resources/lichtblick-ai/SKILL.md`
- `resources/lichtblick-ai/skill.md`
- `resources/lichtblick-ai/agents/openai.yaml`
- `resources/lichtblick-ai/workflows/*.json`

### 12.3 安装前静态验收

```bash
yarn ai:build
yarn ai:check-distribution
```

检查会确认 CLI、MCP、Skill、README、现代 MCP discovery 和生成 manifest 都进入分发目录。当前 macOS 主机已通过桌面生产构建和该静态检查；`.deb` 需要 Linux 构建机或完整的 Linux Electron 归档，不能在本机现有的 manifest-only 目录上完成。

### 十三、结构化桥接与外部写入确认

- preload 暴露 `addAIControlRequestListener` / `sendAIControlResponse` 白名单接口；主进程通过 IPC 传输结构化对象，不再把外部请求拼接到 `executeJavaScript` 字符串中。
- 会话文件包含 `instanceId`。新 CLI 将实例 ID 与 token 一起发送；服务关闭时只清理仍属于当前 token 的会话文件。
- 外部 `layout.plan` 响应由主进程附加短期 `planId` 与 `confirmationToken`，主进程在 `layout.apply-plan` 前校验计划内容哈希、token 和有效期。遗留面板若由已有布局加载，其确认仍走内部路径。

### 12.3 使用方式

安装 .deb 后直接使用：

```bash
# 健康检查
lichtblick-ai doctor

# 查看当前状态
lichtblick-ai status

# 列出所有 topic（需先打开数据源）
lichtblick-ai topics

# 查看 topic schema 结构
lichtblick-ai topic schema /pnc/control.speed

# 列出布局
lichtblick-ai layouts

# 探查当前面板和数据源
lichtblick-ai inspect

# 根据 topic 自动创建面板
lichtblick-ai panel create-for-topic /pnc/control.speed

# 快速创建布局
lichtblick-ai layout quick-create "调试布局" '[{"type":"Image","topic":"/cam/front"},{"topic":"/pnc/control.speed"}]'

# 导出/导入布局
lichtblick-ai layout data > layout-backup.json
lichtblick-ai layout import @layout-backup.json
```

AI 工具（Claude Code、Cursor、Cline 等）可直接通过 shell exec 调用上述命令。
