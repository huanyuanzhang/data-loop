// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  AI_ERROR_CODE,
  AIControlError,
  CAPABILITY_ID,
  CONTRACT_VERSION,
  buildCapabilityManifest,
  getCapabilityDescriptor,
  implementedCapabilityVersions,
  toAIError,
  validateJsonSchema,
  type AIResponse,
  type AppStatusResult,
  type CapabilityLimits,
  type DataSourceStatusResult,
  type DataSourceSummary,
  type EvidenceRef,
  type LayoutApplyResult,
  type LayoutDiffResult,
  type LayoutPlan,
  type LayoutValidationResult,
  type MessageSchemaField,
  type MessageSchemaResult,
  type MessageSampleResult,
  type PlaybackStatusResult,
  type PlayerAlertSummary,
  type TimePoint,
  type TopicAggregateResult,
  type TopicSampleResult,
  type TopicSummary,
  type VisibilityExplainResult,
} from "@lichtblick/ai-contracts";
import type {
  LichtblickClient,
} from "@lichtblick/headless-sdk";
import { createLichtblickClient } from "@lichtblick/headless-sdk";
import type { MessagePipelineContext } from "@lichtblick/suite-base/components/MessagePipeline";
import { PlayerPresence } from "@lichtblick/suite-base/players/types";

import {
  buildLayoutPlan,
  diffLayoutPlan,
  validateLayoutPlan,
  type PlannerContext,
  type PlannerPanelInput,
} from "./aiLayoutPlanner";

/**
 * Runtime-provided, aggregate application status. The adapter only adds the
 * version/contract/readiness fields it can derive without runtime knowledge.
 */
export type AppStatusExtras = {
  currentLayout?: { id: string; name: string; loading?: boolean };
  selectedPanelIds?: string[];
  layoutCount?: number;
  isBusy?: boolean;
  source?: DataSourceStatusResult;
  playback?: PlaybackStatusResult;
  workspace?: Record<string, unknown>;
};

export type RawTopicMessage = {
  topic: string;
  receiveTime?: TimePoint;
  publishTime?: TimePoint;
  schemaName?: string;
  message: unknown;
  sizeBytes?: number;
};

export type ReadOnlyAdapterDeps = {
  getMessagePipelineState: () => MessagePipelineContext;
  getAppVersion: () => string;
  listDataSources: () => readonly DataSourceSummary[];
  getDataSourceStatus: () => DataSourceStatusResult;
  getAppStatusExtras: () => AppStatusExtras | Promise<AppStatusExtras>;
  sampleTopicMessages: (
    topic: string,
    options: { limit: number; timeoutMs: number },
  ) => Promise<RawTopicMessage[]>;
  /**
   * Iterates recorded messages for a topic. Returns undefined when the active
   * player does not support range iteration (live sources). Must honor the byte
   * budget and deadline while iterating and report why it stopped early.
   */
  queryTopicMessages: (
    topic: string,
    range: { start: TimePoint; end: TimePoint },
    options: { maxMessages: number; maxBytes: number; timeoutMs: number },
  ) => Promise<{ messages: RawTopicMessage[]; truncated: boolean } | undefined>;
  /** Optional panel visibility lookup used by diagnostics. */
  getPanelVisibility?: (panelId: string) => { known: boolean; visible?: boolean };
  /** Layout planner inputs (panel catalog, topics, current layout). */
  getPlannerContext: () => PlannerContext;
  applyLayoutPlan: (plan: LayoutPlan) => Promise<LayoutApplyResult>;
  limits?: Partial<CapabilityLimits>;
};

function resolveLimits(deps: ReadOnlyAdapterDeps): CapabilityLimits {
  const manifest = buildCapabilityManifest({
    appVersion: deps.getAppVersion(),
    capabilities: {},
    limits: deps.limits,
  });
  return manifest.limits;
}

function requireTopicName(input: Record<string, unknown> | undefined): string {
  const topic = input?.topic;
  if (typeof topic !== "string" || topic.length === 0) {
    throw new AIControlError({
      code: AI_ERROR_CODE.INVALID_REQUEST,
      message: "Missing input field: topic",
      details: { expected: "topic (string)" },
      documentation: "docs/features/ai-control/README.md",
    });
  }
  return topic;
}

