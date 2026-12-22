// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { MessagePathPart, MessagePath, MessagePathName } from "@lichtblick/message-path";
import type { Immutable } from "@lichtblick/suite";
import type {
  SubscribePayload,
  SubscriptionPreloadType,
} from "@lichtblick/suite-base/players/types";
import type { TimestampMethod } from "@lichtblick/suite-base/util/time";

const typeIsName = (part: Immutable<MessagePathPart>) => part.type === "name";

/** path To Subscribe Payload */
export function pathToSubscribePayload(
  path: Immutable<MessagePath>,
  preloadType: SubscriptionPreloadType,
  convertTo?: string,
  timestampMethod?: TimestampMethod,
): SubscribePayload | undefined {
  const { messagePath: parts, topicName: topic } = path;

  const firstField: MessagePathName | undefined = parts.find(typeIsName);

  if (firstField == undefined || firstField.name.length === 0) {
    return undefined;
  }

  if (convertTo != undefined) {
    return {
      topic,
      preloadType,
    };
  }

  // Always subscribe to header so it is available for header stamp mode
  const fields = new Set(["header", firstField.name]);
  if (timestampMethod === "messageTimestamp") {
    fields.add("timestamp");
  }

  for (const part of parts) {
    // We want to take _all_ of filters that start path, since these can
    // be chained
    if (part.type !== "filter") {
      break;
    }

    const { path: filterPath } = part;
    const field = filterPath[0];
    if (field == undefined) {
      continue;
    }

    fields.add(field);
  }

  return {
    topic,
    preloadType,
    fields: Array.from(fields),
  };
}
