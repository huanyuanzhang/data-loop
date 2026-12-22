// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  AIControlError,
  CAPABILITY_ID,
  type AIResponse,
  type AppStatusResult,
  type CapabilityManifest,
  type DataSourceStatusResult,
  type DataSourceSummary,
  type MessageSchemaResult,
  type PlaybackStatusResult,
  type TopicSampleResult,
  type TopicSummary,
} from "@lichtblick/ai-contracts";

import type { AppApi, DataSourceApi, LichtblickClient, PlaybackApi, TopicApi } from "./api";
import type {
  BoundedRangeQuery,
  MessageBatch,
  MessageSamplePage,
  SampleOptions,
} from "./reading";

/**
 * Transport-neutral capability boundary. The runtime can be a Renderer
 * adapter, a local HTTP client, or a test double without changing the SDK
 * surface exposed to callers.
 */
export type CapabilityTransport = {
  call: (
    capability: string,
    input?: Record<string, unknown>,
  ) => Promise<AIResponse<unknown>>;
};

async function callCapability(
  transport: CapabilityTransport,
  capability: string,
  input?: Record<string, unknown>,
): Promise<unknown> {
  const response = await transport.call(capability, input);
  if (response.ok) {
    return response.data;
  }
  throw new AIControlError({
    code: response.error.code,
    message: response.error.message,
    retryable: response.error.retryable,
    details: response.error.details,
    documentation: response.error.documentation,
  });
}

export function createLichtblickClient(transport: CapabilityTransport): LichtblickClient {
  const topics: TopicApi = {
    list: async () =>
      (await callCapability(transport, CAPABILITY_ID.TOPIC_LIST)) as readonly TopicSummary[],
    schema: async (topic: string) =>
      (await callCapability(transport, CAPABILITY_ID.TOPIC_SCHEMA, { topic })) as MessageSchemaResult,
    sample: async (topic: string, options?: SampleOptions) =>
      (await callCapability(transport, CAPABILITY_ID.TOPIC_SAMPLE, {
        topic,
        ...(options ?? {}),
      })) as MessageSamplePage,
    latest: async (topic: string) =>
      (await callCapability(transport, CAPABILITY_ID.TOPIC_LATEST, { topic })) as MessageSamplePage,
    query: (range: BoundedRangeQuery) => ({
      async *[Symbol.asyncIterator](): AsyncIterator<MessageBatch> {
        const result = (await callCapability(transport, CAPABILITY_ID.TOPIC_QUERY_RANGE, {
          topic: range.topic,
          start: range.start,
          end: range.end,
          maxMessages: range.maxMessages,
          ...(range.maxBytes != undefined ? { maxBytes: range.maxBytes } : {}),
        })) as TopicSampleResult;
        yield {
          topic: result.topic,
          messages: result.samples as unknown as MessageBatch["messages"],
          truncated: result.truncated,
          done: true,
        };
      },
    }),
  };

  const app: AppApi = {
    status: async () =>
      (await callCapability(transport, CAPABILITY_ID.APP_STATUS)) as AppStatusResult,
  };

  const playback: PlaybackApi = {
    status: async () =>
      (await callCapability(transport, CAPABILITY_ID.PLAYBACK_STATUS)) as PlaybackStatusResult,
  };

  const dataSources: DataSourceApi = {
    list: async () =>
      (await callCapability(transport, CAPABILITY_ID.DATA_SOURCE_LIST)) as readonly DataSourceSummary[],
    status: async () =>
      (await callCapability(transport, CAPABILITY_ID.DATA_SOURCE_STATUS)) as DataSourceStatusResult,
  };

  return {
    capabilities: async () =>
      (await callCapability(transport, CAPABILITY_ID.CAPABILITIES)) as CapabilityManifest,
    app,
    topics,
    playback,
    dataSources,
  };
}
