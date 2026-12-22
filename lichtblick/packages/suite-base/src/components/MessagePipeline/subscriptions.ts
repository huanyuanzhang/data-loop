// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import moize from "moize";
import * as R from "ramda";

import { Immutable } from "@lichtblick/suite";
import { applySamplingGuardToSubscription } from "@lichtblick/suite-base/players/samplingGuard";
import { InternalSubscribePayload, SubscribePayload } from "@lichtblick/suite-base/players/types";

/**
 * 创建 deep equal memoized identify function. Used for stabilizing 订阅 payloads we
 * send on to player.
 *
 * 注意： this has unlimited cache size so it should be managed by some containing scope.
 */
export function makeSubscriptionMemoizer(): (val: SubscribePayload) => SubscribePayload {
  return moize((val: SubscribePayload) => val, { isDeepEqual: true, maxSize: Infinity });
}

/**
 * 合并 two SubscribePayloads, using either all of fields or union of
 * specific fields requested.
 *
 * Sampling 注意：
 * - We keep sampling only when both payloads request same sampling mode.
 * - Authorization is OR'ed so one trusted subscriber can authorize sampling for merged output.
 */
function mergeSubscription(
  a: Immutable<InternalSubscribePayload>,
  b: Immutable<InternalSubscribePayload>,
): Immutable<InternalSubscribePayload> {
  const isAllFields = a.fields == undefined || b.fields == undefined;
  const fields = R.pipe(
    R.chain((payload: Immutable<SubscribePayload>): readonly string[] => payload.fields ?? []),
    R.map((v) => v.trim()),
    R.filter((v: string) => v.length > 0),
    R.uniq,
  )([a, b]);

  const sameSamplingMode =
    a.samplingRequest?.mode != undefined && a.samplingRequest.mode === b.samplingRequest?.mode;
  const samplingRequest = sameSamplingMode ? a.samplingRequest : undefined;
  const samplingAuthorized =
    sameSamplingMode && (a.samplingAuthorized === true || b.samplingAuthorized === true)
      ? true
      : undefined;

  return {
    ...a,
    fields: fields.length > 0 && !isAllFields ? fields : undefined,
    samplingRequest,
    samplingAuthorized,
  };
}

/**
 * 合并 subscriptions that subscribe to same topic, paying attention to
 * fields they need. This ignores `preloadType`.
 */
function denormalizeSubscriptions(
  subscriptions: Immutable<InternalSubscribePayload[]>,
): Immutable<InternalSubscribePayload[]> {
  return R.pipe(
    R.groupBy((v: Immutable<InternalSubscribePayload>) => v.topic),
    R.values,
    // 过滤 out any set of payloads that contains _only_ empty `fields`
    R.filter((payloads: Immutable<InternalSubscribePayload[]> | undefined) => {
      // 处理 this later
      if (payloads == undefined) {
        return true;
      }

      return !payloads.every((v: Immutable<InternalSubscribePayload>) => v.fields?.length === 0);
    }),
    // Now reduce them down to single payload for each topic
    R.chain(
      (
        payloads: Immutable<InternalSubscribePayload[]> | undefined,
      ): Immutable<InternalSubscribePayload>[] => {
        const first = payloads?.[0];
        if (payloads == undefined || first == undefined || payloads.length === 0) {
          return [];
        }
        const merged = R.reduce(mergeSubscription, first, payloads.slice(1));
        return [applySamplingGuardToSubscription(merged)];
      },
    ),
  )(subscriptions);
}

/**
 * Merges individual topic subscriptions into set of subscriptions to send on to player.
 *
 * If any client requests "whole" 订阅 to topic then all fields will be fetched for that
 * topic. If various clients request different slices of topic then we request union of all
 * requested slices.
 */
export function mergeSubscriptions(
  subscriptions: Immutable<InternalSubscribePayload[]>,
): Immutable<InternalSubscribePayload[]> {
  return R.pipe(
    R.chain((v: Immutable<InternalSubscribePayload>): Immutable<InternalSubscribePayload>[] => {
      const { preloadType } = v;
      if (preloadType !== "full") {
        return [v];
      }

      // "full" 订阅 to all fields implies "partial" 订阅
      // to those fields, too
      return [v, { ...v, preloadType: "partial" }];
    }),
    R.partition((v: Immutable<InternalSubscribePayload>) => v.preloadType === "full"),
    ([full, partial]) => [...denormalizeSubscriptions(full), ...denormalizeSubscriptions(partial)],
  )(subscriptions);
}