function findTopicCandidates(topics: readonly string[], wanted: string): string[] {
  const lower = wanted.toLowerCase();
  return topics
    .filter((name) => {
      const nameLower = name.toLowerCase();
      return (
        nameLower.startsWith(lower) ||
        lower.startsWith(nameLower) ||
        nameLower.includes(lower) ||
        lower.includes(nameLower)
      );
    })
    .slice(0, 5);
}

type SchemaFieldInput = {
  readonly name: string;
  readonly type: string;
  readonly isComplex?: boolean;
  readonly isArray?: boolean;
};

type SchemaDatatypesInput = ReadonlyMap<string, { readonly definitions: readonly SchemaFieldInput[] }>;

function expandSchemaFields(
  datatypes: SchemaDatatypesInput,
  definitions: readonly SchemaFieldInput[],
  maxDepth: number,
  depth: number,
): { fields: MessageSchemaField[]; truncated: boolean } {
  if (depth >= maxDepth) {
    return { fields: [], truncated: true };
  }
  let truncated = false;
  const fields = definitions.map((field) => {
    const result: MessageSchemaField = {
      name: field.name,
      type: field.type,
      isArray: field.isArray === true,
    };
    if (field.isComplex === true) {
      result.isComplex = true;
      const nested = datatypes.get(field.type);
      if (nested) {
        const expanded = expandSchemaFields(datatypes, nested.definitions, maxDepth, depth + 1);
        result.fields = expanded.fields;
        if (expanded.truncated) {
          result.truncated = true;
          truncated = true;
        }
      }
    }
    return result;
  });
  return { fields, truncated };
}

function readTopicList(deps: ReadOnlyAdapterDeps): TopicSummary[] {
  const pipeline = deps.getMessagePipelineState();
  const limits = resolveLimits(deps);
  return pipeline.sortedTopics
    .slice(0, limits.maxTopicsReturned)
    .map((topic): TopicSummary => ({
      name: topic.name,
      schemaName: topic.schemaName,
    }));
}

function readTopicSchema(
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
): MessageSchemaResult {
  const topicName = requireTopicName(input);
  const pipeline = deps.getMessagePipelineState();
  const limits = resolveLimits(deps);
  const requestedDepth =
    typeof input?.maxDepth === "number"
      ? Math.max(1, Math.min(input.maxDepth, limits.maxSchemaDepth))
      : limits.maxSchemaDepth;

  const topic = pipeline.sortedTopics.find((item) => item.name === topicName);
  if (!topic) {
    throw new AIControlError({
      code: AI_ERROR_CODE.TOPIC_NOT_FOUND,
      message: `Topic ${topicName} is not available on the active data source`,
      details: {
        availableCandidates: findTopicCandidates(
          pipeline.sortedTopics.map((item) => item.name),
          topicName,
        ),
      },
      documentation: "docs/features/ai-control/README.md",
    });
  }
  if (!topic.schemaName) {
    throw new AIControlError({
      code: AI_ERROR_CODE.SCHEMA_NOT_FOUND,
      message: `Topic ${topicName} has no schema information`,
      documentation: "docs/features/ai-control/README.md",
    });
  }
  const schema = pipeline.datatypes.get(topic.schemaName);
  if (!schema) {
    throw new AIControlError({
      code: AI_ERROR_CODE.SCHEMA_NOT_FOUND,
      message: `Schema ${topic.schemaName} for topic ${topicName} is not available`,
      details: { topic: topicName },
      documentation: "docs/features/ai-control/README.md",
    });
  }

  const expanded = expandSchemaFields(pipeline.datatypes, schema.definitions, requestedDepth, 0);
  return {
    topic: topicName,
    schemaName: topic.schemaName,
    fields: expanded.fields,
    depthLimited: expanded.truncated,
  };
}

function readPlaybackStatus(deps: ReadOnlyAdapterDeps): PlaybackStatusResult {
  const { playerState } = deps.getMessagePipelineState();
  const activeData = playerState.activeData;
  const status: PlaybackStatusResult = {
    presence: playerState.presence,
    capabilities: [...playerState.capabilities],
    alerts: (playerState.alerts ?? []).map((alert) => ({
      severity: alert.severity,
      message: alert.message,
      ...(alert.tip != undefined ? { tip: alert.tip } : {}),
    })),
  };
  status.playerId = playerState.playerId;
  if (playerState.name != undefined) {
    status.name = playerState.name;
  }
  if (playerState.profile != undefined) {
    status.profile = playerState.profile;
  }
  if (activeData) {
    status.activeData = {
      currentTime: activeData.currentTime,
      startTime: activeData.startTime,
      endTime: activeData.endTime,
      isPlaying: activeData.isPlaying,
      speed: activeData.speed,
      lastSeekTime: activeData.lastSeekTime,
      totalBytesReceived: activeData.totalBytesReceived,
      messageCount: activeData.messages.length,
    };
  }
  return status;
}

