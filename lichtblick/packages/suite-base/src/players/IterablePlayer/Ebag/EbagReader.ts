// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { Filelike } from "@lichtblick/rosbag";
import type { Time } from "@lichtblick/rostime";
import Bzip2 from "@lichtblick/wasm-bz2";

// ---- Op codes ----
const OP_MSG_DATA = 0x02;
const OP_FILE_HEADER = 0x03;
const OP_INDEX_DATA = 0x04;
const OP_CHUNK = 0x05;
const OP_CHUNK_INFO = 0x06;
const OP_CONNECTION = 0x07;
const OP_MSG_DEF = 0x01;

// ---- Public types ----

export type EbagSource =
  | { type: "file"; file: Blob }
  | { type: "remote" | "url"; url: string; cacheSizeInBytes?: number };
export type EbagReaderMode = "eager" | "lazy";

export interface EbagTime {
  sec: number;
  nsec: number;
}

export interface EbagConnection {
  id: number;
  topic: string;
  datatype: string;
  md5sum: string;
  msg_def: string;
  header: Map<string, string>;
}

export interface EbagChunkInfo {
  startTime: EbagTime;
  endTime: EbagTime;
  pos: bigint;
  connectionCounts: Map<number, number>;
}

export interface EbagIndexEntry {
  time: EbagTime;
  chunkPos: bigint;
  offset: number;
}

// ---- Internal types ----

interface ChunkHeader {
  compression: string;
  compressedSize: number;
  uncompressedSize: number;
}

/**
 * Lightweight reader for a Uint8Array buffer. Tracks a position pointer and
 * provides synchronous little-endian read methods — works identically to
 * DataView but is simpler and works on ArrayBuffer views at any offset.
 */
class BufferReader {
  readonly #buf: Uint8Array;
  pos: number;

  constructor(buf: Uint8Array, startPos = 0) {
    this.#buf = buf;
    this.pos = startPos;
  }

  get remaining(): number {
    return this.#buf.length - this.pos;
  }

  uint8(): number {
    return this.#buf[this.pos++]!;
  }

