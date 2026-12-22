// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type {
  AppStatusResult,
  CapabilityManifest,
  DataSourceStatusResult,
  DataSourceSummary,
  MessageSchemaResult,
  PlaybackStatusResult,
  TopicSummary,
} from "@lichtblick/ai-contracts";

import type { BoundedRangeQuery, MessageBatch, MessageSamplePage, SampleOptions } from "./reading";

export type {
  AppStatusResult,
  CapabilityManifest,
  DataSourceStatusResult,
  DataSourceSummary,
  MessageSchemaResult,
  PlaybackStatusResult,
  TopicSummary,
};

export interface TopicApi {
  list(): Promise<readonly TopicSummary[]>;
  schema(topic: string): Promise<MessageSchemaResult>;
  sample(topic: string, options?: SampleOptions): Promise<MessageSamplePage>;
  latest(topic: string): Promise<MessageSamplePage>;
  query(range: BoundedRangeQuery): AsyncIterable<MessageBatch>;
}

export interface PlaybackApi {
  status(): Promise<PlaybackStatusResult>;
}

export interface DataSourceApi {
  list(): Promise<readonly DataSourceSummary[]>;
  status(): Promise<DataSourceStatusResult>;
}

export interface AppApi {
  status(): Promise<AppStatusResult>;
}

export interface LichtblickClient {
  capabilities(): Promise<CapabilityManifest>;
  readonly app: AppApi;
  readonly topics: TopicApi;
  readonly playback: PlaybackApi;
  readonly dataSources: DataSourceApi;
}
