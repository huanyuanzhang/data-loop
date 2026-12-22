// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/
//
// This file incorporates work covered by the following copyright and
// permission notice:
//
//   Copyright 2019-2021 Cruise LLC
//
//   This source code is licensed under the Apache License, Version 2.0,
//   found at http://www.apache.org/licenses/LICENSE-2.0
//   You may not use this file except in compliance with the License.

import * as _ from "lodash-es";
import { useCallback } from "react";

import { useDeepMemo } from "@lichtblick/hooks";
import { MessageEvent, SubscribePayload } from "@lichtblick/suite-base/players/types";
import concatAndTruncate from "@lichtblick/suite-base/util/concatAndTruncate";

import { useMessageReducer } from "./useMessageReducer";

// topic 名来自运行时订阅，键集合无法在编译期穷举。
type UnknownMessageEventsByTopic = Record<string, readonly MessageEvent[]>;

/**
 * 订阅一组 topic，并把最近的消息按 topic 聚合给面板使用。
 */
export function useMessagesByTopic(params: {
  topics: readonly string[] | SubscribePayload[];
  historySize: number;
}): Record<string, readonly MessageEvent[]> {
  const { historySize, topics } = params;
  const requestedTopics = useDeepMemo(topics);

  const addMessages = useCallback(
    (prevMessagesByTopic: UnknownMessageEventsByTopic, messages: readonly MessageEvent[]) => {
      const newMessagesByTopic = _.groupBy(messages, "topic");
      const ret: UnknownMessageEventsByTopic = { ...prevMessagesByTopic };
      Object.entries(newMessagesByTopic).forEach(([topic, newMessages]) => {
        const retTopic = ret[topic];
        if (retTopic) {
          // 仅对当前已追踪的 topic 追加消息，并按 historySize 截断历史窗口。
          ret[topic] = concatAndTruncate(retTopic, newMessages, historySize);
        }
      });
      return ret;
    },
    [historySize],
  );

  const restore = useCallback(
    (prevMessagesByTopic?: UnknownMessageEventsByTopic) => {
      const newMessagesByTopic: UnknownMessageEventsByTopic = {};
      // topic 集合变化时尽量复用旧缓存，减少面板因为切换订阅而“瞬间清空”。
      for (const topic of requestedTopics) {
        const topicName = typeof topic === "string" ? topic : topic.topic;
        const prevMessages = prevMessagesByTopic?.[topicName];
        newMessagesByTopic[topicName] = prevMessages?.slice(-historySize) ?? [];
      }
      return newMessagesByTopic;
    },
    [requestedTopics, historySize],
  );

  return useMessageReducer({
    topics: requestedTopics,
    restore,
    addMessages,
  });
}
