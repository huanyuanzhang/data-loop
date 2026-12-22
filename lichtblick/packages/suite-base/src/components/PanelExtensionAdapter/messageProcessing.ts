// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as _ from "lodash-es";
import { Opaque } from "ts-essentials";

import { Immutable, MessageEvent, MessageConverterContext, Subscription } from "@lichtblick/suite";
import { GlobalVariables } from "@lichtblick/suite-base/hooks/useGlobalVariables";
import { Topic as PlayerTopic } from "@lichtblick/suite-base/players/types";
import { InstalledMessageConverter } from "@lichtblick/suite-base/types/messageConverters";
import { formatTimeRaw } from "@lichtblick/suite-base/util/time";

import type { MessageConverterAlertHandler } from "./types";

// Branded string to ensure that users go through `converterKey` function to compute lookup key
/** ConverterKey 类型 */
export type ConverterKey = Opaque<string, "ConverterKey">;

type TopicSchemaConverterMap = Map<ConverterKey, InstalledMessageConverter[]>;

type ConvertMessageContext = {
  emitAlert?: MessageConverterAlertHandler;
};

// 创建 string lookup key from message event
//
// string key uses newline delimeter to avoid producting same key for topic/schema name
// values that might concatenate to same string. i.e. "topic" "schema" and "topics" "chema".
function converterKey(topic: string, schema: string): ConverterKey {
  return (topic + "\n" + schema) as ConverterKey;
}

/**
 * 转换 message into convertedMessages using keyed converters. Modifies
 * convertedMessages in place for efficiency.
 */
export function convertMessage(
  messageEvent: Immutable<MessageEvent>,
  converters: Immutable<TopicSchemaConverterMap>,
  convertedMessages: MessageEvent[],
  globalVariables?: Readonly<GlobalVariables>,
  context?: ConvertMessageContext,
): void {
  const key = converterKey(messageEvent.topic, messageEvent.schemaName);
  const matchedConverters = converters.get(key);
  for (const converter of matchedConverters ?? []) {
    const emitAlert: MessageConverterContext["emitAlert"] = (alert, alertId) => {
      context?.emitAlert?.(converter, alert, alertId);
    };
    const converterContext: MessageConverterContext = {
      emitAlert,
    };
    try {
      const convertedMessage = converter.converter(
        messageEvent.message,
        messageEvent,
        globalVariables,
        converterContext,
      );
      // If converter returns _undefined_ or _null_ message is skipped
      if (convertedMessage == undefined) {
        continue;
      }
      convertedMessages.push({
        topic: messageEvent.topic,
        schemaName: converter.toSchemaName,
        receiveTime: messageEvent.receiveTime,
        timeInfo: messageEvent.timeInfo,
        message: convertedMessage,
        originalMessageEvent: messageEvent,
        sizeInBytes: messageEvent.sizeInBytes,
        topicConfig: messageEvent.topicConfig,
      });
    } catch (e) {
      const error =
        e instanceof Error ? e : new Error(typeof e === "string" ? e : JSON.stringify(e));
      emitAlert(
        {
          severity: "error",
          message: `Uncaught error in message converter (${converter.extensionId}) at ${formatTimeRaw(messageEvent.receiveTime)}`,
          error,
        },
        `messageConverterError-${converter.extensionId}`,
      );
    }
  }
}

/**
 * 返回new map consisting of all items in `a` not present in `b`.
 */
export function mapDifference<K, V>(a: Map<K, V[]>, b: undefined | Map<K, V[]>): Map<K, V[]> {
  const result = new Map<K, V[]>();
  for (const [key, value] of a.entries()) {
    const newValues = _.difference(value, b?.get(key) ?? []);
    if (newValues.length > 0) {
      result.set(key, newValues);
    }
  }
  return result;
}

/** TopicSchemaConversions 类型 */
export type TopicSchemaConversions = {
  // Topics which we are subscribed without conversion, these are topics we
  // want to receive original message.
  unconvertedSubscriptionTopics: Set<string>;

  // When 订阅 with convertTo exists, we use this map to lookup a
  // converter which can produce desired output message schema. keys for
  // map are `topic + input schema`.
  //
  // This allows runtime message event handler logic which builds
  // currentFrame and allFrames to lookup whether incoming message event has
  // converters to run by looking up topic + schema of message event in
  // this map.
  topicSchemaConverters: TopicSchemaConverterMap;
};

