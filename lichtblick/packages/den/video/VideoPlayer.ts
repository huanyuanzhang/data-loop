// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件实现 VideoPlayer 相关能力，是当前目录中的具体模块实现。

import { Mutex } from "async-mutex";
import EventEmitter from "eventemitter3";

import Logger from "@lichtblick/log";

// foxglove-depcheck-used: @types/dom-webcodecs

const MAX_DECODE_WAIT_MS = 30;

export type VideoPlayerInitOptions = {
  /** Do not configure a software WebCodecs decoder when hardware is unavailable. */
  requireHardware?: boolean;
  /** Maximum time to wait for an output frame after submitting a chunk. */
  decodeTimeoutMs?: number;
};

export type VideoPlayerEventTypes = {
  frame: (frame: VideoFrame) => void;
  timeout: (message: string) => void;
  debug: (message: string) => void;
  warn: (message: string) => void;
  error: (error: Error) => void;
};

const log = Logger.getLogger(__filename);

function annexBNalTypes(data: Uint8Array, codec: string | undefined): number[] {
  if (codec?.startsWith("hvc") !== true) {
    return [];
  }
  const result: number[] = [];
  for (let index = 0; index + 4 < data.length; index++) {
    const prefixLength =
      data[index] === 0 && data[index + 1] === 0 && data[index + 2] === 1
        ? 3
        : data[index] === 0 &&
            data[index + 1] === 0 &&
            data[index + 2] === 0 &&
            data[index + 3] === 1
          ? 4
          : 0;
    if (prefixLength > 0) {
      result.push((data[index + prefixLength]! >> 1) & 0x3f);
      index += prefixLength - 1;
    }
  }
  return result;
}

/**
 * A wrapper around the WebCodecs VideoDecoder API that is safe to use from
 * multiple asynchronous contexts, is keyframe-aware, exposes a simple decode
 * method that takes a chunk of encoded video bitstream representing a single
 * frame and returns the decoded VideoFrame, and emits events for debugging
 * and error handling.
 */
export class VideoPlayer extends EventEmitter<VideoPlayerEventTypes> {
  readonly #decoderInit: VideoDecoderInit;
  #decoder: VideoDecoder;
  #decoderConfig: VideoDecoderConfig | undefined;
  readonly #mutex = new Mutex();
  readonly #decodeWaiters = new Map<
    number,
    {
      resolve: (frame: VideoFrame | undefined) => void;
      timeoutId: ReturnType<typeof setTimeout>;
    }
  >();
  #codedSize: { width: number; height: number } | undefined;
  #skipUntilKeyframe = false;
  #decodeTimeoutMs = MAX_DECODE_WAIT_MS;
  #lastDecoderTimestampMicros: number | undefined;
  #lastSubmittedChunk:
    | {
        byteLength: number;
        timestampMicros: number;
        type: "key" | "delta";
        nalTypes: number[];
        queueSizeBefore: number;
      }
    | undefined;
  // Stores the last decoded frame as an ImageBitmap, should be set after decode()
  public lastImageBitmap: ImageBitmap | undefined;

  /** Reports whether video decoding is supported in this browser session */
  public static IsSupported(): boolean {
    return self.isSecureContext && "VideoDecoder" in globalThis;
  }

