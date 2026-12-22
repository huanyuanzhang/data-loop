---
name: lichtblick-ai
description: Control the running Lichtblick desktop app via CLI — query status, manage layouts, create panels, inspect topics. Use when the user wants to interact with, control, query, or automate the Lichtblick visualization app, or mentions lichtblick-ai, panel operations, layout operations, or topic inspection.
---

You are operating the Lichtblick desktop app (robotics visualization & diagnostics tool) via its CLI.

## Locating the CLI

The CLI is bundled alongside this file. Find it relative to this skill file:

```
<skill-directory>/cli.js
```

If you received this skill as a standalone folder, the CLI is at `cli.js` in the same directory. Run it with Node.js:

```bash
node <path-to>/cli.js <command>
```

## Prerequisites

Check if Lichtblick is running:

```bash
node <path-to>/cli.js doctor
```

If it returns an error (connection refused), tell the user to start the Lichtblick desktop app first.

## Capability negotiation

Always run `capabilities` first and act on the returned `capabilities` map. Only capability ids
present in that map are callable; everything else is declared-but-not-implemented and returns
`NOT_IMPLEMENTED`. Do not assume a command works because a workflow template mentions it.

The CLI reads `instanceId` together with the token from the desktop session file. Keep that
binding when selecting a Lichtblick instance; do not try to target a focused window. For external
layout writes, use the `planId` and `confirmationToken` returned by `layout plan` unchanged and
apply the plan before the short confirmation window expires.

## MCP mode

This bundle also ships an MCP stdio server at `mcp.js` next to `cli.js`. MCP clients can launch:

```bash
node <path-to>/mcp.js
```

Tools come from the same capability registry (`tools/list`); only read-only implemented
capabilities are exposed. Use `tools/call` with `{ "name": "...", "arguments": { ... } }`.

## User's Request

$ARGUMENTS

## Available Commands

### Query

| Command | Description |
|---------|-------------|
| `doctor` | Health check — is the app running? |
| `capabilities` | Show implemented AI control endpoints and supported source/panel ids |
| `status` | Current layout name/ID, selected panels, layout count |
| `topics` | List all topics from the current data source (name + schemaName) |
| `topic schema <topicName>` | Get full schema structure of a topic (fields, types, nested messages) |
| `topic describe <topicName>` | Explain a topic's schema, inferred semantics, and suggested panel type |
| `topic sample <topicName> [optionsJson]` | Bounded message samples (limit/maxBytes/maxDepth); binary fields are metadata only |
| `topic latest <topicName>` | Most recent message for a topic |
| `topic query-range <topicName> <rangeJson>` | Bounded recorded time-range query; returns UNSUPPORTED_BY_SOURCE for live-only players |
| `topic aggregate <topicName>` | Event-time quality counts, out-of-order count, interval stats, last message time, staleness |
| `diagnostics visibility-explain <topicName> [fieldPath]` | Explain why a topic/field is not visible (verified reasons vs unverified) |
| `layouts` | List all saved layouts (id, name, permission, edited status) |
| `inspect` | Current state: selected panels, panel catalog (26 types), data source info |
| `sources` | List available desktop data sources and their connect/file capabilities |
| `source status` | Show the currently active data source, connection/presence state, profile, and topic preview |
| `source schema <sourceId>` | Show one data source's parameter schema and metadata |
| `source connect <sourceId> [paramsJson]` | Connect to a live or remote data source directly |
| `open <file...>` | Open one or more local files in the running desktop app |
| `playback status` | Show player presence, playback time range, speed, alerts, subscriptions |
| `playback play/pause` | Start or pause playback |
| `playback seek <timeJson|seconds>` | Seek to an absolute time |
| `playback play-until <timeJson|seconds>` | Advance until a target time |
| `playback speed <number>` | Set playback speed |
| `workspace state` | Show current dialogs, sidebars, and playback toggle state |
| `workspace sidebar <left|right> [paramsJson]` | Open/close or retarget a sidebar |
| `workspace dialog <dataSource|preferences> <open|close> [paramsJson]` | Drive dialogs without UI clicks |
| `workspace open-panel-settings` | Focus the panel settings sidebar |
| `workspace open-layout-browser` | Focus the layout browser sidebar |
| `run <workflowJson\|@file>` | Execute a multi-step workflow in one call for higher-autonomy AI actions |