function readCapabilities(deps: ReadOnlyAdapterDeps) {
  return buildCapabilityManifest({
    appVersion: deps.getAppVersion(),
    capabilities: implementedCapabilityVersions(),
    limits: deps.limits,
  });
}

const MAX_DATA_SOURCES_RETURNED = 100;

function readDataSourceList(deps: ReadOnlyAdapterDeps): DataSourceSummary[] {
  return deps.listDataSources().slice(0, MAX_DATA_SOURCES_RETURNED).map((source) => ({
    id: source.id,
    type: source.type,
    displayName: source.displayName,
    description: source.description,
    supportedFileTypes: source.supportedFileTypes,
  }));
}

function readDataSourceStatus(deps: ReadOnlyAdapterDeps): DataSourceStatusResult {
  return deps.getDataSourceStatus();
}

async function readAppStatus(deps: ReadOnlyAdapterDeps): Promise<AppStatusResult> {
  const pipeline = deps.getMessagePipelineState();
  const extras = await deps.getAppStatusExtras();
  const presence = pipeline.playerState.presence;
  return {
    ...extras,
    appVersion: deps.getAppVersion(),
    contractVersion: CONTRACT_VERSION,
    bridgeReady: true,
    hasDataSource: presence !== PlayerPresence.NOT_PRESENT && presence !== PlayerPresence.ERROR,
  };
}

const MAX_ARRAY_ITEMS = 1000;

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(value, max));
}

function parseTimePoint(value: unknown, field: string): TimePoint {
  if (typeof value === "number" && Number.isFinite(value)) {
    const sec = Math.floor(value);
    return { sec, nsec: Math.round((value - sec) * 1e9) };
  }
  if (typeof value === "object" && value != undefined) {
    const record = value as { sec?: unknown; nsec?: unknown };
    if (typeof record.sec === "number" && typeof record.nsec === "number") {
      return { sec: record.sec, nsec: record.nsec };
    }
  }
  throw new AIControlError({
    code: AI_ERROR_CODE.INVALID_REQUEST,
    message: `Invalid time value for '${field}'; expected seconds or {sec,nsec}`,
  });
}

type SerializationState = {
  reasons: Set<string>;
  binaryFields: string[];
  seen: WeakSet<object>;
};

function addReason(state: SerializationState, reason: string): void {
  state.reasons.add(reason);
}

function serializeValue(
  value: unknown,
  depth: number,
  path: string,
  maxDepth: number,
  state: SerializationState,
): unknown {
  if (typeof value === "number") {
    if (Number.isNaN(value)) {
      addReason(state, "non-finite");
      return "NaN";
    }
    if (!Number.isFinite(value)) {
      addReason(state, "non-finite");
      return value > 0 ? "Infinity" : "-Infinity";
    }
    return value;
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value == undefined || typeof value !== "object") {
    return value;
  }
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    addReason(state, "binary-elided");
    state.binaryFields.push(path.length > 0 ? path : "(root)");
    return { $type: "binary", byteLength: value.byteLength };
  }
  if (state.seen.has(value)) {
    addReason(state, "cyclic");
    return "<cyclic>";
  }
  if (depth >= maxDepth) {
    addReason(state, "depth");
    return "<max-depth>";
  }
  state.seen.add(value);
  try {
    if (Array.isArray(value)) {
      if (value.length > MAX_ARRAY_ITEMS) {
        addReason(state, "array-elided");
      }
      return value
        .slice(0, MAX_ARRAY_ITEMS)
        .map((item, index) =>
          serializeValue(item, depth + 1, `${path}[${index}]`, maxDepth, state),
        );
    }
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      output[key] = serializeValue(
        nested,
        depth + 1,
        path.length > 0 ? `${path}.${key}` : key,
        maxDepth,
        state,
      );
    }
    return output;
  } finally {
    state.seen.delete(value);
  }
}

