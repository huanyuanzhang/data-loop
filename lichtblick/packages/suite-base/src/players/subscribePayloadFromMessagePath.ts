// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { parseMessagePath, MessagePathPart } from "@lichtblick/message-path";

import { SubscriptionPreloadType, SubscribePayload } from "./types";

/**
 * 从消息路径推导订阅负载。
 * 如果路径已经落到字段级别，则只订阅首个字段，减少不必要的数据回传。
 */
export function subscribePayloadFromMessagePath(
  path: string,
  preloadType?: SubscriptionPreloadType,
  samplingRequest?: SubscribePayload["samplingRequest"],
): undefined | SubscribePayload {
  const parsedPath = parseMessagePath(path);

  if (!parsedPath) {
    return undefined;
  }

  type NamePart = MessagePathPart & { type: "name" };

  // 这里故意只取首个 name 段；下游字段切片目前以顶层字段订阅为粒度。
  const firstField = parsedPath.messagePath.find(
    (element): element is NamePart => element.type === "name",
  );

  if (!firstField) {
    const payload: SubscribePayload = {
      topic: parsedPath.topicName,
      preloadType: preloadType ?? "partial",
    };
    if (samplingRequest) {
      payload.samplingRequest = samplingRequest;
    }
    return payload;
  }

  const payload: SubscribePayload = {
    topic: parsedPath.topicName,
    preloadType: preloadType ?? "partial",
    fields: [firstField.name],
  };
  if (samplingRequest) {
    payload.samplingRequest = samplingRequest;
  }
  return payload;
}
