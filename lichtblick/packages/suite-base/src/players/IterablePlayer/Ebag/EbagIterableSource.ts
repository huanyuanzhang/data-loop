// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Heap } from "heap-js";

import { parseChannel, type ParsedChannel } from "@lichtblick/mcap-support";
import { Filelike } from "@lichtblick/rosbag";
import { BlobReader } from "@lichtblick/rosbag/web";
import { compare, Time } from "@lichtblick/rostime";
import { MessageEvent } from "@lichtblick/suite";
import {
  GetBackfillMessagesArgs,
  Initialization,
  ISerializedIterableSource,
  IteratorResult,
  MessageIteratorArgs,
  TopicWithDecodingInfo,
} from "@lichtblick/suite-base/players/IterablePlayer/IIterableSource";
import { PlayerAlert, TopicStats } from "@lichtblick/suite-base/players/types";
import { RosDatatypes } from "@lichtblick/suite-base/types/RosDatatypes";
import BrowserHttpReader from "@lichtblick/suite-base/util/BrowserHttpReader";
import CachedFilelike from "@lichtblick/suite-base/util/CachedFilelike";

import { EbagConnection, EbagReader, EbagSource, EbagTime } from "./EbagReader";
import { parseEbagMsgDef } from "./msgDefParser";

/**
 * Binary search for the leftmost index whose time >= targetTime.
 * Returns 0 if all entries are >= target, or index.length if all are <.
 */
