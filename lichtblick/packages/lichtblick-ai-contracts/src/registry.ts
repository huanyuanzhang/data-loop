// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { CapabilityDescriptor } from "./capability";
import { CAPABILITY_ID } from "./capabilityIds";
import { AI_ERROR_CODE, type AIErrorCode } from "./errors";

const JSON_SCHEMA_DRAFT = "http://json-schema.org/draft-07/schema#";

const emptyObject = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {},
  additionalProperties: false,
};

const topicNameInput = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {
    topic: {
      type: "string",
      description: "Fully qualified topic name, e.g. /pnc/control.speed",
    },
  },
  required: ["topic"],
  additionalProperties: false,
};

const topicSummaryArray = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "array",
  items: {
    type: "object",
    properties: {
      name: { type: "string" },
      schemaName: { type: "string" },
    },
    required: ["name"],
  },
};

const dataSourceSummary = {
  type: "object",
  properties: {
    id: { type: "string" },
    type: { type: "string" },
    displayName: { type: "string" },
    description: { type: "string" },
    supportedFileTypes: { type: "array", items: { type: "string" } },
  },
  required: ["id"],
};

const messageSchemaField: Record<string, unknown> = {
  type: "object",
  properties: {
    name: { type: "string" },
    type: { type: "string" },
    isArray: { type: "boolean" },
    isComplex: { type: "boolean" },
    fields: { type: "array", items: { $ref: "#/definitions/field" } },
    truncated: { type: "boolean" },
  },
  required: ["name", "type", "isArray"],
};

const topicSchemaOutput = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {
    topic: { type: "string" },
    schemaName: { type: "string" },
    semantics: { type: "object" },
    fields: { type: "array", items: messageSchemaField },
    depthLimited: { type: "boolean" },
  },
  required: ["topic", "fields", "depthLimited"],
  definitions: { field: messageSchemaField },
};

const playerAlertArray = {
  type: "array",
  items: {
    type: "object",
    properties: {
      severity: { type: "string" },
      message: { type: "string" },
      tip: { type: "string" },
    },
    required: ["severity", "message"],
  },
};

const playbackStatusOutput = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {
    presence: { type: "string" },
    playerId: { type: "string" },
    name: { type: "string" },
    profile: { type: "string" },
    capabilities: { type: "array", items: { type: "string" } },
    alerts: playerAlertArray,
    activeData: {
      type: "object",
      properties: {
        currentTime: { $ref: "#/definitions/timePoint" },
        startTime: { $ref: "#/definitions/timePoint" },
        endTime: { $ref: "#/definitions/timePoint" },
        isPlaying: { type: "boolean" },
        speed: { type: "number" },
        lastSeekTime: { type: "number" },
        totalBytesReceived: { type: "number" },
        messageCount: { type: "number" },
      },
    },
  },
  required: ["presence", "capabilities", "alerts"],
  definitions: {
    timePoint: {
      type: "object",
      properties: { sec: { type: "number" }, nsec: { type: "number" } },
      required: ["sec", "nsec"],
    },
  },
};

const dataSourceStatusOutput = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {
    currentSourceId: { type: "string" },
    presence: { type: "string" },
    playerId: { type: "string" },
    playerName: { type: "string" },
    profile: { type: "string" },
    topicCount: { type: "number" },
    capabilities: { type: "array", items: { type: "string" } },
    alerts: playerAlertArray,
    source: dataSourceSummary,
    topicsPreview: topicSummaryArray,
  },
  required: ["presence", "topicCount", "capabilities", "alerts"],
};

const capabilitiesOutput = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {
    contractVersion: { type: "number" },
    appVersion: { type: "string" },
    capabilities: {
      type: "object",
      additionalProperties: { type: "number" },
    },
    limits: {
      type: "object",
      properties: {
        maxResponseBytes: { type: "number" },
        maxRequestBytes: { type: "number" },
        maxSamples: { type: "number" },
        maxSchemaDepth: { type: "number" },
        maxTopicsReturned: { type: "number" },
        maxConcurrentRequests: { type: "number" },
        requestTimeoutMs: { type: "number" },
      },
    },
  },
  required: ["contractVersion", "appVersion", "capabilities", "limits"],
};