/**
 * Builds set of topics we can render without conversion and map of
 * converterKey -> converter arguments we use to produce converted messages.
 *
 * This will be memoized for performance so inputs should be stable.
 */
export function collateTopicSchemaConversions(
  subscriptions: readonly Subscription[],
  sortedTopics: readonly PlayerTopic[],
  messageConverters: undefined | readonly InstalledMessageConverter[],
): TopicSchemaConversions {
  const topicSchemaConverters: TopicSchemaConverterMap = new Map();
  const unconvertedSubscriptionTopics = new Set<string>();

  // Bin subscriptions into two sets: those which want conversion and those that do not.
  //
  // For subscriptions that want conversion, if topic schemaName matches requested
  // convertTo, then we don't need to do conversion.
  for (const subscription of subscriptions) {
    if (!subscription.convertTo) {
      unconvertedSubscriptionTopics.add(subscription.topic);
      continue;
    }

    // If convertTo is same as original schema for topic then we don't need to
    // perform conversion.
    const noConversion = sortedTopics.find(
      (topic) => topic.name === subscription.topic && topic.schemaName === subscription.convertTo,
    );
    if (noConversion) {
      unconvertedSubscriptionTopics.add(noConversion.name);
      continue;
    }

    // Since we don't have existing topic with out destination schema we need to find
    // converter that will convert from topic to desired schema
    const subscriberTopic = sortedTopics.find((topic) => topic.name === subscription.topic);
    if (!subscriberTopic) {
      continue;
    }

    const key = converterKey(subscription.topic, subscriberTopic.schemaName ?? "<no-schema>");
    let existingConverters = topicSchemaConverters.get(key);

    // We've already stored converter for this topic to convertTo
    const haveConverter = existingConverters?.find(
      (conv) => conv.toSchemaName === subscription.convertTo,
    );
    if (haveConverter) {
      continue;
    }

    // 查找 converter that can go from original topic schema to target schema
    const converters = (messageConverters ?? []).filter(
      (conv) =>
        conv.fromSchemaName === subscriberTopic.schemaName &&
        conv.toSchemaName === subscription.convertTo,
    );
    // Prefer 'local' converters over 'org' provided ones
    const converter = _.minBy(converters, (conv) => conv.extensionNamespace ?? "unknown");

    if (converter) {
      existingConverters ??= [];
      existingConverters.push(converter);
      topicSchemaConverters.set(key, existingConverters);
    }
  }

  return { unconvertedSubscriptionTopics, topicSchemaConverters };
}

/**
 * Function to iterate and call function over multiple sorted arrays in sorted order across all items in all arrays.
 * Time complexity is O(t*n) where t is number of arrays and n is total number of items in all arrays.
 * Space complexity is O(t) where t is number of arrays.
 * @param arrays - sorted arrays to iterate over
 * @param compareFn - function called to compare items in arrays. 返回positive value if left is larger than right,
 *  negative value if right is larger than left, or zero if both are equal
 * @param forEach - callback 执行 on all items in arrays to iterate over in sorted order across all arrays
 */
export function forEachSortedArrays<Item>(
  arrays: Immutable<Item[][]>,
  compareFn: (a: Immutable<Item>, b: Immutable<Item>) => number,
  forEach: (item: Immutable<Item>) => void,
): void {
  const cursors: number[] = Array(arrays.length).fill(0);
  if (arrays.length === 0) {
    return;
  }
  for (;;) {
    let minCursorIndex: number | undefined = undefined;
    for (let i = 0; i < cursors.length; i++) {
      const cursor = cursors[i]!;
      const array = arrays[i]!;
      if (cursor >= array.length) {
        continue;
      }
      const item = array[cursor]!;
      if (minCursorIndex == undefined) {
        minCursorIndex = i;
      } else {
        const minItem = arrays[minCursorIndex]![cursors[minCursorIndex]!]!;
        if (compareFn(item, minItem) < 0) {
          minCursorIndex = i;
        }
      }
    }
    if (minCursorIndex == undefined) {
      break;
    }
    const minItem = arrays[minCursorIndex]![cursors[minCursorIndex]!];
    if (minItem != undefined) {
      forEach(minItem);
      cursors[minCursorIndex]!++;
    } else {
      break;
    }
  }
}
