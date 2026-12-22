// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

export type TimePoint = {
  sec: number;
  nsec: number;
};

export type TopicSummary = {
  name: string;
  schemaName?: string;
};

export type MessageSchemaField = {
  name: string;
  type: string;
  isArray: boolean;
  isComplex?: boolean;
  fields?: MessageSchemaField[];
  truncated?: boolean;
};

export type MessageSchemaResult = {
  topic: string;
  schemaName?: string;
  semantics?: Record<string, unknown>;
  fields: MessageSchemaField[];
  depthLimited: boolean;
};

export type PlayerAlertSummary = {
  severity: string;
  message: string;
  tip?: string;
};

export type PlaybackStatusResult = {
  presence: string;
  playerId?: string;
  name?: string;
  profile?: string;
  capabilities: string[];
  alerts: PlayerAlertSummary[];
  activeData?: {
    currentTime?: TimePoint;
    startTime?: TimePoint;
    endTime?: TimePoint;
    isPlaying?: boolean;
    speed?: number;
    lastSeekTime?: number;
    totalBytesReceived?: number;
    messageCount?: number;
  };
};

export type MessageSampleResult = {
  topic: string;
  receiveTime?: TimePoint;
  publishTime?: TimePoint;
  schemaName?: string;
  message?: unknown;
  sizeBytes?: number;
  binaryFields?: string[];
  truncated: boolean;
  truncationReasons?: string[];
};

export type TopicSampleResult = {
  topic: string;
  samples: MessageSampleResult[];
  truncated: boolean;
  truncationReasons?: string[];
  totalBytes?: number;
  sourceRevision?: string;
};

export type EvidenceRef = {
  capability: string;
  topic?: string;
  fieldPath?: string;
  time?: TimePoint;
  value?: unknown;
  sourceRevision?: string;
  truncated?: boolean;
};

export type TopicAggregateResult = {
  topic: string;
  sourceRevision: string;
  qualityCounts?: Record<string, number>;
  outOfOrderCount?: number;
  intervalMeanMs?: number;
  intervalMaxMs?: number;
  lastEventTime?: TimePoint;
  lastTimelineTime?: TimePoint;
  stale?: boolean;
  alerts?: PlayerAlertSummary[];
  unsupported: string[];
  evidence: EvidenceRef[];
};

export type VisibilityExplainResult = {
  topic: string;
  visible: boolean;
  reasons: string[];
  unverified: string[];
  alerts?: PlayerAlertSummary[];
  evidence: EvidenceRef[];
};

export type DataSourceSummary = {
  id: string;
  type?: string;
  displayName?: string;
  description?: string;
  supportedFileTypes?: string[];
};

export type LayoutPanelPlan = {
  id: string;
  type: string;
  topic?: string;
  config: Record<string, unknown>;
  rationale: string;
};

export type LayoutPlan = {
  name: string;
  direction: "row" | "column";
  sourceRevision: string;
  baseLayoutRevision: string;
  panels: LayoutPanelPlan[];
  warnings: string[];
  /** Issued by the desktop control server after an external plan request. */
  planId?: string;
  /** Issued with planId and required for an external apply request. */
  confirmationToken?: string;
};

export type LayoutPlanProblem = {
  code: string;
  message: string;
  panelId?: string;
};

export type LayoutValidationResult = {
  valid: boolean;
  problems: LayoutPlanProblem[];
  panelCount: number;
  oversized: boolean;
};

export type LayoutDiffEntry = {
  panelId: string;
  type: string;
  topic?: string;
  fields: string[];
};

export type LayoutDiffResult = {
  added: LayoutDiffEntry[];
  removed: LayoutDiffEntry[];
  changed: LayoutDiffEntry[];
  unchanged: string[];
};

export type LayoutApplyResult = {
  applied: boolean;
  layoutId?: string;
  name?: string;
  panelIds: string[];
  readback?: Record<string, unknown>;
};

export type DataSourceStatusResult = {
  currentSourceId?: string;
  presence: string;
  playerId?: string;
  playerName?: string;
  profile?: string;
  topicCount: number;
  capabilities: string[];
  alerts: PlayerAlertSummary[];
  source?: DataSourceSummary;
  topicsPreview?: TopicSummary[];
};

export type AppStatusResult = {
  appVersion: string;
  contractVersion: number;
  bridgeReady: boolean;
  hasDataSource: boolean;
  currentLayout?: {
    id: string;
    name: string;
    loading?: boolean;
  };
  selectedPanelIds?: string[];
  layoutCount?: number;
  isBusy?: boolean;
  source?: DataSourceStatusResult;
  playback?: PlaybackStatusResult;
  workspace?: Record<string, unknown>;
};