function serializeRawMessage(
  raw: RawTopicMessage,
  maxDepth: number,
): { sample: MessageSampleResult; serializedBytes: number } {
  const state: SerializationState = {
    reasons: new Set<string>(),
    binaryFields: [],
    seen: new WeakSet<object>(),
  };
  const message = serializeValue(raw.message, 0, "", maxDepth, state);
  let serializedBytes = 0;
  try {
    serializedBytes = JSON.stringify(message)?.length ?? 0;
  } catch {
    addReason(state, "unserializable");
  }
  const sample: MessageSampleResult = {
    topic: raw.topic,
    truncated: state.reasons.size > 0,
    ...(raw.receiveTime != undefined ? { receiveTime: raw.receiveTime } : {}),
    ...(raw.publishTime != undefined ? { publishTime: raw.publishTime } : {}),
    ...(raw.schemaName != undefined ? { schemaName: raw.schemaName } : {}),
    message,
    ...(raw.sizeBytes != undefined ? { sizeBytes: raw.sizeBytes } : {}),
    ...(state.binaryFields.length > 0 ? { binaryFields: state.binaryFields } : {}),
    ...(state.reasons.size > 0 ? { truncationReasons: [...state.reasons] } : {}),
  };
  return { sample, serializedBytes };
}

function ensureTopicExists(deps: ReadOnlyAdapterDeps, topicName: string): void {
  const pipeline = deps.getMessagePipelineState();
  const found = pipeline.sortedTopics.some((item) => item.name === topicName);
  if (!found) {
    throw new AIControlError({
      code: AI_ERROR_CODE.TOPIC_NOT_FOUND,
      message: `Topic ${topicName} is not available on the active data source`,
      details: {
        availableCandidates: findTopicCandidates(
          pipeline.sortedTopics.map((item) => item.name),
          topicName,
        ),
      },
      documentation: "docs/features/ai-control/README.md",
    });
  }
}

function sourceRevision(deps: ReadOnlyAdapterDeps): string {
  const { playerState } = deps.getMessagePipelineState();
  return `${playerState.playerId}:${playerState.urlState?.sourceId ?? "none"}`;
}

function buildSampleResult(params: {
  topic: string;
  raw: readonly RawTopicMessage[];
  maxDepth: number;
  maxBytes: number;
  revision: string;
  extraTruncationReasons?: string[];
}): TopicSampleResult {
  const reasons = new Set<string>(params.extraTruncationReasons ?? []);
  const samples: MessageSampleResult[] = [];
  let totalBytes = 0;
  for (const raw of params.raw) {
    const { sample, serializedBytes } = serializeRawMessage(raw, params.maxDepth);
    if (totalBytes + serializedBytes > params.maxBytes && samples.length > 0) {
      reasons.add("bytes");
      break;
    }
    totalBytes += serializedBytes;
    for (const reason of sample.truncationReasons ?? []) {
      reasons.add(reason);
    }
    samples.push(sample);
  }
  return {
    topic: params.topic,
    samples,
    truncated: reasons.size > 0,
    ...(reasons.size > 0 ? { truncationReasons: [...reasons] } : {}),
    totalBytes,
    sourceRevision: params.revision,
  };
}

async function readTopicSample(
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
): Promise<TopicSampleResult> {
  const topicName = requireTopicName(input);
  ensureTopicExists(deps, topicName);
  const limits = resolveLimits(deps);
  const limit = clampNumber(input?.limit, 1, limits.maxSamples, Math.min(20, limits.maxSamples));
  const maxDepth = clampNumber(input?.maxDepth, 1, limits.maxSchemaDepth, limits.maxSchemaDepth);
  const maxBytes = clampNumber(input?.maxBytes, 1, limits.maxResponseBytes, limits.maxResponseBytes);
  const raw = await deps.sampleTopicMessages(topicName, {
    limit,
    timeoutMs: limits.requestTimeoutMs,
  });
  return buildSampleResult({
    topic: topicName,
    raw,
    maxDepth,
    maxBytes,
    revision: sourceRevision(deps),
  });
}

async function readTopicLatest(
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
): Promise<TopicSampleResult> {
  const topicName = requireTopicName(input);
  ensureTopicExists(deps, topicName);
  const limits = resolveLimits(deps);
  const maxDepth = clampNumber(input?.maxDepth, 1, limits.maxSchemaDepth, limits.maxSchemaDepth);
  const raw = await deps.sampleTopicMessages(topicName, {
    limit: 1,
    timeoutMs: limits.requestTimeoutMs,
  });
  return buildSampleResult({
    topic: topicName,
    raw: raw.slice(-1),
    maxDepth,
    maxBytes: limits.maxResponseBytes,
    revision: sourceRevision(deps),
  });
}