  uint32LE(): number {
    const v =
      (this.#buf[this.pos] ?? 0) |
      ((this.#buf[this.pos + 1] ?? 0) << 8) |
      ((this.#buf[this.pos + 2] ?? 0) << 16) |
      ((this.#buf[this.pos + 3] ?? 0) << 24);
    this.pos += 4;
    return v;
  }

  bytes(len: number): Uint8Array {
    const slice = this.#buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return slice;
  }

  bytesToString(len: number): string {
    let s = "";
    for (let i = this.pos; i < this.pos + len; i++) {
      s += String.fromCharCode(this.#buf[i]!);
    }
    this.pos += len;
    return s;
  }
}

/**
 * Pure-TypeScript parser for Apollo ebag (ROSBag 2.x extended) binary format.
 *
 * Accepts a Filelike (BlobReader for local files, or CachedFilelike wrapping
 * BrowserHttpReader for remote HTTP files). All reads go through the Filelike
 * interface — for remote files this means HTTP Range requests, avoiding a full
 * file download before playback can start.
 */
export class EbagReader {
  // ---- Public read-only state ----
  public connections = new Map<number, EbagConnection>();
  public chunks: EbagChunkInfo[] = [];
  public bagRevision = 0;
  public startTime: EbagTime = { sec: 0, nsec: 0 };
  public endTime: EbagTime = { sec: 0, nsec: 0 };
  public topicConnectionIds = new Map<string, string>();

  // ---- Private state ----
  readonly #filelike: Filelike;
  #connectionCount = 0;
  #chunkCount = 0;
  #indexPos = 0n;

  // Per-connection index entries (connId → sorted array)
  #chunkIndexes = new Map<bigint, Map<number, EbagIndexEntry[]>>();
  #chunkDescriptors = new Map<bigint, ChunkHeader & { bodyStart: number; indexStart: number }>();
  #chunkIndexByPos = new Map<bigint, number>();
  #connectionIndexes = new Map<number, EbagIndexEntry[]>();
  // Chunk decompression cache (LRU)
  #chunkCache = new Map<bigint, Uint8Array>();
  // Detailed indexes survive decompressed-data eviction and are committed only once per chunk.
  #indexedLazyChunks = new Set<bigint>();
  #lazyChunkLoads = new Map<bigint, Promise<void>>();
  #lazyIndexLoads = new Map<bigint, Promise<void>>();
  static #MAX_CACHED_CHUNKS_EAGER = 3;
  static #MAX_CACHED_CHUNKS_LAZY = 50;
  static #SMALL_CHUNK_BYTES = 128 * 1024;
  static #COALESCED_CHUNK_BYTES = 1024 * 1024;
  static #SEQUENTIAL_CHUNK_BYTES = 8 * 1024 * 1024;
  // Local Blob reads are cheap individually but thousands of sequential reads
  // make opening a large ebag unnecessarily slow. Keep concurrency bounded so
  // the worker does not create an unbounded number of pending reads.
  static #CHUNK_INDEX_READ_CONCURRENCY = 16;
  readonly #mode: EbagReaderMode;
  // BZ2 instance
  #bzip2: Bzip2 | undefined;
  #decompressZstd: ((buffer: Uint8Array, size: number) => Uint8Array) | undefined;

  constructor(filelike: Filelike, mode: EbagReaderMode = "eager") {
    this.#filelike = filelike;
    this.#mode = mode;
  }

  public get mode(): EbagReaderMode {
    return this.#mode;
  }

  #maxCachedChunks(): number {
    return this.#mode === "lazy"
      ? EbagReader.#MAX_CACHED_CHUNKS_LAZY
      : EbagReader.#MAX_CACHED_CHUNKS_EAGER;
  }

  // ===================================================================
  // I/O helper — all reads go through the Filelike interface
  // ===================================================================

  async #readRange(offset: number, size: number): Promise<Uint8Array> {
    const filelike = this.#filelike as Filelike & {
      readExact?: (start: number, length: number) => Promise<Uint8Array>;
    };
    return filelike.readExact ? filelike.readExact(offset, size) : filelike.read(offset, size);
  }

  // ===================================================================
  // Public API
  // ===================================================================

  async open(): Promise<void> {
    const fileSize = this.#filelike.size();
    // Start compiling the BZ2 decoder while the local index is being read.
    // BZ2 is only needed when the first compressed chunk is decoded, but the
    // previous await here serialized its initialization ahead of all index I/O.
    const bzip2Init = Bzip2.init();
    void bzip2Init.catch(() => undefined);

    // Read first 4KB (version line + file header, which is padded to 4KB)
    const head = new BufferReader(await this.#readRange(0, 4096));
    this.#readVersionLine(head);
    this.#readFileHeaderRecord(head);

    // Read only the declared base directory; appended extensions are ignored.
    const indexBuf = await this.#readBaseDirectory(fileSize);
    this.#readConnectionRecords(indexBuf);
    this.#readChunkInfoRecords(indexBuf);
    this.chunks.forEach((chunk, ci) => this.#chunkIndexByPos.set(chunk.pos, ci));

    // Read chunk indexes (scattered after each chunk's compressed data)
    // Eager mode: read all chunk indexes upfront (local files).
    // Lazy mode: defer index loading to ensureChunkDecompressed (remote files).
    if (this.#mode === "eager") {
      await this.#readAllChunkIndexes();
      this.#computeTimeRange();
    } else {
      this.#computeTimeRangeFromChunkInfos();
    }

    this.#bzip2 = await bzip2Init;
  }

  readMessageData(chunkPos: bigint, offset: number): Uint8Array {
    // NOT async — caller must have primed the cache via #ensureChunkDecompressed
    // which is called from EbagIterableSource before this.
    const buf = this.#chunkCache.get(chunkPos);
    if (!buf) throw new Error("Chunk not decompressed — call ensureChunkDecompressed first");

    // Walk records inside the decompressed chunk starting at `offset`,
    // skipping OP_MSG_DEF and OP_CONNECTION records until we hit OP_MSG_DATA.
    let p = offset;
    let op: number;
    let dataLen = 0;
    do {
      const r = new BufferReader(buf, p);
      const headerLen = r.uint32LE();
      const header = this.#parseHeaderFromBuffer(r.bytes(headerLen));
      dataLen = r.uint32LE();
      p = r.pos;
      op = this.#readOpFromHeader(header);
      if (op === OP_MSG_DEF || op === OP_CONNECTION) {
        p += dataLen;
      }
    } while (op === OP_MSG_DEF || op === OP_CONNECTION);

    if (op !== OP_MSG_DATA) {
      throw new Error(`Expected OP_MSG_DATA(0x02), got 0x${op.toString(16)}`);
    }

    const msgStart = this.bagRevision > 200 ? p : p + 4;
    // NOTE: bagRevision <= 200 branch is dead code for ebag V2.1 (revision = 201),
    // retained for format compatibility with older ROSBag versions.
    const msgLen = this.bagRevision > 200 ? dataLen : dataLen - 4;
    return buf.subarray(msgStart, msgStart + msgLen);
  }

  async ensureChunkDecompressed(chunkPos: bigint): Promise<void> {
    // LRU hit: move to end (most recently used) by deleting and re-inserting
    const existing = this.#chunkCache.get(chunkPos);
    if (existing != undefined) {
      this.#chunkCache.delete(chunkPos);
      this.#chunkCache.set(chunkPos, existing);
      return;
    }

    if (this.#mode === "lazy") {
      const pending = this.#lazyChunkLoads.get(chunkPos);
      if (pending) {
        await pending;
        return;
      }
      const load = this.#loadChunkLazy(chunkPos).finally(() => {
        this.#lazyChunkLoads.delete(chunkPos);
      });
      this.#lazyChunkLoads.set(chunkPos, load);
      await load;
      return;
    }

    // Eager mode: read chunk header, then compressed data (two reads)
    // Read chunk header (first ~200 bytes, generous)
    const hdrBuf = new BufferReader(await this.#readRange(Number(chunkPos), 200));
    const ch = this.#readChunkHeader(hdrBuf);
    const dataStart = Number(chunkPos) + hdrBuf.pos; // after header bytes

    // Read compressed data
    const compressed = await this.#readRange(dataStart, ch.compressedSize);

    const decompressed = await this.#decompressChunk(
      ch.compression,
      compressed,
      ch.uncompressedSize,
    );

    // Evict the oldest (first-inserted) entry before inserting the new one,
    // keeping the cache size strictly <= maxCachedChunks at all times.
    if (this.#chunkCache.size >= this.#maxCachedChunks()) {
      const oldest = this.#chunkCache.keys().next().value!;
      this.#chunkCache.delete(oldest);
    }
    this.#chunkCache.set(chunkPos, decompressed);
  }

  /** Load indexes without decompression; continuous consumers may opt into bounded small-body reads. */
  async ensureChunkIndexed(
    chunkPos: bigint,
    options?: { readSmallChunk?: boolean },
  ): Promise<void> {
    if (this.#mode !== "lazy" || this.#indexedLazyChunks.has(chunkPos)) {
      return;
    }
    const pending = this.#lazyIndexLoads.get(chunkPos);
    if (pending) {
      try {
        await pending;
        return;
      } catch {
        // A failed background batch must not make a foreground chunk unreadable.
        if (this.#indexedLazyChunks.has(chunkPos)) return;
      }
    }
    const load = this.#loadChunkIndexLazy(chunkPos, {
      readSmallChunk: options?.readSmallChunk ?? false,
    }).finally(() => {
      this.#lazyIndexLoads.delete(chunkPos);
    });
    this.#lazyIndexLoads.set(chunkPos, load);
    await load;
  }

  async #decompressChunk(
    compression: string,
    compressed: Uint8Array,
    uncompressedSize: number,
  ): Promise<Uint8Array> {
    if (compression === "none") {
      return compressed;
    }
    if (compression === "bz2") {
      if (!this.#bzip2) throw new Error("Bzip2 not initialized");
      return this.#bzip2.decompress(compressed, uncompressedSize, { small: false });
    }
    if (compression === "zstd") {
      const decompressZstd = await this.#ensureZstd();
      return decompressZstd(compressed, uncompressedSize);
    }
    throw new Error(`Unsupported compression: ${compression}`);
  }

  async #ensureZstd(): Promise<(buffer: Uint8Array, size: number) => Uint8Array> {
    if (!this.#decompressZstd) {
      const mod = await import("@lichtblick/wasm-zstd");
      await mod.isLoaded;
      this.#decompressZstd = (buffer, size) => new Uint8Array(mod.decompress(buffer, size));
    }
    return this.#decompressZstd;
  }

  buildMessageIndex(): Array<{
    connId: number;
    time: EbagTime;
    chunkPos: bigint;
    offset: number;
  }> {
    const result: Array<{
      connId: number;
      time: EbagTime;
      chunkPos: bigint;
      offset: number;
    }> = [];

    for (const [connId, entries] of this.#connectionIndexes) {
      for (const e of entries) {
        result.push({ connId, time: e.time, chunkPos: e.chunkPos, offset: e.offset });
      }
    }

    result.sort((a, b) => {
      if (a.time.sec !== b.time.sec) return a.time.sec - b.time.sec;
      if (a.time.nsec !== b.time.nsec) return a.time.nsec - b.time.nsec;
      if (a.chunkPos !== b.chunkPos) return a.chunkPos < b.chunkPos ? -1 : 1;
      return a.offset - b.offset || a.connId - b.connId;
    });
    return result;
  }

  close(): void {
    this.#chunkDescriptors.clear();
    this.#chunkIndexes.clear();
    this.#chunkIndexByPos.clear();
    this.#chunkCache.clear();
    this.#indexedLazyChunks.clear();
    this.connections.clear();
    this.chunks = [];
    this.#connectionIndexes.clear();
    this.topicConnectionIds.clear();
  }

  // ===================================================================
  // Version line  (uses BufferReader from pre-read head area)
  // ===================================================================

  #readVersionLine(r: BufferReader): void {
    let line = "";
    while (r.remaining > 0) {
      const ch = String.fromCharCode(r.uint8());
      if (ch === "\n") break;
      line += ch;
    }

    const m = line.match(/#ROS\S+\s+V(\d+)\.(\d+)/);
    if (!m) {
      throw new Error(`Unrecognized bag version line: "${line}"`);
    }
    this.bagRevision = parseInt(m[1]!, 10) * 100 + parseInt(m[2]!, 10);
  }

  // ===================================================================
  // File Header Record (op=0x03)
  // ===================================================================

  #readFileHeaderRecord(r: BufferReader): void {
    const header = this.#readHeaderFromReader(r);
    const op = this.#readOpFromHeader(header);
    if (op !== OP_FILE_HEADER) {
      throw new Error(`Expected FILE_HEADER op, got ${op}`);
    }
    this.#indexPos = this.#readBigintField(header, "index_pos");
    this.#connectionCount = this.#readUint32Field(header, "conn_count");
    this.#chunkCount = this.#readUint32Field(header, "chunk_count");

    // Skip data_len + padding
    const dataLen = r.uint32LE();
    r.pos += dataLen;
  }

  /** Read declared Connection/ChunkInfo records in bounded windows, never probe EOF. */
  async #readBaseDirectory(fileSize: number): Promise<BufferReader> {
    const indexStart = Number(this.#indexPos);
    const recordCount = this.#connectionCount + this.#chunkCount;
    if (
      !Number.isSafeInteger(fileSize) ||
      !Number.isSafeInteger(indexStart) ||
      indexStart < 4096 ||
      indexStart > fileSize ||
      this.#connectionCount < 0 ||
      this.#chunkCount < 0 ||
      recordCount > (fileSize - indexStart) / 8
    ) {
      throw new Error("Invalid ebag base directory bounds");
    }
    const windowSize = 1024 * 1024;
    let nextOffset = indexStart;
    let buffer = new Uint8Array(0);
    let pos = 0;
    const records: Uint8Array[] = [];
    let totalLength = 0;
    const ensure = async (length: number): Promise<void> => {
      const remaining = buffer.length - pos;
      if (length <= remaining) {
        return;
      }
      const missing = length - remaining;
      if (missing > fileSize - nextOffset) {
        throw new Error("Truncated ebag base directory");
      }
      const size = Math.min(Math.max(windowSize, missing), fileSize - nextOffset);
      const bytes = await this.#readRange(nextOffset, size);
      if (bytes.length !== size) {
        throw new Error("Truncated ebag base directory read");
      }
      const combined = new Uint8Array(remaining + size);
      combined.set(buffer.subarray(pos));
      combined.set(bytes, remaining);
      buffer = combined;
      pos = 0;
      nextOffset += size;
    };
    for (let i = 0; i < recordCount; i++) {
      await ensure(4);
      const headerLength = new BufferReader(buffer, pos).uint32LE() >>> 0;
      if (headerLength > windowSize) {
        throw new Error("Ebag directory header too long");
      }
      await ensure(headerLength + 8);
      const r = new BufferReader(buffer, pos);
      const header = this.#readHeaderFromReader(r);
      const dataLength = r.uint32LE() >>> 0;
      const isConnection = i < this.#connectionCount;
      if (this.#readOpFromHeader(header) !== (isConnection ? OP_CONNECTION : OP_CHUNK_INFO)) {
        throw new Error("Unexpected record in ebag base directory");
      }
      if (
        isConnection
          ? dataLength > windowSize
          : dataLength !== this.#readUint32Field(header, "count") * 8
      ) {
        throw new Error("Invalid ebag directory record length");
      }
      const recordLength = headerLength + 8 + dataLength;
      await ensure(recordLength);
      records.push(buffer.subarray(pos, pos + recordLength));
      totalLength += recordLength;
      pos += recordLength;
    }
    const directory = new Uint8Array(totalLength);
    let offset = 0;
    for (const record of records) {
      directory.set(record, offset);
      offset += record.length;
    }
    return new BufferReader(directory);
  }

  // ===================================================================
  // Connection Records (op=0x07) — two-layer headers
  // ===================================================================

  #readConnectionRecords(r: BufferReader): void {
    let missingMd5sumCount = 0;
    for (let i = 0; i < this.#connectionCount; i++) {
      const h1 = this.#readHeaderFromReader(r);
      const op = this.#readOpFromHeader(h1);
      if (op !== OP_CONNECTION) {
        throw new Error(`Expected CONNECTION op, got ${op}`);
      }
      const id = this.#readUint32Field(h1, "conn");
      const topic = this.#readStringField(h1, "topic");

      const h2 = this.#readHeaderFromReader(r);
      const datatype = this.#readStringField(h2, "type");
      const md5sum = h2.get("md5sum") ?? "";
      if (!h2.has("md5sum")) {
        missingMd5sumCount++;
      }
      const msg_def = this.#readStringField(h2, "message_definition");

      const conn: EbagConnection = { id, topic, datatype, md5sum, msg_def, header: h2 };
      this.connections.set(id, conn);
      this.topicConnectionIds.set(topic, String(id));
    }
    if (missingMd5sumCount > 0) {
      console.warn(
        `[ebag:reader] ${missingMd5sumCount} connection record(s) missing md5sum; continuing with message_definition`,
      );
    }
  }

  // ===================================================================
  // Chunk Info Records (op=0x06)
  // ===================================================================

  #readChunkInfoRecords(r: BufferReader): void {
    for (let i = 0; i < this.#chunkCount; i++) {
      const header = this.#readHeaderFromReader(r);
      r.pos += 4; // data_size (count from header)

      const op = this.#readOpFromHeader(header);
      if (op !== OP_CHUNK_INFO) {
        throw new Error(`Expected CHUNK_INFO op, got ${op}`);
      }

      const pos = this.#readBigintField(header, "chunk_pos");
      const startTime = this.#readPackedTimeField(header, "start_time", i);
      const endTime = this.#readPackedTimeField(header, "end_time", i);
      const count = this.#readUint32Field(header, "count");

      const connectionCounts = new Map<number, number>();
      for (let j = 0; j < count; j++) {
        const connId = r.uint32LE();
        const cnt = r.uint32LE();
        connectionCounts.set(connId, cnt);
      }

      this.chunks.push({ startTime, endTime, pos, connectionCounts });
    }
  }

