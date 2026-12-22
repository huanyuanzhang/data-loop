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

import memoizeWeak from "memoize-weak";
import { useCallback, useEffect, useMemo, useState } from "react";
import { v4 as uuidv4 } from "uuid";

import { Immutable } from "@lichtblick/suite";
import {
  MessagePipelineContext,
  useMessagePipeline,
} from "@lichtblick/suite-base/components/MessagePipeline";
import {
  MessageEvent,
  MessageBlock as PlayerMessageBlock,
  SubscribePayload,
} from "@lichtblick/suite-base/players/types";

export type MessageBlock = Immutable<{
  [topicName: string]: MessageEvent[];
}>;

// 这里 memoize 的主要价值不是提速，而是尽量稳定返回对象身份，减少下游 diff 成本。
const filterBlockByTopics = memoizeWeak(
  (
    block: Immutable<PlayerMessageBlock> | undefined,
    topics: readonly string[] | SubscribePayload[],
  ): MessageBlock => {
    if (!block) {
      // block 缺失表示“这一时间块没有缓存信息”，而不是“每个 topic 都确认没有消息”。
      return {};
    }

    const ret: Record<string, readonly MessageEvent[]> = {};
    for (const topic of topics) {
      const topicName = typeof topic === "string" ? topic : topic.topic;
      // 不人为补空数组，缺失键本身就表示“这一块里该 topic 的缓存未知”。
      const blockMessages = block.messagesByTopic[topicName];
      if (blockMessages) {
        ret[topicName] = blockMessages;
      }
    }
    return ret;
  },
);

const useSubscriptionsForBlocks = (subscriptions: Immutable<SubscribePayload[]>) => {
  const [id] = useState(() => uuidv4());

  const setSubscriptions = useMessagePipeline(
    useCallback(
      ({ setSubscriptions: pipelineSetSubscriptions }: MessagePipelineContext) =>
        pipelineSetSubscriptions,
      [],
    ),
  );

  useEffect(() => {
    setSubscriptions(id, subscriptions);
  }, [id, setSubscriptions, subscriptions]);

  useEffect(() => {
    return () => {
      setSubscriptions(id, []);
    };
  }, [id, setSubscriptions]);
};

// block 订阅是常规消息流之外的补充能力：
// 1. 并非所有 player 都提供 blocks；
// 2. blocks 里的 topic 覆盖也未必完整；
// 因此调用方通常仍需保留常规 playback 管线作为兜底。
export function useBlocksSubscriptions(
  subscriptions: Immutable<SubscribePayload[]>,
): readonly MessageBlock[] {
  const requestedTopics = useMemo(() => subscriptions.map((sub) => sub.topic), [subscriptions]);

  useSubscriptionsForBlocks(subscriptions);

  const allBlocks = useMessagePipeline<Immutable<(PlayerMessageBlock | undefined)[] | undefined>>(
    useCallback((ctx) => ctx.playerState.progress.messageCache?.blocks, []),
  );

  const blocks = useMemo(() => {
    if (!allBlocks) {
      return [];
    }
    // 每个时间块只保留调用方关心的 topic，减轻面板层二次过滤成本。
    return allBlocks.map((block) => filterBlockByTopics(block, requestedTopics));
  }, [allBlocks, requestedTopics]);

  return blocks;
}
