// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Time } from "@lichtblick/rostime";
import { Immutable, MessageEvent, Metadata } from "@lichtblick/suite";
import {
  PlayerAlert,
  Topic,
  TopicSelection,
  TopicStats,
} from "@lichtblick/suite-base/players/types";
import { RosDatatypes } from "@lichtblick/suite-base/types/RosDatatypes";

/** TopicWithDecodingInfo 信息类型 */
export type TopicWithDecodingInfo = Topic & {
  messageEncoding?: string;
  schemaEncoding?: string;
  schemaData?: Uint8Array;
};

/** Initialization 类型 */
export type Initialization = {
  start: Time;
  end: Time;
  topics: TopicWithDecodingInfo[];
  topicStats: Map<string, TopicStats>;
  datatypes: RosDatatypes;
  profile: string | undefined;
  name?: string;
  metadata?: ReadonlyArray<Readonly<Metadata>>;

  /** Publisher names by topic **/
  publishersByTopic: Map<string, Set<string>>;

  alerts: PlayerAlert[];
};

/** MessageIteratorArgs 类型 */
export type MessageIteratorArgs = {
  /** Which topics to return from iterator */
  topics: TopicSelection;

  /**
   * start time of iterator (inclusive). If no start time is specified, iterator will start
   * from beginning of source.
   *
   * first message receiveTime will be >= start.
   * */
  start?: Time;

  /**
   * end time of iterator (inclusive). If no end time is specified, iterator will stop
   * at end of source.
   *
   * last message receiveTime will be <= end.
   * */
  end?: Time;

  /**
   * 指示expected way iterator is consumed.
   *
   * 数据 sources may choose to change internal mechanics depending on whether messages are
   * consumed immediate in full from iterator or if it might be read partially.
   *
   * `full` indicates that caller plans to read entire iterator
   * `partial` indicates that caller plans to read iterator but may not read all messages
   */
  consumptionType?: "full" | "partial";

  /** Optional buffering hints for sources that coalesce sequential file reads. */
  minReadAheadDuration?: Time;
  readAheadDuration?: Time;
};

/**
 * IteratorResult represents single result from message iterator or cursor. There are three
 * types of results.
 *
 * - message-event: result contains MessageEvent
 * - alert: result contains alert
 * - stamp: result is timestamp
 *
 * 注意： A stamp result acts as marker indicating that source has reached specified stamp.
 * source may return stamp results to indicate to callers that it has read through some time
 * when there are no message events available to indicate time is reached.
 */
export type IteratorResult<MessageType = unknown> =
  | {
      type: "message-event";
      msgEvent: MessageEvent<MessageType>;
    }
  | {
      type: "alert";
      /**
       * An ID representing channel/connection where this alert came from. app may choose
       * to display only single alert from each connection to avoid overwhelming user.
       */
      connectionId: number;
      alert: PlayerAlert;
    }
  | {
      type: "stamp";
      stamp: Time;
    };

/** GetBackfillMessagesArgs 类型 */
export type GetBackfillMessagesArgs = {
  topics: TopicSelection;
  time: Time;

  abortSignal?: AbortSignal;
};

// IMessageCursor describes interface for message cursors. 消息 cursors are similar concept
// to javascript generators but provide method for reading batch of messages 而不是one
// message.
//
// Motivation: When using webworkers, read calls are invoked via RPC interface. For large
// datasets (many hundred thousand) messages, preloading data (i.e. to plot signal) would
// result in several hundred thousand RPC calls. overhead of making these calls add up and
// negatively impact preloading experience.
//
// Providing interface which allows callers to read batch of messages significantly (4x speedup
// on 700k message dataset on M1 Pro) reduces RPC call overhead.
/** IMessageCursor 类型 */
export interface IMessageCursor<MessageType = unknown> {
  /**
   * Read next message from cursor. 返回result or undefined if cursor is done
   */
  next(): Promise<IteratorResult<MessageType> | undefined>;

  /**
   * Read next batch of messages from cursor. 返回array of results or undefined if cursor is done.
   *
   * @param durationMs indicate duration (in milliseconds) for batch to stop waiting for
   * more messages and return. This duration tracks receive time from first message in the
   * batch.
   */
  nextBatch(durationMs: number): Promise<IteratorResult<MessageType>[] | undefined>;

  /**
   * Read batch of messages through end time (inclusive) or end of cursor
   *
   * 返回 undefined when no more message remain in cursor
   */
  readUntil(end: Time): Promise<IteratorResult<MessageType>[] | undefined>;

  /**
   * End cursor
   *
   * Release any held resources by cursor.
   *
   * Calls to next() and readUntil() should return `undefined` after cursor is ended as if the
   * cursor reached end of its messages.
   */
  end(): Promise<void>;
}

/**
 * IIterableSource specifies interface for initializing and accessing messages using iterators.
 *
 * IIterableSources also provide backfill method to obtain last message available for topics.
 */
export interface IIterableSource<MessageType = unknown> {
  /**
   * 初始化source.
   */
  initialize(): Promise<Initialization>;

  /**
   * Instantiate IMessageIterator for source.
   *
   * iterator produces IteratorResults from source. IteratorResults should be in log
   * time order.
   *
   * Returning AsyncIterator 而不是AsyncIterable communicates that returned iterator
   * cannot be used directly in `for-await-of` loop. This forces IterablePlayer implementation
   * to use `.next()` API, 而不是`for-await-of` which would implicitly call iterator's
   * `return()` method when breaking out of loop and prevent iterator from being used in
   * more than one loop. This means IIterableSource implementations can use simple async
   * generator function, and `finally` block to do any necessary 清理 tasks when request
   * finishes or is canceled.
   */
  messageIterator(
    args: Immutable<MessageIteratorArgs>,
  ): AsyncIterableIterator<Readonly<IteratorResult<MessageType>>>;

  /**
   * 加载 most recent messages per topic that occurred before or at target time, if
   * available.
   */
  getBackfillMessages(
    args: Immutable<GetBackfillMessagesArgs>,
  ): Promise<MessageEvent<MessageType>[]>;

  /**
   * A source can optionally implement cursor interface 此外to messageIterator interface.
   *
   * A cursor interface provides methods to read messages in batches 而不是one at time.
   * This improves performance for some workflows (i.e. message reading over webworkers) by avoiding
   * individual "next" calls per message.
   */
  getMessageCursor?: (
    args: Immutable<MessageIteratorArgs> & { abort?: AbortSignal },
  ) => IMessageCursor<MessageType>;

  getStart?: () => Time | undefined;

  getEnd?: () => Time | undefined;

  /**
   * 可选的method data source can implement to 清理 resources. player will call this
   * method when source will no longer be used.
   */
  terminate?: () => Promise<void>;
}

/** IterableSourceInitializeArgs 类型 */
export type IterableSourceInitializeArgs = {
  file?: File;
  url?: string;
  files?: File[];
  urls?: string[];
  params?: Record<string, string | undefined>;

  api?: {
    baseUrl: string;
    auth?: string;
  };
};

/**
 * Interface for raw iterable source where messages are in their serialized byte form (Uint8Arrays).
 * A raw source is well suited for workers as array buffers can be efficientely transferred to main thread.
 */
export type ISerializedIterableSource = IIterableSource<Uint8Array> & { sourceType: "serialized" };

/**
 * Interface for deserialized iterable source where messages are in their deserialized form (unknown).
 */
export type IDeserializedIterableSource = IIterableSource & {
  sourceType: "deserialized";
};
