# Lichtblick AI Capability Reference

> Generated from `@lichtblick/ai-contracts` registry. Do not edit by hand.
> Contract version: **1**

## Capability negotiation

Every client (CLI, MCP, skill) must call the `capabilities` capability first and act on the
returned manifest instead of assuming this build supports a command:

```json
{
  "contractVersion": 1,
  "appVersion": "<runtime>",
  "capabilities": {
    "capabilities": 1,
    "app.status": 1,
    "data-source.list": 1,
    "data-source.status": 1,
    "topic.list": 1,
    "topic.schema": 1,
    "playback.status": 1,
    "topic.sample": 1,
    "topic.latest": 1,
    "topic.query-range": 1,
    "layout.plan": 1,
    "layout.validate": 1,
    "layout.diff": 1,
    "layout.apply-plan": 1,
    "topic.aggregate": 1,
    "diagnostics.visibility.explain": 1
  },
  "limits": {
    "maxResponseBytes": 4194304,
    "maxRequestBytes": 5242880,
    "maxSamples": 100,
    "maxSchemaDepth": 3,
    "maxTopicsReturned": 2000,
    "maxConcurrentRequests": 8,
    "requestTimeoutMs": 10000
  }
}
```

## Transport

- All capabilities are invoked over the local AI control HTTP server via `POST /rpc`
  with body `{"capability": "<id>", "input": { ... }}`.
- Responses use the unified envelope: `{"ok": true, "data": ...}` or
  `{"ok": false, "error": {"code", "message", "retryable", "details?", "documentation?"}}`.
- Legacy endpoints (`/topics`, `/topic/schema`, `/playback/status`, `/capabilities`) remain
  available for older CLI versions and map to the same capability IDs.

## Implemented capabilities

| ID | Version | Mode | Risk | CLI | MCP tool | Documentation |
|---|---|---|---|---|---|---|
| `capabilities` | 1 | read | safe | `lichtblick-ai capabilities` | `lichtblick_get_capabilities` | docs/features/ai-control/README.md |
| `app.status` | 1 | read | safe | `lichtblick-ai status` | `lichtblick_get_status` | docs/features/ai-control/README.md |
| `data-source.list` | 1 | read | safe | `lichtblick-ai sources` | `lichtblick_list_data_sources` | docs/features/ai-control/README.md |
| `data-source.status` | 1 | read | safe | `lichtblick-ai source status` | `lichtblick_get_data_source_status` | docs/features/ai-control/README.md |
| `topic.list` | 1 | read | safe | `lichtblick-ai topic list` | `lichtblick_list_topics` | docs/features/ai-control/README.md |
| `topic.schema` | 1 | read | safe | `lichtblick-ai topic schema <topic>` | `lichtblick_get_topic_schema` | docs/features/ai-control/README.md |
| `playback.status` | 1 | read | safe | `lichtblick-ai playback status` | `lichtblick_get_playback_status` | docs/features/ai-control/README.md |
| `topic.sample` | 1 | read | safe | `lichtblick-ai topic sample <topic>` | `lichtblick_sample_topic` | docs/features/ai-control/README.md |
| `topic.latest` | 1 | read | safe | `lichtblick-ai topic latest <topic>` | `lichtblick_get_topic_latest` | docs/features/ai-control/README.md |
| `topic.query-range` | 1 | read | safe | `lichtblick-ai topic query-range <topic> <json>` | `lichtblick_query_topic_range` | docs/features/ai-control/README.md |
| `layout.plan` | 1 | read | safe | `lichtblick-ai layout plan <name> <panelsJson> [direction]` | `lichtblick_plan_layout` | docs/features/ai-control/README.md |
| `layout.validate` | 1 | read | safe | `lichtblick-ai layout validate <planJson>` | `lichtblick_validate_layout` | docs/features/ai-control/README.md |
| `layout.diff` | 1 | read | safe | `lichtblick-ai layout diff <planJson>` | `lichtblick_diff_layout` | docs/features/ai-control/README.md |
| `layout.apply-plan` | 1 | write | medium | `lichtblick-ai layout apply-plan <planJson>` | `lichtblick_apply_layout_plan` | docs/features/ai-control/README.md |
| `topic.aggregate` | 1 | read | safe | `lichtblick-ai topic aggregate <topic>` | `lichtblick_get_topic_aggregate` | docs/features/ai-control/README.md |
| `diagnostics.visibility.explain` | 1 | read | safe | `lichtblick-ai diagnostics visibility-explain <topic> [fieldPath]` | `lichtblick_explain_visibility` | docs/features/ai-control/README.md |

