# AI Control - Capability 契约与迁移矩阵

> 技术实现见 [README.md](./README.md)，任务书见 [development-plan.md](./development-plan.md)，实现细节见 [impl.md](./impl.md)

本文记录原 `feat/ai_sdk` 开发计划中任务 A 的交付物，是「旧路由 / CLI 命令 → capability ID」的历史迁移基线。下表中的“任务 B/C/E/G”沿用原计划代号；新的完整 AI 能力任务包和验收顺序见 [development-plan.md](./development-plan.md)。后续每迁移一项能力，需同步更新本表的真实状态。

## 1. 契约分层

| 层 | 位置 | 职责 |
|---|---|---|
| 契约 | `packages/lichtblick-ai-contracts/src/registry.ts` | capability ID、版本、风险、schema、错误码、资源上限、transport 映射 |
| 只读 adapter | `packages/suite-desktop/src/renderer/aiControlCapabilities.ts` | 把运行时状态投影成契约类型；导出 `HANDLED_CAPABILITY_IDS` |
| 运行时桥 | `packages/suite-desktop/src/renderer/AIControlBridge.tsx` | 提供 adapter 依赖；保留旧路由 |
| 传输 | `packages/suite-desktop/src/main/aiControl.ts` | 本机 HTTP → Renderer；`POST /rpc` 走契约 envelope |
| 客户端 | `packages/lichtblick-ai/` | CLI；`runCapabilityWithFallback` 协商契约，失败回退旧路由 |

- `capabilities` 返回的 `capabilities` 字段只包含 `status: "implemented"` 的能力（`implementedCapabilityVersions()`）。
- `planned` 能力不会进入可调用 manifest；调用会返回 `NOT_IMPLEMENTED`。
- 每个 descriptor 必须声明 `errorCodes`；错误码自带 `retryable`（见 `isRetryableByDefault`）。

## 2. 静态校验

`packages/lichtblick-ai-contracts/scripts/generate-reference.ts` 在生成 `generated/capabilities.json`
与 `generated/api-reference.md` 时校验：

1. capability ID 唯一、`version >= 1`、`summary`/`documentation` 非空。
2. 必须同时声明 input/output schema；`errorCodes` 非空。
3. `implemented` 必须声明 `transports.httpPath`、`cliCommand`、`mcpTool`。
4. `planned` 不得出现在 `implementedCapabilityVersions()`；`implemented` 必须出现。
5. 同一旧 HTTP 路由不得映射到多个 capability。
6. 非 read 能力必须有非空 input schema；destructive 不得为 `safe`；high risk 必须 `requiresConfirmation`。

生成命令：`cd packages/lichtblick-ai-contracts && yarn generate`。

## 3. 迁移矩阵

状态含义：`implemented` = 已通过 `/rpc` 提供且进入 manifest；`planned` = 已声明 schema，尚未实现；
`legacy-only` = 仅有旧 HTTP 路由 / CLI 命令，尚未纳入契约，仍需在后续包中归位。