const appStatusOutput = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {
    appVersion: { type: "string" },
    contractVersion: { type: "number" },
    bridgeReady: { type: "boolean" },
    hasDataSource: { type: "boolean" },
    currentLayout: {
      type: "object",
      properties: {
        id: { type: "string" },
        name: { type: "string" },
        loading: { type: "boolean" },
      },
    },
    selectedPanelIds: { type: "array", items: { type: "string" } },
    layoutCount: { type: "number" },
    isBusy: { type: "boolean" },
    source: { type: "object", description: "Same shape as the data-source.status output" },
    playback: { type: "object", description: "Same shape as the playback.status output" },
    workspace: { type: "object" },
  },
  required: ["appVersion", "contractVersion", "bridgeReady", "hasDataSource"],
};

const topicSampleInput = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {
    topic: { type: "string" },
    limit: { type: "number", minimum: 1, description: "Max messages, capped by limits.maxSamples" },
    maxBytes: { type: "number", minimum: 1 },
    maxDepth: {
      type: "number",
      minimum: 0,
      description: "Field nesting depth, capped by limits.maxSchemaDepth",
    },
  },
  required: ["topic"],
  additionalProperties: false,
};

const messageSampleSchema = {
  type: "object",
  properties: {
    topic: { type: "string" },
    receiveTime: { type: "object" },
    publishTime: { type: "object" },
    schemaName: { type: "string" },
    message: { type: "object", description: "Depth- and size-bounded message payload" },
    sizeBytes: { type: "number" },
    binaryFields: { type: "array", items: { type: "string" } },
    truncated: { type: "boolean" },
    truncationReasons: { type: "array", items: { type: "string" } },
  },
  required: ["topic", "truncated"],
};

const topicSampleOutput = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {
    topic: { type: "string" },
    samples: { type: "array", items: messageSampleSchema },
    truncated: { type: "boolean" },
    truncationReasons: { type: "array", items: { type: "string" } },
    totalBytes: { type: "number" },
    sourceRevision: { type: "string", description: "Identifies the source state the samples came from" },
  },
  required: ["topic", "samples", "truncated"],
};

const topicLatestInput = topicNameInput;

const topicLatestOutput = topicSampleOutput;

const topicQueryRangeInput = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {
    topic: { type: "string" },
    start: { type: "object", description: "{sec,nsec}" },
    end: { type: "object", description: "{sec,nsec}" },
    maxMessages: { type: "number", minimum: 1, description: "Capped by limits.maxSamples" },
    maxBytes: { type: "number", minimum: 1 },
    maxDepth: { type: "number", minimum: 0 },
  },
  required: ["topic", "start", "end", "maxMessages"],
  additionalProperties: false,
};

const layoutPlanInput = {
  $schema: JSON_SCHEMA_DRAFT,
  type: "object",
  properties: {
    name: { type: "string" },
    direction: { type: "string", enum: ["row", "column"] },
    sourceRevision: { type: "string" },
    baseLayoutRevision: { type: "string" },
    planId: { type: "string", description: "Optional server-issued plan id" },
    confirmationToken: { type: "string", description: "Optional server-issued confirmation token" },
    panels: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          type: { type: "string" },
          topic: { type: "string" },
          config: { type: "object" },
          rationale: { type: "string" },
        },
        required: ["id", "type", "config", "rationale"],
        additionalProperties: false,
      },
    },
    warnings: { type: "array", items: { type: "string" } },
  },
  required: ["name", "direction", "sourceRevision", "baseLayoutRevision", "panels"],
  additionalProperties: false,
};

const READ_BRIDGE_ERRORS: readonly AIErrorCode[] = [
  AI_ERROR_CODE.INVALID_REQUEST,
  AI_ERROR_CODE.CAPABILITY_UNAVAILABLE,
  AI_ERROR_CODE.BRIDGE_NOT_READY,
  AI_ERROR_CODE.TRANSPORT_ERROR,
  AI_ERROR_CODE.INTERNAL_ERROR,
];

