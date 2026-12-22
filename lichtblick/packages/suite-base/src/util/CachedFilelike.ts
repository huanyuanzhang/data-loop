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

import Logger from "@lichtblick/log";
import { Filelike } from "@lichtblick/rosbag";

import { RequestQueue } from "./RequestQueue";
import VirtualLRUBuffer from "./VirtualLRUBuffer";
import { getNewConnection } from "./getNewConnection";
import { missingRanges, Range } from "./ranges";
import { UnsupportedMultiRangeError } from "./readHttpRanges";

// CachedFilelike is a `Filelike` that attempts to do as much caching of the file in memory as
// possible. It takes in 3 named arguments to its constructor:
// - fileReader: a `FileReader` instance (defined below). This essentially does the streamed
//     fetching of ranges from our file.
// - cacheSizeInBytes (optional): how many bytes we're allowed to cache. Defaults to infinite
//     caching (meaning that the cache will be as big as the file size). `cacheSizeInBytes` also
//     becomes the largest range of data that can be requested.
// - logFn (optional): a log function. Useful for logging in a particular format. Defaults to
//     `console.log`.
// - keepReconnectingCallback (optional): if set, we assume that we want to keep retrying on connection
//     error, in which case the callback gets called with an update on whether we are currently
//     reconnecting. This is useful when the connection is expected to be spotty, e.g. when
//     running this code in a browser instead of on a server. If omitted, we will retry for a short
//     amount of time and then reject read requests.
//
// Under the hood this uses a `VirtualLRUBuffer`, which represents the entire file in memory, even
// though only parts of it may actually be stored in memory. It also manages evicting least recently
// used blocks from memory.
//
// We keep a list of byte ranges that have been requested, and their associated callbacks. Typically
// there will be only one such requested range at the time, as usually we need to parse some data
// first before we can read more. We keep one stream from the `fileReader` open at a time, and we
// serve the requested byte ranges in order.
//
// If there are currently no requested byte ranges, we try to intelligently load as much data as
// possible into memory, with a preference given to ranges immediately following the last requested
// byte range. If the cache spans the entire file size, we try to download the entire file.

export type FileStream = {
  on<T>(event: "data", listener: (chunk: T) => void): void;
  on(event: "error", listener: (err: Error) => void): void;
  destroy: () => void;
};
export interface FileReader {
  open(): Promise<{ size: number }>;
  fetch(offset: number, length: number): FileStream;
  supportsMultiRanges?: () => boolean | undefined;
  fetchRanges?: (ranges: readonly Range[], signal?: AbortSignal) => Promise<Uint8Array[]>;
}

const LOGGING_INTERVAL_IN_BYTES = 1024 * 1024 * 300; // Log every 300MiB to avoid cluttering the logs too much.
const CACHE_BLOCK_SIZE = 1024 * 1024 * 10; // 10MiB blocks.
// Don't start a new connection if we're 5MiB away from downloading the requested byte.
const CLOSE_ENOUGH_BYTES_TO_NOT_START_NEW_CONNECTION = 1024 * 1024 * 5;

const log = Logger.getLogger(__filename);

interface ILogger {
  debug(..._args: unknown[]): void;
  info(..._args: unknown[]): void;
  warn(..._args: unknown[]): void;
  error(..._args: unknown[]): void;
}

export default class CachedFilelike implements Filelike {
  #fileReader: FileReader;
  #abort = new AbortController();
  #fallbackQueue = new RequestQueue(4);
  #exactLoads = new Map<Range, Promise<Uint8Array>>();
  #cacheSizeInBytes: number = Infinity;
  #fileSize?: number;
  #virtualBuffer: VirtualLRUBuffer;
  #log: ILogger;
  #closed: boolean = false;
  // eslint-disable-next-line @lichtblick/no-boolean-parameters
  #keepReconnectingCallback?: (reconnecting: boolean) => void;

  // The current active connection, if there is one. `remainingRange.start` gets updated whenever
  // we receive new data, so it truly is the remaining range that it is going to download.
  #currentConnection: { stream: FileStream; remainingRange: Range } | undefined;

