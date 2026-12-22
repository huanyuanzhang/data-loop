// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/* eslint-env node, es2022 */

// Run with node scripts/check-ebag-remote.mjs; no Jest, browser, or external service required.
import { build } from "esbuild";
import assert from "node:assert/strict";
import { mkdtemp, open, rm, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

async function withTimeout(promise, message) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(message)), 2000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const temporary = await mkdtemp(path.join(tmpdir(), "lichtblick-ebag-remote-"));
  const originalFetch = globalThis.fetch;
  const require = createRequire(import.meta.url);
  const zstd = require("@lichtblick/wasm-zstd");
  await zstd.isLoaded;
  globalThis.__ebagSmokeZstd = zstd;
  const sources = [];

  const MiB = 1024 * 1024;
  try {
    const outfile = path.join(temporary, "reader.cjs");
    await build({
      stdin: {
        contents: `export { getNewConnection } from "./packages/suite-base/src/util/getNewConnection";
export { default as FetchReader } from "./packages/suite-base/src/util/FetchReader";
export { default as BrowserHttpReader } from "./packages/suite-base/src/util/BrowserHttpReader";
export { decodeHttpRanges, UnsupportedMultiRangeError } from "./packages/suite-base/src/util/readHttpRanges";
export { default as CachedFilelike } from "./packages/suite-base/src/util/CachedFilelike";
export { EbagReader } from "./packages/suite-base/src/players/IterablePlayer/Ebag/EbagReader";
export { EbagIterableSource } from "./packages/suite-base/src/players/IterablePlayer/Ebag/EbagIterableSource";
export { BufferedIterableSource } from "./packages/suite-base/src/players/IterablePlayer/BufferedIterableSource";
export { IteratorCursor } from "./packages/suite-base/src/players/IterablePlayer/IteratorCursor";
export { default as EbagLocalDataSourceFactory } from "./packages/suite-base/src/dataSources/EbagLocalDataSourceFactory";
export { default as RemoteDataSourceFactory } from "./packages/suite-base/src/dataSources/RemoteDataSourceFactory";
export { McapIndexedIterableSource } from "./packages/suite-base/src/players/IterablePlayer/Mcap/McapIndexedIterableSource";
export { MultiIterableSource } from "./packages/suite-base/src/players/IterablePlayer/shared/MultiIterableSource";
export { mergeSequentialIterators } from "./packages/suite-base/src/players/IterablePlayer/shared/utils/mergeSequentialIterators";
export { initialize as initializeEbagWorker } from "./packages/suite-base/src/players/IterablePlayer/Ebag/EbagIterableSourceWorker.worker";`,
        resolveDir: root,
        loader: "ts",
      },
      outfile,
      bundle: true,
      platform: "node",
      format: "cjs",
      define: { "import.meta.url": JSON.stringify("file:///ebag-smoke.js") },
      tsconfig: path.join(root, "packages/suite-base/tsconfig.json"),
      plugins: [
        {
          name: "isolate-unrelated-decoders-and-app-services",
          setup(builder) {
            const stubs = new Map([
              [
                "@lichtblick/suite-base/players/IterablePlayer",
                "export class IterablePlayer {constructor(options){this.options=options}}",
              ],
              [
                "@lichtblick/suite-base/players/IterablePlayer/WorkerSerializedIterableSource",
                "export class WorkerSerializedIterableSource {constructor(options){this.options=options}}",
              ],
              [
                "@lichtblick/comlink",
                "export const proxy=x=>x; export const expose=()=>{}; export const transfer=x=>x; export const transferHandlers=new Map();",
              ],
              [
                "@lichtblick/comlink-transfer-handlers",
                "export const abortSignalTransferHandler={};",
              ],
              [
                "@lichtblick/log",
                "export default {getLogger:()=>({debug(){},info(){},warn(){},error(){}})}",
              ],
              [
                "@lichtblick/wasm-bz2",
                "export default {init:async()=>({decompress(){throw Error('Unexpected BZ2 fixture')}})}",
              ],
              [
                "@lichtblick/wasm-zstd",
                "export const isLoaded=Promise.resolve(); export function decompress(bytes,size){return globalThis.__ebagSmokeZstd.decompress(bytes,size)}",
              ],
              [
                "@lichtblick/mcap-support",
                "export function parseChannel(){return {datatypes:new Map()}}",
              ],
              [
                "@lichtblick/rosbag/web",
                "export class BlobReader {constructor(blob){this.blob=blob} size(){return this.blob.size} async read(o,n){return new Uint8Array(await this.blob.slice(o,o+n).arrayBuffer())}}",
              ],
              ["@lichtblick/suite-base/util/isDesktopApp", "export default ()=>false"],
              [
                "@lichtblick/suite-base/util/RequestQueue",
                "export const globalRequestQueue={run:fn=>fn()}",
              ],
              ["./msgDefParser", "export const parseEbagMsgDef=bytes=>bytes"],
            ]);
            builder.onResolve({ filter: /.*/ }, (args) =>
              stubs.has(args.path) ? { path: args.path, namespace: "smoke-stub" } : undefined,
            );
            builder.onLoad({ filter: /.*/, namespace: "smoke-stub" }, (args) => ({
              contents: stubs.get(args.path),
              loader: "js",
            }));
          },
        },
      ],
    });
    const {
      getNewConnection,
      FetchReader,
      BrowserHttpReader,
      CachedFilelike,
      decodeHttpRanges,
      UnsupportedMultiRangeError,
      EbagReader,
      EbagIterableSource,
      BufferedIterableSource,
      IteratorCursor,
      MultiIterableSource,
      EbagLocalDataSourceFactory,
      RemoteDataSourceFactory,
      McapIndexedIterableSource,
      mergeSequentialIterators,
      initializeEbagWorker,
    } = require(outfile);

    const makeSource = (options) => {
      const source = new EbagIterableSource(options);
      sources.push(source);
      return source;
    };
    const multipart = (data, ranges, parts = ranges) => {
      const boundary = "ebag-smoke";
      const body = Buffer.concat(
        [...parts]
          .reverse()
          .map((r) =>
            Buffer.concat([
              Buffer.from(
                `--${boundary}\r\nContent-Type: application/octet-stream\r\nContent-Range: bytes ${r.start}-${r.end - 1}/${data.length}\r\n\r\n`,
              ),
              data.subarray(r.start, r.end),
              Buffer.from("\r\n"),
            ]),
          )
          .concat([Buffer.from(`--${boundary}--\r\n`)]),
      );
      return new Response(body, {
        status: 206,
        headers: {
          "content-type": `multipart/byteranges; boundary="${boundary}"`,
          "content-length": String(body.length),
        },
      });
    };

    // Accept-Ranges may be CORS-hidden. A strict one-byte probe verifies actual capability.
    let capabilityGets = 0;
    globalThis.fetch = async (_url, options) => {
      capabilityGets++;
      const range = new Headers(options?.headers).get("range");
      if (!range) return new Response(undefined, { headers: { "content-length": "100" } });
      assert.equal(range, "bytes=0-0");
      return new Response(Uint8Array.of(42), { status: 206, headers: { "content-length": "1" } });
    };
    const hiddenAcceptReader = new BrowserHttpReader("https://smoke.invalid/cors-hidden-accept");
    assert.equal((await hiddenAcceptReader.open()).size, 100);
    assert.equal(capabilityGets, 2);
    for (const [name, response] of [
      [
        "ignored range",
        () => new Response(undefined, { status: 200, headers: { "content-length": "100" } }),
      ],
      [
        "wrong offset",
        () =>
          new Response(Uint8Array.of(1), {
            status: 206,
            headers: { "content-range": "bytes 1-1/100", "content-length": "1" },
          }),
      ],
      [
        "changed file size",
        () =>
          new Response(Uint8Array.of(1), {
            status: 206,
            headers: { "content-range": "bytes 0-0/101", "content-length": "1" },
          }),
      ],
      [
        "wrong length",
        () =>
          new Response(Uint8Array.of(1, 2), { status: 206, headers: { "content-length": "2" } }),
      ],
      [
        "truncated body",
        () => new Response(new Uint8Array(), { status: 206, headers: { "content-length": "1" } }),
      ],
      [
        "excess late body",
        () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(Uint8Array.of(1));
                controller.enqueue(Uint8Array.of(2));
                controller.close();
              },
            }),
            { status: 206, headers: { "content-length": "1" } },
          ),
      ],
    ]) {
      let probeSignal;
      globalThis.fetch = async (_url, options) => {
        if (!new Headers(options?.headers).get("range")) {
          return new Response(undefined, { headers: { "content-length": "100" } });
        }
        probeSignal = options.signal;
        return response();
      };
      await withTimeout(
        assert.rejects(new BrowserHttpReader("https://smoke.invalid/invalid-probe").open()),
        `Capability probe hung: ${name}`,
      );
      assert.equal(probeSignal.aborted, true, `${name}: failed probe must cancel the response`);
    }

    const connectionOptions = {
      maxRequestSize: 200 * MiB,
      fileSize: 20 * 1024 * MiB,
      continueDownloadingThreshold: 5 * MiB,
    };
    for (const downloadedRanges of [[], [{ start: 0, end: 50 * MiB }]]) {
      const range = getNewConnection({
        ...connectionOptions,
        readRequestRange: { start: 0, end: 60 * MiB },
        downloadedRanges,
      });
      assert.equal(range.end, 60 * MiB);
      assert.ok(range.start < range.end);
    }
    assert.equal(
      getNewConnection({
        ...connectionOptions,
        readRequestRange: { start: 0, end: 4096 },
        downloadedRanges: [],
      }).end,
      50 * MiB,
    );

    // Exercise the actual CachedFilelike with a 60MiB request and streaming data.
    const cache = new CachedFilelike({
      fileReader: new BrowserHttpReader("https://smoke.invalid/large.ebag"),
      cacheSizeInBytes: 200 * MiB,
    });
    const requested = [];
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = async (_url, options) => {
      const range = new Headers(options?.headers).get("range");
      if (!range) {
        return new Response(undefined, {
          headers: {
            "accept-ranges": "bytes",
            "content-length": String(connectionOptions.fileSize),
          },
        });
      }
      const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/);
      const start = Number(from);
      const end = Number(to) + 1;
      requested.push({ start, end });
      let cursor = start;
      return new Response(
        new ReadableStream({
          pull(controller) {
            if (options.signal.aborted) {
              controller.close();
              return;
            }
            if (cursor === end) {
              controller.close();
              return;
            }
            const bytes = new Uint8Array(Math.min(MiB, end - cursor)).fill(7);
            cursor += bytes.length;
            controller.enqueue(bytes);
          },
        }),
        {
          status: 206,
          headers: { "content-range": `bytes ${start}-${end - 1}/${connectionOptions.fileSize}` },
        },
      );
    };
    {
      await cache.open();
      const data = await cache.read(0, 60 * MiB);
      assert.equal(data.length, 60 * MiB);
      assert.equal(data.at(-1), 7);
      assert.deepEqual(requested[0], { start: 0, end: 60 * MiB });
      await new Promise((resolve) => setImmediate(resolve));
    }

    // Reject invalid headers before emitting any bytes; also check short/long bodies.
    const exactRanges = [];
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = async (_url, options) => {
      const range = new Headers(options?.headers).get("range");
      if (!range) {
        return new Response(undefined, {
          headers: { "accept-ranges": "bytes", "content-length": "1024" },
        });
      }
      exactRanges.push(range);
      const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/);
      return new Response(new Uint8Array(Number(to) - Number(from) + 1).fill(9), {
        status: 206,
        headers: { "content-range": `bytes ${from}-${to}/1024` },
      });
    };
    const exactCache = new CachedFilelike({
      fileReader: new BrowserHttpReader("https://smoke.invalid/index.ebag"),
      cacheSizeInBytes: 200 * MiB,
    });
    assert.deepEqual(await exactCache.readExact(500, 3), Uint8Array.of(9, 9, 9));
    assert.deepEqual(await exactCache.readExact(500, 3), Uint8Array.of(9, 9, 9));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(exactRanges, ["bytes=500-502"]);

    // A partially cached range must fetch only its missing suffix.
    assert.deepEqual(await exactCache.readExact(500, 6), new Uint8Array(6).fill(9));
    assert.deepEqual(exactRanges, ["bytes=500-502", "bytes=503-505"]);

    let activeExactReads = 0;
    let peakExactReads = 0;
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = async (_url, options) => {
      const range = new Headers(options?.headers).get("range");
      assert.ok(range);
      activeExactReads++;
      peakExactReads = Math.max(peakExactReads, activeExactReads);
      await new Promise((resolve) => setTimeout(resolve, 10));
      activeExactReads--;
      const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/);
      return new Response(new Uint8Array(Number(to) - Number(from) + 1).fill(9), {
        status: 206,
        headers: { "content-range": `bytes ${from}-${to}/1024` },
      });
    };
    const concurrentReads = await Promise.all(
      Array.from({ length: 8 }, (_, i) => exactCache.readExact(600 + i * 4, 3)),
    );
    assert.equal(concurrentReads.length, 8);
    let overlapFetches = 0;
    const fetchBeforeOverlap = globalThis.fetch;
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = (...args) => {
      overlapFetches++;
      return fetchBeforeOverlap(...args);
    };
    const overlapReads = await Promise.all([
      exactCache.readExact(800, 20),
      exactCache.readExact(810, 20),
      exactCache.readExact(805, 10),
    ]);
    assert.deepEqual(
      overlapReads.map((bytes) => [...bytes]),
      [Array(20).fill(9), Array(20).fill(9), Array(10).fill(9)],
    );
    assert.equal(overlapFetches, 2, "overlapping in-flight reads share bytes");

    assert.ok(peakExactReads > 1, "small exact range requests should run concurrently");

    const readResponse = async (response, expected = { start: 10, end: 14, size: 100 }) => {
      await Promise.all(sources.splice(0).map((source) => source.terminate()));
      globalThis.fetch = async () => response;
      const reader = new FetchReader("https://smoke.invalid/range", {}, expected);
      const chunks = [];
      return await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          reader.destroy();
          reject(new Error("Stream stalled"));
        }, 5000);
        const finish = (error) => {
          clearTimeout(timeout);
          reader.destroy();
          resolve({ error, bytes: Buffer.concat(chunks) });
        };
        reader.on("data", (bytes) => chunks.push(Buffer.from(bytes)));
        reader.on("error", finish);
        reader.on("end", () => finish(undefined));
        reader.read();
      });
    };
    const headers = { "content-range": "bytes 10-13/100", "content-length": "4" };
    const good = await readResponse(
      new Response(Uint8Array.of(1, 2, 3, 4), { status: 206, headers }),
    );
    assert.equal(good.error, undefined);
    assert.equal(good.bytes.length, 4);
    // Browser-visible headers from existing BOS CORS rules omit Content-Range.
    const corsCompatible = await readResponse(
      new Response(Uint8Array.of(1, 2, 3, 4), {
        status: 206,
        headers: { "content-length": "4" },
      }),
    );
    assert.equal(corsCompatible.error, undefined);
    assert.equal(corsCompatible.bytes.length, 4);
    for (const options of [
      { status: 200, headers },
      { status: 206 },
      { status: 206, headers: { "content-length": "5" } },
      { status: 206, headers: { ...headers, "content-range": "invalid" } },
      { status: 206, headers: { "content-range": "bytes 0-3/100" } },
      { status: 206, headers: { "content-range": "bytes 10-12/100" } },
      { status: 206, headers: { "content-range": "bytes 10-13/101" } },
      { status: 206, headers: { ...headers, "content-length": "5" } },
      { status: 206, headers: { ...headers, "content-encoding": "gzip" } },
    ]) {
      const result = await readResponse(new Response(Uint8Array.of(1, 2, 3, 4), options));
      assert.ok(result.error);
      assert.equal(result.bytes.length, 0);
    }
    for (const length of [3, 5]) {
      const fallback = await readResponse(
        new Response(new Uint8Array(length), {
          status: 206,
          headers: { "content-length": "4" },
        }),
      );
      assert.ok(fallback.error);
      const result = await readResponse(
        new Response(new Uint8Array(length), {
          status: 206,
          headers: { "content-range": "bytes 10-13/100" },
        }),
      );
      assert.ok(result.error);
      if (length > 4) {
        assert.equal(result.bytes.length, 0);
      }
    }
    // Explicitly check the original constructor contract without expected-range validation.
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = async () => new Response(Uint8Array.of(9));
    await new Promise((resolve, reject) => {
      const reader = new FetchReader("https://smoke.invalid/plain");
      reader.on("end", resolve);
      reader.on("error", reject);
      reader.read();
    });

    const u32 = (value) => {
      const bytes = Buffer.alloc(4);
      bytes.writeUInt32LE(value);
      return bytes;
    };
    const u64 = (value) => {
      const bytes = Buffer.alloc(8);
      bytes.writeBigUInt64LE(BigInt(value));
      return bytes;
    };
    const splitTime = (value) => ({ sec: Math.floor(value), nsec: Math.round((value % 1) * 1e9) });
    const packed = (value) => {
      const { sec, nsec } = splitTime(value);
      return u64(BigInt(sec) | (BigInt(nsec) << 32n));
    };
    const header = (fields) => {
      const body = Buffer.concat(
        Object.entries(fields).map(([key, value]) => {
          const field = Buffer.concat([
            Buffer.from(key + "="),
            Buffer.isBuffer(value) ? value : Buffer.from(value),
          ]);
          return Buffer.concat([u32(field.length), field]);
        }),
      );
      return Buffer.concat([u32(body.length), body]);
    };
    const record = (fields, data) => Buffer.concat([header(fields), u32(data.length), data]);
    const fixture = (ranges, connections = [{ id: 0, topic: "/pose" }]) => {
      let cursor = 13 + 4104;
      const blocks = [];
      const infos = [];
      for (const [start, end, times, connId = 0, payloadSize = 1, compression = "none"] of ranges) {
        const pos = cursor;
        let offset = 0;
        const entries = [];
        const messages = [];
        for (const sec of times) {
          const message = record(
            { op: Buffer.from([2]), conn: u32(connId), time: packed(sec) },
            Buffer.alloc(payloadSize, sec),
          );
          const stamp = splitTime(sec);
          entries.push(Buffer.concat([u32(stamp.sec), u32(stamp.nsec), u32(offset)]));
          messages.push(message);
          offset += message.length;
        }
        const data = Buffer.concat(messages);
        const block = Buffer.concat([
          record(
            { op: Buffer.from([5]), compression, size: u32(data.length) },
            compression === "zstd" ? zstd.compress(data) : data,
          ),
          record(
            { op: Buffer.from([4]), ver: u32(1), conn: u32(connId), count: u32(times.length) },
            Buffer.concat(entries),
          ),
        ]);
        blocks.push(block);
        cursor += block.length;
        infos.push(
          record(
            {
              op: Buffer.from([6]),
              ver: u32(1),
              chunk_pos: u64(pos),
              start_time: packed(start),
              end_time: packed(end),
              count: u32(1),
            },
            Buffer.concat([u32(connId), u32(times.length)]),
          ),
        );
      }
      const fh = header({
        op: Buffer.from([3]),
        index_pos: u64(cursor),
        conn_count: u32(connections.length),
        chunk_count: u32(ranges.length),
      });
      const connection = Buffer.concat(
        connections.map(({ id, topic, messageDefinition = "test" }) =>
          Buffer.concat([
            header({ op: Buffer.from([7]), conn: u32(id), topic }),
            header({ type: "test.Pose", md5sum: "test", message_definition: messageDefinition }),
          ]),
        ),
      );
      return Buffer.concat([
        Buffer.from("#ROSBAG V2.1\n"),
        fh,
        u32(4104 - fh.length - 4),
        Buffer.alloc(4104 - fh.length - 4),
        ...blocks,
        connection,
        ...infos,
      ]);
    };
    const filelike = (bytes) => ({
      size: () => bytes.length,
      read: async (offset, length) => bytes.subarray(offset, offset + length),
    });
    // Factories preserve all inputs; remote form validates each URL and rejects mixed types.
    const localFactory = new EbagLocalDataSourceFactory();
    assert.equal(localFactory.supportsMultiFile, true);
    const selectedFiles = [{ name: "a.ebag" }, { name: "b.ebag" }];
    const localPlayer = localFactory.initialize({ files: selectedFiles });
    assert.deepEqual(localPlayer.options.source.options.initArgs.files, selectedFiles);
    assert.notEqual(localPlayer.options.source.options.initArgs.files, selectedFiles);
    assert.equal(localFactory.initialize({}), undefined);
    assert.deepEqual(
      localFactory.initialize({ file: selectedFiles[0] }).options.source.options.initArgs.files,
      [selectedFiles[0]],
    );
    const remoteFactory = new RemoteDataSourceFactory();
    const validateUrls = remoteFactory.formConfig.fields[0].validate;
    const urlList = "https://smoke.invalid/a.ebag, https://smoke.invalid/b.ebag";
    assert.equal(validateUrls(urlList), undefined);
    assert.ok(
      validateUrls("https://smoke.invalid/a.ebag,https://smoke.invalid/b.mcap") instanceof Error,
    );
    assert.ok(
      validateUrls("https://smoke.invalid/a.ebag,https://smoke.invalid/b.txt") instanceof Error,
    );
    const remotePlayer = remoteFactory.initialize({ params: { url: urlList } });
    assert.deepEqual(remotePlayer.options.source.options.initArgs.urls, [
      "https://smoke.invalid/a.ebag",
      "https://smoke.invalid/b.ebag",
    ]);

    // Shared merge regression for actual MCAP messages (no decoder or browser needed).
    const { McapIndexedReader, McapWriter, TempBuffer } = require("@mcap/core");
    const mcapBuffers = [];
    for (const times of [
      [0n, 10_000_000_000n],
      [5_000_000_000n, 6_000_000_000n],
    ]) {
      const buffer = new TempBuffer();
      const writer = new McapWriter({ writable: buffer, useChunks: true });
      await writer.start({ profile: "", library: "smoke" });
      const channelId = await writer.registerChannel({
        topic: "/pose",
        schemaId: 0,
        messageEncoding: "json",
        metadata: new Map(),
      });
      for (const logTime of times)
        await writer.addMessage({
          channelId,
          sequence: 0,
          logTime,
          publishTime: logTime,
          data: Buffer.from("{}"),
        });
      await writer.end();
      mcapBuffers.push(buffer);
    }
    const mcapSources = await Promise.all(
      mcapBuffers.map(async (buffer) => {
        const reader = await McapIndexedReader.Initialize({ readable: buffer });
        const source = new McapIndexedIterableSource(reader);
        await source.initialize();
        return source;
      }),
    );
    const mcapTimes = [];
    for await (const event of mergeSequentialIterators(mcapSources, {
      topics: new Map([["/pose", {}]]),
    })) {
      if (event.type === "message-event") mcapTimes.push(event.msgEvent.receiveTime.sec);
    }
    assert.deepEqual(mcapTimes, [0, 5, 6, 10]);

    // Multi-file ebag: shuffled inputs, overlap, gaps, distinct topics and latest seek backfill.
    const fileA = new Blob([fixture([[0, 10, [0, 10]]])]);
    const fileB = new Blob([fixture([[5, 6, [5, 6]]])]);
    const fileC = new Blob([fixture([[20, 20, [20], 1]], [{ id: 1, topic: "/camera" }])]);
    const multiTopics = new Map([
      ["/pose", {}],
      ["/camera", {}],
    ]);
    const collectMulti = async (source, options = {}) => {
      const result = [];
      for await (const event of source.messageIterator({ topics: multiTopics, ...options })) {
        if (event.type === "message-event") result.push(event.msgEvent.receiveTime);
      }
      return result;
    };
    const localMulti = new MultiIterableSource(
      { type: "files", files: [fileC, fileB, fileA] },
      EbagIterableSource,
    );
    sources.push(localMulti);
    const localInit = await localMulti.initialize();
    assert.deepEqual(localInit.start, { sec: 0, nsec: 0 });
    assert.deepEqual(localInit.end, { sec: 20, nsec: 0 });
    assert.equal(localInit.topics.length, 2);
    assert.equal(localInit.topicStats.get("/pose").numMessages, 4);
    assert.deepEqual(
      (await collectMulti(localMulti)).map((t) => t.sec),
      [0, 5, 6, 10, 20],
    );
    assert.deepEqual(
      (
        await collectMulti(localMulti, { start: { sec: 5, nsec: 0 }, end: { sec: 6, nsec: 0 } })
      ).map((t) => t.sec),
      [5, 6],
    );
    assert.deepEqual(
      await collectMulti(localMulti, { start: { sec: 11, nsec: 0 }, end: { sec: 19, nsec: 0 } }),
      [],
    );
    for (const [target, expected] of [
      [12, [10]],
      [5, [5]],
      [4, [0]],
      [25, [10, 20]],
    ]) {
      const backfill = await localMulti.getBackfillMessages({
        topics: multiTopics,
        time: { sec: target, nsec: 0 },
      });
      assert.deepEqual(
        backfill.map((m) => m.receiveTime.sec),
        expected,
      );
      assert.equal(new Set(backfill.map((m) => m.topic)).size, backfill.length);
    }
    for (const files of [[fileA], [fileC, fileB, fileA]]) {
      const worker = initializeEbagWorker({ files });
      await worker.initialize();
      assert.deepEqual(
        (await collectMulti(worker)).map((t) => t.sec),
        files.length === 1 ? [0, 10] : [0, 5, 6, 10, 20],
      );
    }
    assert.throws(() => initializeEbagWorker({ files: [] }), /file or url required/);
    assert.throws(() => initializeEbagWorker({ urls: [] }), /file or url required/);

    // Nanosecond ordering at epoch-scale times, plus cancellation of the iterator at yield.
    const epoch = 1_700_000_000;
    let closed = 0;
    let activated = 0;
    const fake = (start, stamps) => ({
      getStart: () => start,
      getEnd: () => ({ sec: epoch + 20, nsec: 0 }),
      async *messageIterator() {
        activated++;
        try {
          for (const stamp of stamps) yield { type: "stamp", stamp };
        } finally {
          closed++;
        }
      },
    });
    const stamp = (nsec) => ({ sec: epoch, nsec });
    const precise = [];
    for await (const event of mergeSequentialIterators(
      [fake(stamp(0), [stamp(0), stamp(10)]), fake(stamp(1), [stamp(1), stamp(2)])],
      { topics: new Map() },
    ))
      precise.push(event.stamp.nsec);
    assert.deepEqual(precise, [0, 1, 2, 10]);
    const canceled = mergeSequentialIterators(
      [
        fake(stamp(0), [stamp(0), stamp(10)]),
        fake({ sec: epoch + 10, nsec: 0 }, [{ sec: epoch + 10, nsec: 0 }]),
      ],
      { topics: new Map() },
    );
    const beforeActivate = activated;
    const beforeClose = closed;
    await canceled.next();
    await canceled.return();
    assert.equal(activated - beforeActivate, 1, "future source remains lazy");
    assert.equal(closed - beforeClose, 1, "suspended iterator is closed");

    // Unknown ranges, equal timestamps, empty sources and activation errors remain safe.
    const tied = fake(stamp(0), [stamp(0), stamp(0)]);
    const unknown = fake(stamp(0), [stamp(0)]);
    delete unknown.getStart;
    delete unknown.getEnd;
    const equalTimes = [];
    for await (const event of mergeSequentialIterators([fake(stamp(0), []), tied, unknown], {
      topics: new Map(),
    }))
      equalTimes.push(event.stamp);
    assert.deepEqual(equalTimes, [stamp(0), stamp(0), stamp(0)]);
    const failingActivation = {
      getStart: () => stamp(0),
      getEnd: () => stamp(10),
      async *messageIterator() {
        throw Error("activation failed");
      },
    };
    const closingBeforeFailure = closed;
    const activationFailure = mergeSequentialIterators(
      [fake(stamp(0), [stamp(0)]), failingActivation],
      { topics: new Map() },
    );
    await assert.rejects(activationFailure.next(), /activation failed/);
    assert.equal(closed - closingBeforeFailure, 1, "active peer closed on activation failure");
    const outside = fake(stamp(0), [stamp(0)]);
    outside.getEnd = () => stamp(1);
    const activatedBeforeRange = activated;
    for await (const event of mergeSequentialIterators([outside], {
      topics: new Map(),
      start: stamp(2),
    }))
      assert.fail(event.type);
    assert.equal(activated, activatedBeforeRange, "start-only queries skip ended sources");

    // Every child is terminated, including partial initialization failures.
    let terminated = 0;
    class FailingSource {
      constructor({ file }) {
        this.fail = file === "bad";
      }
      async initialize() {
        if (this.fail) throw Error("bad source");
        return {};
      }
      async terminate() {
        terminated++;
      }
    }
    const failedMulti = new MultiIterableSource(
      { type: "files", files: ["bad", "good"] },
      FailingSource,
    );
    await assert.rejects(failedMulti.initialize(), /bad source/);
    assert.equal(terminated, 2);
    await failedMulti.terminate();
    assert.equal(terminated, 2, "termination is idempotent");

    // Real HTTP-range reader path across multiple URLs, including Zstd and lazy indexing.
    const remoteFiles = new Map([
      ["https://smoke.invalid/a.ebag", fixture([[0, 10, [0, 10], 0, 4096, "zstd"]])],
      ["https://smoke.invalid/b.ebag", fixture([[5, 6, [5, 6]]])],
    ]);
    globalThis.fetch = async (url, options) => {
      const bytes = remoteFiles.get(String(url));
      assert.ok(bytes, "only selected remote sources are requested");
      const range = new Headers(options?.headers).get("range");
      if (!range)
        return new Response(undefined, {
          headers: { "accept-ranges": "bytes", "content-length": String(bytes.length) },
        });
      const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/);
      return new Response(bytes.subarray(Number(from), Number(to) + 1), {
        status: 206,
        headers: { "content-range": `bytes ${from}-${to}/${bytes.length}` },
      });
    };
    class BudgetSource extends EbagIterableSource {
      constructor(options) {
        assert.equal(options.type, "url");
        assert.equal(options.cacheSizeInBytes, 100 * MiB);
        super(options);
      }
    }
    const urls = [...remoteFiles.keys()].reverse();
    const remoteMulti = new MultiIterableSource(
      { type: "urls", urls, totalCacheSizeInBytes: 200 * MiB },
      BudgetSource,
    );
    sources.push(remoteMulti);
    await remoteMulti.initialize();
    assert.deepEqual(
      (await collectMulti(remoteMulti)).map((t) => t.sec),
      [0, 5, 6, 10],
    );
    assert.equal(
      (
        await remoteMulti.getBackfillMessages({ topics: multiTopics, time: { sec: 12, nsec: 0 } })
      )[0].receiveTime.sec,
      10,
    );
    const remoteWorker = initializeEbagWorker({ urls });
    await remoteWorker.initialize();
    assert.deepEqual(
      (await collectMulti(remoteWorker)).map((t) => t.sec),
      [0, 5, 6, 10],
    );
    // Let the small background index tasks finish before replacing the HTTP fixture.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await remoteMulti.terminate();
    assert.deepEqual(await collectMulti(remoteMulti), []);
    process.stdout.write(
      "PASS: multi-file ebag local/remote/worker paths, Zstd, overlap/gaps/seek, nanoseconds and iterator cleanup.\n",
    );

    const manyChunks = fixture(Array.from({ length: 51 }, (_, i) => [i, i, [i]]));
    const chunkReads = new Map();
    const counted = filelike(manyChunks);
    const reader = new EbagReader(
      {
        size: counted.size,
        async read(offset, length) {
          chunkReads.set(offset, (chunkReads.get(offset) ?? 0) + 1);
          return await counted.read(offset, length);
        },
      },
      "lazy",
    );
    await reader.open();
    assert.equal(reader.connections.size, 1); // Base directory without an extension.
    assert.equal(reader.chunks.length, 51);
    for (const chunk of reader.chunks) {
      assert.equal(chunkReads.has(Number(chunk.pos)), false); // Lazy open reads no chunk bodies.
    }
    await Promise.all([
      reader.ensureChunkDecompressed(reader.chunks[0].pos),
      reader.ensureChunkDecompressed(reader.chunks[0].pos),
    ]);
    assert.equal(chunkReads.get(Number(reader.chunks[0].pos)), 1);
    for (const chunk of reader.chunks) {
      await reader.ensureChunkDecompressed(chunk.pos);
    }
    await reader.ensureChunkDecompressed(reader.chunks[0].pos);
    assert.equal(chunkReads.get(Number(reader.chunks[0].pos)), 1); // Reload uses saved body descriptor.
    assert.equal(reader.getChunkEntries(0).length, 1);
    assert.equal(reader.buildMessageIndex().length, 51);
    reader.close();

    // Appended bytes (including corrupt extension magic) cannot affect base metadata,
    // time ranges, detailed indexes or Zstd playback. Large appendices are not fetched.
    const baseWithZstd = fixture([[0, 2, [0, 1, 2], 0, 4096, "zstd"]]);
    const appendix = Buffer.alloc(7 * MiB, 0xff);
    appendix.write("EBAGIDX1", appendix.length - 64);
    const appended = Buffer.concat([baseWithZstd, appendix]);
    for (const mode of ["lazy", "eager"]) {
      const directoryReads = [];
      const appendedReader = new EbagReader(
        {
          size: () => appended.length,
          async read(offset, length) {
            directoryReads.push({ offset, length });
            return appended.subarray(offset, offset + length);
          },
        },
        mode,
      );
      await appendedReader.open();
      assert.equal(appendedReader.connections.size, 1);
      assert.equal(appendedReader.chunks.length, 1);
      assert.deepEqual(appendedReader.startTime, { sec: 0, nsec: 0 });
      assert.deepEqual(appendedReader.endTime, { sec: 2, nsec: 0 });
      assert.ok(
        directoryReads.every(({ offset, length }) => offset + length <= baseWithZstd.length + MiB),
      );
      await appendedReader.ensureChunkDecompressed(appendedReader.chunks[0].pos);
      assert.deepEqual(
        appendedReader.buildMessageIndex().map(({ time }) => time.sec),
        [0, 1, 2],
      );
      for (const entry of appendedReader.getChunkEntries(0)) {
        assert.deepEqual(
          Buffer.from(appendedReader.readMessageData(entry.chunkPos, entry.offset)),
          Buffer.alloc(4096, entry.time.sec),
        );
      }
      appendedReader.close();
    }

    // Schema data and directory records can straddle the 1MiB read window.
    const longSchema = "x".repeat(600 * 1024);
    const wideDirectory = fixture(
      [[0, 0, [0]]],
      Array.from({ length: 4 }, (_, id) => ({
        id,
        topic: `/schema${id}`,
        messageDefinition: longSchema,
      })),
    );
    const wideReader = new EbagReader(filelike(wideDirectory), "lazy");
    await wideReader.open();
    assert.equal(wideReader.connections.size, 4);
    for (const connection of wideReader.connections.values())
      assert.equal(connection.msg_def, longSchema);
    assert.equal(wideReader.chunks.length, 1);
    wideReader.close();
    await assert.rejects(
      new EbagReader(filelike(wideDirectory.subarray(0, wideDirectory.length - 1)), "lazy").open(),
      /Truncated ebag base directory/,
    );
    const badLength = Buffer.from(fixture([[0, 0, [0]]]));
    badLength.writeUInt32LE(9, badLength.length - 12); // ChunkInfo count is 1, so data must be 8B.
    await assert.rejects(
      new EbagReader(filelike(badLength), "lazy").open(),
      /Invalid ebag directory record length/,
    );
    const badHeader = Buffer.from(fixture([]));
    badHeader.writeUInt32LE(0xffffffff, 4117);
    await assert.rejects(
      new EbagReader(filelike(badHeader), "lazy").open(),
      /directory header too long/,
    );

    const retryReader = new EbagReader(filelike(fixture([[0, 0, [0]]])), "lazy");
    await retryReader.open();
    const retryChunk = retryReader.chunks[0];
    retryChunk.connectionCounts.set(99, 1); // Force a failure after the first valid index record.
    await assert.rejects(retryReader.ensureChunkDecompressed(retryChunk.pos));
    assert.equal(retryReader.buildMessageIndex().length, 0);
    retryChunk.connectionCounts.delete(99);
    await retryReader.ensureChunkDecompressed(retryChunk.pos);
    assert.equal(retryReader.getChunkEntries(0).length, 1);
    retryReader.close();

    const indexFirstBytes = fixture([[0, 30, Array(40).fill(25)]]);
    const indexFirstChunk = indexFirstBytes.length - (13 + 4104);
    let indexOnlyBytes = 0;
    let fullChunkReads = 0;
    const indexFirstReader = new EbagReader(
      {
        size: () => indexFirstBytes.length,
        async read(offset, length) {
          if (offset > 4117 && offset < 4300 && length > 200) fullChunkReads++;
          indexOnlyBytes += length;
          return indexFirstBytes.subarray(offset, offset + length);
        },
      },
      "lazy",
    );
    await indexFirstReader.open();
    indexOnlyBytes = 0;
    await Promise.all([
      indexFirstReader.ensureChunkIndexed(indexFirstReader.chunks[0].pos),
      indexFirstReader.ensureChunkIndexed(indexFirstReader.chunks[0].pos),
    ]);
    assert.equal(fullChunkReads, 0);
    assert.ok(indexOnlyBytes < indexFirstChunk);
    assert.equal(indexFirstReader.getChunkEntries(0).length, 40);
    await indexFirstReader.ensureChunkDecompressed(indexFirstReader.chunks[0].pos);
    assert.equal(fullChunkReads, 1);
    assert.equal(indexFirstReader.getChunkEntries(0).length, 40); // No duplicate index commit.
    indexFirstReader.close();

    // Actual remote source, HTTP reader, cache and binary parser; only schema/WASM services are stubbed.
    const bytes = fixture([
      [0, 30, [0, 25, 30]],
      [10, 15, [10, 15]],
      [16, 20, [16, 20]],
      [4, 5, [4, 5]],
      [25, 25, [25]],
    ]);
    const remoteRanges = [];
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = async (_url, options) => {
      const range = new Headers(options?.headers).get("range");
      if (!range) {
        return new Response(undefined, {
          headers: { "accept-ranges": "bytes", "content-length": String(bytes.length) },
        });
      }
      remoteRanges.push(range);
      const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/);
      return new Response(bytes.subarray(Number(from), Number(to) + 1), {
        status: 206,
        headers: { "content-range": `bytes ${from}-${to}/${bytes.length}` },
      });
    };
    const source = makeSource({
      type: "remote",
      url: "https://smoke.invalid/overlap.ebag",
    });
    const init = await source.initialize();
    assert.equal(init.topics.length, 1);
    const missingTopic = new Map([["/not-recorded", {}]]);
    const rangesBeforeMissing = remoteRanges.length;
    assert.deepEqual(
      await source.getBackfillMessages({ topics: missingTopic, time: { sec: 28, nsec: 0 } }),
      [],
    );
    assert.equal(remoteRanges.length, rangesBeforeMissing);
    for await (const event of source.messageIterator({ topics: missingTopic })) {
      assert.fail(`unexpected message for missing topic: ${event.type}`);
    }
    assert.equal(remoteRanges.length, rangesBeforeMissing);
    const topics = new Map([["/pose", {}]]);
    const time = (sec) => ({ sec, nsec: 0 });
    const messages = async (start, end) => {
      const result = [];
      for await (const event of source.messageIterator({
        topics,
        start: time(start),
        end: time(end),
      })) {
        assert.equal(event.type, "message-event");
        result.push(event.msgEvent.receiveTime.sec);
      }
      return result;
    };
    const beforeEmptyWindow = remoteRanges.length;
    assert.deepEqual(await messages(6, 7), []);
    assert.ok(
      remoteRanges.slice(beforeEmptyWindow).every((range) => {
        const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/);
        return Number(to) - Number(from) + 1 <= 128 * 1024;
      }),
      "small coarse matches have a bounded whole-chunk byte cost",
    );
    assert.deepEqual(await messages(25, 25), [25, 25]);
    assert.deepEqual(await messages(4, 5), [4, 5]);
    assert.deepEqual(await messages(0, 30), [0, 4, 5, 10, 15, 16, 20, 25, 25, 30]);
    assert.equal(
      (await source.getBackfillMessages({ topics, time: time(28) }))[0].receiveTime.sec,
      25,
    );
    assert.equal(
      (await source.getBackfillMessages({ topics, time: time(12) }))[0].receiveTime.sec,
      10,
    );
    assert.deepEqual(await messages(31, 32), []);

    // A sparse topic at the start must not force index reads for every old pose block.
    const sparseBytes = fixture(
      [[0, 0, [0], 1], ...Array.from({ length: 40 }, (_, i) => [i + 1, i + 1, [i + 1]])],
      [
        { id: 0, topic: "/pose" },
        { id: 1, topic: "/sparse" },
      ],
    );
    let sparseRangeRequests = 0;
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = async (_url, options) => {
      const range = new Headers(options?.headers).get("range");
      if (!range) {
        return new Response(undefined, {
          headers: { "accept-ranges": "bytes", "content-length": String(sparseBytes.length) },
        });
      }
      sparseRangeRequests++;
      const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/);
      return new Response(sparseBytes.subarray(Number(from), Number(to) + 1), {
        status: 206,
        headers: { "content-range": `bytes ${from}-${to}/${sparseBytes.length}` },
      });
    };
    const sparseSource = makeSource({
      type: "remote",
      url: "https://smoke.invalid/sparse.ebag",
    });
    await sparseSource.initialize();
    sparseRangeRequests = 0;
    const backfill = await sparseSource.getBackfillMessages({
      topics: new Map([
        ["/pose", {}],
        ["/sparse", {}],
      ]),
      time: time(40),
    });
    assert.deepEqual(
      backfill.map((msg) => [msg.topic, msg.receiveTime.sec]),
      [
        ["/sparse", 0],
        ["/pose", 40],
      ],
    );
    assert.ok(
      sparseRangeRequests <= 20,
      `unrelated old chunks were fetched: ${sparseRangeRequests} requests`,
    );
    const requestsBeforeSparsePreload = sparseRangeRequests;
    const sparseMessages = [];
    for await (const event of sparseSource.messageIterator({
      topics: new Map([["/sparse", {}]]),
      consumptionType: "full",
    })) {
      assert.equal(event.type, "message-event");
      sparseMessages.push(event.msgEvent.receiveTime.sec);
    }
    assert.deepEqual(sparseMessages, [0]);
    assert.equal(
      sparseRangeRequests,
      requestsBeforeSparsePreload,
      "preloading a cached sparse topic must not read unrelated pose chunk bodies",
    );

    // Full-history consumption of many single-message chunks must read ahead and
    // coalesce the contiguous chunk ranges instead of issuing one request per chunk.
    const fullHistoryBytes = fixture(Array.from({ length: 30 }, (_, i) => [i, i, [i]]));
    let fullHistoryRangeRequests = 0;
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = async (_url, options) => {
      const range = new Headers(options?.headers).get("range");
      if (!range) {
        return new Response(undefined, {
          headers: { "accept-ranges": "bytes", "content-length": String(fullHistoryBytes.length) },
        });
      }
      fullHistoryRangeRequests++;
      const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/);
      return new Response(fullHistoryBytes.subarray(Number(from), Number(to) + 1), {
        status: 206,
        headers: { "content-range": `bytes ${from}-${to}/${fullHistoryBytes.length}` },
      });
    };
    const fullHistorySource = makeSource({
      type: "remote",
      url: "https://smoke.invalid/full-history.ebag",
    });
    await fullHistorySource.initialize();
    fullHistoryRangeRequests = 0;
    const fullHistoryMessages = [];
    for await (const event of fullHistorySource.messageIterator({
      topics,
      consumptionType: "full",
    })) {
      assert.equal(event.type, "message-event");
      fullHistoryMessages.push(event.msgEvent.receiveTime.sec);
    }
    assert.deepEqual(
      fullHistoryMessages,
      Array.from({ length: 30 }, (_, i) => i),
    );
    assert.ok(
      fullHistoryRangeRequests <= 3,
      `full-history consumption issued ${fullHistoryRangeRequests} range requests`,
    );

    // Large chunks retain strict index-only rejection, and chain overlap must not
    // load future indexes/bodies before the first message.
    const largeBytes = fixture([
      [0, 100, [0, 90], 0, 200 * 1024],
      ...Array.from({ length: 60 }, (_, i) => [i + 1, i + 101, [i + 1], 0, 200 * 1024]),
    ]);
    const largeRanges = [];
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = async (_url, options) => {
      const range = new Headers(options?.headers).get("range");
      if (!range)
        return new Response(undefined, {
          headers: { "accept-ranges": "bytes", "content-length": String(largeBytes.length) },
        });
      if (range.includes(",")) {
        const requested = range
          .slice(6)
          .split(",")
          .map((value) => {
            const [start, last] = value.split("-").map(Number);
            ranges.push({ start, end: last + 1 });
            return { start, end: last + 1 };
          });
        return multipart(data, requested);
      }
      const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/);
      const start = Number(from),
        end = Number(to) + 1;
      largeRanges.push({ start, end });
      return new Response(largeBytes.subarray(start, end), {
        status: 206,
        headers: { "content-range": `bytes ${from}-${to}/${largeBytes.length}` },
      });
    };
    const largeSource = makeSource({
      type: "remote",
      url: "https://smoke.invalid/large-overlap.ebag",
    });
    await largeSource.initialize();
    largeRanges.length = 0;
    const largeIterator = largeSource.messageIterator({ topics });
    const firstLarge = await largeIterator.next();
    assert.equal(firstLarge.value.msgEvent.receiveTime.sec, 0);
    assert.ok(largeRanges.length <= 3, "first output must not index the whole chain-overlap group");
    assert.ok(largeRanges.reduce((sum, range) => sum + range.end - range.start, 0) < 500 * 1024);
    await largeIterator.return();
    const chainTimes = [];
    for await (const event of largeSource.messageIterator({ topics })) {
      assert.equal(event.type, "message-event");
      chainTimes.push(event.msgEvent.receiveTime.sec);
    }
    assert.deepEqual(chainTimes, [...Array.from({ length: 61 }, (_, i) => i), 90]);
    largeRanges.length = 0;
    const noLargeMatch = [];
    for await (const event of largeSource.messageIterator({
      topics,
      start: time(80),
      end: time(80),
    })) {
      noLargeMatch.push(event);
    }
    assert.deepEqual(noLargeMatch, []);
    assert.ok(
      largeRanges.every((range) => range.end - range.start <= 200),
      "large empty windows must read only indexes",
    );

    // Candidate coalescing must never bridge an unrelated physical chunk.
    const gapBytes = fixture(
      [
        [0, 0, [0], 0],
        [0, 0, [0], 1],
        [0, 0, [0], 0],
        [1, 1, [1], 0],
      ],
      [
        { id: 0, topic: "/pose" },
        { id: 1, topic: "/other" },
      ],
    );
    const gapDirectory = new EbagReader(filelike(gapBytes), "lazy");
    await gapDirectory.open();
    const gapStart = Number(gapDirectory.chunks[1].pos);
    const gapEnd = Number(gapDirectory.chunks[2].pos);
    const gapRanges = [];
    const serveBytes = (data, ranges) => async (_url, options) => {
      const range = new Headers(options?.headers).get("range");
      if (!range)
        return new Response(undefined, {
          headers: { "accept-ranges": "bytes", "content-length": String(data.length) },
        });
      if (range.includes(",")) {
        const requested = range
          .slice(6)
          .split(",")
          .map((value) => {
            const [start, last] = value.split("-").map(Number);
            ranges.push({ start, end: last + 1 });
            return { start, end: last + 1 };
          });
        return multipart(data, requested);
      }
      const [, from, to] = range.match(/^bytes=(\d+)-(\d+)$/);
      const start = Number(from),
        end = Number(to) + 1;
      ranges.push({ start, end });
      return new Response(data.subarray(start, end), {
        status: 206,
        headers: { "content-range": `bytes ${from}-${to}/${data.length}` },
      });
    };
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    {
      // Validate multipart addresses before cache publication, including reordered/coalesced parts.
      const sample = Buffer.from(Array.from({ length: 1024 }, (_, i) => i % 256));
      const selected = [
        { start: 5, end: 25 },
        { start: 150, end: 181 },
      ];
      const good = multipart(sample, selected);
      const wire = new Uint8Array(await good.arrayBuffer());
      assert.deepEqual(
        decodeHttpRanges(wire, good.headers, selected, sample.length),
        selected.map((r) => new Uint8Array(sample.subarray(r.start, r.end))),
      );
      const coalesced = multipart(sample, selected, [{ start: 5, end: 181 }]);
      assert.deepEqual(
        decodeHttpRanges(
          new Uint8Array(await coalesced.arrayBuffer()),
          coalesced.headers,
          selected,
          sample.length,
        ),
        selected.map((r) => new Uint8Array(sample.subarray(r.start, r.end))),
      );
      assert.throws(() =>
        decodeHttpRanges(wire.subarray(0, wire.length - 5), good.headers, selected, sample.length),
      );
      assert.throws(() => decodeHttpRanges(wire, good.headers, selected, sample.length + 1));
      assert.throws(() =>
        decodeHttpRanges(wire, good.headers, [{ start: 0, end: 25 }], sample.length),
      );
      assert.throws(
        () =>
          decodeHttpRanges(
            sample.subarray(5, 25),
            new Headers({
              "content-range": `bytes 5-24/${sample.length}`,
            }),
            selected,
            sample.length,
          ),
        UnsupportedMultiRangeError,
      );
      assert.throws(
        () => decodeHttpRanges(sample.subarray(5, 25), new Headers(), selected, sample.length),
        UnsupportedMultiRangeError,
      );

      await Promise.all(sources.splice(0).map((source) => source.terminate()));
      const batchCalls = [];
      let releaseBatch;
      let batchStarted;
      const batchGate = new Promise((resolve) => {
        releaseBatch = resolve;
      });
      const batchBegin = new Promise((resolve) => {
        batchStarted = resolve;
      });
      const serveSample = serveBytes(sample, batchCalls);
      globalThis.fetch = async (url, options) => {
        if (new Headers(options?.headers).get("range")?.includes(",")) {
          batchStarted();
          await batchGate;
        }
        return await serveSample(url, options);
      };
      const batchCache = new CachedFilelike({
        fileReader: new BrowserHttpReader("https://smoke.invalid/batch"),
      });
      await batchCache.readExact(5, 5);
      const readingBatch = batchCache.readExactMany(selected);
      await withTimeout(batchBegin, "No multipart request started");
      const foregroundShared = batchCache.readExact(12, 8);
      releaseBatch();
      const batchValues = await withTimeout(readingBatch, "Exact batch did not settle");
      assert.deepEqual(
        batchValues,
        selected.map((r) => new Uint8Array(sample.subarray(r.start, r.end))),
      );
      assert.deepEqual(await foregroundShared, new Uint8Array(sample.subarray(12, 20)));
      assert.deepEqual(batchCalls, [
        { start: 5, end: 10 },
        { start: 10, end: 25 },
        { start: 150, end: 181 },
      ]);
      batchCache.close();

      // Unsupported multi-range (including CORS failure) falls back once, within bounded concurrency.
      for (const rejection of [200, 416, "cors", "first-only"]) {
        let probes = 0;
        let canceled = false;
        const fallbackReader = new BrowserHttpReader("https://smoke.invalid/fallback");
        globalThis.fetch = async (url, options) => {
          const header = new Headers(options?.headers).get("range");
          if (header?.includes(",")) {
            probes++;
            if (rejection === "cors") throw new TypeError("CORS multi-range denied");
            if (rejection === "first-only")
              return new Response(sample.subarray(5, 25), { status: 206 });
            return new Response(
              new ReadableStream({
                cancel() {
                  canceled = true;
                },
              }),
              { status: rejection },
            );
          }
          return await serveSample(url, options);
        };
        const cache = new CachedFilelike({ fileReader: fallbackReader });
        assert.deepEqual(await cache.readExactMany(selected), batchValues);
        assert.equal(fallbackReader.supportsMultiRanges(), false);
        await cache.readExactMany([
          { start: 300, end: 310 },
          { start: 400, end: 410 },
        ]);
        assert.equal(probes, 1);
        if (typeof rejection === "number") assert.equal(canceled, true);
        cache.close();
      }

      // Source/cache close cancels a stalled batch and its foreground waiters.
      let startedAbort;
      const abortBegin = new Promise((resolve) => {
        startedAbort = resolve;
      });
      globalThis.fetch = async (url, options) => {
        if (new Headers(options?.headers).get("range")?.includes(",")) {
          startedAbort();
          return await new Promise((_, reject) =>
            options.signal.addEventListener(
              "abort",
              () => reject(new DOMException("aborted", "AbortError")),
              { once: true },
            ),
          );
        }
        return await serveSample(url, options);
      };
      const abortCache = new CachedFilelike({
        fileReader: new BrowserHttpReader("https://smoke.invalid/abort"),
      });
      const abortedBatch = abortCache.readExactMany(selected);
      const rejectedBatch = assert.rejects(abortedBatch, { name: "AbortError" });
      await withTimeout(abortBegin, "No cancellable batch");
      const rejectedForeground = assert.rejects(abortCache.readExact(6, 3), { name: "AbortError" });
      await new Promise((resolve) => setImmediate(resolve));
      abortCache.close();
      await withTimeout(
        Promise.all([rejectedBatch, rejectedForeground]),
        "Close stranded exact reads",
      );

      // Complete remote detailed indexes do not require chunk body downloads.
      const preloadBytes = fixture(
        Array.from({ length: 130 }, (_, i) => [0, 130, [i, 70], 0, 4096]),
      );
      const preloadRanges = [];
      let multiGets = 0;
      const servePreload = serveBytes(preloadBytes, preloadRanges);
      globalThis.fetch = async (url, options) => {
        if (new Headers(options?.headers).get("range")?.includes(",")) multiGets++;
        return await servePreload(url, options);
      };
      const preloadCache = new CachedFilelike({
        fileReader: new BrowserHttpReader("https://smoke.invalid/preload"),
      });
      await preloadCache.open();
      const preloadReader = new EbagReader(preloadCache, "lazy");
      await preloadReader.open();
      preloadRanges.length = 0;
      await preloadReader.preloadChunkIndexes(time(65), new AbortController().signal);
      assert.equal(preloadReader.buildMessageIndex().length, 260);
      assert.equal(multiGets, 6); // Three header batches plus three suffix batches.
      assert.ok(preloadRanges.every((r) => r.end - r.start <= 200));
      const expectedTies = preloadReader.chunks.map((chunk) => chunk.pos);
      assert.deepEqual(
        preloadReader
          .buildMessageIndex()
          .filter((e) => e.time.sec === 70 && e.offset > 0)
          .map((e) => e.chunkPos),
        expectedTies,
      );
      preloadRanges.length = 0;
      await preloadReader.ensureChunkDecompressed(preloadReader.chunks[70].pos);
      assert.equal(
        preloadReader.readMessageData(
          preloadReader.chunks[70].pos,
          preloadReader.getChunkEntries(70)[0].offset,
        ).length,
        4096,
      );
      assert.ok(preloadRanges.every((r) => r.end - r.start > 200)); // Body holes only; no index/head retry.
      preloadReader.close();
      preloadCache.close();

      // Use REAL Zstd WASM compression/decompression. Every hit/reload reads the entire
      // compressed payload, while decoded index offsets select messages only after decompression.
      const compressedBytes = fixture(
        Array.from({ length: 51 }, (_, i) => [i, i, [i, i], 0, 12000, "zstd"]),
      );
      const compressedReads = [];
      const compressedReader = new EbagReader(
        {
          size: () => compressedBytes.length,
          async read(start, length) {
            compressedReads.push({ start, end: start + length });
            return compressedBytes.subarray(start, start + length);
          },
        },
        "lazy",
      );
      await compressedReader.open();
      await compressedReader.preloadChunkIndexes(time(0), new AbortController().signal);
      compressedReads.length = 0;
      for (let ci = 0; ci < 51; ci++) {
        const chunk = compressedReader.chunks[ci];
        await compressedReader.ensureChunkDecompressed(chunk.pos);
        for (const e of compressedReader.getChunkEntries(ci)) {
          assert.deepEqual(
            compressedReader.readMessageData(chunk.pos, e.offset),
            new Uint8Array(Buffer.alloc(12000, ci)),
          );
        }
      }
      await compressedReader.ensureChunkDecompressed(compressedReader.chunks[0].pos);
      assert.equal(compressedReads.length, 52);
      for (let i = 0; i < compressedReads.length; i++) {
        const pos = Number(compressedReader.chunks[i % 51].pos);
        const headerLength = compressedBytes.readUInt32LE(pos);
        const bodyStart = pos + headerLength + 8;
        const compressedSize = compressedBytes.readUInt32LE(pos + headerLength + 4);
        assert.deepEqual(compressedReads[i], { start: bodyStart, end: bodyStart + compressedSize });
      }
      assert.equal(compressedReader.buildMessageIndex().length, 102);
      compressedReader.close();

      // A corrupt background batch cannot poison foreground waiters or commit half an index.
      const failureBytes = fixture([
        [0, 0, [0], 0, 4096],
        [1, 1, [1], 0, 4096],
      ]);
      const failureFile = filelike(failureBytes);
      const failureReader = new EbagReader(
        {
          ...failureFile,
          async readExactMany(ranges) {
            const values = ranges.map((r) => failureBytes.subarray(r.start, r.end));
            if (ranges[0].end - ranges[0].start < 200)
              values[0] = values[0].subarray(0, values[0].length - 1);
            return values;
          },
        },
        "lazy",
      );
      await failureReader.open();
      const rejectedPreload = assert.rejects(
        failureReader.preloadChunkIndexes(time(0), new AbortController().signal),
      );
      const foregroundIndex = failureReader.ensureChunkIndexed(failureReader.chunks[0].pos);
      await withTimeout(
        Promise.all([rejectedPreload, foregroundIndex]),
        "Failed batch stranded foreground indexing",
      );
      assert.equal(failureReader.getChunkEntries(0).length, 1);
      assert.equal(failureReader.buildMessageIndex().length, 1);
      await failureReader.ensureChunkDecompressed(failureReader.chunks[0].pos);
      failureReader.close();

      // Stalled complete-index preload starts AFTER initial backfill has returned.
      // Closing the actual source must abort it without waiting for an HTTP timeout.
      let beginSourceBatch;
      const sourceBatchStarted = new Promise((resolve) => {
        beginSourceBatch = resolve;
      });
      const sourceIndexRanges = [];
      const initialIndexBytes = fixture(
        Array.from({ length: 130 }, (_, i) => [i, i, [i], 0, 4096]),
      );
      const serveIndexSource = serveBytes(initialIndexBytes, sourceIndexRanges);
      let backgroundBegan = false;
      globalThis.fetch = async (url, options) => {
        if (new Headers(options?.headers).get("range")?.includes(",")) {
          backgroundBegan = true;
          beginSourceBatch();
          return await new Promise((_, reject) => {
            if (options.signal.aborted) reject(new DOMException("aborted", "AbortError"));
            else
              options.signal.addEventListener(
                "abort",
                () => reject(new DOMException("aborted", "AbortError")),
                { once: true },
              );
          });
        }
        return await serveIndexSource(url, options);
      };
      const indexSource = makeSource({ type: "remote", url: "https://smoke.invalid/index-source" });
      await indexSource.initialize();
      assert.equal(backgroundBegan, false);
      const firstBackfill = await withTimeout(
        indexSource.getBackfillMessages({ topics, time: time(0) }),
        "Initial backfill waited for complete index",
      );
      assert.equal(firstBackfill.length, 1);
      assert.equal(backgroundBegan, false);
      await withTimeout(sourceBatchStarted, "No background task after first backfill");
      await withTimeout(indexSource.terminate(), "Source terminate did not abort index batches");
    }

    globalThis.fetch = serveBytes(gapBytes, gapRanges);
    const gapSource = makeSource({
      type: "remote",
      url: "https://smoke.invalid/gap.ebag",
    });
    await gapSource.initialize();
    gapRanges.length = 0;
    const gapTimes = [];
    for await (const event of gapSource.messageIterator({ topics })) {
      assert.equal(event.type, "message-event");
      gapTimes.push(event.msgEvent.receiveTime.sec);
    }
    assert.deepEqual(gapTimes, [0, 0, 1]);
    assert.ok(
      gapRanges.every((range) => range.end <= gapStart || range.start >= gapEnd),
      "coalesced reads must not bridge an unrelated chunk",
    );
    gapDirectory.close();

    // Byte budget wins over the 16-chunk count budget, and stopping the iterator
    // must not trigger the next prefetch run.
    const budgetBytes = fixture(Array.from({ length: 18 }, (_, i) => [i, i, [i], 0, 96 * 1024]));
    const budgetRanges = [];
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = serveBytes(budgetBytes, budgetRanges);
    const budgetSource = makeSource({
      type: "remote",
      url: "https://smoke.invalid/budget.ebag",
    });
    await budgetSource.initialize();
    budgetRanges.length = 0;
    const budgetIterator = budgetSource.messageIterator({ topics });
    assert.equal((await budgetIterator.next()).value.msgEvent.receiveTime.sec, 0);
    await budgetIterator.return();
    assert.equal(budgetRanges.length, 1);
    assert.ok(budgetRanges[0].end - budgetRanges[0].start <= MiB);
    const budgetTimes = [];
    for await (const event of budgetSource.messageIterator({ topics })) {
      assert.equal(event.type, "message-event");
      budgetTimes.push(event.msgEvent.receiveTime.sec);
    }
    assert.deepEqual(
      budgetTimes,
      Array.from({ length: 18 }, (_, i) => i),
    );
    assert.ok(budgetRanges.every((range) => range.end - range.start <= 8 * MiB));

    // A stalled large background read cannot block the first playback window.
    // With the consumer paused afterwards, the producer must still fill its 10s horizon.
    const bufferedBytes = fixture(
      Array.from({ length: 100 }, (_, i) => [i, i, [i], 0, 200 * 1024]),
    );
    const bufferedRanges = [];
    let releaseLargeRead;
    const largeReadGate = new Promise((resolve) => {
      releaseLargeRead = resolve;
    });
    let markLargeRead;
    const largeReadStarted = new Promise((resolve) => {
      markLargeRead = resolve;
    });
    const serveBuffered = serveBytes(bufferedBytes, bufferedRanges);
    let gated = false;
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = async (url, options) => {
      const range = new Headers(options?.headers).get("range");
      const match = range?.match(/^bytes=(\d+)-(\d+)$/);
      if (match && Number(match[2]) - Number(match[1]) + 1 > MiB && !gated) {
        gated = true;
        markLargeRead();
        await largeReadGate;
      }
      return await serveBuffered(url, options);
    };
    const bufferedSource = makeSource({
      type: "remote",
      url: "https://smoke.invalid/buffered.ebag",
    });
    const buffered = new BufferedIterableSource(bufferedSource, {
      minReadAheadDuration: { sec: 0, nsec: 100_000_000 },
      readAheadDuration: time(10),
      maxCacheSizeBytes: 30 * MiB,
    });
    await buffered.initialize();
    bufferedRanges.length = 0;
    const bufferedIterator = buffered.messageIterator({ topics, start: time(0) });
    const initialMessages = await withTimeout(
      (async () => [await bufferedIterator.next(), await bufferedIterator.next()])(),
      "First window waited for background read",
    );
    assert.deepEqual(
      initialMessages.map((event) => event.value.msgEvent.receiveTime.sec),
      [0, 1],
    );
    await withTimeout(largeReadStarted, "No sequential background request started");
    assert.ok(bufferedRanges.every((range) => range.end - range.start < MiB));
    const horizonReached = new Promise((resolve) => {
      const check = () => {
        if (buffered.loadedRanges().some((range) => range.end >= 11 / 99)) {
          buffered.off("loadedRangesChange", check);
          resolve();
        }
      };
      buffered.on("loadedRangesChange", check);
      check();
    });
    releaseLargeRead();
    await withTimeout(horizonReached, "Paused producer did not fill the cache horizon");
    await new Promise((resolve) => setImmediate(resolve));
    const bodyRanges = () => bufferedRanges.filter((range) => range.end - range.start > 1024);
    const pausedRanges = bodyRanges().length;
    assert.ok(bufferedRanges.some((range) => range.end - range.start > MiB));
    assert.ok(bufferedRanges.every((range) => range.end - range.start <= 8 * MiB));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(bodyRanges().length, pausedRanges, "producer stops at its paused cache horizon");
    // Resuming consumption advances the read head and restarts sequential buffering.
    for (let i = 2; i <= 13; i++) {
      assert.equal((await bufferedIterator.next()).value.msgEvent.receiveTime.sec, i);
    }
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(bodyRanges().length > pausedRanges);
    const sortedBufferedRanges = [...bodyRanges()].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sortedBufferedRanges.length; i++) {
      assert.ok(
        sortedBufferedRanges[i].start >= sortedBufferedRanges[i - 1].end,
        "sequential reads must reuse cached intersections instead of downloading them twice",
      );
    }
    await buffered.stopProducer();
    await bufferedIterator.return();
    await buffered.terminate();

    // Exercise the actual 17ms worker cursor with dense timestamps. Without the
    // one-batch margin, the batch containing 100ms would await the large read.
    const denseBytes = fixture(
      Array.from({ length: 160 }, (_, i) => {
        const stamp = (i + 5) / 1000;
        return [stamp, stamp, [stamp], 0, 140 * 1024];
      }),
    );
    const denseRanges = [];
    let releaseDense;
    const denseGate = new Promise((resolve) => {
      releaseDense = resolve;
    });
    const serveDense = serveBytes(denseBytes, denseRanges);
    let denseGated = false;
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = async (url, options) => {
      const match = new Headers(options?.headers).get("range")?.match(/^bytes=(\d+)-(\d+)$/);
      if (match && Number(match[2]) - Number(match[1]) + 1 > MiB && !denseGated) {
        denseGated = true;
        await denseGate;
      }
      return await serveDense(url, options);
    };
    const denseSource = makeSource({
      type: "remote",
      url: "https://smoke.invalid/dense.ebag",
    });
    await denseSource.initialize();
    denseRanges.length = 0;
    const cursor = new IteratorCursor(
      denseSource.messageIterator({
        topics,
        start: time(0),
        consumptionType: "partial",
        minReadAheadDuration: { sec: 0, nsec: 117_000_000 },
        readAheadDuration: time(10),
      }),
    );
    let denseTimeNs = 0;
    while (denseTimeNs < 100_000_000) {
      const batch = await withTimeout(
        cursor.nextBatch(17),
        "Initial worker batch waited for large read",
      );
      const last = batch.at(-1).msgEvent.receiveTime;
      denseTimeNs = last.sec * 1e9 + last.nsec;
    }
    assert.ok(denseTimeNs >= 100_000_000);
    assert.equal(denseGated, false);
    releaseDense();
    while (denseTimeNs < 150_000_000) {
      const batch = await cursor.nextBatch(17);
      const last = batch.at(-1).msgEvent.receiveTime;
      denseTimeNs = last.sec * 1e9 + last.nsec;
    }
    assert.equal(denseGated, true);
    await cursor.end();

    if (process.argv[2]) {
      const pathToBag = process.argv[2];
      const bagSize = (await stat(pathToBag)).size;
      const handle = await open(pathToBag, "r");
      try {
        const reads = [];
        const realReader = new EbagReader(
          {
            size: () => bagSize,
            async read(offset, length) {
              const bytes = Buffer.alloc(length);
              const { bytesRead } = await handle.read(bytes, 0, length, offset);
              assert.equal(bytesRead, length);
              reads.push({ offset, length });
              return bytes;
            },
          },
          "lazy",
        );
        await realReader.open();
        const openBytes = reads.reduce((sum, item) => sum + item.length, 0);
        const targetChunkIndex = Math.floor(realReader.chunks.length / 2);
        assert.ok(realReader.connections.size > 0 && realReader.chunks.length > 0);
        const chunk = realReader.chunks[targetChunkIndex];
        const beforeIndex = reads.length;
        await realReader.ensureChunkIndexed(chunk.pos);
        const indexReads = reads.slice(beforeIndex);
        assert.equal(indexReads.length, 2);
        const entries = realReader.getChunkEntries(targetChunkIndex);
        assert.ok(entries.length > 0);
        await realReader.ensureChunkDecompressed(chunk.pos);
        const entry = entries[0];
        assert.ok(realReader.readMessageData(entry.chunkPos, entry.offset).length > 0);
        process.stdout.write(
          `Real ebag: ${realReader.connections.size} connections, ${realReader.chunks.length} chunks, ${openBytes} open bytes; chunk ${targetChunkIndex}, ${entries.length} index entries, ${indexReads.reduce((sum, item) => sum + item.length, 0)} index bytes before body.\n`,
        );
        realReader.close();
      } finally {
        await handle.close();
      }
    }
    process.stdout.write(
      "PASS: bounded base directory, ignored appendices, cross-window schemas/truncation, 60MiB cached read, range validation/body lengths, concurrent reload/eviction, overlapping/unordered chunks, chronological playback/seek, bounded candidate coalescing, multipart/fallback/cancellation, complete background indexes, real Zstd full-chunk decoding and progressive overlapping cursors.\n",
    );
  } finally {
    await Promise.all(sources.splice(0).map((source) => source.terminate()));
    globalThis.fetch = originalFetch;
    delete globalThis.__ebagSmokeZstd;
    await rm(temporary, { recursive: true, force: true });
  }
}
main().catch((error) => {
  process.stderr.write(String(error.stack ?? error) + "\n");
  process.exitCode = 1;
});
