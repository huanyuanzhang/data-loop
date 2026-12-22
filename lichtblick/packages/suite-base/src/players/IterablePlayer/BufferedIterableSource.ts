// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import EventEmitter from "eventemitter3";

import { Condvar } from "@lichtblick/den/async";
import { VecQueue } from "@lichtblick/den/collection";
import Log from "@lichtblick/log";
import { add as addTime, compare, clampTime } from "@lichtblick/rostime";
import { Time, MessageEvent } from "@lichtblick/suite";
import { Range } from "@lichtblick/suite-base/util/ranges";

import { CachingIterableSource } from "./CachingIterableSource";
import {
  GetBackfillMessagesArgs,
  IIterableSource,
  Initialization,
  IteratorResult,
  MessageIteratorArgs,
} from "./IIterableSource";

const log = Log.getLogger(__filename);

const DEFAULT_READ_AHEAD_DURATION = { sec: 10, nsec: 0 };
const DEFAULT_MIN_READ_AHEAD_DURATION = { sec: 1, nsec: 0 };

type Options = {
  // How far ahead to buffer
  readAheadDuration?: Time;
  // minimum duration to buffer before playback resumes
  minReadAheadDuration?: Time;
  // Max. cache size in bytes
  maxCacheSizeBytes?: number;
};

interface EventTypes {
  /** Dispatched when loaded ranges have changed. Use `loadedRanges()` to get new ranges. */
  loadedRangesChange: () => void;
}

/**
 * BufferedIterableSource proxies access to IIterableSource. It buffers messageIterator by
 * reading ahead in underlying source.
 *
 * architecture of BufferedIterableSource follows producer-consumer model. messageIterator
 * is consumer and reads messages from cache while startProducer method produces messages by
 * reading from underlying source and populating cache.
 */
