// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import EventEmitter from "eventemitter3";
import * as _ from "lodash-es";

import { minIndexBy, sortedIndexByTuple } from "@lichtblick/den/collection";
import Log from "@lichtblick/log";
import { add, compare, subtract, toNanoSec } from "@lichtblick/rostime";
import { MessageEvent, Time } from "@lichtblick/suite";
import { TopicSelection } from "@lichtblick/suite-base/players/types";
import { Range } from "@lichtblick/suite-base/util/ranges";

import {
  GetBackfillMessagesArgs,
  IIterableSource,
  Initialization,
  IteratorResult,
  MessageIteratorArgs,
} from "./IIterableSource";

const log = Log.getLogger(__filename);

// An individual cache item represents continuous range of CacheIteratorItems
type CacheBlock<MessageType> = {
  // Unique id of cache item.
  id: bigint;

  // start time of cache item (inclusive).
  //
  // When reading data source, first message may come after requested "start" time.
  // start field is request start time while first item in items would be first message
  // which may be after this time.
  //
  // start time is <= first item time.
  start: Time;

  // end time (inclusive) of last message within cache item. Similar to start, data source
  // may "end" after last message so.
  //
  // end time is >= last item time.
  end: Time;

  // Sorted cache item tuples. first value is timestamp of iterator result and second is result.
  items: [bigint, IteratorResult<MessageType>][];

  // last time this block was accessed.
  lastAccess: number;

  // size of this block in bytes
  size: number;
};

type Options = {
  maxBlockSize?: number;
  maxTotalSize?: number;
};

interface EventTypes {
  /** Dispatched when loaded ranges have changed. Use `loadedRanges()` to get new ranges. */
  loadedRangesChange: () => void;
}

/**
 * CachingIterableSource proxies access to IIterableSource through memory buffer.
 *
 * 消息 reading occurs from memory buffer containing previously read messages. If there is no
 * buffer for previously read messages, then underlying source is used and messages are
 * cached when read.
 */