  public constructor() {
    super();
    this.#decoderInit = {
      output: (videoFrame: VideoFrame) => {
        this.#handleOutput(videoFrame);
      },
      error: (error) => {
        const chunk = this.#lastSubmittedChunk;
        const context = chunk
          ? ` after ${chunk.type} chunk bytes=${chunk.byteLength} timestamp=${chunk.timestampMicros}` +
            ` nalTypes=[${chunk.nalTypes.join(",")}] queueBefore=${chunk.queueSizeBefore}` +
            ` pending=${this.#decodeWaiters.size} config=${this.#decoderConfig?.codec ?? "unknown"}` +
            `/${this.#decoderConfig?.codedWidth ?? 0}x${this.#decoderConfig?.codedHeight ?? 0}`
          : " before any chunk was submitted";
        this.emit(
          "error",
          new Error(`${error.name}: ${error.message}${context}`, { cause: error }),
        );
        this.#skipUntilKeyframe = true;
        this.#cancelDecodeWaiters();
      },
    };
    this.#decoder = new VideoDecoder(this.#decoderInit);
  }

  /**
   * Configures the VideoDecoder with the given VideoDecoderConfig. This must
   * be called before decode() will return a VideoFrame.
   */
  public async init(
    decoderConfig: VideoDecoderConfig,
    options: VideoPlayerInitOptions = {},
  ): Promise<boolean> {
    return await this.#mutex.runExclusive(async () => {
      this.#decodeTimeoutMs = options.decodeTimeoutMs ?? MAX_DECODE_WAIT_MS;
      // Optimize for latency means we do not have to call flush() in every decode() call
      // See <https://github.com/w3c/webcodecs/issues/206>
      decoderConfig.optimizeForLatency = true;

      // Try with 'prefer-hardware' first
      let modifiedConfig = { ...decoderConfig };
      modifiedConfig.hardwareAcceleration = "prefer-hardware";

      let support = await VideoDecoder.isConfigSupported(modifiedConfig);
      if (support.supported !== true) {
        if (options.requireHardware === true) {
          const err = new Error(
            `VideoDecoder does not support the required hardware configuration ${JSON.stringify(modifiedConfig)}`,
          );
          this.emit("error", err);
          return false;
        }
        log.warn(
          `VideoDecoder does not support configuration ${JSON.stringify(modifiedConfig)}. Trying without 'prefer-hardware'`,
        );
        // If 'prefer-hardware' is not supported, try without it
        modifiedConfig = { ...decoderConfig };
        support = await VideoDecoder.isConfigSupported(modifiedConfig);
      }

      if (support.supported !== true) {
        const err = new Error(
          `VideoDecoder does not support configuration ${JSON.stringify(decoderConfig)}`,
        );
        this.emit("error", err);
        return false;
      }

      if (this.#decoder.state === "closed") {
        this.emit("debug", "VideoDecoder is closed, creating a new one");
        this.#decoder = new VideoDecoder(this.#decoderInit);
      }

      // Use the configuration returned by isConfigSupported(). Some browsers
      // normalize optional fields, and configuring with the unmodified input
      // can otherwise select a different backend than the one we probed.
      const supportedConfig = support.config ?? modifiedConfig;
      this.emit("debug", `Configuring VideoDecoder with ${JSON.stringify(supportedConfig)}`);
      this.#decoder.configure(supportedConfig);
      this.#decoderConfig = supportedConfig;
      this.#lastDecoderTimestampMicros = undefined;
      this.#codedSize = undefined;
      if (supportedConfig.codedWidth != undefined && supportedConfig.codedHeight != undefined) {
        this.#codedSize = {
          width: supportedConfig.codedWidth,
          height: supportedConfig.codedHeight,
        };
      }
      // WebCodecs requires the first chunk after configure() to be a key
      // chunk. Live subscriptions can begin in the middle of a GOP, so do not
      // poison the decoder by submitting the first observed delta frame.
      this.#skipUntilKeyframe = true;
      return true;
    });
  }

  /** Returns true if the VideoDecoder is open and configured, ready for decoding. */
  public isInitialized(): boolean {
    return this.#decoder.state === "configured";
  }

  /** Returns the VideoDecoderConfig given to init(), or undefined if init() has not been called. */
  public decoderConfig(): VideoDecoderConfig | undefined {
    return this.#decoderConfig;
  }

  /** Returns the dimensions of the coded video frames, if known. */
  public codedSize(): { width: number; height: number } | undefined {
    return this.#codedSize;
  }

  /** Number of chunks accepted by WebCodecs but not processed by the decoder yet. */
  public decodeQueueSize(): number {
    return this.#decoder.state === "configured" ? this.#decoder.decodeQueueSize : 0;
  }

  /**
   * Takes a chunk of encoded video bitstream, sends it to the VideoDecoder,
   * and returns a Promise that resolves to the decoded VideoFrame. If the
   * VideoDecoder is not yet configured, we are waiting on a keyframe, or we
   * time out waiting for the decoder to return a frame, this will return
   * undefined.
   *
   * @param data A chunk of encoded video bitstream
   * @param timestampMicros The timestamp of the chunk of encoded video
   *   bitstream in microseconds relative to the start of the stream
   * @param type "key" if this chunk contains a keyframe, "delta" otherwise
   * @returns A VideoFrame or undefined if no frame was decoded
   */
  public async decode(
    data: Uint8Array,
    timestampMicros: number,
    type: "key" | "delta",
  ): Promise<VideoFrame | undefined> {
    // Keep encoded chunk submission ordered, but do not hold the mutex while
    // waiting for output. Hardware decoders may need more input before they can
    // emit a frame, so serializing submit + output wait can starve the pipeline.
    let outputPromise: Promise<VideoFrame | undefined> | undefined;
    await this.#mutex.runExclusive(() => {
      outputPromise = this.#submit(data, timestampMicros, type);
    });
    return await outputPromise!;
  }

  async #submit(
    data: Uint8Array,
    timestampMicros: number,
    type: "key" | "delta",
  ): Promise<VideoFrame | undefined> {
    if (this.#decoder.state === "closed") {
      this.emit("warn", "VideoDecoder is closed, creating a new one");
      this.#decoder = new VideoDecoder(this.#decoderInit);
    }

    if (this.#decoder.state === "unconfigured") {
      this.emit("debug", "Waiting for initialization...");
      return undefined;
    }

    // configure() and reset() both keep the decoder ready for a key chunk; do
    // not reset + configure again when that key arrives. Reconfiguring here
    // destroys the freshly-created VA-API context before the key is decoded.
    if (this.#skipUntilKeyframe && type !== "key") {
      return undefined;
    }
    if (type === "key") {
      this.#skipUntilKeyframe = false;
    }

    // Some sensor streams leave every header timestamp at zero. WebCodecs uses
    // chunk timestamps to associate queued outputs, so preserve valid source
    // timestamps but synthesize a monotonic value for duplicate/regressing
    // timestamps. One microsecond is sufficient because only ordering matters
    // to this live-image renderer.
    const previousTimestamp = this.#lastDecoderTimestampMicros;
    const decoderTimestampMicros =
      previousTimestamp == undefined || timestampMicros > previousTimestamp
        ? timestampMicros
        : previousTimestamp + 1;

    let resolveOutput!: (frame: VideoFrame | undefined) => void;
    const outputPromise = new Promise<VideoFrame | undefined>((resolve) => {
      resolveOutput = resolve;
    });
    const timeoutId = setTimeout(() => {
      const waiter = this.#decodeWaiters.get(decoderTimestampMicros);
      if (waiter?.timeoutId !== timeoutId) {
        return;
      }
      this.#decodeWaiters.delete(decoderTimestampMicros);
      const message = `Timed out decoding ${data.byteLength} byte chunk at time ${timestampMicros}`;
      this.emit("timeout", message);
      waiter.resolve(undefined);
    }, this.#decodeTimeoutMs);
    this.#decodeWaiters.set(decoderTimestampMicros, { resolve: resolveOutput, timeoutId });

    try {
      this.#lastDecoderTimestampMicros = decoderTimestampMicros;
      this.#lastSubmittedChunk = {
        byteLength: data.byteLength,
        timestampMicros: decoderTimestampMicros,
        type,
        nalTypes: annexBNalTypes(data, this.#decoderConfig?.codec),
        queueSizeBefore: this.#decoder.decodeQueueSize,
      };
      this.#decoder.decode(
        new EncodedVideoChunk({ type, data, timestamp: decoderTimestampMicros }),
      );
    } catch (unk) {
      clearTimeout(timeoutId);
      this.#decodeWaiters.delete(decoderTimestampMicros);
      const error = new Error(
        `Failed to decode ${data.byteLength} byte chunk at time ${timestampMicros}: ${
          (unk as Error).message
        }`,
      );
      this.emit("error", error);
      resolveOutput(undefined);
    }
    return await outputPromise;
  }

  /**
   * Reset the VideoDecoder and clear any pending frames, but do not clear any
   * cached stream information or decoder configuration. This should be called
   * when seeking to a new position in the stream.
   */
  public resetForSeek(): void {
    if (this.#decoder.state === "configured") {
      this.#decoder.reset();
    }
    this.#cancelDecodeWaiters();
    this.#lastDecoderTimestampMicros = undefined;
    // A reset discards all reference frames. Resume only when a new keyframe
    // arrives, as required by VideoDecoder after reset().
    this.#skipUntilKeyframe = true;
  }

  /**
   * Close the VideoDecoder and clear any pending frames. Also clear any cached
   * stream information or decoder configuration.
   */
  public close(): void {
    if (this.#decoder.state !== "closed") {
      this.#decoder.close();
    }
    this.#cancelDecodeWaiters();
  }

  #handleOutput(videoFrame: VideoFrame): void {
    this.emit("frame", videoFrame);
    const waiter = this.#decodeWaiters.get(videoFrame.timestamp);
    if (waiter) {
      clearTimeout(waiter.timeoutId);
      this.#decodeWaiters.delete(videoFrame.timestamp);
      this.#updateCodedSize(videoFrame);
      waiter.resolve(videoFrame);
      return;
    }
    videoFrame.close();
  }

  #updateCodedSize(videoFrame: VideoFrame): void {
    if (!this.#codedSize) {
      this.#codedSize = { width: 0, height: 0 };
    }
    this.#codedSize.width = videoFrame.codedWidth;
    this.#codedSize.height = videoFrame.codedHeight;
  }

  #cancelDecodeWaiters(): void {
    for (const waiter of this.#decodeWaiters.values()) {
      clearTimeout(waiter.timeoutId);
      waiter.resolve(undefined);
    }
    this.#decodeWaiters.clear();
  }
}