class BufferedIterableSource<MessageType = unknown>
  extends EventEmitter<EventTypes>
  implements IIterableSource<MessageType>
{
  #source: CachingIterableSource<MessageType>;

  #readDone = false;
  #aborted = false;

  // producer uses this signal to notify waiting consumer there is data to consume.
  #readSignal = new Condvar();

  // consumer uses this signal to notify waiting producer that something has been consumed.
  #writeSignal = new Condvar();

  // producer loads results into cache and consumer reads from cache.
  #cache = new VecQueue<IteratorResult<MessageType>>();
  // location of consumer read head
  #readHead: Time = { sec: 0, nsec: 0 };

  // Promise for current producer. message generator starts producer and awaits the
  // producer before exiting.
  #producer?: Promise<void>;

  #initResult?: Initialization;

  // How far ahead of read head we should try to keep buffering
  #readAheadDuration: Time;

  // minimum duration to buffer before playback resumes
  #minReadAheadDuration: Time;

  public constructor(source: IIterableSource<MessageType>, opt?: Options) {
    super();

    this.#readAheadDuration = opt?.readAheadDuration ?? DEFAULT_READ_AHEAD_DURATION;
    this.#minReadAheadDuration = opt?.minReadAheadDuration ?? DEFAULT_MIN_READ_AHEAD_DURATION;
    this.#source = new CachingIterableSource<MessageType>(source, {
      maxTotalSize: opt?.maxCacheSizeBytes,
    });

    if (compare(this.#readAheadDuration, this.#minReadAheadDuration) < 0) {
      throw new Error("Invariant: readAheadDuration < minReadAheadDuration");
    }

    // pass-through range change event
    this.#source.on("loadedRangesChange", () => this.emit("loadedRangesChange"));
  }

  public async initialize(): Promise<Initialization> {
    this.#initResult = await this.#source.initialize();
    return this.#initResult;
  }

  async #startProducer(args: MessageIteratorArgs): Promise<void> {
    if (!this.#initResult) {
      throw new Error("Invariant: uninitialized");
    }

    if (args.topics.size === 0) {
      this.#readDone = true;
      return;
    }

    log.debug("Starting producer");

    // 清除 cache and start producing into empty array, consumer removes elements from
    // start of array.
    this.#cache.clear();

    try {
      const sourceIterator = this.#source.messageIterator({
        topics: args.topics,
        start: this.#readHead,
        consumptionType: "partial",
        minReadAheadDuration: this.#minReadAheadDuration,
        readAheadDuration: this.#readAheadDuration,
      });

      // 消息 are read from source until reaching readUntil time. 然后 we wait for read head
      // to move forward and adjust readUntil
      let readUntil = clampTime(
        addTime(this.#readHead, this.#readAheadDuration),
        this.#initResult.start,
        this.#initResult.end,
      );

      for await (const result of sourceIterator) {
        if (this.#aborted) {
          return;
        }

        // 更新 target readUntil to be ahead of latest readHead
        //
        // Since reading result from iterator is async, we update readUntil after we have
        // result so we can have latest readHead
        readUntil = addTime(this.#readHead, this.#readAheadDuration);

        // When receiving stamp result we enqueue result into cache and notify reader.
        if (result.type === "stamp" && compare(result.stamp, readUntil) >= 0) {
          // Continue to wait until our stamp time surpasses readUntil and we know that
          // we should read more data.
          while (compare(result.stamp, readUntil) >= 0) {
            // producer may have aborted while we are waiting for read head to progress
            // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
            if (this.#aborted) {
              return;
            }

            // enqueue stamp and wakeup reader
            // but reader might not be reading - cause it is not being read from
            this.#cache.enqueue(result);
            this.#readSignal.notifyAll();

            await this.#writeSignal.wait();
            readUntil = addTime(this.#readHead, this.#readAheadDuration);
          }
          continue;
        }

        this.#cache.enqueue(result);

        // We tend to expect message revents (not problems) so optimistically grab receive time
        // and minReadAheadUntil
        const receiveTime =
          result.type === "message-event" ? result.msgEvent.receiveTime : undefined;

        // Make sure that we have buffered enough ahead before telling consumer to try reading again.
        const minReadAheadUntil = addTime(this.#readHead, this.#minReadAheadDuration);
        if (receiveTime && compare(receiveTime, minReadAheadUntil) < 0) {
          continue;
        }

        // 指示to consumer that it can try reading again
        this.#readSignal.notifyAll();

        this.#source.setCurrentReadHead(this.#readHead);

        // Keep reading while messages we receive are <= readUntil time and while
        // there is still space for reading new messages into cache
        if (receiveTime && compare(receiveTime, readUntil) <= 0 && this.#source.canReadMore()) {
          continue;
        }

        // If we didn't load anything into cache keep reading
        if (this.#cache.size() === 0) {
          continue;
        }

        // Wait for consumer thread to read something before trying to load more data
        await this.#writeSignal.wait();
      }
    } finally {
      // 指示to consumer that it can try reading again
      this.#readSignal.notifyAll();
      this.#readDone = true;
    }

    log.debug("producer done");
  }
  /** Calls stopProducer, clears cache, and terminates sources */
  public async terminate(): Promise<void> {
    await this.stopProducer();
    this.#cache.clear();
    this.#source.removeAllListeners("loadedRangesChange");
    await this.#source.terminate();
  }

  public async stopProducer(): Promise<void> {
    log.debug("Stopping producer");
    this.#aborted = true;
    this.#writeSignal.notifyAll();
    await this.#producer;
    this.#producer = undefined;
  }

  public loadedRanges(): Range[] {
    return this.#source.loadedRanges();
  }

  public getCacheSize(): number {
    return this.#source.getCacheSize();
  }

  public messageIterator(
    args: MessageIteratorArgs,
  ): AsyncIterableIterator<Readonly<IteratorResult<MessageType>>> {
    if (!this.#initResult) {
      throw new Error("Invariant: uninitialized");
    }

    if (this.#producer) {
      throw new Error("Invariant: BufferedIterableSource allows only one messageIterator");
    }

    const start = args.start ?? this.#initResult.start;

    // Setup initial cacheUntilTime to start buffing data
    this.#readHead = start;

    this.#aborted = false;
    this.#readDone = false;

    // 创建 and start producer when messageIterator function is called.
    this.#producer = this.#startProducer(args);

    // 而不是messageIterator itself being generator, we return generator function. This is
    // so setup code above will run when messageIterator is called 而不是when .next()
    // is called first time. This behavior is important because we want producer to start
    // producing immediately.
    //
    // Alias `this` to `self` for use in generator function because we can't make fat-arrow
    // generator functions
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    return (async function* bufferedIterableGenerator() {
      try {
        if (args.topics.size === 0) {
          return;
        }

        for (;;) {
          const item = self.#cache.dequeue();
          if (!item) {
            if (self.#readDone) {
              break;
            }

            // Wait for more stuff to load
            await self.#readSignal.wait();
            continue;
          }

          if (item.type === "stamp") {
            self.#readHead = item.stamp;
          }

          // When there is new message update readHead for producer to know where we are
          // currently reading
          if (item.type === "message-event") {
            self.#readHead = item.msgEvent.receiveTime;
          }

          // Notify producer thread that it can load more data. Since our producer and consumer are on same _thread_
          // this notification is picked up on next tick.
          self.#writeSignal.notifyAll();

          yield item;
        }
      } finally {
        log.debug("ending buffered message iterator");
        await self.stopProducer();
      }
    })();
  }

  public async getBackfillMessages(
    args: GetBackfillMessagesArgs,
  ): Promise<MessageEvent<MessageType>[]> {
    return await this.#source.getBackfillMessages(args);
  }
}

export { BufferedIterableSource };