function bisectLeft(index: Array<{ time: EbagTime }>, target: Time): number {
  let lo = 0;
  let hi = index.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const midTime: Time = { sec: index[mid]!.time.sec, nsec: index[mid]!.time.nsec };
    if (compare(midTime, target) < 0) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function timeToNs(t: Time): bigint {
  return BigInt(t.sec) * 1000000000n + BigInt(t.nsec);
}

export class EbagIterableSource implements ISerializedIterableSource {
  readonly #source: EbagSource;
  readonly sourceType = "serialized";

  #reader: EbagReader | undefined;
  #isLazy: boolean;
  #indexesReady = false;
  #cachedFilelike: CachedFilelike | undefined;
  #indexAbort = new AbortController();
  #indexPreload: Promise<void> | undefined;
  #globalIndex: Array<{
    connId: number;
    time: EbagTime;
    chunkPos: bigint;
    offset: number;
  }> = [];
  #connById = new Map<number, EbagConnection>();
  #decodableConnectionIds = new Set<number>();

  constructor(source: EbagSource) {
    this.#source = source;
    this.#isLazy = source.type !== "file";
  }

  async initialize(): Promise<Initialization> {
    const alerts: PlayerAlert[] = [];

    // Create a Filelike for the data source.
    // - Local files: BlobReader wraps the File (blob.slice() reads only needed ranges from disk)
    // - Remote files: BrowserHttpReader + CachedFilelike uses HTTP Range requests.
    //   Lazy mode reads metadata during open() and candidate chunks during playback;
    //   exact range reads share the byte cache without speculative byte read-ahead.
    let filelike: Filelike;
    if (this.#source.type === "file") {
      filelike = new BlobReader(this.#source.file);
    } else {
      const fileReader = new BrowserHttpReader(this.#source.url);
      const cachedFilelike = new CachedFilelike({
        fileReader,
        cacheSizeInBytes: this.#source.cacheSizeInBytes ?? 1024 * 1024 * 200,
      });
      this.#cachedFilelike = cachedFilelike;
      await cachedFilelike.open();
      filelike = cachedFilelike;
    }

    // Parse ebag
    this.#reader = new EbagReader(filelike, this.#source.type !== "file" ? "lazy" : "eager");
    await this.#reader.open();

    // 3. Cache connection lookup
    for (const [id, conn] of this.#reader.connections) {
      this.#connById.set(id, conn);
    }

    // 4. Build global message index
    this.#globalIndex = this.#reader.buildMessageIndex();

    // 5. Build topics, topicStats, datatypes
    const topics = new Map<string, TopicWithDecodingInfo>();
    const topicStats = new Map<string, TopicStats>();
    const datatypes: RosDatatypes = new Map();
    const publishersByTopic = new Map<string, Set<string>>();
    const schemasByType = new Map<string, { data: Uint8Array; parsed: ParsedChannel }>();
    const schemasByConnection = new Map<number, { data: Uint8Array; parsed: ParsedChannel }>();

    // A connection can omit its definition even when another connection in the
    // same bag carries the same protobuf type. Validate available definitions
    // first so those connections can share a usable schema.
    for (const [id, conn] of this.#reader.connections) {
      if (!conn.msg_def) continue;
      try {
        const data = parseEbagMsgDef(this.#stringToUint8Array(conn.msg_def));
        const parsed = parseChannel({
          messageEncoding: "protobuf",
          schema: { name: conn.datatype, encoding: "protobuf", data },
        });
        const schema = { data, parsed };
        schemasByConnection.set(id, schema);
        if (!schemasByType.has(conn.datatype)) schemasByType.set(conn.datatype, schema);
      } catch (err) {
        console.warn("[ebag:source] schema parse failed for", conn.topic, err);
      }
    }

    // Aggregate message counts from chunks
    const msgCountByConn = new Map<number, number>();
    for (const chunk of this.#reader.chunks) {
      for (const [connId, count] of chunk.connectionCounts) {
        msgCountByConn.set(connId, (msgCountByConn.get(connId) ?? 0) + count);
      }
    }

    for (const [id, conn] of this.#reader.connections) {
      const schemaName = conn.datatype;

      const schema = schemasByConnection.get(id) ?? schemasByType.get(schemaName);
      if (!schema) {
        alerts.push({
          severity: "warn",
          message: `Skipping topic ${conn.topic}: no usable protobuf schema for ${schemaName}`,
        });
        continue;
      }
      this.#decodableConnectionIds.add(id);

      if (!topics.has(conn.topic)) {
        topics.set(conn.topic, {
          name: conn.topic,
          schemaName,
          messageEncoding: "protobuf",
          schemaEncoding: "protobuf",
          schemaData: schema.data,
        });
      }

      const numMessages = msgCountByConn.get(id) ?? 0;
      topicStats.set(conn.topic, { numMessages });

      // Publishers
      let publishers = publishersByTopic.get(conn.topic);
      if (!publishers) {
        publishers = new Set<string>();
        publishersByTopic.set(conn.topic, publishers);
      }
      publishers.add(String(id));

      for (const [name, datatype] of schema.parsed.datatypes) {
        datatypes.set(name, datatype);
      }
    }

    return {
      start: { sec: this.#reader.startTime.sec, nsec: this.#reader.startTime.nsec },
      end: { sec: this.#reader.endTime.sec, nsec: this.#reader.endTime.nsec },
      topics: Array.from(topics.values()),
      topicStats,
      datatypes,
      profile: "apollo-ebag",
      publishersByTopic,
      alerts,
    };
  }

  public getStart(): Time | undefined {
    return this.#reader?.startTime;
  }

  public getEnd(): Time | undefined {
    return this.#reader?.endTime;
  }

  #startIndexPreload(anchor: Time): void {
    if (!this.#isLazy || this.#indexPreload || this.#indexAbort.signal.aborted) return;
    const reader = this.#reader!;
    this.#indexPreload = (async () => {
      // Let the initial frame/backfill reach the caller before any background I/O.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      const started = performance.now();
      await reader.preloadChunkIndexes(anchor, this.#indexAbort.signal);
      this.#indexAbort.signal.throwIfAborted();
      this.#globalIndex = reader.buildMessageIndex();
      this.#indexesReady = true;
      console.info("[ebag:source] background index ready", {
        chunks: reader.chunks.length,
        messages: this.#globalIndex.length,
        durationMs: Math.round(performance.now() - started),
      });
    })().catch((error: unknown) => {
      if (!this.#indexAbort.signal.aborted) {
        console.warn("[ebag:source] background index failed; continuing on demand", error);
      }
    });
  }

  async terminate(): Promise<void> {
    this.#indexAbort.abort();
    this.#cachedFilelike?.close();
    await this.#indexPreload;
    this.#reader?.close();
    this.#reader = undefined;
    this.#globalIndex = [];
    this.#connById.clear();
    this.#decodableConnectionIds.clear();
  }

  async *messageIterator(
    opt: MessageIteratorArgs,
  ): AsyncIterableIterator<Readonly<IteratorResult<Uint8Array>>> {
    if (!this.#reader) throw new Error("Invariant: uninitialized");

    if (this.#isLazy) {
      yield* this.#messageIteratorLazy(opt);
      return;
    }

    const topicSet = new Set(opt.topics.keys());
    const startTime = opt.start;
    const endTime = opt.end;

    // Binary search to skip entries before startTime (O(log n) instead of O(n))
    let startIdx = 0;
    if (startTime != undefined) {
      startIdx = bisectLeft(this.#globalIndex, startTime);
    }

    for (let i = startIdx; i < this.#globalIndex.length; i++) {
      const entry = this.#globalIndex[i]!;
      const conn = this.#connById.get(entry.connId);
      if (!conn) continue;
      if (!this.#decodableConnectionIds.has(entry.connId)) continue;

      if (topicSet.size > 0 && !topicSet.has(conn.topic)) continue;

      const entryTime: Time = { sec: entry.time.sec, nsec: entry.time.nsec };

      if (startTime && compare(entryTime, startTime) < 0) continue;
      // The global index is sorted by time, so no later entry can be within
      // the requested range once the end boundary has been crossed.
      if (endTime && compare(entryTime, endTime) > 0) break;

      let data: Uint8Array;
      try {
        await this.#reader.ensureChunkDecompressed(entry.chunkPos);
        data = this.#reader.readMessageData(entry.chunkPos, entry.offset);
      } catch (err) {
        yield {
          type: "alert",
          connectionId: entry.connId,
          alert: {
            severity: "error",
            message: `Failed to read message at chunk ${entry.chunkPos}, offset ${entry.offset}: ${err}`,
          },
        };
        continue;
      }

      // Copy data before yielding — the chunk buffer may be replaced on next read.
      const dataCopy = data.slice();

      yield {
        type: "message-event",
        msgEvent: {
          topic: conn.topic,
          receiveTime: entryTime,
          publishTime: entryTime,
          sizeInBytes: dataCopy.byteLength,
          message: dataCopy,
          schemaName: conn.datatype,
        },
      };
    }
  }

  async *#messageIteratorLazy(
    opt: MessageIteratorArgs,
  ): AsyncIterableIterator<Readonly<IteratorResult<Uint8Array>>> {
    const reader = this.#reader!;
    const topicSet = new Set(opt.topics.keys());
    const startTime = opt.start;
    const endTime = opt.end;

    // Base ChunkInfo lists each block's connections for coarse topic pruning.
    const selectedConnIds = new Set<number>();
    for (const [id, conn] of this.#connById) {
      if (
        this.#decodableConnectionIds.has(id) &&
        (topicSet.size === 0 || topicSet.has(conn.topic))
      ) {
        selectedConnIds.add(id);
      }
    }
    if (selectedConnIds.size === 0) {
      return;
    }
    const pruneStartNs = startTime ? timeToNs(startTime) : undefined;
    const pruneEndNs = endTime ? timeToNs(endTime) + 1n : undefined;

    // File order does not imply time order. Group overlapping intervals in time order,
    // retaining the original chunk index for byte boundaries and deterministic ties.
    const candidates = reader.chunks
      .map((chunk, ci) => ({ chunk, ci }))
      .filter(
        ({ chunk }) =>
          (!startTime || compare(chunk.endTime, startTime) >= 0) &&
          (!endTime || compare(chunk.startTime, endTime) <= 0) &&
          [...selectedConnIds].some((id) => (chunk.connectionCounts.get(id) ?? 0) > 0) &&
          reader.chunkMayContain(chunk.pos, selectedConnIds, pruneStartNs, pruneEndNs),
      )
      .sort((a, b) => {
        const order = compare(a.chunk.startTime, b.chunk.startTime);
        return order !== 0 ? order : a.ci - b.ci;
      });

    type Entry = ReturnType<EbagReader["getChunkEntries"]>[number] & { ci: number };
    type Cursor = { entries: Entry[]; position: number };
    const compareEntries = (left: Entry, right: Entry): number => {
      const timeOrder = compare(left.time, right.time);
      if (timeOrder !== 0) {
        return timeOrder;
      }
      if (left.ci !== right.ci) {
        return left.ci - right.ci;
      }
      if (left.offset !== right.offset) {
        return left.offset - right.offset;
      }
      return left.connId - right.connId;
    };
    const active = new Heap<Cursor>((a, b) =>
      compareEntries(a.entries[a.position]!, b.entries[b.position]!),
    );
    let next = 0;
    const prefetchedChunks = new Set<number>();
    const initialUntilNs =
      timeToNs(startTime ?? reader.startTime) +
      timeToNs(opt.minReadAheadDuration ?? { sec: 0, nsec: 100_000_000 });
    const readAheadNs = timeToNs(opt.readAheadDuration ?? { sec: 10, nsec: 0 });
    let lastYieldedNs: bigint | undefined;
    while (next < candidates.length || !active.isEmpty()) {
      const first = active.peek();
      const pending = candidates[next];
      // A pending chunk's start time is a lower bound. Index only chunks that can
      // precede the next output, including ties; chain overlap alone is insufficient.
      if (
        pending &&
        (!first || compare(pending.chunk.startTime, first.entries[first.position]!.time) <= 0)
      ) {
        const { chunk, ci } = pending;
        try {
          if (!prefetchedChunks.has(ci)) {
            // Only switch to larger reads after yielding the initial playback window.
            // A blocked background fetch then cannot delay delivery of that window.
            const sequential = lastYieldedNs != undefined && lastYieldedNs > initialUntilNs;
            const lookahead = candidates
              .slice(next, next + (sequential ? 256 : 16))
              .filter(
                (item) =>
                  !sequential || timeToNs(item.chunk.startTime) <= lastYieldedNs! + readAheadNs,
              );
            const fetched = await reader.prefetchChunkRun(
              lookahead.map((item) => item.ci),
              sequential,
            );
            for (const index of fetched) {
              prefetchedChunks.add(index);
            }
          }
          await reader.ensureChunkIndexed(chunk.pos, { readSmallChunk: true });
        } catch (err) {
          yield {
            type: "alert",
            connectionId: 0,
            alert: {
              severity: "error",
              message: `Failed to load chunk index at pos ${chunk.pos} (index ${ci}): ${err}`,
            },
          };
          next++;
          continue;
        }
        const entries: Entry[] = [];
        for (const entry of reader.getChunkEntries(ci)) {
          const conn = this.#connById.get(entry.connId);
          if (
            !conn ||
            !this.#decodableConnectionIds.has(entry.connId) ||
            (topicSet.size > 0 && !topicSet.has(conn.topic)) ||
            (startTime && compare(entry.time, startTime) < 0) ||
            (endTime && compare(entry.time, endTime) > 0)
          ) {
            continue;
          }
          entries.push({ ...entry, ci });
        }
        entries.sort(compareEntries);
        if (entries.length > 0) {
          active.push({ entries, position: 0 });
        }
        next++;
        continue;
      }
      const cursor = active.pop()!;
      const entry = cursor.entries[cursor.position++]!;
      if (cursor.position < cursor.entries.length) {
        active.push(cursor);
      }
      const conn = this.#connById.get(entry.connId)!;
      let dataCopy: Uint8Array;
      try {
        await reader.ensureChunkDecompressed(entry.chunkPos);
        dataCopy = reader.readMessageData(entry.chunkPos, entry.offset).slice();
      } catch (err) {
        yield {
          type: "alert",
          connectionId: entry.connId,
          alert: {
            severity: "error",
            message: `Failed to read message at chunk ${entry.chunkPos}, offset ${entry.offset}: ${err}`,
          },
        };
        continue;
      }
      lastYieldedNs = timeToNs(entry.time);
      yield {
        type: "message-event",
        msgEvent: {
          topic: conn.topic,
          receiveTime: entry.time,
          publishTime: entry.time,
          sizeInBytes: dataCopy.byteLength,
          message: dataCopy,
          schemaName: conn.datatype,
        },
      };
      if (opt.consumptionType === "partial" && lastYieldedNs > initialUntilNs) {
        this.#startIndexPreload(entry.time);
      }
    }
  }

  async getBackfillMessages({
    topics,
    time,
  }: GetBackfillMessagesArgs): Promise<MessageEvent<Uint8Array>[]> {
    if (!this.#reader) throw new Error("Invariant: uninitialized");

    if (this.#isLazy && !this.#indexesReady) {
      const messages = await this.#getBackfillMessagesLazy({ topics, time });
      if (messages.length > 0) this.#startIndexPreload(time);
      return messages;
    }

    const messages: MessageEvent<Uint8Array>[] = [];
    const topicSet = new Set(topics.keys());
    const found = new Set<string>();

    // Walk the global index in reverse to find the last message per topic ≤ time
    for (let i = this.#globalIndex.length - 1; i >= 0; i--) {
      if (found.size >= topicSet.size) break;

      const entry = this.#globalIndex[i]!;
      const conn = this.#connById.get(entry.connId);
      if (!conn) continue;
      if (!this.#decodableConnectionIds.has(entry.connId)) continue;
      if (!topicSet.has(conn.topic) || found.has(conn.topic)) continue;

      const entryTime: Time = { sec: entry.time.sec, nsec: entry.time.nsec };
      if (compare(entryTime, time) > 0) continue;

      try {
        await this.#reader.ensureChunkDecompressed(entry.chunkPos);
        const data = this.#reader.readMessageData(entry.chunkPos, entry.offset);
        messages.push({
          topic: conn.topic,
          receiveTime: entryTime,
          publishTime: entryTime,
          sizeInBytes: data.byteLength,
          message: data.slice(),
          schemaName: conn.datatype,
        });
        found.add(conn.topic);
      } catch {
        // Skip unreadable messages during backfill
      }
    }

    messages.sort((a, b) => compare(a.receiveTime, b.receiveTime));
    return messages;
  }

  async #getBackfillMessagesLazy({
    topics,
    time,
  }: GetBackfillMessagesArgs): Promise<MessageEvent<Uint8Array>[]> {
    const reader = this.#reader!;
    const topicSet = new Set<string>();
    const selectedConnIds = new Set<number>();
    for (const [id, conn] of this.#connById) {
      if (topics.has(conn.topic) && this.#decodableConnectionIds.has(id)) {
        topicSet.add(conn.topic);
        selectedConnIds.add(id);
      }
    }
    const latest = new Map<string, MessageEvent<Uint8Array>>();
    if (topicSet.size === 0) {
      return [];
    }
    const backfillEndNs = timeToNs(time) + 1n;
    const candidates = reader.chunks
      .map((chunk, ci) => ({ chunk, ci }))
      .filter(
        ({ chunk }) =>
          compare(chunk.startTime, time) <= 0 &&
          [...selectedConnIds].some((id) => chunk.connectionCounts.has(id)) &&
          reader.chunkMayContain(chunk.pos, selectedConnIds, 0n, backfillEndNs),
      )
      .sort((a, b) => {
        const order = compare(b.chunk.endTime, a.chunk.endTime);
        return order !== 0 ? order : b.ci - a.ci;
      });

    const indexBatchSize = 8;
    for (let batchStart = 0; batchStart < candidates.length; batchStart += indexBatchSize) {
      // Once a topic is found, older blocks containing only that topic cannot
      // improve its result. Sparse topics must not force indexes for unrelated blocks.
      const batch = candidates.slice(batchStart, batchStart + indexBatchSize).filter(({ chunk }) =>
        [...selectedConnIds].some((id) => {
          if (!chunk.connectionCounts.has(id)) {
            return false;
          }
          const previous = latest.get(this.#connById.get(id)!.topic);
          return !previous || compare(chunk.endTime, previous.receiveTime) >= 0;
        }),
      );
      const indexed = await Promise.allSettled(
        batch.map(async ({ chunk }) => {
          await reader.ensureChunkIndexed(chunk.pos);
        }),
      );
      for (let batchIndex = 0; batchIndex < batch.length; batchIndex++) {
        const { chunk, ci } = batch[batchIndex]!;
        // Stop only once all remaining intervals end before every topic's best message.
        if (
          latest.size === topicSet.size &&
          [...latest.values()].every((msg) => compare(chunk.endTime, msg.receiveTime) < 0)
        ) {
          return [...latest.values()].sort((a, b) => compare(a.receiveTime, b.receiveTime));
        }
        if (indexed[batchIndex]?.status === "rejected") {
          continue;
        }
        const entries = reader.getChunkEntries(ci);
        for (let i = entries.length - 1; i >= 0; i--) {
          const entry = entries[i]!;
          const conn = this.#connById.get(entry.connId);
          if (!conn || !this.#decodableConnectionIds.has(entry.connId)) {
            continue;
          }
          if (!topicSet.has(conn.topic) || compare(entry.time, time) > 0) {
            continue;
          }
          const previous = latest.get(conn.topic);
          if (previous && compare(entry.time, previous.receiveTime) <= 0) {
            continue;
          }
          try {
            await reader.ensureChunkDecompressed(entry.chunkPos);
          } catch {
            continue;
          }
          const data = reader.readMessageData(entry.chunkPos, entry.offset);
          latest.set(conn.topic, {
            topic: conn.topic,
            receiveTime: entry.time,
            publishTime: entry.time,
            sizeInBytes: data.byteLength,
            message: data.slice(),
            schemaName: conn.datatype,
          });
        }
      }
    }
    return [...latest.values()].sort((a, b) => compare(a.receiveTime, b.receiveTime));
  }

  // Convert an ebag header value string to Uint8Array. The header parser
  // stores raw binary bytes as a JS string (each charCode represents one byte,
  // i.e. Latin-1 / ISO-8859-1). This converts it back to a proper Uint8Array.
  #stringToUint8Array(s: string): Uint8Array {
    const arr = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) {
      arr[i] = s.charCodeAt(i) & 0xff;
    }
    return arr;
  }
}