### `capabilities`

Returns the capability manifest: contract version, app version, implemented capability versions and resource limits. Clients must call this before using versioned capabilities.

- Input: _(none)_
- Output: `contractVersion`: number (required), `appVersion`: string (required), `capabilities`: object (required), `limits`: object (required)
- Error codes: `INVALID_REQUEST`, `CAPABILITY_UNAVAILABLE`, `BRIDGE_NOT_READY`, `TRANSPORT_ERROR`, `INTERNAL_ERROR`
- Legacy routes: /capabilities

### `app.status`

Aggregates application status in one call: app/contract version, bridge readiness, current layout, selected panels, active data source and playback summary.

- Input: _(none)_
- Output: `appVersion`: string (required), `contractVersion`: number (required), `bridgeReady`: boolean (required), `hasDataSource`: boolean (required), `currentLayout`: object, `selectedPanelIds`: array, `layoutCount`: number, `isBusy`: boolean, `source`: object, `playback`: object, `workspace`: object
- Error codes: `INVALID_REQUEST`, `BRIDGE_NOT_READY`, `PLAYER_NOT_READY`, `TRANSPORT_ERROR`, `INTERNAL_ERROR`
- Legacy routes: /status

### `data-source.list`

Lists the data sources supported by the current build, with their ids and file types.

- Input: _(none)_
- Output: _(none)_
- Error codes: `INVALID_REQUEST`, `BRIDGE_NOT_READY`, `INTERNAL_ERROR`
- Legacy routes: /sources

### `data-source.status`

Returns the active data source: source id/descriptor, presence, profile, topic count and a bounded topic preview.

- Input: _(none)_
- Output: `currentSourceId`: string, `presence`: string (required), `playerId`: string, `playerName`: string, `profile`: string, `topicCount`: number (required), `capabilities`: array (required), `alerts`: array (required), `source`: object, `topicsPreview`: array
- Error codes: `INVALID_REQUEST`, `DATA_SOURCE_NOT_FOUND`, `PLAYER_NOT_READY`, `BRIDGE_NOT_READY`, `TRANSPORT_ERROR`, `INTERNAL_ERROR`
- Legacy routes: /source/status

### `topic.list`

Lists topics available on the active data source with their schema names. Read-only, bounded by limits.maxTopicsReturned.

- Input: _(none)_
- Output: _(none)_
- Error codes: `INVALID_REQUEST`, `CAPABILITY_UNAVAILABLE`, `BRIDGE_NOT_READY`, `TRANSPORT_ERROR`, `INTERNAL_ERROR`
- Limits: `{"maxTopicsReturned":2000}`
- Legacy routes: /topics

### `topic.schema`

Returns the field tree of a topic schema without message content. Depth is bounded by limits.maxSchemaDepth.

- Input: `topic`: string (required)
- Output: `topic`: string (required), `schemaName`: string, `semantics`: object, `fields`: array (required), `depthLimited`: boolean (required)
- Error codes: `INVALID_REQUEST`, `CAPABILITY_UNAVAILABLE`, `TOPIC_NOT_FOUND`, `SCHEMA_NOT_FOUND`, `BRIDGE_NOT_READY`, `TRANSPORT_ERROR`, `INTERNAL_ERROR`
- Limits: `{"maxSchemaDepth":3}`
- Legacy routes: /topic/schema

### `playback.status`

Returns the current playback state: presence, player capabilities, alerts and a bounded active-data summary.