  // ===================================================================
  // Index Records (op=0x04) — after each chunk's compressed data
  // ===================================================================

  async #readAllChunkIndexes(): Promise<void> {
    const chunkIndexes = new Array<Map<number, EbagIndexEntry[]>>(this.chunks.length);
    let nextChunk = 0;

    const readWorker = async (): Promise<void> => {
      for (;;) {
        const chunkIndex = nextChunk++;
        if (chunkIndex >= this.chunks.length) return;

        const chunk = this.chunks[chunkIndex]!;
        const byConnection = new Map<number, EbagIndexEntry[]>();

        // Read chunk header to get compressed_size and header byte count
        const hdrBuf = new BufferReader(await this.#readRange(Number(chunk.pos), 200));
        const ch = this.#readChunkHeader(hdrBuf);
        const headerBytes = hdrBuf.pos; // bytes consumed by chunk header parsing

        // Index records start after: chunk header + compressed data
        const idxStart = Number(chunk.pos) + headerBytes + ch.compressedSize;

        // Read index records. Estimate size: ~64 bytes header per connection + 12 * count bytes per entry.
        // Use a generous estimate to minimize read calls.
        let totalEntries = 0;
        for (const cnt of chunk.connectionCounts.values()) totalEntries += cnt;
        const estSize = chunk.connectionCounts.size * 128 + totalEntries * 12 + 4096;
        const idxBuf = new BufferReader(await this.#readRange(idxStart, estSize));

        const connCount = chunk.connectionCounts.size;
        for (let j = 0; j < connCount; j++) {
          this.#readOneConnectionIndex(idxBuf, chunk.pos, byConnection);
        }
        chunkIndexes[chunkIndex] = byConnection;
      }
    };

    const workerCount = Math.min(EbagReader.#CHUNK_INDEX_READ_CONCURRENCY, this.chunks.length);
    await Promise.all(Array.from({ length: workerCount }, () => readWorker()));

    // Merge in file order so the resulting per-connection indexes remain
    // deterministic even though the range reads completed out of order.
    for (let ci = 0; ci < chunkIndexes.length; ci++) {
      const byConnection = chunkIndexes[ci]!;
      this.#chunkIndexes.set(this.chunks[ci]!.pos, byConnection);
      for (const [connId, entries] of byConnection!) {
        const allEntries = this.#connectionIndexes.get(connId) ?? [];
        allEntries.push(...entries);
        this.#connectionIndexes.set(connId, allEntries);
      }
    }
  }

  #readOneConnectionIndex(
    r: BufferReader,
    chunkPos: bigint,
    target = this.#connectionIndexes,
  ): void {
    const header = this.#readHeaderFromReader(r);
    const dataSize = r.uint32LE();

    const op = this.#readOpFromHeader(header);
    if (op !== OP_INDEX_DATA) {
      throw new Error(`Expected INDEX_DATA op, got ${op}`);
    }

    const connId = this.#readUint32Field(header, "conn");
    const count = this.#readUint32Field(header, "count");
    if (count < 0 || dataSize !== count * 12 || dataSize > r.remaining) {
      throw new Error("Invalid IndexData payload size");
    }

    const entries = target.get(connId) ?? [];
    for (let i = 0; i < count; i++) {
      const sec = r.uint32LE();
      const nsec = r.uint32LE();
      const offset = r.uint32LE();
      if (nsec >= 1000000000) throw new Error("Invalid index timestamp");
      entries.push({ time: { sec, nsec }, chunkPos, offset });
    }

    target.set(connId, entries);
  }

  /**
   * Whether the chunk at `chunkPos` may contain a message for one of
   * `selectedConnectionIds` inside `[startNs, endNs)`. Returns true when no
   * usable index information exists, so callers never prune incorrectly.
   */
  public chunkMayContain(
    chunkPos: bigint,
    selectedConnectionIds: Set<number>,
    startNs?: bigint,
    endNs?: bigint,
  ): boolean {
    if (selectedConnectionIds.size === 0) {
      return true;
    }
    const detailed = this.#chunkIndexes.get(chunkPos);
    if (detailed) {
      for (const id of selectedConnectionIds) {
        for (const entry of detailed.get(id) ?? []) {
          const ns = BigInt(entry.time.sec) * 1000000000n + BigInt(entry.time.nsec);
          if ((startNs == undefined || ns >= startNs) && (endNs == undefined || ns < endNs))
            return true;
        }
      }
      return false;
    }
    return true;
  }

  // ===================================================================
  // Chunk header parsing
  // ===================================================================

  #readChunkHeader(r: BufferReader): ChunkHeader {
    const header = this.#readHeaderFromReader(r);
    const compressedSize = r.uint32LE();

    const op = this.#readOpFromHeader(header);
    if (op !== OP_CHUNK) {
      throw new Error(`Expected CHUNK op, got ${op}`);
    }

    return {
      compression: this.#readStringField(header, "compression"),
      uncompressedSize: this.#readUint32Field(header, "size"),
      compressedSize,
    };
  }

