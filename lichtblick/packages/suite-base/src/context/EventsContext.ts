// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { createContext } from "react";
import { AsyncState } from "react-use/lib/useAsyncFn";
import { StoreApi, useStore } from "zustand";

import { useGuaranteedContext } from "@lichtblick/hooks";
import { Time } from "@lichtblick/rostime";
import { Immutable } from "@lichtblick/suite";

/**
 * DataSourceEvent representings single event within data source.
 */
export type DataSourceEvent = {
  id: string;
  createdAt: string;
  deviceId: string;
  durationNanos: string;
  endTime: Time;
  endTimeInSeconds: number;
  metadata: Record<string, string>;
  startTime: Time;
  startTimeInSeconds: number;
  timestampNanos: string;
  updatedAt: string;
};

/**
 * 表示event including its fractional position on timeline.
 */
export type TimelinePositionedEvent = {
  /** event. */
  event: DataSourceEvent;

  /** end position of event, as value 0-1 relative to timeline. */
  endPosition: number;

  /** start position of event, as value 0-1 relative to timeline. */
  startPosition: number;

  /** time, in seconds, relative to start of timeline. */
  secondsSinceStart: number;
};

/** EventsStore 类型 */
export type EventsStore = Immutable<{
  /** 用于signal event refreshes. */
  eventFetchCount: number;

  /** 是否events are supported for currently loaded source. */
  eventsSupported: boolean;

  /** Fetched events for this session. */
  events: AsyncState<TimelinePositionedEvent[]>;

  /** current event filter expression. */
  filter: string;

  /** currently selected event, if any. */
  selectedEventId: undefined | string;

  /** active device under which new events should be created. */
  deviceId: string | undefined;

  /** Refreshes events from api. */
  refreshEvents: () => void;

  /** 选择 event by id or clear selection. */
  selectEvent: (id: undefined | string) => void;

  /** 设置 fetched events. */
  setEvents: (events: AsyncState<TimelinePositionedEvent[]>) => void;

  /** 设置 flag indicating support for events. */
  // eslint-disable-next-line @lichtblick/no-boolean-parameters
  setEventsSupported: (supported: boolean) => void;

  /** 更新 current filter expression. */
  setFilter: (filter: string) => void;

  /** 设置 active device. */
  setDeviceId: (deviceId: string | undefined) => void;
}>;

/** EventsContext React 上下文 */
export const EventsContext = createContext<undefined | StoreApi<EventsStore>>(undefined);

/** React Hook，事件 */
export function useEvents<T>(selector: (store: EventsStore) => T): T {
  const context = useGuaranteedContext(EventsContext);
  return useStore(context, selector);
}