### Layout Operations

| Command | Description |
|---------|-------------|
| `layout data` | Export full layout data (configById, layout tree, globalVariables, playbackConfig) |
| `layout create <name>` | Save current layout as a new persistent layout |
| `layout apply <layoutId>` | Switch to a different layout |
| `layout import <json \| @file.json>` | Import layout data from JSON string or file |
| `layout quick-create <name> <panelsJson> [direction]` | Create a new layout with auto-configured panels |
| `layout plan <name> <panelsJson> [direction]` | Read-only: build a layout plan with panel rationale and source/layout revisions |
| `layout validate <planJson>` | Read-only: validate a plan (missing topics, unknown types, oversized) |
| `layout diff <planJson>` | Read-only: diff a plan against the current layout (added/removed/changed) |
| `layout apply-plan <planJson> --confirm` | Write: validate + apply a non-stale plan and read back state |

### Panel Operations

| Command | Description |
|---------|-------------|
| `panel add <type> [configJson]` | Add a panel of given type with optional config |
| `panel remove <panelId>` | Remove a panel by ID (format: `Type!randomId`) |
| `panel select <panelId...>` | Select one or more existing panels |
| `panel config <panelId>` | GET panel config (no config arg) or SET (with configJson) |
| `panel schema <type>` | Get default config and type-level metadata for a panel type |
| `panel describe <panelId>` | Get current config plus the live settings tree for a mounted panel |
| `panel settings-fields <panelId>` | Flatten the live settings tree into AI-friendly writable field descriptors |
| `panel settings-set <panelId> <pathJson|string> <valueJson> [input]` | Update one specific settings-tree field by path |
| `panel settings-action <panelId> <actionJson>` | Apply a settings-tree action through the panel's own action handler |
| `panel templates` | Show all 26 panel type templates and type hints |
| `panel create-for-topic <topic> [type] [configJson]` | Auto-create best panel for a topic (auto-detects type) |

## Key Concepts

- **Panel IDs** follow the format `PanelType!randomId` (e.g., `Plot!abc123`)
- **Layout tree** is a Mosaic binary tree: leaf = `"Type!id"`, node = `{first, second, direction, splitPercentage}`
- **Panel types**: 3D, Image, Plot, Table, DynamicCharts, Tab, Gauge, Indicator, RawMessages, RosOut, StateTransitions, Publish, PieChart, DiagnosticStatusPanel, DiagnosticSummary, Teleop, Parameters, BMap, and more
- **Topic auto-detection**: `panel create-for-topic` guesses the best panel type from the topic name (image topics → Image, speed/control → Plot, pointcloud/lidar → 3D, etc.)
- **quick-create panels JSON**: Array of `{type?, topic?, config?}` objects. Type is optional (auto-detected from topic)

## Interpret Guidelines

- For `status`/`layouts`/`inspect`: summarize the key info in natural language
- For `capabilities`/`sources`: tell the user exactly which operations are already implemented
- For `source status`: explain what source is active now, whether it looks connected/ready, and what AI can infer from the profile/topics
- For `topics`: if there are many topics, group by prefix or highlight relevant ones
- For `topic schema`: explain the structure and notable fields
- For `topic describe`: include inferred category, why it was inferred, and which panel type is likely best
- For `source schema`: explain required params, defaults, and example payloads
- For `panel schema`/`panel describe`: distinguish between defaultConfig, current config, and live settings-tree fields
- Prefer `panel settings-fields` + `panel settings-set` for ordinary field edits; use `panel settings-action` only for non-field actions like add/remove/reorder/custom commands
- For `panel settings-action`: explain exactly which action was applied and which panel id it targeted
- For `layout data`: summarize panel count, layout structure, and notable configs
- For write operations (create/apply/import/add/remove): confirm what changed
- For `open`/`source connect`: confirm target path/source id and any params applied
- For playback/workspace commands: confirm the resulting state after the action, not just that the command ran
- Prefer `run` when the user asks for an end-to-end automation flow; include per-step results and stop point if a step failed
- If an error occurs, explain it clearly and suggest next steps
- When the user's request is vague (e.g., "show me what's going on"), start with `status` then `inspect`