  // ===================================================================
  // Low-level Header parsing
  // ===================================================================

  #readHeaderFromReader(r: BufferReader): Map<string, string> {
    const headerLen = r.uint32LE();
    if (headerLen > 1024 * 1024) {
      throw new Error(`Header too long: ${headerLen} bytes`);
    }
    const headerBytes = r.bytes(headerLen);
    return this.#parseHeaderFromBuffer(headerBytes);
  }

  #parseHeaderFromBuffer(buf: Uint8Array): Map<string, string> {
    const map = new Map<string, string>();
    const r = new BufferReader(buf);
    while (r.remaining > 0) {
      const fieldLen = r.uint32LE();
      if (fieldLen === 0 || fieldLen > r.remaining) break;
      const fieldStr = r.bytesToString(fieldLen);
      const eqIdx = fieldStr.indexOf("=");
      if (eqIdx < 0) continue;
      map.set(fieldStr.slice(0, eqIdx), fieldStr.slice(eqIdx + 1));
    }
    return map;
  }

  // ===================================================================
  // Field value readers
  // ===================================================================

  #readOpFromHeader(header: Map<string, string>): number {
    const v = header.get("op");
    if (v == undefined) throw new Error("Missing 'op' field in header");
    return v.charCodeAt(0) & 0xff;
  }

  #readUint32Field(header: Map<string, string>, key: string): number {
    const v = header.get(key);
    if (v == undefined) throw new Error(`Missing field '${key}'`);
    const buf = this.#stringToBytes(v);
    return (buf[0] ?? 0) | ((buf[1] ?? 0) << 8) | ((buf[2] ?? 0) << 16) | ((buf[3] ?? 0) << 24);
  }

  #readBigintField(header: Map<string, string>, key: string): bigint {
    const v = header.get(key);
    if (v == undefined) throw new Error(`Missing field '${key}'`);
    const buf = this.#stringToBytes(v);
    let result = 0n;
    for (let i = 7; i >= 0; i--) {
      result = (result << 8n) | BigInt(buf[i] ?? 0);
    }
    return result;
  }

  #readStringField(header: Map<string, string>, key: string): string {
    const v = header.get(key);
    if (v == undefined) throw new Error(`Missing field '${key}'`);
    return v;
  }

  #readPackedTimeField(header: Map<string, string>, key: string, _chunkIdx: number): EbagTime {
    const v = header.get(key);
    if (v == undefined) throw new Error(`Missing field '${key}'`);
    const packed = this.#readBigintField(header, key);
    return {
      sec: Number(packed & 0xffffffffn),
      nsec: Number((packed >> 32n) & 0xffffffffn),
    };
  }

  // ===================================================================
  // Byte-level helpers
  // ===================================================================

  #stringToBytes(s: string): Uint8Array {
    const arr = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) {
      arr[i] = s.charCodeAt(i) & 0xff;
    }
    return arr;
  }

  // ===================================================================
  // Time range
  // ===================================================================

  #computeTimeRange(): void {
    if (this.#connectionIndexes.size === 0) {
      this.startTime = { sec: 0, nsec: 0 };
      this.endTime = { sec: 0, nsec: 0 };
      return;
    }

    let minTime: EbagTime = { sec: Infinity, nsec: Infinity };
    let maxTime: EbagTime = { sec: -Infinity, nsec: -Infinity };

    for (const entries of this.#connectionIndexes.values()) {
      if (entries.length === 0) continue;
      const first = entries[0]!;
      const last = entries[entries.length - 1]!;

      const firstTime = first.time;
      const lastTime = last.time;

      if (
        firstTime.sec < minTime.sec ||
        (firstTime.sec === minTime.sec && firstTime.nsec < minTime.nsec)
      ) {
        minTime = firstTime;
      }
      if (
        lastTime.sec > maxTime.sec ||
        (lastTime.sec === maxTime.sec && lastTime.nsec > maxTime.nsec)
      ) {
        maxTime = lastTime;
      }
    }

    this.startTime = minTime;
    this.endTime = maxTime;
  }

  // ===================================================================
  // Lazy mode helpers
  // ===================================================================

  /**
   * Compute the end byte position of a chunk (inclusive).
   * Uses the next chunk's pos - 1, or index_pos - 1 for the last chunk.
   */
  #getChunkEndPos(chunkIdx: number): number {
    if (chunkIdx + 1 < this.chunks.length) {
      return Number(this.chunks[chunkIdx + 1]!.pos) - 1;
    }
    return Number(this.#indexPos) - 1;
  }

  #commitLazyChunkIndexes(chunkPos: bigint, byConnection: Map<number, EbagIndexEntry[]>): void {
    if (this.#indexedLazyChunks.has(chunkPos)) {
      return;
    }
    for (const [connId, entries] of byConnection) {
      const allEntries = this.#connectionIndexes.get(connId) ?? [];
      allEntries.push(...entries);
      this.#connectionIndexes.set(connId, allEntries);
    }
    this.#chunkIndexes.set(chunkPos, byConnection);
    this.#indexedLazyChunks.add(chunkPos);
  }

  async #readRanges(
    ranges: Array<{ start: number; end: number }>,
    signal: AbortSignal,
  ): Promise<Uint8Array[]> {
    signal.throwIfAborted();
    const filelike = this.#filelike as Filelike & {
      readExactMany?: (
        ranges: Array<{ start: number; end: number }>,
        signal: AbortSignal,
      ) => Promise<Uint8Array[]>;
    };
    const result: Uint8Array[] = [];
    // Some unusually dense indexes exceed the ordinary batch budget.
    let batch: typeof ranges = [];
    let size = 0;
    const flush = async (): Promise<void> => {
      if (batch.length === 0) return;
      const values = filelike.readExactMany
        ? await filelike.readExactMany(batch, signal)
        : await Promise.all(
            batch.map(async (r) => await this.#readRange(r.start, r.end - r.start)),
          );
      result.push(...values);
      batch = [];
      size = 0;
    };
    for (const range of ranges) {
      if (size + range.end - range.start > EbagReader.#SEQUENTIAL_CHUNK_BYTES) await flush();
      if (range.end - range.start > EbagReader.#SEQUENTIAL_CHUNK_BYTES) {
        result.push(await this.#readRange(range.start, range.end - range.start));
      } else {
        batch.push(range);
        size += range.end - range.start;
      }
    }
    await flush();
    signal.throwIfAborted();
    return result;
  }

  async #describeChunk(
    ci: number,
    probe: Uint8Array,
  ): Promise<ChunkHeader & { bodyStart: number; indexStart: number }> {
    const chunk = this.chunks[ci]!;
    const start = Number(chunk.pos);
    const end = this.#getChunkEndPos(ci) + 1;
    const headerLength = new BufferReader(probe).uint32LE() + 8;
    if (headerLength > 1024 * 1024 + 8 || headerLength > end - start) {
      throw new Error("Invalid chunk header length");
    }
    const r = new BufferReader(
      headerLength <= probe.length ? probe : await this.#readRange(start, headerLength),
    );
    const ch = this.#readChunkHeader(r);
    const bodyStart = start + r.pos;
    const indexStart = bodyStart + ch.compressedSize;
    if (ch.compressedSize < 0 || indexStart >= end)
      throw new Error("Invalid compressed chunk bounds");
    return { ...ch, bodyStart, indexStart };
  }

  #parseChunkIndexes(ci: number, bytes: Uint8Array): Map<number, EbagIndexEntry[]> {
    const chunk = this.chunks[ci]!;
    const r = new BufferReader(bytes);
    const result = new Map<number, EbagIndexEntry[]>();
    for (let i = 0; i < chunk.connectionCounts.size; i++) {
      this.#readOneConnectionIndex(r, chunk.pos, result);
    }
    if (
      r.pos !== bytes.length ||
      result.size !== chunk.connectionCounts.size ||
      [...chunk.connectionCounts].some(([id, count]) => result.get(id)?.length !== count)
    ) {
      throw new Error(`Invalid chunk index counts or trailing bytes at ${chunk.pos}`);
    }
    return result;
  }

  /** Build detailed indexes in four bounded batches, without fetching compressed bodies. */
  public async preloadChunkIndexes(anchor: EbagTime, signal: AbortSignal): Promise<void> {
    const candidates = this.chunks
      .map((chunk, ci) => ({ chunk, ci }))
      .sort((a, b) => {
        const forwardA = compareTime(a.chunk.endTime, anchor) >= 0;
        const forwardB = compareTime(b.chunk.endTime, anchor) >= 0;
        if (forwardA !== forwardB) return forwardA ? -1 : 1;
        return compareTime(a.chunk.startTime, b.chunk.startTime) || a.ci - b.ci;
      });
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < candidates.length) {
        signal.throwIfAborted();
        const batch = candidates
          .slice(next, (next += 64))
          .filter(
            ({ chunk }) =>
              !this.#indexedLazyChunks.has(chunk.pos) && !this.#lazyIndexLoads.has(chunk.pos),
          );
        if (batch.length === 0) continue;
        const load = async (): Promise<void> => {
          const headers = await this.#readRanges(
            batch.map(({ chunk, ci }) => ({
              start: Number(chunk.pos),
              end: Math.min(Number(chunk.pos) + 200, this.#getChunkEndPos(ci) + 1),
            })),
            signal,
          );
          const descriptors = await Promise.all(
            batch.map(async ({ ci }, i) => await this.#describeChunk(ci, headers[i]!)),
          );
          signal.throwIfAborted();
          const bytes = await this.#readRanges(
            batch.map(({ ci }, i) => ({
              start: descriptors[i]!.indexStart,
              end: this.#getChunkEndPos(ci) + 1,
            })),
            signal,
          );
          for (let i = 0; i < batch.length; i++) {
            signal.throwIfAborted();
            const { chunk, ci } = batch[i]!;
            const indexes = this.#parseChunkIndexes(ci, bytes[i]!);
            this.#chunkDescriptors.set(chunk.pos, descriptors[i]!);
            this.#commitLazyChunkIndexes(chunk.pos, indexes);
          }
        };
        // Defer I/O one microtask so foreground indexing can share this operation.
        const pending = Promise.resolve()
          .then(load)
          .finally(() => {
            for (const { chunk } of batch) this.#lazyIndexLoads.delete(chunk.pos);
          });
        for (const { chunk } of batch) this.#lazyIndexLoads.set(chunk.pos, pending);
        await pending;
      }
    };
    const completed = await Promise.allSettled(Array.from({ length: 4 }, worker));
    const failed = completed.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") throw failed.reason;
    // An index already in flight before the preload must be included too.
    await Promise.all(this.#lazyIndexLoads.values());
    signal.throwIfAborted();
    if (this.chunks.some((chunk) => !this.#indexedLazyChunks.has(chunk.pos))) {
      throw new Error("Background index incomplete; retain on-demand loading");
    }
  }

  /** Read a bounded physical run, independent of the candidates' time ordering. */
  public async prefetchChunkRun(
    chunkIndexes: readonly number[],
    sequential: boolean,
  ): Promise<number[]> {
    const first = chunkIndexes[0];
    if (first == undefined || this.#mode !== "lazy") {
      return [];
    }
    const candidates = new Set(chunkIndexes);
    const maxBytes = sequential
      ? EbagReader.#SEQUENTIAL_CHUNK_BYTES
      : EbagReader.#COALESCED_CHUNK_BYTES;
    const maxChunkBytes = sequential ? maxBytes : EbagReader.#SMALL_CHUNK_BYTES;
    const maxChunks = sequential ? 256 : 16;
    const start = Number(this.chunks[first]!.pos);
    let end = start;
    const prefetched: number[] = [];
    for (let ci = first; candidates.has(ci) && prefetched.length < maxChunks; ci++) {
      const chunk = this.chunks[ci]!;
      const chunkEnd = this.#getChunkEndPos(ci) + 1;
      if (chunkEnd - Number(chunk.pos) > maxChunkBytes || chunkEnd - start > maxBytes) {
        break;
      }
      end = chunkEnd;
      prefetched.push(ci);
    }
    if (end > start) {
      await this.#readRange(start, end - start);
    }
    return prefetched;
  }

  async #loadChunkIndexLazy(chunkPos: bigint, options: { readSmallChunk: boolean }): Promise<void> {
    const chunkIdx = this.#chunkIndexByPos.get(chunkPos) ?? -1;
    if (chunkIdx < 0) throw new Error(`Chunk at pos ${chunkPos} not found`);
    const start = Number(chunkPos);
    const end = this.#getChunkEndPos(chunkIdx) + 1;
    // Continuous consumption trades at most 128KiB for fewer network round trips.
    // Backfill keeps the strict index-only path, including for small chunks.
    const wholeChunk =
      options.readSmallChunk && end - start <= EbagReader.#SMALL_CHUNK_BYTES
        ? await this.#readRange(start, end - start)
        : undefined;
    const descriptor = await this.#describeChunk(
      chunkIdx,
      wholeChunk ?? (await this.#readRange(start, Math.min(200, end - start))),
    );
    const indexBytes =
      wholeChunk?.subarray(descriptor.indexStart - start) ??
      (await this.#readRange(descriptor.indexStart, end - descriptor.indexStart));
    const byConnection = this.#parseChunkIndexes(chunkIdx, indexBytes);
    this.#chunkDescriptors.set(chunkPos, descriptor);
    this.#commitLazyChunkIndexes(chunkPos, byConnection);
  }

  /**
   * Lazy mode: load indexes separately, then the COMPLETE compressed chunk payload.
   * Remote reads fetch only the missing bytes of this chunk, without adjacent-body prefetch.
   */
  async #loadChunkLazy(chunkPos: bigint): Promise<void> {
    const chunkIdx = this.#chunkIndexByPos.get(chunkPos) ?? -1;
    if (chunkIdx < 0) throw new Error(`Chunk at pos ${chunkPos} not found`);

    // Index offsets address the DECOMPRESSED buffer. For zstd/bz2 the whole
    // compressed payload is required even if only one indexed message is selected.
    await this.ensureChunkIndexed(chunkPos);
    const descriptor = this.#chunkDescriptors.get(chunkPos)!;
    const compressed = await this.#readRange(descriptor.bodyStart, descriptor.compressedSize);
    const decompressed = await this.#decompressChunk(
      descriptor.compression,
      compressed,
      descriptor.uncompressedSize,
    );

    // Cache decompressed data
    if (this.#chunkCache.size >= this.#maxCachedChunks()) {
      const oldest = this.#chunkCache.keys().next().value!;
      this.#chunkCache.delete(oldest);
    }
    this.#chunkCache.set(chunkPos, decompressed);
  }

  /**
   * Compute time range from ChunkInfo records (approximate, used in lazy mode
   * before index records are loaded).
   */
  #computeTimeRangeFromChunkInfos(): void {
    if (this.chunks.length === 0) {
      this.startTime = { sec: 0, nsec: 0 };
      this.endTime = { sec: 0, nsec: 0 };
      return;
    }

    let minStart = this.chunks[0]!.startTime;
    let maxEnd = this.chunks[0]!.endTime;

    for (const chunk of this.chunks) {
      if (
        chunk.startTime.sec < minStart.sec ||
        (chunk.startTime.sec === minStart.sec && chunk.startTime.nsec < minStart.nsec)
      ) {
        minStart = chunk.startTime;
      }
      if (
        chunk.endTime.sec > maxEnd.sec ||
        (chunk.endTime.sec === maxEnd.sec && chunk.endTime.nsec > maxEnd.nsec)
      ) {
        maxEnd = chunk.endTime;
      }
    }

    this.startTime = minStart;
    this.endTime = maxEnd;
  }

  /**
   * Return all index entries for a given chunk, merged across connections and sorted by time.
   * Requires ensureChunkIndexed or ensureChunkDecompressed to have completed.
   */
  getChunkEntries(
    chunkIdx: number,
  ): Array<{ connId: number; time: EbagTime; chunkPos: bigint; offset: number }> {
    const chunk = this.chunks[chunkIdx];
    if (!chunk) return [];

    const result: Array<{
      connId: number;
      time: EbagTime;
      chunkPos: bigint;
      offset: number;
    }> = [];

    for (const connId of chunk.connectionCounts.keys()) {
      const entries = this.#chunkIndexes.get(chunk.pos)?.get(connId);
      if (!entries) continue;
      for (const e of entries) {
        if (e.chunkPos === chunk.pos) {
          result.push({ connId, time: e.time, chunkPos: e.chunkPos, offset: e.offset });
        }
      }
    }

    result.sort((a, b) => {
      if (a.time.sec !== b.time.sec) return a.time.sec - b.time.sec;
      if (a.time.nsec !== b.time.nsec) return a.time.nsec - b.time.nsec;
      if (a.chunkPos !== b.chunkPos) return a.chunkPos < b.chunkPos ? -1 : 1;
      return a.offset - b.offset || a.connId - b.connId;
    });
    return result;
  }
}

// ============================================================================
// Exported Utility Functions
// ============================================================================

export function ebagTimeToTime(t: EbagTime): Time {
  return { sec: t.sec, nsec: t.nsec };
}

export function unpackTime(packed: bigint): EbagTime {
  return {
    sec: Number(packed & 0xffffffffn),
    nsec: Number((packed >> 32n) & 0xffffffffn),
  };
}

function compareTime(a: EbagTime, b: EbagTime): number {
  return a.sec - b.sec || a.nsec - b.nsec;
}