- Input: _(none)_
- Output: `presence`: string (required), `playerId`: string, `name`: string, `profile`: string, `capabilities`: array (required), `alerts`: array (required), `activeData`: object
- Error codes: `INVALID_REQUEST`, `PLAYER_NOT_READY`, `BRIDGE_NOT_READY`, `TRANSPORT_ERROR`, `INTERNAL_ERROR`
- Legacy routes: /playback/status

### `topic.sample`

Bounded message samples for a topic over a short subscription window. Count, bytes and depth limited; binary fields are replaced by metadata and truncation is reported.

- Input: `topic`: string (required), `limit`: number, `maxBytes`: number, `maxDepth`: number
- Output: `topic`: string (required), `samples`: array (required), `truncated`: boolean (required), `truncationReasons`: array, `totalBytes`: number, `sourceRevision`: string
- Error codes: `INVALID_REQUEST`, `TOPIC_NOT_FOUND`, `UNSUPPORTED_BY_SOURCE`, `PAYLOAD_TOO_LARGE`, `TIMEOUT`
- Limits: `{"maxSamples":100,"maxResponseBytes":4194304,"requestTimeoutMs":10000}`

### `topic.latest`

Returns the most recent message for a topic using a short subscription window. Bounded and binary-elided like topic.sample.

- Input: `topic`: string (required)
- Output: `topic`: string (required), `samples`: array (required), `truncated`: boolean (required), `truncationReasons`: array, `totalBytes`: number, `sourceRevision`: string
- Error codes: `INVALID_REQUEST`, `TOPIC_NOT_FOUND`, `UNSUPPORTED_BY_SOURCE`, `PAYLOAD_TOO_LARGE`, `TIMEOUT`
- Limits: `{"maxSamples":1,"maxResponseBytes":4194304,"requestTimeoutMs":10000}`

### `topic.query-range`

Bounded time-range message query over recorded sources. Requires explicit start, end and result caps; returns UNSUPPORTED_BY_SOURCE for live-only players.

- Input: `topic`: string (required), `start`: object (required), `end`: object (required), `maxMessages`: number (required), `maxBytes`: number, `maxDepth`: number
- Output: `topic`: string (required), `samples`: array (required), `truncated`: boolean (required), `truncationReasons`: array, `totalBytes`: number, `sourceRevision`: string
- Error codes: `INVALID_REQUEST`, `TOPIC_NOT_FOUND`, `UNSUPPORTED_BY_SOURCE`, `PAYLOAD_TOO_LARGE`, `TIMEOUT`
- Limits: `{"maxSamples":100,"maxResponseBytes":4194304,"requestTimeoutMs":10000}`

### `layout.plan`

Read-only: builds a deterministic layout plan from a panel list. Panel selection uses explicit type, then schema-derived hints, then topic-name fallback. Returns config, selection rationale, warnings, source and base-layout revisions.

- Input: `name`: string, `direction`: string, `panels`: array (required)
- Output: `name`: string (required), `direction`: string (required), `sourceRevision`: string (required), `baseLayoutRevision`: string (required), `panels`: array (required), `warnings`: array (required), `planId`: string, `confirmationToken`: string
- Error codes: `INVALID_REQUEST`, `TOPIC_NOT_FOUND`, `BRIDGE_NOT_READY`

### `layout.validate`

Read-only: validates a layout plan against the active data source and panel catalog. Reports missing topics, unknown panel types, oversized layouts and config problems.

- Input: `name`: string (required), `direction`: string (required), `sourceRevision`: string (required), `baseLayoutRevision`: string (required), `planId`: string, `confirmationToken`: string, `panels`: array (required), `warnings`: array
- Output: `valid`: boolean (required), `problems`: array (required), `panelCount`: number (required), `oversized`: boolean (required)
- Error codes: `INVALID_REQUEST`, `BRIDGE_NOT_READY`

### `layout.diff`

Read-only: diffs a layout plan against the current working layout, listing added, removed, changed panels and fields.

- Input: `name`: string (required), `direction`: string (required), `sourceRevision`: string (required), `baseLayoutRevision`: string (required), `planId`: string, `confirmationToken`: string, `panels`: array (required), `warnings`: array
- Output: `added`: array (required), `removed`: array (required), `changed`: array (required), `unchanged`: array (required)
- Error codes: `INVALID_REQUEST`, `BRIDGE_NOT_READY`

