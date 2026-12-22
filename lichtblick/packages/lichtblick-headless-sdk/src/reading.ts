// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { TimePoint } from "@lichtblick/ai-contracts";

export type { TimePoint };

export type SampleLimitReason =
  | "count"
  | "bytes"
  | "depth"
  | "binary-elided"
  | "source-exhausted";

export type SampleOptions = {
  limit?: number;
  maxBytes?: number;
  maxDepth?: number;
};

export type MessageSample = {
  topic: string;
  receiveTime?: TimePoint;
  publishTime?: TimePoint;
  schemaName?: string;
  message?: unknown;
  sizeBytes?: number;
  binaryFields?: string[];
  truncated: boolean;
  truncationReasons?: SampleLimitReason[];
};

export type MessageSamplePage = {
  topic: string;
  samples: MessageSample[];
  truncated: boolean;
  truncationReasons?: SampleLimitReason[];
  totalBytes?: number;
  nextCursor?: string;
};

export type BoundedRangeQuery = {
  topic: string;
  start: TimePoint;
  end: TimePoint;
  maxMessages: number;
  maxBytes?: number;
};

export type MessageBatch = {
  topic: string;
  messages: MessageSample[];
  firstReceiveTime?: TimePoint;
  lastReceiveTime?: TimePoint;
  truncated: boolean;
  done: boolean;
};