export const CAPABILITY_REGISTRY: readonly CapabilityDescriptor[] = [
  {
    id: CAPABILITY_ID.CAPABILITIES,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Returns the capability manifest: contract version, app version, implemented capability versions and resource limits. Clients must call this before using versioned capabilities.",
    inputSchema: emptyObject,
    outputSchema: capabilitiesOutput,
    documentation: "docs/features/ai-control/README.md",
    errorCodes: READ_BRIDGE_ERRORS,
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai capabilities",
      mcpTool: "lichtblick_get_capabilities",
      legacyHttpPaths: ["/capabilities"],
      legacyCliCommands: ["lichtblick-ai call capabilities"],
    },
  },
  {
    id: CAPABILITY_ID.APP_STATUS,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Aggregates application status in one call: app/contract version, bridge readiness, current layout, selected panels, active data source and playback summary.",
    inputSchema: emptyObject,
    outputSchema: appStatusOutput,
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.BRIDGE_NOT_READY,
      AI_ERROR_CODE.PLAYER_NOT_READY,
      AI_ERROR_CODE.TRANSPORT_ERROR,
      AI_ERROR_CODE.INTERNAL_ERROR,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai status",
      mcpTool: "lichtblick_get_status",
      legacyHttpPaths: ["/status"],
    },
  },
  {
    id: CAPABILITY_ID.DATA_SOURCE_LIST,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Lists the data sources supported by the current build, with their ids and file types.",
    inputSchema: emptyObject,
    outputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "array",
      items: dataSourceSummary,
    },
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.BRIDGE_NOT_READY,
      AI_ERROR_CODE.INTERNAL_ERROR,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai sources",
      mcpTool: "lichtblick_list_data_sources",
      legacyHttpPaths: ["/sources"],
    },
  },
  {
    id: CAPABILITY_ID.DATA_SOURCE_STATUS,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Returns the active data source: source id/descriptor, presence, profile, topic count and a bounded topic preview.",
    inputSchema: emptyObject,
    outputSchema: dataSourceStatusOutput,
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.DATA_SOURCE_NOT_FOUND,
      AI_ERROR_CODE.PLAYER_NOT_READY,
      AI_ERROR_CODE.BRIDGE_NOT_READY,
      AI_ERROR_CODE.TRANSPORT_ERROR,
      AI_ERROR_CODE.INTERNAL_ERROR,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai source status",
      mcpTool: "lichtblick_get_data_source_status",
      legacyHttpPaths: ["/source/status"],
    },
  },
  {
    id: CAPABILITY_ID.TOPIC_LIST,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Lists topics available on the active data source with their schema names. Read-only, bounded by limits.maxTopicsReturned.",
    inputSchema: emptyObject,
    outputSchema: topicSummaryArray,
    documentation: "docs/features/ai-control/README.md",
    errorCodes: READ_BRIDGE_ERRORS,
    limits: { maxTopicsReturned: 2000 },
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai topic list",
      mcpTool: "lichtblick_list_topics",
      legacyHttpPaths: ["/topics"],
      legacyCliCommands: ["lichtblick-ai topics"],
    },
  },
  {
    id: CAPABILITY_ID.TOPIC_SCHEMA,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Returns the field tree of a topic schema without message content. Depth is bounded by limits.maxSchemaDepth.",
    inputSchema: topicNameInput,
    outputSchema: topicSchemaOutput,
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.CAPABILITY_UNAVAILABLE,
      AI_ERROR_CODE.TOPIC_NOT_FOUND,
      AI_ERROR_CODE.SCHEMA_NOT_FOUND,
      AI_ERROR_CODE.BRIDGE_NOT_READY,
      AI_ERROR_CODE.TRANSPORT_ERROR,
      AI_ERROR_CODE.INTERNAL_ERROR,
    ],
    limits: { maxSchemaDepth: 3 },
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai topic schema <topic>",
      mcpTool: "lichtblick_get_topic_schema",
      legacyHttpPaths: ["/topic/schema"],
    },
  },
  {
    id: CAPABILITY_ID.PLAYBACK_STATUS,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Returns the current playback state: presence, player capabilities, alerts and a bounded active-data summary.",
    inputSchema: emptyObject,
    outputSchema: playbackStatusOutput,
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.PLAYER_NOT_READY,
      AI_ERROR_CODE.BRIDGE_NOT_READY,
      AI_ERROR_CODE.TRANSPORT_ERROR,
      AI_ERROR_CODE.INTERNAL_ERROR,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai playback status",
      mcpTool: "lichtblick_get_playback_status",
      legacyHttpPaths: ["/playback/status"],
    },
  },
  {
    id: CAPABILITY_ID.DATA_SOURCE_CONNECT,
    version: 1,
    mode: "write",
    status: "planned",
    risk: "medium",
    requiresConfirmation: false,
    summary:
      "Planned: connect a connection-type data source (e.g. rosbridge) using validated parameters. Mutates the active source.",
    inputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        sourceId: { type: "string" },
        params: { type: "object", additionalProperties: { type: "string" } },
      },
      required: ["sourceId"],
      additionalProperties: false,
    },
    outputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        connected: { type: "boolean" },
        status: dataSourceStatusOutput,
      },
      required: ["connected"],
    },
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.DATA_SOURCE_NOT_FOUND,
      AI_ERROR_CODE.TIMEOUT,
      AI_ERROR_CODE.TRANSPORT_ERROR,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai source connect <sourceId> [paramsJson]",
      mcpTool: "lichtblick_connect_data_source",
      legacyHttpPaths: ["/source/connect"],
    },
  },
  {
    id: CAPABILITY_ID.TOPIC_SAMPLE,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Bounded message samples for a topic over a short subscription window. Count, bytes and depth limited; binary fields are replaced by metadata and truncation is reported.",
    inputSchema: topicSampleInput,
    outputSchema: topicSampleOutput,
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.TOPIC_NOT_FOUND,
      AI_ERROR_CODE.UNSUPPORTED_BY_SOURCE,
      AI_ERROR_CODE.PAYLOAD_TOO_LARGE,
      AI_ERROR_CODE.TIMEOUT,
    ],
    limits: { maxSamples: 100, maxResponseBytes: 4_194_304, requestTimeoutMs: 10_000 },
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai topic sample <topic>",
      mcpTool: "lichtblick_sample_topic",
    },
  },
  {
    id: CAPABILITY_ID.TOPIC_LATEST,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Returns the most recent message for a topic using a short subscription window. Bounded and binary-elided like topic.sample.",
    inputSchema: topicLatestInput,
    outputSchema: topicLatestOutput,
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.TOPIC_NOT_FOUND,
      AI_ERROR_CODE.UNSUPPORTED_BY_SOURCE,
      AI_ERROR_CODE.PAYLOAD_TOO_LARGE,
      AI_ERROR_CODE.TIMEOUT,
    ],
    limits: { maxSamples: 1, maxResponseBytes: 4_194_304, requestTimeoutMs: 10_000 },
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai topic latest <topic>",
      mcpTool: "lichtblick_get_topic_latest",
    },
  },
  {
    id: CAPABILITY_ID.TOPIC_QUERY_RANGE,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Bounded time-range message query over recorded sources. Requires explicit start, end and result caps; returns UNSUPPORTED_BY_SOURCE for live-only players.",
    inputSchema: topicQueryRangeInput,
    outputSchema: topicSampleOutput,
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.TOPIC_NOT_FOUND,
      AI_ERROR_CODE.UNSUPPORTED_BY_SOURCE,
      AI_ERROR_CODE.PAYLOAD_TOO_LARGE,
      AI_ERROR_CODE.TIMEOUT,
    ],
    limits: { maxSamples: 100, maxResponseBytes: 4_194_304, requestTimeoutMs: 10_000 },
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai topic query-range <topic> <json>",
      mcpTool: "lichtblick_query_topic_range",
    },
  },
  {
    id: CAPABILITY_ID.PLAYBACK_SEEK,
    version: 1,
    mode: "write",
    status: "planned",
    risk: "low",
    requiresConfirmation: false,
    summary:
      "Planned: seek the active player to an absolute or relative time; read back the resulting state.",
    inputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        time: {
          type: ["number", "object"],
          description: "Seconds since start or a {sec,nsec} time point",
        },
      },
      required: ["time"],
      additionalProperties: false,
    },
    outputSchema: playbackStatusOutput,
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.PLAYER_NOT_READY,
      AI_ERROR_CODE.TIMEOUT,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai playback seek <timeJson|seconds>",
      mcpTool: "lichtblick_seek_playback",
      legacyHttpPaths: ["/playback/seek"],
    },
  },
  {
    id: CAPABILITY_ID.LAYOUT_CREATE,
    version: 1,
    mode: "write",
    status: "planned",
    risk: "low",
    requiresConfirmation: false,
    summary:
      "Planned: save the current working layout under a new name and select it. No validation pipeline yet.",
    inputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        name: { type: "string" },
      },
      additionalProperties: false,
    },
    outputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        layoutId: { type: "string" },
        name: { type: "string" },
      },
      required: ["layoutId"],
    },
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [AI_ERROR_CODE.INVALID_REQUEST, AI_ERROR_CODE.BRIDGE_NOT_READY],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai layout create <name>",
      mcpTool: "lichtblick_create_layout",
      legacyHttpPaths: ["/layout/create"],
    },
  },
  {
    id: CAPABILITY_ID.LAYOUT_PLAN,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Read-only: builds a deterministic layout plan from a panel list. Panel selection uses explicit type, then schema-derived hints, then topic-name fallback. Returns config, selection rationale, warnings, source and base-layout revisions.",
    inputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        name: { type: "string" },
        direction: { type: "string", enum: ["row", "column"] },
        panels: {
          type: "array",
          items: {
            type: "object",
            properties: {
              type: { type: "string" },
              topic: { type: "string" },
              config: { type: "object" },
            },
            additionalProperties: false,
          },
        },
      },
      required: ["panels"],
      additionalProperties: false,
    },
    outputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        name: { type: "string" },
        direction: { type: "string" },
        sourceRevision: { type: "string" },
        baseLayoutRevision: { type: "string" },
        panels: { type: "array", items: { type: "object" } },
        warnings: { type: "array", items: { type: "string" } },
        planId: { type: "string", description: "Server-issued id for external apply" },
        confirmationToken: {
          type: "string",
          description: "Short-lived token required for external apply",
        },
      },
      required: ["name", "direction", "sourceRevision", "baseLayoutRevision", "panels", "warnings"],
    },
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.TOPIC_NOT_FOUND,
      AI_ERROR_CODE.BRIDGE_NOT_READY,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai layout plan <name> <panelsJson> [direction]",
      mcpTool: "lichtblick_plan_layout",
    },
  },
  {
    id: CAPABILITY_ID.LAYOUT_VALIDATE,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Read-only: validates a layout plan against the active data source and panel catalog. Reports missing topics, unknown panel types, oversized layouts and config problems.",
    inputSchema: layoutPlanInput,
    outputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        valid: { type: "boolean" },
        problems: { type: "array", items: { type: "object" } },
        panelCount: { type: "number" },
        oversized: { type: "boolean" },
      },
      required: ["valid", "problems", "panelCount", "oversized"],
    },
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [AI_ERROR_CODE.INVALID_REQUEST, AI_ERROR_CODE.BRIDGE_NOT_READY],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai layout validate <planJson>",
      mcpTool: "lichtblick_validate_layout",
    },
  },
  {
    id: CAPABILITY_ID.LAYOUT_DIFF,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Read-only: diffs a layout plan against the current working layout, listing added, removed, changed panels and fields.",
    inputSchema: layoutPlanInput,
    outputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        added: { type: "array", items: { type: "object" } },
        removed: { type: "array", items: { type: "object" } },
        changed: { type: "array", items: { type: "object" } },
        unchanged: { type: "array", items: { type: "string" } },
      },
      required: ["added", "removed", "changed", "unchanged"],
    },
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [AI_ERROR_CODE.INVALID_REQUEST, AI_ERROR_CODE.BRIDGE_NOT_READY],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai layout diff <planJson>",
      mcpTool: "lichtblick_diff_layout",
    },
  },
  {
    id: CAPABILITY_ID.LAYOUT_APPLY_PLAN,
    version: 1,
    mode: "write",
    status: "implemented",
    risk: "medium",
    requiresConfirmation: true,
    summary:
      "Write: validates a plan, rejects it when the layout/source revision changed, then applies it as a new layout and reads back panel/subscription/visibility state. Never writes userNodes.",
    inputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        plan: layoutPlanInput,
        confirm: { type: "boolean", description: "Must be true; the plan is a write action" },
        planId: { type: "string", description: "Server-issued plan id" },
        confirmationToken: { type: "string", description: "Server-issued confirmation token" },
      },
      required: ["plan"],
      additionalProperties: false,
    },
    outputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        applied: { type: "boolean" },
        layoutId: { type: "string" },
        name: { type: "string" },
        panelIds: { type: "array", items: { type: "string" } },
        readback: { type: "object" },
      },
      required: ["applied", "panelIds"],
    },
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.TOPIC_NOT_FOUND,
      AI_ERROR_CODE.BRIDGE_NOT_READY,
      AI_ERROR_CODE.INTERNAL_ERROR,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai layout apply-plan <planJson>",
      mcpTool: "lichtblick_apply_layout_plan",
    },
  },
  {
    id: CAPABILITY_ID.PANEL_SETTINGS_SET,
    version: 1,
    mode: "write",
    status: "planned",
    risk: "low",
    requiresConfirmation: false,
    summary:
      "Planned: set a single live panel settings field, validated against the panel settings tree.",
    inputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        panelId: { type: "string" },
        path: { type: ["string", "array"], items: { type: "string" } },
        value: {},
      },
      required: ["panelId", "path"],
      additionalProperties: false,
    },
    outputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        applied: { type: "boolean" },
        panelId: { type: "string" },
        path: { type: "array", items: { type: "string" } },
      },
      required: ["applied", "panelId"],
    },
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.BRIDGE_NOT_READY,
      AI_ERROR_CODE.INTERNAL_ERROR,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai panel settings-set <panelId> <path> <valueJson>",
      mcpTool: "lichtblick_set_panel_setting",
      legacyHttpPaths: ["/panel/settings-set"],
    },
  },
  {
    id: CAPABILITY_ID.TOPIC_AGGREGATE,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Aggregated read-only diagnostics for a topic: event-time quality counts, out-of-order count, interval mean/max, last message time, staleness and player alerts. Unsupported metrics are listed explicitly.",
    inputSchema: topicNameInput,
    outputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        topic: { type: "string" },
        sourceRevision: { type: "string" },
        qualityCounts: { type: "object" },
        outOfOrderCount: { type: "number" },
        intervalMeanMs: { type: "number" },
        intervalMaxMs: { type: "number" },
        lastEventTime: { type: "object" },
        lastTimelineTime: { type: "object" },
        stale: { type: "boolean" },
        alerts: { type: "array", items: { type: "object" } },
        unsupported: { type: "array", items: { type: "string" } },
        evidence: { type: "array", items: { type: "object" } },
      },
      required: ["topic", "sourceRevision", "unsupported", "evidence"],
    },
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.TOPIC_NOT_FOUND,
      AI_ERROR_CODE.PLAYER_NOT_READY,
      AI_ERROR_CODE.UNSUPPORTED_BY_SOURCE,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai topic aggregate <topic>",
      mcpTool: "lichtblick_get_topic_aggregate",
    },
  },
  {
    id: CAPABILITY_ID.DIAGNOSTICS_VISIBILITY_EXPLAIN,
    version: 1,
    mode: "read",
    status: "implemented",
    risk: "safe",
    requiresConfirmation: false,
    summary:
      "Explains why a topic/field is not visible (missing topic, not subscribed, no messages, schema/field mismatch, player time/TF alerts). Verified conclusions only; everything else is listed under unverified.",
    inputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        topic: { type: "string" },
        fieldPath: { type: "string" },
        panelId: { type: "string" },
      },
      required: ["topic"],
      additionalProperties: false,
    },
    outputSchema: {
      $schema: JSON_SCHEMA_DRAFT,
      type: "object",
      properties: {
        topic: { type: "string" },
        visible: { type: "boolean" },
        reasons: { type: "array", items: { type: "string" } },
        unverified: { type: "array", items: { type: "string" } },
        alerts: { type: "array", items: { type: "object" } },
        evidence: { type: "array", items: { type: "object" } },
      },
      required: ["topic", "visible", "reasons", "unverified", "evidence"],
    },
    documentation: "docs/features/ai-control/README.md",
    errorCodes: [
      AI_ERROR_CODE.INVALID_REQUEST,
      AI_ERROR_CODE.TOPIC_NOT_FOUND,
      AI_ERROR_CODE.PLAYER_NOT_READY,
      AI_ERROR_CODE.UNSUPPORTED_BY_SOURCE,
    ],
    transports: {
      httpPath: "/rpc",
      cliCommand: "lichtblick-ai diagnostics visibility-explain <topic> [fieldPath]",
      mcpTool: "lichtblick_explain_visibility",
    },
  },
];

export function getCapabilityDescriptor(id: string): CapabilityDescriptor | undefined {
  return CAPABILITY_REGISTRY.find((capability) => capability.id === id);
}

export function listImplementedCapabilities(): CapabilityDescriptor[] {
  return CAPABILITY_REGISTRY.filter((capability) => capability.status === "implemented");
}

export function implementedCapabilityVersions(): Record<string, number> {
  return Object.fromEntries(
    listImplementedCapabilities().map((capability) => [capability.id, capability.version]),
  );
}