  // A list of read requests and associated ranges for all read requests, in order.
  #readRequests: {
    range: Range;
    resolve: (_: Uint8Array) => void;
    reject: (_: Error) => void;
    requestTime: number;
    allowReadAhead: boolean;
  }[] = [];

  // The range.end of the last read request that we resolved. Useful for reading ahead a bit.
  #lastResolvedCallbackEnd?: number;
  #lastResolvedAllowReadAhead = true;

  // The last time we've encountered an error;
  #lastErrorTime?: number;

  public constructor(options: {
    fileReader: FileReader;
    cacheSizeInBytes?: number;
    log?: ILogger;
    // eslint-disable-next-line @lichtblick/no-boolean-parameters
    keepReconnectingCallback?: (reconnecting: boolean) => void;
  }) {
    this.#fileReader = options.fileReader;
    this.#cacheSizeInBytes = options.cacheSizeInBytes ?? this.#cacheSizeInBytes;
    this.#keepReconnectingCallback = options.keepReconnectingCallback;
    this.#log = options.log ?? log;
    this.#virtualBuffer = new VirtualLRUBuffer({ size: 0 });
  }

  public async open(): Promise<void> {
    this.#abort.signal.throwIfAborted();
    if (this.#fileSize != undefined) {
      return;
    }
    const { size } = await this.#fileReader.open();
    this.#fileSize = size;
    if (this.#cacheSizeInBytes >= size) {
      // If we have a cache limit that exceeds the file size, then we don't need to limit ourselves
      // to small blocks. This way `VirtualLRUBuffer#slice` will be faster since we'll almost always
      // not need to copy from multiple blocks into a new `Buffer` instance.
      this.#virtualBuffer = new VirtualLRUBuffer({ size });
    } else {
      this.#virtualBuffer = new VirtualLRUBuffer({
        size,
        blockSize: CACHE_BLOCK_SIZE,
        // Rather create too many blocks than too few (Math.ceil), and always add one block,
        // to allow for a read range not starting or ending perfectly at a block boundary.
        numberOfBlocks: Math.ceil(this.#cacheSizeInBytes / CACHE_BLOCK_SIZE) + 2,
      });
    }
    this.#log.info(`Opening file with size ${bytesToMiB(this.#fileSize)}MiB`);
  }

  // Get the file size. Requires a call to `open()` or `read()` first.
  public size(): number {
    if (this.#fileSize == undefined) {
      throw new Error("CachedFilelike has not been opened");
    }
    return this.#fileSize;
  }

  // Potentially performance-sensitive; await can be expensive
  // eslint-disable-next-line @typescript-eslint/promise-function-async
  public read(offset: number, length: number): Promise<Uint8Array> {
    return this.#read(offset, length, { allowReadAhead: true });
  }

  // Small index reads use independent streams so callers can bound their concurrency.
  public async readExact(offset: number, length: number): Promise<Uint8Array> {
    if (length === 0) {
      return new Uint8Array();
    }
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(length) ||
      offset < 0 ||
      length < 0 ||
      length > this.#cacheSizeInBytes
    ) {
      throw new Error("CachedFilelike#readExact invalid input");
    }
    await this.open();
    if (offset + length > this.size()) {
      throw new Error("CachedFilelike#readExact past size");
    }
    if (this.#virtualBuffer.hasData(offset, offset + length)) {
      return this.#virtualBuffer.slice(offset, offset + length);
    }
    const end = offset + length;
    const result = new Uint8Array(length);
    const covered: Range[] = [];
    const copies: Promise<void>[] = [];
    // Copy cached bytes before any concurrent fetch can evict them.
    for (const range of this.#virtualBuffer.getRangesWithData()) {
      const start = Math.max(offset, range.start);
      const stop = Math.min(end, range.end);
      if (start < stop) {
        result.set(this.#virtualBuffer.slice(start, stop), start - offset);
        covered.push({ start, end: stop });
      }
    }
    for (const [range, load] of this.#exactLoads) {
      const start = Math.max(offset, range.start);
      const stop = Math.min(end, range.end);
      if (start < stop) {
        covered.push({ start, end: stop });
        copies.push(
          load.then((bytes) => {
            result.set(bytes.subarray(start - range.start, stop - range.start), start - offset);
          }),
        );
      }
    }
    for (const range of missingRanges({ start: offset, end }, covered)) {
      const load = this.#fetchExact(range.start, range.end - range.start).finally(() => {
        this.#exactLoads.delete(range);
      });
      this.#exactLoads.set(range, load);
      copies.push(
        load.then((bytes) => {
          result.set(bytes, range.start - offset);
        }),
      );
    }
    await Promise.all(copies);
    return result;
  }

  /** Batch only cache/in-flight holes. Publish no bytes from a malformed response. */
  public async readExactMany(
    ranges: readonly Range[],
    signal?: AbortSignal,
  ): Promise<Uint8Array[]> {
    await this.open();
    this.#abort.signal.throwIfAborted();
    signal?.throwIfAborted();
    if (
      ranges.length > 64 ||
      ranges.some(
        (range) =>
          !Number.isSafeInteger(range.start) ||
          !Number.isSafeInteger(range.end) ||
          range.start < 0 ||
          range.end <= range.start ||
          range.end - range.start > this.#cacheSizeInBytes ||
          range.end > this.size(),
      ) ||
      ranges.reduce((sum, range) => sum + range.end - range.start, 0) > 8 * 1024 * 1024
    ) {
      throw new Error("Invalid exact batch or batch exceeds 8MiB");
    }
    const covered = [...this.#virtualBuffer.getRangesWithData(), ...this.#exactLoads.keys()];
    const holes: Range[] = [];
    for (const range of ranges) {
      for (const hole of missingRanges(range, covered)) {
        holes.push(hole);
        covered.push(hole);
      }
    }
    // Register every hole before dispatch so simultaneous foreground reads share this batch.
    const pending = holes.map((range) => {
      let resolve!: (bytes: Uint8Array) => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<Uint8Array>((yes, no) => {
        resolve = yes;
        reject = no;
      }).finally(() => {
        this.#exactLoads.delete(range);
      });
      this.#exactLoads.set(range, promise);
      return { range, resolve, reject };
    });
    // Assemble immediately, before cache eviction or completion removes the promises.
    const result = Promise.all(
      ranges.map(async (range) => await this.readExact(range.start, range.end - range.start)),
    );
    const load = async (): Promise<void> => {
      try {
        let bytes: Uint8Array[] | undefined;
        if (
          holes.length >= 2 &&
          holes.length <= 64 &&
          this.#fileReader.fetchRanges &&
          this.#fileReader.supportsMultiRanges?.() !== false
        ) {
          try {
            const controller = new AbortController();
            const abort = (): void => {
              controller.abort();
            };
            this.#abort.signal.addEventListener("abort", abort, { once: true });
            signal?.addEventListener("abort", abort, { once: true });
            try {
              if (this.#abort.signal.aborted || signal?.aborted === true) {
                controller.abort();
              }
              bytes = await this.#fileReader.fetchRanges(holes, controller.signal);
            } finally {
              this.#abort.signal.removeEventListener("abort", abort);
              signal?.removeEventListener("abort", abort);
            }
          } catch (error) {
            if (!(error instanceof UnsupportedMultiRangeError)) {
              throw error;
            }
          }
        }
        if (bytes) {
          signal?.throwIfAborted();
          this.#abort.signal.throwIfAborted();
          for (let i = 0; i < pending.length; i++) {
            const item = pending[i]!;
            this.#virtualBuffer.copyFrom(Buffer.from(bytes[i]!), item.range.start);
            item.resolve(bytes[i]!);
          }
        } else {
          await Promise.all(
            pending.map(async (item) => {
              try {
                const value = await this.#fallbackQueue.run(async () => {
                  signal?.throwIfAborted();
                  return await this.#fetchExact(
                    item.range.start,
                    item.range.end - item.range.start,
                    signal,
                  );
                });
                item.resolve(value);
              } catch (error) {
                item.reject(error);
              }
            }),
          );
        }
      } catch (error) {
        for (const item of pending) {
          item.reject(error);
        }
      }
    };
    void load();
    return await result;
  }

  public close(): void {
    this.#closed = true;
    this.#abort.abort();
    this.#currentConnection?.stream.destroy();
    this.#currentConnection = undefined;
    for (const request of this.#readRequests.splice(0)) {
      request.reject(new Error("CachedFilelike closed"));
    }
  }

  async #fetchExact(offset: number, length: number, signal?: AbortSignal): Promise<Uint8Array> {
    return await new Promise<Uint8Array>((resolve, reject) => {
      const result = new Uint8Array(length);
      let received = 0;
      const stream = this.#fileReader.fetch(offset, length);
      const abort = (): void => {
        stream.destroy();
        cleanup();
        reject(new DOMException("Read aborted", "AbortError"));
      };
      const cleanup = (): void => {
        this.#abort.signal.removeEventListener("abort", abort);
        signal?.removeEventListener("abort", abort);
      };
      this.#abort.signal.addEventListener("abort", abort, { once: true });
      signal?.addEventListener("abort", abort, { once: true });
      if (this.#abort.signal.aborted || signal?.aborted === true) {
        abort();
        return;
      }
      stream.on("data", (chunk: Uint8Array) => {
        if (received + chunk.length > length) {
          stream.destroy();
          cleanup();
          reject(new Error("Exact range response exceeded requested length"));
          return;
        }
        result.set(chunk, received);
        received += chunk.length;
        if (received === length) {
          stream.destroy();
          cleanup();
          this.#virtualBuffer.copyFrom(Buffer.from(result), offset);
          resolve(result);
        }
      });
      stream.on("error", (error) => {
        cleanup();
        reject(error);
      });
    });
  }

  // eslint-disable-next-line @typescript-eslint/promise-function-async
  #read(
    offset: number,
    length: number,
    { allowReadAhead }: { allowReadAhead: boolean },
  ): Promise<Uint8Array> {
    if (length === 0) {
      return Promise.resolve(new Uint8Array());
    }

    const range = { start: offset, end: offset + length };

    if (offset < 0 || length < 0) {
      throw new Error("CachedFilelike#read invalid input");
    }
    if (length > this.#cacheSizeInBytes) {
      throw new Error(`Requested more data than cache size: ${length} > ${this.#cacheSizeInBytes}`);
    }

    // Potentially performance-sensitive; await can be expensive
    return new Promise((resolve, reject) => {
      this.open()
        .then(() => {
          this.#abort.signal.throwIfAborted();
          const size = this.size();
          if (range.end > size) {
            reject(new Error(`CachedFilelike#read past size`));
            return;
          }

          this.#readRequests.push({
            range,
            resolve,
            reject,
            requestTime: Date.now(),
            allowReadAhead,
          });
          this.#updateState();
        })
        .catch((err: unknown) => {
          reject(err as Error);
        });
    });
  }

  // Gets called any time our connection or read requests change.
  #updateState(): void {
    if (this.#closed) {
      return;
    }

    // First, see if there are any read requests that we can resolve now.
    this.#readRequests = this.#readRequests.filter(({ range, resolve, allowReadAhead }) => {
      if (!this.#virtualBuffer.hasData(range.start, range.end)) {
        return true;
      }

      this.#lastResolvedCallbackEnd = range.end;
      this.#lastResolvedAllowReadAhead = allowReadAhead;
      const buffer = this.#virtualBuffer.slice(range.start, range.end);

      resolve(buffer);
      return false;
    });

    const size = this.size();

    // Then see if we need to set a new connection based on the new connection and read requests state.
    const newConnection = getNewConnection({
      currentRemainingRange: this.#currentConnection
        ? this.#currentConnection.remainingRange
        : undefined,
      readRequestRange: this.#readRequests[0] ? this.#readRequests[0].range : undefined,
      downloadedRanges: this.#virtualBuffer.getRangesWithData(),
      lastResolvedCallbackEnd: this.#lastResolvedCallbackEnd,
      maxRequestSize: this.#cacheSizeInBytes,
      fileSize: size,
      continueDownloadingThreshold: CLOSE_ENOUGH_BYTES_TO_NOT_START_NEW_CONNECTION,
      allowReadAhead: this.#readRequests[0]?.allowReadAhead ?? this.#lastResolvedAllowReadAhead,
    });
    if (newConnection) {
      this.#setConnection(newConnection);
    }
  }

  // Replace the current connection with a new one, spanning a certain range.
  #setConnection(range: Range): void {
    this.#log.debug(`Setting new connection @ ${rangeToString(range)}`);

    if (this.#currentConnection) {
      // Destroy the current connection if there is one.
      const currentConnection = this.#currentConnection;
      currentConnection.stream.destroy();
      this.#log.debug(
        `Destroyed current connection @ ${rangeToString(currentConnection.remainingRange)}`,
      );
    }

    // Start the stream, and update the current connection state.
    const stream = this.#fileReader.fetch(range.start, range.end - range.start);
    this.#currentConnection = { stream, remainingRange: range };

    stream.on("error", (error: Error) => {
      const currentConnection = this.#currentConnection;
      if (stream !== currentConnection?.stream) {
        return; // Ignore errors from old streams.
      }

      if (this.#keepReconnectingCallback) {
        // If this callback is set, just keep retrying.
        if (this.#lastErrorTime == undefined) {
          // And if this is the first error, let the callback know.
          this.#keepReconnectingCallback(true);
        }
      } else {
        // Otherwise, if we get two errors in a short timespan (100ms) then there is probably a
        // serious error, we resolve all remaining callbacks with errors and close out.
        const lastErrorTime = this.#lastErrorTime;
        if (lastErrorTime != undefined && Date.now() - lastErrorTime < 100) {
          this.#log.error(
            `Connection @ ${rangeToString(
              range,
            )} threw another error; closing: ${error.toString()}`,
          );

          this.#closed = true;
          for (const request of this.#readRequests) {
            request.reject(error);
          }
          return;
        }
      }

      // When we encounter an error there is usually a bad connection or timeout or so, so just
      // mark the current connection as destroyed, and try again.
      this.#log.info(
        `Connection @ ${rangeToString(range)} threw error; trying to continue: ${error.toString()}`,
      );
      this.#lastErrorTime = Date.now();
      currentConnection.stream.destroy();
      this.#currentConnection = undefined;
      this.#updateState();
    });

    // Handle the data stream.
    const startTime = Date.now();
    let bytesRead = 0;
    let lastReportedBytesRead = 0;
    stream.on("data", (chunk: Uint8Array) => {
      const currentConnection = this.#currentConnection;
      if (stream !== currentConnection?.stream) {
        return; // Ignore data from old streams.
      }

      if (this.#lastErrorTime != undefined) {
        // If we had an error before, then that has clearly been resolved since we received some data.
        this.#lastErrorTime = undefined;
        if (this.#keepReconnectingCallback) {
          // And if we had a callback, let it know that the issue has been resolved.
          this.#keepReconnectingCallback(false);
        }
      }

      // Copy the data into the VirtualLRUBuffer.
      this.#virtualBuffer.copyFrom(Buffer.from(chunk), currentConnection.remainingRange.start);
      bytesRead += chunk.byteLength;

      // Every now and then, do some logging of the current download speed.
      if (bytesRead - lastReportedBytesRead > LOGGING_INTERVAL_IN_BYTES) {
        lastReportedBytesRead = bytesRead;
        const sec = (Date.now() - startTime) / 1000;

        const mibibytes = bytesToMiB(bytesRead);
        const speed = _.round(mibibytes / sec, 2);
        this.#log.debug(
          `Connection @ ${rangeToString(
            currentConnection.remainingRange,
          )} downloading at ${speed} MiB/s`,
        );
      }

      if (this.#virtualBuffer.hasData(range.start, range.end)) {
        // If the requested range has been downloaded, we're done!
        this.#log.info(`Connection @ ${rangeToString(currentConnection.remainingRange)} finished!`);
        stream.destroy();
        this.#currentConnection = undefined;
      } else {
        // Otherwise, update `remainingRange`.
        this.#currentConnection = {
          stream,
          remainingRange: { start: range.start + bytesRead, end: range.end },
        };
      }

      // Always call `_updateState` so it can decide to create new connections, resolve callbacks, etc.
      this.#updateState();
    });
  }
}

// Some formatting functions.
function bytesToMiB(bytes: number) {
  return _.round(bytes / 1024 / 1024, 3);
}
function rangeToString(range: Range) {
  return `${bytesToMiB(range.start)}-${bytesToMiB(range.end)}MiB`;
}
