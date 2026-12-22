// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/
//
// This file incorporates work covered by the following copyright and
// permission notice:
//
//   Copyright 2018-2021 Cruise LLC
//
//   This source code is licensed under the Apache License, Version 2.0,
//   found at http://www.apache.org/licenses/LICENSE-2.0
//   You may not use this file except in compliance with the License.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";

import { useShallowMemo } from "@lichtblick/hooks";
import Log from "@lichtblick/log";
import {
  MessagePipelineContext,
  useMessagePipeline,
} from "@lichtblick/suite-base/components/MessagePipeline";
import useShouldNotChangeOften from "@lichtblick/suite-base/hooks/useShouldNotChangeOften";
import {
  MessageEvent,
  PlayerStateActiveData,
  SubscribePayload,
  SubscriptionPreloadType,
} from "@lichtblick/suite-base/players/types";

const log = Log.getLogger(__filename);

type MessageReducer<T> = (state: T, message: MessageEvent) => T;
type MessagesReducer<T> = (state: T, messages: readonly MessageEvent[]) => T;

// 通用订阅归约 hook：负责管理订阅、seek 恢复和增量消息归并。
type Params<T> = {
  /**
   * 需要订阅的 topic，可直接给字符串，也可给完整 SubscribePayload。
   */
  topics: readonly string[] | SubscribePayload[];
  /**
   * 字符串 topic 订阅时使用的 preload 策略。
   * @default "partial"
   */
  preloadType?: SubscriptionPreloadType;

  /**
   * 初始化、seek 或 reducer 引用变化时调用，用于重建归约状态。
   */
  restore: (state: T | undefined) => T;

  /**
   * 单条消息归约器。
   */
  addMessage?: MessageReducer<T>;
  /**
   * 批量消息归约器。
   */
  addMessages?: MessagesReducer<T>;
};

function selectSetSubscriptions(ctx: MessagePipelineContext) {
  return ctx.setSubscriptions;
}

export function useMessageReducer<T>(props: Params<T>): T {
  const [id] = useState(() => uuidv4());
  const { restore, addMessage, addMessages, preloadType = "partial" } = props;

  // 调用方必须在“逐条归约”和“批量归约”之间二选一，避免语义冲突。
  if ([props.addMessage, props.addMessages].filter(Boolean).length !== 1) {
    throw new Error(
      "useMessageReducer must be provided with exactly one of addMessage or addMessages",
    );
  }

  useShouldNotChangeOften(props.restore, () => {
    log.warn(
      "useMessageReducer restore() is changing frequently. " +
        "restore() will be called each time it changes, so a new function " +
        "shouldn't be created on each render. (If you're using Hooks, try useCallback.)",
    );
  });
  useShouldNotChangeOften(props.addMessage, () => {
    log.warn(
      "useMessageReducer addMessage() is changing frequently. " +
        "addMessage() will be called each time it changes, so a new function " +
        "shouldn't be created on each render. (If you're using Hooks, try useCallback.)",
    );
  });
  useShouldNotChangeOften(props.addMessages, () => {
    log.warn(
      "useMessageReducer addMessages() is changing frequently. " +
        "addMessages() will be called each time it changes, so a new function " +
        "shouldn't be created on each render. (If you're using Hooks, try useCallback.)",
    );
  });

  const requestedTopics = useShallowMemo(props.topics);

  const subscriptions = useMemo<SubscribePayload[]>(() => {
    return requestedTopics.map((topic) => {
      if (typeof topic === "string") {
        return { topic, preloadType };
      } else {
        return topic;
      }
    });
  }, [preloadType, requestedTopics]);

  const setSubscriptions = useMessagePipeline(selectSetSubscriptions);
  useEffect(() => {
    setSubscriptions(id, subscriptions);
  }, [id, setSubscriptions, subscriptions]);
  useEffect(() => {
    return () => {
      // 组件卸载时主动撤销订阅，防止 pipeline 继续为失效 subscriber 缓存消息。
      setSubscriptions(id, []);
    };
  }, [id, setSubscriptions]);

  const state = useRef<
    | Readonly<{
        messageEvents: PlayerStateActiveData["messages"] | undefined;
        lastSeekTime: number | undefined;
        reducedValue: T;
        restore: typeof restore;
        addMessage: typeof addMessage;
        addMessages: typeof addMessages;
      }>
    | undefined
  >();

  return useMessagePipeline(
    useCallback(
      // 归约流程分三步：必要时 restore、然后处理新增消息、最后尽量复用旧引用避免重渲染。
      function selectReducedMessages(ctx: MessagePipelineContext): T {
        const messageEvents = ctx.messageEventsBySubscriberId.get(id);
        const lastSeekTime = ctx.playerState.activeData?.lastSeekTime;

        let newReducedValue: T;
        if (!state.current || lastSeekTime !== state.current.lastSeekTime) {
          newReducedValue = restore(undefined);
        } else if (
          restore !== state.current.restore ||
          addMessage !== state.current.addMessage ||
          addMessages !== state.current.addMessages
        ) {
          newReducedValue = restore(state.current.reducedValue);
        } else {
          newReducedValue = state.current.reducedValue;
        }

        if (
          messageEvents &&
          messageEvents.length > 0 &&
          messageEvents !== state.current?.messageEvents
        ) {
          if (addMessages) {
            if (messageEvents.length > 0) {
              // 批量分支适合需要整体排序/裁剪的场景。
              newReducedValue = addMessages(newReducedValue, messageEvents);
            }
          } else if (addMessage) {
            for (const messageEvent of messageEvents) {
              // 逐条分支适合增量状态机。
              newReducedValue = addMessage(newReducedValue, messageEvent);
            }
          }
        }

        state.current = {
          messageEvents,
          lastSeekTime,
          reducedValue: newReducedValue,
          restore,
          addMessage,
          addMessages,
        };

        return state.current.reducedValue;
      },
      [id, addMessage, addMessages, restore],
    ),
  );
}