async function readTopicQueryRange(
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
): Promise<TopicSampleResult> {
  const topicName = requireTopicName(input);
  ensureTopicExists(deps, topicName);
  const start = parseTimePoint(input?.start, "start");
  const end = parseTimePoint(input?.end, "end");
  const limits = resolveLimits(deps);
  const maxMessages = clampNumber(input?.maxMessages, 1, limits.maxSamples, limits.maxSamples);
  const maxDepth = clampNumber(input?.maxDepth, 1, limits.maxSchemaDepth, limits.maxSchemaDepth);
  const maxBytes = clampNumber(input?.maxBytes, 1, limits.maxResponseBytes, limits.maxResponseBytes);

  const raw = await deps.queryTopicMessages(topicName, { start, end }, {
    maxMessages,
    maxBytes,
    timeoutMs: limits.requestTimeoutMs,
  });
  if (raw == undefined) {
    throw new AIControlError({
      code: AI_ERROR_CODE.UNSUPPORTED_BY_SOURCE,
      message:
        "The active data source does not support time-range iteration; use topic.sample for live sampling",
      details: { topic: topicName },
    });
  }
  const extraReasons: string[] = [];
  if (raw.messages.length >= maxMessages) {
    extraReasons.push("count");
  }
  if (raw.truncated) {
    extraReasons.push("bytes-or-timeout");
  }
  return buildSampleResult({
    topic: topicName,
    raw: raw.messages,
    maxDepth,
    maxBytes,
    revision: sourceRevision(deps),
    extraTruncationReasons: extraReasons,
  });
}

function toAlertSummary(alerts: readonly { severity: string; message: string; tip?: string }[] | undefined): PlayerAlertSummary[] {
  return (alerts ?? []).map((alert) => ({
    severity: alert.severity,
    message: alert.message,
    ...(alert.tip != undefined ? { tip: alert.tip } : {}),
  }));
}

function bigintToMs(value: bigint | undefined): number | undefined {
  if (value == undefined) {
    return undefined;
  }
  const asNumber = Number(value);
  return Number.isFinite(asNumber) ? asNumber / 1e6 : undefined;
}

function bigintToTimePoint(value: bigint | undefined): TimePoint | undefined {
  if (value == undefined) {
    return undefined;
  }
  const sec = Number(value / 1_000_000_000n);
  const nsec = Number(value % 1_000_000_000n);
  if (!Number.isFinite(sec) || !Number.isFinite(nsec)) {
    return undefined;
  }
  return { sec, nsec };
}

function readTopicAggregate(
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
): TopicAggregateResult {
  const topicName = requireTopicName(input);
  ensureTopicExists(deps, topicName);
  const pipeline = deps.getMessagePipelineState();
  const revision = sourceRevision(deps);
  const stats = pipeline.eventTimeStats.get(topicName);
  const unsupported: string[] = [];
  if (!stats) {
    unsupported.push("event-time-stats");
  }

  const lastEventTime = bigintToTimePoint(stats?.latestSample.eventTime);
  const lastTimelineTime = bigintToTimePoint(stats?.latestSample.timelineTime);
  let stale: boolean | undefined;
  const currentTime = pipeline.playerState.activeData?.currentTime;
  if (currentTime != undefined && stats != undefined) {
    const currentNs = currentTime.sec * 1e9 + currentTime.nsec;
    const lastNs = Number(stats.latestSample.timelineTime);
    stale = currentNs - lastNs > 2e9;
  } else {
    unsupported.push("staleness");
  }

  const evidence: EvidenceRef[] = [
    {
      capability: CAPABILITY_ID.TOPIC_AGGREGATE,
      topic: topicName,
      sourceRevision: revision,
      ...(lastEventTime != undefined ? { time: lastEventTime } : {}),
    },
  ];

  return {
    topic: topicName,
    sourceRevision: revision,
    ...(stats != undefined ? { qualityCounts: { ...stats.aggregate.qualityCounts } } : {}),
    ...(stats != undefined ? { outOfOrderCount: stats.aggregate.outOfOrderCount } : {}),
    ...(bigintToMs(stats?.aggregate.intervalMeanNs) != undefined
      ? { intervalMeanMs: bigintToMs(stats?.aggregate.intervalMeanNs) }
      : {}),
    ...(bigintToMs(stats?.aggregate.intervalMaxNs) != undefined
      ? { intervalMaxMs: bigintToMs(stats?.aggregate.intervalMaxNs) }
      : {}),
    ...(lastEventTime != undefined ? { lastEventTime } : {}),
    ...(lastTimelineTime != undefined ? { lastTimelineTime } : {}),
    ...(stale != undefined ? { stale } : {}),
    alerts: toAlertSummary(pipeline.playerState.alerts),
    unsupported,
    evidence,
  };
}