class CachingIterableSource<MessageType = unknown>
  extends EventEmitter<EventTypes>
  implements IIterableSource<MessageType>
{
  #source: IIterableSource<MessageType>;

  // Stores which topics we have been caching. See notes at usage site for why we store this.
  #cachedTopics: TopicSelection = new Map();

  // producer loads results into cache and consumer reads from cache.
  #cache: CacheBlock<MessageType>[] = [];

  // 缓存 of loaded ranges. Ranges correspond to cache blocks and are normalized in [0, 1];
  #loadedRangesCache: Range[] = [{ start: 0, end: 0 }];

  #initResult?: Initialization;

  #totalSizeBytes: number = 0;

  // Maximum total cache size
  #maxTotalSizeBytes: number;

  // Maximum size per block
  #maxBlockSizeBytes: number;

  // current read head, used for determining which blocks are evictable
  #currentReadHead: Time = { sec: 0, nsec: 0 };

  #nextBlockId: bigint = BigInt(0);
  #evictableBlockCandidates: CacheBlock<MessageType>["id"][] = [];

  public constructor(source: IIterableSource<MessageType>, opt?: Options) {
    super();

    this.#source = source;
    this.#maxTotalSizeBytes = opt?.maxTotalSize ?? 629145600; // 600MB (was 1GB, reduced to mitigate OOM issues)
    this.#maxBlockSizeBytes = opt?.maxBlockSize ?? 52428800; // 50MB
  }

  public async initialize(): Promise<Initialization> {
    this.#initResult = await this.#source.initialize();
    return this.#initResult;
  }

  public async terminate(): Promise<void> {
    this.#cache.length = 0;
    this.#cachedTopics.clear();
  }

  public loadedRanges(): Range[] {
    return this.#loadedRangesCache;
  }

  public getCacheSize(): number {
    return this.#totalSizeBytes;
  }

  public async *messageIterator(
    args: MessageIteratorArgs,
  ): AsyncIterableIterator<Readonly<IteratorResult<MessageType>>> {
    if (!this.#initResult) {
      throw new Error("Invariant: uninitialized");
    }

    const maxEnd = args.end ?? this.#initResult.end;
    const maxEndNanos = toNanoSec(maxEnd);

    // When list of topics we want changes we purge entire cache and start again.
    //
    // This is heavy-handed but avoids dealing with how to handle disjoint cached ranges across topics.
    if (!_.isEqual(args.topics, this.#cachedTopics)) {
      log.debug("topics changed - clearing cache, resetting range");
      this.#cachedTopics = args.topics;
      this.#cache.length = 0;
      this.#totalSizeBytes = 0;
      this.#recomputeLoadedRangeCache();
    }

    // Where we want to read messages from. As we move through blocks and messages, read head
    // moves forward to track next place we should be reading.
    let readHead = args.start ?? this.#initResult.start;

    const findIndexContainingPredicate = (item: CacheBlock<MessageType>) => {
      return compare(item.start, readHead) <= 0 && compare(item.end, readHead) >= 0;
    };

    const findAfterPredicate = (item: CacheBlock<MessageType>) => {
      // 查找 first index where readHead is less than existing start
      return compare(readHead, item.start) < 0;
    };

    this.#currentReadHead = readHead;

    // 计算 evictable block candiates such that canReadMore() returns correct result as the
    // callee may stop iterating when canReadMore() returns false.
    this.#evictableBlockCandidates = this.#findEvictableBlockCandidates(this.#currentReadHead);

    for (;;) {
      if (compare(readHead, maxEnd) > 0) {
        break;
      }

      const cacheBlockIndex = this.#cache.findIndex(findIndexContainingPredicate);

      let block = this.#cache[cacheBlockIndex];

      // if block start === end and done is false, then it could have been new block we started but never
      // got around to adding any messages into, we remove it.
      if (block && compare(block.start, block.end) === 0 && block.items.length === 0) {
        block = undefined;
        this.#cache.splice(cacheBlockIndex, 1);
        continue;
      }

      // We've found block containing our readHead, try reading items from block
      if (block) {
        const cacheIndex = CachingIterableSource.#FindStartCacheItemIndex(
          block.items,
          toNanoSec(readHead),
        );

        // We have cached item, we can consume our cache until we've read to end
        for (let idx = cacheIndex; idx < block.items.length; ++idx) {
          const cachedItem = block.items[idx];
          if (!cachedItem) {
            break;
          }

          // We may have found cached time that is after our max iterator time.
          // We bail with no return when that happens.
          if (cachedItem[0] > maxEndNanos) {
            return;
          }

          // update last time this block was accessed
          block.lastAccess = Date.now();

          yield cachedItem[1];
        }

        // We've read all messages cached for block, this means our next read can start
        // at 1 nanosecond after end of block because we know that block.end is inclusive
        // of all messages our block represents.
        readHead = add(block.end, { sec: 0, nsec: 1 });
        continue;
      }

      // We don't have block for our readHead which meas we need to read from source.
      // We start reading from source where readHead is. We end reading from source
      // where next block starts (or source.end if there is no next block)

      // block (and source) will start at read head
      const sourceReadStart = readHead;

      // Look for block that comes after our read head
      const nextBlockIndex = this.#cache.findIndex(findAfterPredicate);

      // If we have next block (this is block ours would come before), then we only need
      // to read up to that block.
      const nextBlock = this.#cache[nextBlockIndex];

      let sourceReadEnd = nextBlock ? subtract(nextBlock.start, { sec: 0, nsec: 1 }) : maxEnd;

      if (compare(sourceReadStart, sourceReadEnd) > 0) {
        throw new Error("Invariant: sourceReadStart > sourceReadEnd");
      }

      // When reading for our message iterator, we might have nextBlock that starts
      // after end time we want to read. This limits our reading to end time of iterator.
      if (compare(sourceReadEnd, maxEnd) > 0) {
        sourceReadEnd = maxEnd;
      }

      const sourceMessageIterator = this.#source.messageIterator({
        topics: this.#cachedTopics,
        start: sourceReadStart,
        end: sourceReadEnd,
        consumptionType: args.consumptionType,
        minReadAheadDuration: args.minReadAheadDuration,
        readAheadDuration: args.readAheadDuration,
      });

      // cache is indexed on time, but iterator results that are problems might not have time.
      // For these we use lastTime that we knew about (or had message for).
      // This variable tracks last known time from read.
      let lastTime = toNanoSec(sourceReadStart);

      const pendingIterResults: [bigint, IteratorResult<MessageType>][] = [];

      for await (const iterResult of sourceMessageIterator) {
        // if there is no block, we make new block
        if (!block) {
          const newBlock: CacheBlock<MessageType> = {
            id: this.#nextBlockId++,
            start: readHead,
            end: readHead,
            items: [],
            size: 0,
            lastAccess: Date.now(),
          };

          // 查找 where we need to insert our new block.
          // It should come before any blocks with start time > than new block start time.
          const insertIndex = _.sortedIndexBy(this.#cache, newBlock, (item) =>
            toNanoSec(item.start),
          );
          this.#cache.splice(insertIndex, 0, newBlock);

          block = newBlock;
          this.#recomputeLoadedRangeCache();
        }

        // When receiving message event or stamp, we update our known time on block to the
        // stamp or receiveTime because we know we've received all results up to this time
        if (iterResult.type === "message-event" || iterResult.type === "stamp") {
          const receiveTime =
            iterResult.type === "stamp" ? iterResult.stamp : iterResult.msgEvent.receiveTime;
          const receiveTimeNs = toNanoSec(receiveTime);

          // There might be multiple messages at same time, and since block end time
          // is inclusive we only update end time once we've moved to next time
          if (receiveTimeNs > lastTime) {
            // write any pending messages to block
            for (const pendingIterResult of pendingIterResults) {
              const item = pendingIterResult[1];
              const pendingSizeInBytes =
                item.type === "message-event" ? item.msgEvent.sizeInBytes : 0;
              block.items.push(pendingIterResult);
              block.size += pendingSizeInBytes;
            }

            pendingIterResults.length = 0;

            // update last time this block was accessed
            block.lastAccess = Date.now();

            // 设置 end time to 1 nanosecond before current receive time since we know we've
            // read up to this receive time.
            block.end = subtract(receiveTime, { sec: 0, nsec: 1 });

            lastTime = receiveTimeNs;
            this.#recomputeLoadedRangeCache();
          }
        }

        // Block is too big so we close it and will start new one next loop
        if (block.size >= this.#maxBlockSizeBytes) {
          // new block starts right after our previous one
          readHead = add(block.end, { sec: 0, nsec: 1 });

          // Will force creation of new block on next loop
          block = undefined;
        }

        const sizeInBytes =
          iterResult.type === "message-event" ? iterResult.msgEvent.sizeInBytes : 0;
        if (
          this.#maybePurgeCache({
            activeBlock: block,
            sizeInBytes,
          })
        ) {
          this.#recomputeLoadedRangeCache();
        }

        // As we add items to pending we also consider them 作为total size
        this.#totalSizeBytes += sizeInBytes;

        // 存储 latest message in pending results and flush to block when time moves forward
        pendingIterResults.push([lastTime, iterResult]);

        yield iterResult;
      }

      // We've finished reading our source to end, close out block
      if (block) {
        block.end = sourceReadEnd;

        // update last time this block was accessed
        block.lastAccess = Date.now();

        // write any pending messages to block
        for (const pendingIterResult of pendingIterResults) {
          const item = pendingIterResult[1];
          const pendingSizeInBytes = item.type === "message-event" ? item.msgEvent.sizeInBytes : 0;
          block.items.push(pendingIterResult);
          block.size += pendingSizeInBytes;
        }

        this.#recomputeLoadedRangeCache();
      } else {
        // We don't have block after finishing our source. This can happen if last
        // thing we read in source made our block be over size and we cycled to new block.
        // This can also happen if there were no messages in our source range.
        //
        // Since we never loop again we need to insert empty block from readHead
        // to sourceReadEnd because we know there's nothing else in that range.
        const newBlock: CacheBlock<MessageType> = {
          id: this.#nextBlockId++,
          start: readHead,
          end: sourceReadEnd,
          items: pendingIterResults,
          size: 0,
          lastAccess: Date.now(),
        };

        for (const pendingIterResult of pendingIterResults) {
          const item = pendingIterResult[1];
          const pendingSizeInBytes = item.type === "message-event" ? item.msgEvent.sizeInBytes : 0;
          newBlock.size += pendingSizeInBytes;
        }

        // 查找 where we need to insert our new block.
        // It should come before any blocks with start time > than new block start time.
        const insertIndex = _.sortedIndexBy(this.#cache, newBlock, (item) => toNanoSec(item.start));
        this.#cache.splice(insertIndex, 0, newBlock);

        this.#recomputeLoadedRangeCache();
      }

      // We've read everything there was to read for this source, so our next read will be after
      // end of this source
      readHead = add(sourceReadEnd, { sec: 0, nsec: 1 });
    }
  }

  public async getBackfillMessages(
    args: GetBackfillMessagesArgs,
  ): Promise<MessageEvent<MessageType>[]> {
    if (!this.#initResult) {
      throw new Error("Invariant: uninitialized");
    }

    // 查找 block that contains args.time. We must find block that contains args.time rather
    // than one that occurs anytime before args.time to correctly get last message before
    // args.time 而不是any message that occurs before args.time.
    const cacheBlockIndex = this.#cache.findIndex((item) => {
      return compare(item.start, args.time) <= 0 && compare(item.end, args.time) >= 0;
    });

    const out: MessageEvent<MessageType>[] = [];
    const needsTopics = new Map(args.topics);

    // Starting at block we found for args.time, work backwards through blocks until:
    // * we've loaded all topics
    // * we have gap between our block and previous block
    //
    // We must stop going backwards when we have gap because we can no longer know if source
    // actually does have messages in gap.
    for (let idx = cacheBlockIndex; idx >= 0 && needsTopics.size > 0; --idx) {
      const cacheBlock = this.#cache[idx];
      if (!cacheBlock) {
        break;
      }

      const targetTime = toNanoSec(args.time);
      let readIdx = sortedIndexByTuple(cacheBlock.items, targetTime);

      // If readIdx is negative then we don't have exact match, but readIdx does tell us what that is
      // See findCacheItem documentation for how to interpret it.
      if (readIdx < 0) {
        readIdx = ~readIdx;

        // readIdx will point to element after our time (or 1 past end of array)
        // We subtract 1 to start reading from before that element or end of array
        readIdx -= 1;
      } else {
        // When readIdx is exact match we get positive value. For exact match we traverse
        // forward linearly to find last occurrence of matching timestamp in our cache
        // block. We can then read backwards in block to find last messages on all requested
        // topics.
        for (let i = readIdx + 1; i < cacheBlock.items.length; ++i) {
          if (cacheBlock.items[i]?.[0] !== targetTime) {
            break;
          }
          readIdx = i;
        }
      }

      for (let i = readIdx; i >= 0; --i) {
        const record = cacheBlock.items[i];
        if (record?.[1].type !== "message-event") {
          continue;
        }

        const msgEvent = record[1].msgEvent;
        if (needsTopics.has(msgEvent.topic)) {
          needsTopics.delete(msgEvent.topic);
          out.push(msgEvent);
        }
      }

      const prevBlock = this.#cache[idx - 1];
      // If we have gap between start of our block and previous block, then we must stop
      // trying to read from block cache
      if (prevBlock && compare(add(prevBlock.end, { sec: 0, nsec: 1 }), cacheBlock.start) !== 0) {
        break;
      }
    }

    // If we found all our topics from our cache then we don't need to fallback to source
    if (needsTopics.size === 0) {
      return out;
    }

    // fallback to source for any topics we weren't able to load
    const sourceBackfill = await this.#source.getBackfillMessages({
      ...args,
      topics: needsTopics,
    });

    out.push(...sourceBackfill);
    out.sort((a, b) => compare(a.receiveTime, b.receiveTime));

    return out;
  }

  #recomputeLoadedRangeCache(): void {
    if (!this.#initResult) {
      throw new Error("Invariant: uninitialized");
    }

    // nanosecond time of start of source
    const sourceStartNs = toNanoSec(this.#initResult.start);

    const rangeNs = Number(toNanoSec(subtract(this.#initResult.end, this.#initResult.start)));
    if (rangeNs === 0) {
      this.#loadedRangesCache = [{ start: 0, end: 1 }];
      this.emit("loadedRangesChange");
      return;
    }

    if (this.#cache.length === 0) {
      this.#loadedRangesCache = [{ start: 0, end: 0 }];
      this.emit("loadedRangesChange");
      return;
    }

    // 合并 continuous ranges (i.e. block that starts 1 nanosecond after previous ends)
    // This avoids float rounding errors when computing loadedRangesCache and produces
    // continuous ranges for continuous spans
    const ranges: { start: number; end: number }[] = [];
    let prevRange: { start: bigint; end: bigint } | undefined;
    for (const block of this.#cache) {
      const range = {
        start: toNanoSec(block.start),
        end: toNanoSec(block.end),
      };
      if (!prevRange) {
        prevRange = range;
      } else if (prevRange.end + 1n === range.start) {
        prevRange.end = range.end;
      } else {
        ranges.push({
          start: Number(prevRange.start - sourceStartNs) / rangeNs,
          end: Number(prevRange.end - sourceStartNs) / rangeNs,
        });
        prevRange = range;
      }
    }
    if (prevRange) {
      ranges.push({
        start: Number(prevRange.start - sourceStartNs) / rangeNs,
        end: Number(prevRange.end - sourceStartNs) / rangeNs,
      });
    }

    this.#loadedRangesCache = ranges;
    this.emit("loadedRangesChange");
  }

  /**
   * 更新 current read head, such that source can determine which blocks are evictable.
   * @param readHead current read head
   */
  public setCurrentReadHead(readHead: Time): void {
    this.#currentReadHead = readHead;
  }

  /**
   * 检查current cache size allows reading more messages into cache or if there are
   * blocks that can be evicted.
   * @returns True if more messages can be read, false otherwise.
   */
  public canReadMore(): boolean {
    if (this.#totalSizeBytes < this.#maxTotalSizeBytes) {
      // Still room for reading new messages from source.
      return true;
    }

    return this.#evictableBlockCandidates.length > 0;
  }

  /**
   * Determines which cache blocks can be evicted. A cache block is evictable, if
   * - its end time is before given readHead
   * - it is not part of continuous block chain starting from block that contains
   *   given readHead
   * @param readHead current read head
   * @returns A list of evictable blocks (ordered by most evictable first) or empty list
   * if there is no evictable block.
   */
  #findEvictableBlockCandidates(readHead: Time): CacheBlock<MessageType>["id"][] {
    if (this.#cache.length === 0) {
      return [];
    }

    // 创建 light, mutable copy of current cache.
    const mappedCache = this.#cache.map((block) => ({
      id: block.id,
      start: block.start,
      end: block.end,
    }));
    // Sort blocks by time (earlier blocks first).
    mappedCache.sort((a, b) => compare(a.end, b.end));
    // 查找 index of block that contains current read head.
    const readHeadIdx = mappedCache.findIndex(
      (block) => compare(block.start, readHead) <= 0 && compare(block.end, readHead) >= 0,
    );

    if (readHeadIdx === -1) {
      // No block contains current read head, return oldest cache block.
      // This can only happen when seeked to new time and no message has been read yet, as
      // reading new message that does not fit in any block will always create new cache block.
      const oldestBlockIdx = minIndexBy(this.#cache, (a, b) => a.lastAccess - b.lastAccess);
      const oldestBlock = this.#cache[oldestBlockIdx];
      if (!oldestBlock) {
        // This should never happen as cache is not empty and index is valid.
        throw new Error("Failed to retrieve oldest block from cache");
      }
      return [oldestBlock.id];
    }

    // Blocks that are before read head can be evicted.
    const blockIdsBeforeReadHead = mappedCache.splice(0, readHeadIdx).map((item) => item.id);

    // Iterate through remaining blocks until we find gap in block chain
    let prevEnd: bigint | undefined;
    let idx = 0;
    for (idx = 0; idx < mappedCache.length; ++idx) {
      const block = mappedCache[idx]!;
      const start = toNanoSec(block.start);
      const end = toNanoSec(block.end);
      if (prevEnd == undefined || prevEnd + 1n === start) {
        prevEnd = end;
      } else {
        break;
      }
    }

    // All blocks that are not part of first block chain can be considered evictable.
    const blockIdsAfterGap = mappedCache.splice(idx).map((item) => item.id);

    return [
      ...blockIdsBeforeReadHead,
      ...blockIdsAfterGap.reverse(), // Reverse order (furthest away from read head first)
    ];
  }

  // Attempt to purge cache block if adding sizeInBytes to cache would exceed maxTotalSizeBytes
  // @return true if block was purged
  //
  // Throws if cache block we want to purge is active block.
  #maybePurgeCache(opt: { activeBlock?: CacheBlock<MessageType>; sizeInBytes: number }): boolean {
    const { activeBlock, sizeInBytes } = opt;

    // Determine if our total size would exceed max and purge oldest block
    if (this.#totalSizeBytes + sizeInBytes <= this.#maxTotalSizeBytes) {
      return false;
    }

    // 查找 evictable block candidates
    this.#evictableBlockCandidates = this.#findEvictableBlockCandidates(this.#currentReadHead);
    if (this.#evictableBlockCandidates.length === 0) {
      return false;
    }

    // Evict first evictable candidate
    const blockId = this.#evictableBlockCandidates.splice(0, 1)[0];
    const idx = this.#cache.findIndex((item) => item.id === blockId);
    const block = this.#cache[idx];
    if (block) {
      if (block === activeBlock) {
        throw new Error("Cannot evict the active cache block.");
      }
      this.#totalSizeBytes -= block.size;
      this.#cache.splice(idx, 1);
      return true;
    }

    return false;
  }

  static #FindStartCacheItemIndex(items: [bigint, IteratorResult][], key: bigint) {
    // A common case is to access consecutive blocks during playback. In that case, we expect to
    // read from first item in block. We check this special case first to avoid binary
    // search if we are able to find key in first item.
    if (items[0] != undefined && items[0][0] >= key) {
      return 0;
    }

    let idx = sortedIndexByTuple(items, key);
    if (idx < 0) {
      return ~idx;
    }

    // An exact match just means we've found matching item, not necessarily first or last
    // matching item. We want first item so we linearly iterate backwards until we no longer have
    // match.
    for (let i = idx - 1; i >= 0; --i) {
      const prevItem = items[i];
      if (prevItem != undefined && prevItem[0] !== key) {
        break;
      }
      idx = i;
    }

    return idx;
  }
}

export { CachingIterableSource };