| 旧 HTTP 路由 | 旧 CLI 命令 | capability ID | 状态 | mode/risk | 目标 source |
|---|---|---|---|---|---|
| `/capabilities` | `capabilities` / `call capabilities` | `capabilities` | implemented | read/safe | aiControlCapabilities.ts |
| `/status` | `status` | `app.status` | implemented | read/safe | aiControlCapabilities.ts |
| `/sources` | `sources` | `data-source.list` | implemented | read/safe | aiControlCapabilities.ts |
| `/source/status` | `source status` | `data-source.status` | implemented | read/safe | aiControlCapabilities.ts |
| `/topics` | `topics` / `topic list` | `topic.list` | implemented | read/safe | aiControlCapabilities.ts |
| `/topic/schema` | `topic schema` | `topic.schema` | implemented | read/safe | aiControlCapabilities.ts |
| `/playback/status` | `playback status` | `playback.status` | implemented | read/safe | aiControlCapabilities.ts |
| `/source/connect` | `source connect` | `data-source.connect` | planned | write/medium | 任务 B/C adapter |
| `/playback/seek` | `playback seek` | `playback.seek` | planned | write/low | 任务 C adapter |
| `/layout/create` | `layout create` | `layout.create` | planned | write/low | 任务 E adapter |
| `/panel/settings-set` | `panel settings-set` | `panel.settings.set` | planned | write/low | 任务 E adapter |
| `/topic/describe` | `topic describe` | — | legacy-only | read | 任务 C 决定并入 `topic.schema` 或新增 `topic.describe` |
| `/layouts` | `layouts` | — | legacy-only | read | 任务 E → `layout.list` |
| `/layout/data` | `layout data` | — | legacy-only | read | 任务 E → `layout.get` |
| `/layout/import` | `layout import` | — | legacy-only | write/high | 任务 E → `layout.apply-plan`（需权限策略） |
| `/layout/apply` | `layout apply` | — | legacy-only | write/medium | 任务 E → `layout.apply` |
| `/layout/quick-create` | `layout quick-create` | — | legacy-only | write/medium | 任务 E → `layout.plan` + `layout.apply-plan` |
| `/panel/add` | `panel add` | — | legacy-only | write/low | 任务 E → `layout.plan` 的一部分 |
| `/panel/remove` | `panel remove` | — | legacy-only | write/low | 任务 E → `layout.plan` 的一部分 |
| `/panel/config` | `panel config` | — | legacy-only | write/low | 任务 E → `panel.config.set/get` |
| `/panel/schema` | `panel schema` | — | legacy-only | read | 任务 E → `panel.catalog` |
| `/panel/describe` | `panel describe` | — | legacy-only | read | 任务 E → `panel.describe` |
| `/panel/settings-fields` | `panel settings-fields` | — | legacy-only | read | 任务 E → `panel.describe` |
| `/panel/settings-action` | `panel settings-action` | — | legacy-only | write/medium | 任务 E → `panel.settings.action` |
| `/panel/select` | `panel select` | — | legacy-only | write/low | 任务 E → `panel.select` |
| `/panel/templates` | `panel templates` | — | legacy-only | read | 任务 E → `panel.templates` |
| `/panel/create-for-topic` | `panel create-for-topic` | — | legacy-only | write/medium | 任务 E → `layout.plan` |
| `/inspect` | `inspect` | — | legacy-only | read | 任务 E → `panel.catalog` + `data-source.status` |
| `/playback/play` | `playback play` | — | legacy-only | write/low | 任务 C → `playback.control` |
| `/playback/pause` | `playback pause` | — | legacy-only | write/low | 任务 C → `playback.control` |
| `/playback/play-until` | `playback play-until` | — | legacy-only | write/low | 任务 C → `playback.control` |
| `/playback/speed` | `playback speed` | — | legacy-only | write/low | 任务 C → `playback.control` |
| `/workspace/state` | `workspace state` | — | legacy-only | read | 任务 G → `workspace.state` |
| `/workspace/sidebar` | `workspace sidebar` | — | legacy-only | write/low | 任务 G → `workspace.ui` |
| `/workspace/dialog` | `workspace dialog` | — | legacy-only | write/low | 任务 G → `workspace.ui` |
| `/workspace/open-panel-settings` | `workspace open-panel-settings` | — | legacy-only | write/low | 任务 G → `workspace.ui` |
| `/workspace/open-layout-browser` | `workspace open-layout-browser` | — | legacy-only | write/low | 任务 G → `workspace.ui` |
| `/source/schema` | `source schema` | — | legacy-only | read | 任务 C → 并入 `data-source.status` 或新增 `data-source.schema` |
| `/desktop/open-files` | `open` | — | legacy-only | write/medium | 任务 B → `desktop.open-files` |
| `/health` (GET) | `doctor` | — | legacy-only | read | 传输层健康检查，不纳入能力契约 |

> `topic.sample`、`topic.latest`、`topic.query-range`、`topic.aggregate`、`diagnostics.visibility.explain`、`layout.plan/validate/diff/apply-plan` 没有旧路由，是任务 C/D/E 新增能力，已在 registry 中以 `implemented` 提供。

## 4. 后续包的约束

- 每迁移一个能力：先把 descriptor 的 `status` 改为 `implemented` 并补 `transports.legacyHttpPaths`/`legacyCliCommands`，再在 `aiControlCapabilities.ts` 增加 handler，最后运行 `yarn generate`。
- 旧路由在迁移期保留；删除旧路由必须在对应能力 `implemented` 且 CLI/MCP 验证通过之后单独进行。
- 新增能力 ID 时同步更新：registry → `generated/` → CLI help → `docs/user-guide/business/extensions/ai-control.md` 的 `ai.capabilities` → 本文矩阵。
- `HANDLED_CAPABILITY_IDS` 与 registry 中 `implemented` 能力的差集必须为空；新的开发计划 A/B 阶段应增加跨包校验脚本。