function schemaHasFieldPath(
  deps: ReadOnlyAdapterDeps,
  topicName: string,
  fieldPath: string,
): boolean | undefined {
  const pipeline = deps.getMessagePipelineState();
  const topic = pipeline.sortedTopics.find((item) => item.name === topicName);
  if (!topic?.schemaName) {
    return undefined;
  }
  const rootSchema = pipeline.datatypes.get(topic.schemaName);
  if (!rootSchema) {
    return undefined;
  }
  let definitions: readonly { name: string; type: string; isComplex?: boolean }[] =
    rootSchema.definitions;
  const segments = fieldPath.split(".").filter(Boolean);
  for (const [index, segment] of segments.entries()) {
    const field = definitions.find((item) => item.name === segment);
    if (!field) {
      return false;
    }
    if (index === segments.length - 1) {
      return true;
    }
    if (field.isComplex !== true) {
      return false;
    }
    const nested = pipeline.datatypes.get(field.type);
    if (!nested) {
      return undefined;
    }
    definitions = nested.definitions;
  }
  return true;
}

function readDiagnosticsVisibilityExplain(
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
): VisibilityExplainResult {
  const topicName = requireTopicName(input);
  const pipeline = deps.getMessagePipelineState();
  const reasons: string[] = [];
  const unverified: string[] = [];
  const topic = pipeline.sortedTopics.find((item) => item.name === topicName);

  if (!topic) {
    reasons.push("TOPIC_NOT_FOUND");
  } else {
    const subscribed = pipeline.subscriptions.some((sub) => sub.topic === topicName);
    if (!subscribed) {
      reasons.push("NOT_SUBSCRIBED");
    }
    const stats = pipeline.eventTimeStats.get(topicName);
    if (!stats) {
      reasons.push("NO_MESSAGES_OBSERVED");
      unverified.push("topic may not have been observed since the source started");
    }
    if (topic.schemaName && !pipeline.datatypes.get(topic.schemaName)) {
      reasons.push("SCHEMA_MISSING");
    }
    const fieldPath = input?.fieldPath;
    if (typeof fieldPath === "string" && fieldPath.length > 0) {
      const hasField = schemaHasFieldPath(deps, topicName, fieldPath);
      if (hasField === false) {
        reasons.push("FIELD_NOT_FOUND");
      } else if (hasField == undefined) {
        unverified.push("field path could not be verified against the schema");
      }
    }
    const alerts = pipeline.playerState.alerts ?? [];
    const timeOrTfAlerts = alerts.filter((alert) =>
      /time|clock|transform|\btf\b/i.test(alert.message),
    );
    if (timeOrTfAlerts.length > 0) {
      reasons.push("PLAYER_ALERT_TIME_OR_TF");
    }
    const panelId = input?.panelId;
    if (typeof panelId === "string" && panelId.length > 0) {
      const visibility = deps.getPanelVisibility?.(panelId);
      if (visibility?.known === true && visibility.visible === false) {
        reasons.push("PANEL_HIDDEN");
      } else if (visibility?.known !== true) {
        unverified.push("panel visibility is not verifiable from this context");
      }
    }
    unverified.push("TF availability and time basis alignment require manual confirmation unless a player alert is present");
  }

  const blocking = new Set([
    "TOPIC_NOT_FOUND",
    "NOT_SUBSCRIBED",
    "SCHEMA_MISSING",
    "FIELD_NOT_FOUND",
    "PANEL_HIDDEN",
  ]);
  const visible = reasons.every((reason) => !blocking.has(reason));

  const evidence: EvidenceRef[] = [
    {
      capability: CAPABILITY_ID.DIAGNOSTICS_VISIBILITY_EXPLAIN,
      topic: topicName,
      sourceRevision: sourceRevision(deps),
      ...(typeof input?.fieldPath === "string" ? { fieldPath: input.fieldPath } : {}),
    },
  ];

  return {
    topic: topicName,
    visible,
    reasons,
    unverified,
    alerts: toAlertSummary(pipeline.playerState.alerts),
    evidence,
  };
}