### `layout.apply-plan`

Write: validates a plan, rejects it when the layout/source revision changed, then applies it as a new layout and reads back panel/subscription/visibility state. Never writes userNodes.

- Input: `plan`: object (required), `confirm`: boolean, `planId`: string, `confirmationToken`: string
- Output: `applied`: boolean (required), `layoutId`: string, `name`: string, `panelIds`: array (required), `readback`: object
- Error codes: `INVALID_REQUEST`, `TOPIC_NOT_FOUND`, `BRIDGE_NOT_READY`, `INTERNAL_ERROR`

### `topic.aggregate`

Aggregated read-only diagnostics for a topic: event-time quality counts, out-of-order count, interval mean/max, last message time, staleness and player alerts. Unsupported metrics are listed explicitly.

- Input: `topic`: string (required)
- Output: `topic`: string (required), `sourceRevision`: string (required), `qualityCounts`: object, `outOfOrderCount`: number, `intervalMeanMs`: number, `intervalMaxMs`: number, `lastEventTime`: object, `lastTimelineTime`: object, `stale`: boolean, `alerts`: array, `unsupported`: array (required), `evidence`: array (required)
- Error codes: `INVALID_REQUEST`, `TOPIC_NOT_FOUND`, `PLAYER_NOT_READY`, `UNSUPPORTED_BY_SOURCE`

### `diagnostics.visibility.explain`

Explains why a topic/field is not visible (missing topic, not subscribed, no messages, schema/field mismatch, player time/TF alerts). Verified conclusions only; everything else is listed under unverified.

- Input: `topic`: string (required), `fieldPath`: string, `panelId`: string
- Output: `topic`: string (required), `visible`: boolean (required), `reasons`: array (required), `unverified`: array (required), `alerts`: array, `evidence`: array (required)
- Error codes: `INVALID_REQUEST`, `TOPIC_NOT_FOUND`, `PLAYER_NOT_READY`, `UNSUPPORTED_BY_SOURCE`

## Planned capabilities (declared, not callable yet)

| ID | Version | Mode | Risk | Summary |
|---|---|---|---|---|
| `data-source.connect` | 1 | write | medium | Planned: connect a connection-type data source (e.g. rosbridge) using validated parameters. Mutates the active source. |
| `playback.seek` | 1 | write | low | Planned: seek the active player to an absolute or relative time; read back the resulting state. |
| `layout.create` | 1 | write | low | Planned: save the current working layout under a new name and select it. No validation pipeline yet. |
| `panel.settings.set` | 1 | write | low | Planned: set a single live panel settings field, validated against the panel settings tree. |

## Legacy route map

Routes that predate the capability contract and stay callable for older clients:

| Legacy HTTP route | Capability | Capability status |
|---|---|---|
| `/capabilities` | `capabilities` | implemented |
| `/status` | `app.status` | implemented |
| `/sources` | `data-source.list` | implemented |
| `/source/status` | `data-source.status` | implemented |
| `/topics` | `topic.list` | implemented |
| `/topic/schema` | `topic.schema` | implemented |
| `/playback/status` | `playback.status` | implemented |
| `/source/connect` | `data-source.connect` | planned |
| `/playback/seek` | `playback.seek` | planned |
| `/layout/create` | `layout.create` | planned |
| `/panel/settings-set` | `panel.settings.set` | planned |

## User guide backlinks

- `capabilities` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `app.status` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `data-source.list` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `data-source.status` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `topic.list` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `topic.schema` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `playback.status` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `data-source.connect` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `topic.sample` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `topic.latest` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `topic.query-range` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `playback.seek` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `layout.create` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `layout.plan` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `layout.validate` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `layout.diff` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `layout.apply-plan` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `panel.settings.set` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `topic.aggregate` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
- `diagnostics.visibility.explain` → [docs/features/ai-control/README.md](/docs/features/ai-control/README.md)