## Workflow Format

Use `run` when AI should execute several dependent actions in one shot.

```json
{
  "vars": {
    "sourceId": "rosbridge-websocket",
    "sourceParams": { "url": "ws://localhost:9090" }
  },
  "steps": [
    {
      "id": "checkSource",
      "label": "check source",
      "command": "source status",
      "retryCount": 5,
      "delayMs": 500,
      "expect": { "path": "ok", "equals": true }
    },
    { "id": "connectRosbridge", "label": "connect", "command": "source connect", "args": ["$vars[sourceId]", "$vars[sourceParams]"] },
    { "label": "open layouts", "command": "workspace sidebar", "args": ["left", { "open": true, "item": "layouts" }] }
  ]
}
```

Step fields:

- `vars`: optional top-level variable bag for reusable templates
- `id`: optional stable identifier for later references; use only letters, digits, and `_`
- `command`: required CLI command without the `node cli.js` prefix
- `args`: optional array; objects, arrays, booleans, and numbers are JSON-encoded automatically
- `label`: optional human-friendly step name
- `continueOnError`: optional, default `false`
- `retryCount`: optional retry budget for the same step when command execution or expectation fails
- `delayMs`: optional delay between retries
- `expect`: optional result assertion, e.g. `{ "path": "data.presence", "equals": "PRESENT" }`

Reference syntax:

- `"$vars[topic]"`: use a top-level workflow variable
- `"$vars[sourceParams].url"`: read a nested property from a workflow variable
- `"$steps[createdPanel].result.data.panelId"`: use a prior step's output as a later arg
- `"$steps[0].result.data.panelId"`: index-based fallback if you did not assign `id`

Expectation options:

- `equals`: exact JSON equality at `path`
- `truthy`: require a truthy value at `path`
- `defined`: require the path to exist
- `notEmpty`: require non-empty string / array / object

Bundled examples live in `workflows/` next to this skill:

- `workflows/source-status-and-layouts.json`
- `workflows/topic-to-panel-workflow.json`
- `workflows/playback-and-workspace.json`
- `workflows/full-debug-session.json`
- `workflows/open-file-debug-session.json`

## Examples

```bash
# Check connection
node cli.js doctor

# What's the current state?
node cli.js status

# What can the current build already do?
node cli.js capabilities

# Which data sources can AI connect to?
node cli.js sources

# What data source is active right now?
node cli.js source status

# Connect to Rosbridge
node cli.js source connect rosbridge-websocket '{"url":"ws://localhost:9090"}'

# Open local files through the Electron desktop app
node cli.js open ./demo.mcap

# Inspect a live panel's settings tree
node cli.js panel describe Plot!abc123

# List writable settings fields
node cli.js panel settings-fields Plot!abc123

# Update one field directly
node cli.js panel settings-set Plot!abc123 '["general","showLegend"]' 'true'

# Apply a settings-tree update action
node cli.js panel settings-action Plot!abc123 '{"action":"update","payload":{"path":["general","showLegend"],"value":true}}'

# Seek to 12.5 seconds
node cli.js playback seek 12.5

# Open the left sidebar to layouts
node cli.js workspace sidebar left '{"open":true,"item":"layouts"}'

# Run a multi-step automation workflow
node cli.js run '{"steps":[{"label":"status","command":"status"},{"label":"connect","command":"source connect","args":["rosbridge-websocket",{"url":"ws://localhost:9090"}]},{"label":"seek","command":"playback seek","args":[12.5]}]}'

# What topics are available?
node cli.js topics

# What does this topic's schema look like?
node cli.js topic schema /pnc/control.speed

# Create a Plot panel for a speed topic
node cli.js panel create-for-topic /pnc/control.speed

# Create a multi-panel layout
node cli.js layout quick-create "调试布局" '[{"type":"Image","topic":"/cam/front"},{"topic":"/pnc/control.speed"},{"topic":"/pnc/control.decelerate"}]' column

# Export current layout for backup
node cli.js layout data

# Import a layout from file
node cli.js layout import @autodrive-layouts.json
```