function extractLayoutPlan(input: Record<string, unknown> | undefined): LayoutPlan {
  const candidate =
    input?.plan != undefined && typeof input.plan === "object" ? input.plan : input;
  const record = candidate as Partial<LayoutPlan> | undefined;
  if (
    record == undefined ||
    !Array.isArray(record.panels) ||
    typeof record.name !== "string" ||
    (record.direction !== "row" && record.direction !== "column") ||
    typeof record.sourceRevision !== "string" ||
    typeof record.baseLayoutRevision !== "string"
  ) {
    throw new AIControlError({
      code: AI_ERROR_CODE.INVALID_REQUEST,
      message: "A layout plan object with panels, name, direction and revisions is required",
    });
  }
  return record as LayoutPlan;
}

function readLayoutPlan(
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
): LayoutPlan {
  const panelsRaw = input?.panels;
  if (!Array.isArray(panelsRaw) || panelsRaw.length === 0) {
    throw new AIControlError({
      code: AI_ERROR_CODE.INVALID_REQUEST,
      message: "A non-empty panels array is required",
    });
  }
  const direction =
    input?.direction === "row" ? "row" : input?.direction === "column" ? "column" : undefined;
  return buildLayoutPlan(
    {
      ...(typeof input?.name === "string" ? { name: input.name } : {}),
      ...(direction != undefined ? { direction } : {}),
      panels: panelsRaw as PlannerPanelInput[],
    },
    deps.getPlannerContext(),
  );
}

function readLayoutValidate(
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
): LayoutValidationResult {
  return validateLayoutPlan(extractLayoutPlan(input), deps.getPlannerContext());
}

function readLayoutDiff(
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
): LayoutDiffResult {
  return diffLayoutPlan(extractLayoutPlan(input), deps.getPlannerContext());
}

async function readLayoutApplyPlan(
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
): Promise<LayoutApplyResult> {
  if (input?.confirm !== true) {
    throw new AIControlError({
      code: AI_ERROR_CODE.INVALID_REQUEST,
      message: "layout.apply-plan is a write capability and requires confirm: true",
    });
  }
  const plan = extractLayoutPlan(input);
  const context = deps.getPlannerContext();
  const validation = validateLayoutPlan(plan, context);
  if (!validation.valid) {
    throw new AIControlError({
      code: AI_ERROR_CODE.INVALID_REQUEST,
      message: "Layout plan failed validation",
      details: { problems: validation.problems },
    });
  }
  if (plan.sourceRevision !== context.sourceRevision) {
    throw new AIControlError({
      code: AI_ERROR_CODE.INVALID_REQUEST,
      message: "Layout plan is stale: the data source changed since the plan was created",
      details: { expected: context.sourceRevision, actual: plan.sourceRevision },
    });
  }
  if (plan.baseLayoutRevision !== context.layoutRevision) {
    throw new AIControlError({
      code: AI_ERROR_CODE.INVALID_REQUEST,
      message: "Layout plan is stale: the working layout changed since the plan was created",
      details: { expected: context.layoutRevision, actual: plan.baseLayoutRevision },
    });
  }
  return await deps.applyLayoutPlan(plan);
}

type CapabilityHandler = (
  deps: ReadOnlyAdapterDeps,
  input: Record<string, unknown> | undefined,
) => unknown;

/**
 * Single source of truth for the capabilities this build can actually serve.
 * Kept as a map (instead of a switch) so the registry and this list can be
 * cross-checked by tooling.
 */
