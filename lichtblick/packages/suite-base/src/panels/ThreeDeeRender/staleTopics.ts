// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { Topic } from "@lichtblick/suite";
import { getTopicStaleTimeout, timePolicy } from "@lichtblick/suite-base/util/timePolicy";

export const STALE_TOPIC_TIMEOUT_NS = timePolicy.genericStale.durationNs;

export function isStaleTopicMessage(args: {
  currentTime: bigint;
  receiveTime: bigint;
  topicName: string | undefined;
  topicsByName: ReadonlyMap<string, Topic> | undefined;
}): boolean {
  const { currentTime, receiveTime, topicName, topicsByName } = args;
  if (topicName == undefined || receiveTime < 0n || currentTime <= receiveTime) {
    return false;
  }

  const schemaName = topicsByName?.get(topicName)?.schemaName;
  const timeoutNs = getTopicStaleTimeout(topicName, schemaName);
  if (timeoutNs == undefined) {
    return false;
  }

  return currentTime - receiveTime > timeoutNs;
}