const CAPABILITY_HANDLERS: Record<string, CapabilityHandler> = {
  [CAPABILITY_ID.CAPABILITIES]: (deps) => readCapabilities(deps),
  [CAPABILITY_ID.APP_STATUS]: async (deps) => await readAppStatus(deps),
  [CAPABILITY_ID.DATA_SOURCE_LIST]: (deps) => readDataSourceList(deps),
  [CAPABILITY_ID.DATA_SOURCE_STATUS]: (deps) => readDataSourceStatus(deps),
  [CAPABILITY_ID.TOPIC_LIST]: (deps) => readTopicList(deps),
  [CAPABILITY_ID.TOPIC_SCHEMA]: (deps, input) => readTopicSchema(deps, input),
  [CAPABILITY_ID.TOPIC_SAMPLE]: async (deps, input) => await readTopicSample(deps, input),
  [CAPABILITY_ID.TOPIC_LATEST]: async (deps, input) => await readTopicLatest(deps, input),
  [CAPABILITY_ID.TOPIC_QUERY_RANGE]: async (deps, input) => await readTopicQueryRange(deps, input),
  [CAPABILITY_ID.TOPIC_AGGREGATE]: (deps, input) => readTopicAggregate(deps, input),
  [CAPABILITY_ID.DIAGNOSTICS_VISIBILITY_EXPLAIN]: (deps, input) =>
    readDiagnosticsVisibilityExplain(deps, input),
  [CAPABILITY_ID.LAYOUT_PLAN]: (deps, input) => readLayoutPlan(deps, input),
  [CAPABILITY_ID.LAYOUT_VALIDATE]: (deps, input) => readLayoutValidate(deps, input),
  [CAPABILITY_ID.LAYOUT_DIFF]: (deps, input) => readLayoutDiff(deps, input),
  [CAPABILITY_ID.LAYOUT_APPLY_PLAN]: async (deps, input) => await readLayoutApplyPlan(deps, input),
  [CAPABILITY_ID.PLAYBACK_STATUS]: (deps) => readPlaybackStatus(deps),
};

export const HANDLED_CAPABILITY_IDS: readonly string[] = Object.freeze(
  Object.keys(CAPABILITY_HANDLERS),
);

export async function executeCapability(
  deps: ReadOnlyAdapterDeps,
  capability: unknown,
  input: unknown,
): Promise<AIResponse<unknown>> {
  try {
    if (typeof capability !== "string" || capability.length === 0) {
      throw new AIControlError({
        code: AI_ERROR_CODE.INVALID_REQUEST,
        message: "Missing capability id",
        details: { expected: "capability (string)" },
      });
    }
    const normalizedInput =
      input == undefined || (typeof input === "object" && !Array.isArray(input))
        ? (input as Record<string, unknown> | undefined)
        : undefined;
    if (input != undefined && normalizedInput == undefined) {
      throw new AIControlError({
        code: AI_ERROR_CODE.INVALID_REQUEST,
        message: "capability input must be an object",
      });
    }

    const descriptor = getCapabilityDescriptor(capability);
    if (!descriptor) {
      throw new AIControlError({
        code: AI_ERROR_CODE.CAPABILITY_UNAVAILABLE,
        message: `Capability ${capability} is not declared by this build`,
        details: {
          knownCapabilities: implementedCapabilityVersions(),
        },
        documentation: "docs/features/ai-control/README.md",
      });
    }
    if (descriptor.status !== "implemented") {
      throw new AIControlError({
        code: AI_ERROR_CODE.NOT_IMPLEMENTED,
        message: `Capability ${capability} is declared but not implemented in this build`,
        details: {
          declaredVersion: descriptor.version,
          status: descriptor.status,
        },
        documentation: descriptor.documentation,
      });
    }

    const handler = CAPABILITY_HANDLERS[capability];
    if (!handler) {
      throw new AIControlError({
        code: AI_ERROR_CODE.NOT_IMPLEMENTED,
        message: `Capability ${capability} is registered but has no handler in this build`,
        documentation: descriptor.documentation,
      });
    }
    const schemaProblems = validateJsonSchema(descriptor.inputSchema, normalizedInput ?? {});
    if (schemaProblems.length > 0) {
      throw new AIControlError({
        code: AI_ERROR_CODE.INVALID_REQUEST,
        message: `Input does not satisfy the ${capability} input schema`,
        details: { problems: schemaProblems },
        documentation: descriptor.documentation,
      });
    }
    const data = await handler(deps, normalizedInput);
    return { ok: true, data };
  } catch (error) {
    return { ok: false, error: toAIError(error) };
  }
}





export function createReadOnlyClient(deps: ReadOnlyAdapterDeps): LichtblickClient {
  return createLichtblickClient({
    call: async (capability, input) => await executeCapability(deps, capability, input),
  });
}
