// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

type TrackGenerator = {
  track: MediaStreamTrack;
  writable: WritableStream<VideoFrame>;
};

type LegacyTrackGenerator = MediaStreamTrack & {
  writable: WritableStream<VideoFrame>;
};

type TrackGeneratorGlobals = {
  VideoTrackGenerator?: new () => TrackGenerator;
  MediaStreamTrackGenerator?: new (init: { kind: "video" }) => LegacyTrackGenerator;
};

export type WebCodecsTrackDecoderCallbacks = {
  isCurrent: () => boolean;
  onDecoderOutput: (frame: VideoFrame) => void;
  onError: (error: Error, scope: "decoder" | "track") => void;
  onFrame: () => void;
  onQueueReset: () => void;
};

export type WebCodecsTrackDecoderCreateResult =
  | { decoder: WebCodecsTrackDecoder; reason?: undefined }
  | { decoder?: undefined; reason: string };

const MAX_DECODE_QUEUE_SIZE = 12;
const TRACK_WRITE_TIMEOUT_MS = 2_000;

function createTrackGenerator(): TrackGenerator | undefined {
  const globals = globalThis as unknown as TrackGeneratorGlobals;
  if (typeof globals.VideoTrackGenerator === "function") {
    return new globals.VideoTrackGenerator();
  }
  if (typeof globals.MediaStreamTrackGenerator === "function") {
    const generator = new globals.MediaStreamTrackGenerator({ kind: "video" });
    return { track: generator, writable: generator.writable };
  }
  return undefined;
}

/**
 * Sends hardware-decoded WebCodecs VideoFrames to a MediaStreamTrack consumed by a video element.
 * Encoded input remains ordered; when the track writer is busy, decoded output is coalesced to the
 * newest frame before it enters the media track.
 */
export class WebCodecsTrackDecoder {
  readonly #video: HTMLVideoElement;
  readonly #track: MediaStreamTrack;
  readonly #writer: WritableStreamDefaultWriter<VideoFrame>;
  readonly #callbacks: WebCodecsTrackDecoderCallbacks;
  #decoder: VideoDecoder;
  #config: VideoDecoderConfig;
  readonly #stream: MediaStream;
  #decoderGeneration = 0;
  #closed = false;
  #waitingForKeyframe = true;
  #firstSourceTimestampMicros: number | undefined;
  #lastTimestampMicros: number | undefined;
  #writeInFlight = false;
  #pendingOutput: VideoFrame | undefined;

  public static async Create(
    video: HTMLVideoElement,
    config: VideoDecoderConfig,
    callbacks: WebCodecsTrackDecoderCallbacks,
  ): Promise<WebCodecsTrackDecoderCreateResult> {
    if (typeof VideoDecoder === "undefined") {
      return { reason: "WebCodecs VideoDecoder is unavailable in this context" };
    }

    const generator = createTrackGenerator();
    if (!generator) {
      return {
        reason: "VideoTrackGenerator and MediaStreamTrackGenerator are both unavailable",
      };
    }

    let requestedConfig: VideoDecoderConfig = {
      ...config,
      hardwareAcceleration: "prefer-hardware",
      optimizeForLatency: true,
    };
    let support: VideoDecoderSupport;
    try {
      support = await VideoDecoder.isConfigSupported(requestedConfig);
    } catch (error) {
      generator.track.stop();
      return { reason: `VideoDecoder support check failed: ${String(error)}` };
    }
    if (support.supported !== true) {
      requestedConfig = { ...config, optimizeForLatency: true };
      try {
        support = await VideoDecoder.isConfigSupported(requestedConfig);
      } catch (error) {
        generator.track.stop();
        return { reason: `VideoDecoder fallback support check failed: ${String(error)}` };
      }
      if (support.supported !== true) {
        generator.track.stop();
        return { reason: `Unsupported VideoDecoder config ${requestedConfig.codec}` };
      }
    }
    if (!callbacks.isCurrent()) {
      generator.track.stop();
      return { reason: "WebCodecs video-track creation was cancelled" };
    }

    try {
      const decoder = new WebCodecsTrackDecoder(
        video,
        generator,
        support.config ?? requestedConfig,
        callbacks,
      );
      return { decoder };
    } catch (error) {
      generator.track.stop();
      return { reason: `Failed to create WebCodecs video track: ${String(error)}` };
    }
  }

  private constructor(
    video: HTMLVideoElement,
    generator: TrackGenerator,
    config: VideoDecoderConfig,
    callbacks: WebCodecsTrackDecoderCallbacks,
  ) {
    this.#video = video;
    this.#track = generator.track;
    this.#writer = generator.writable.getWriter();
    this.#callbacks = callbacks;
    this.#config = config;
    this.#stream = new MediaStream([this.#track]);
    this.#decoder = this.#createDecoder();
    try {
      this.#decoder.configure(config);
      this.#video.srcObject = this.#stream;
    } catch (error) {
      this.#decoder.close();
      void this.#writer.abort("WebCodecs H.265 track initialization failed").catch(() => {});
      throw error;
    }
  }

  public decode(data: Uint8Array, timestampMicros: number, type: "key" | "delta"): boolean {
    if (this.#closed) {
      return false;
    }

    if (this.#decoder.decodeQueueSize >= MAX_DECODE_QUEUE_SIZE) {
      if (!this.reset()) {
        return false;
      }
      this.#callbacks.onQueueReset();
    }
    if (this.#waitingForKeyframe && type !== "key") {
      return false;
    }
    if (type === "key") {
      this.#waitingForKeyframe = false;
    }

    const firstSourceTimestamp = (this.#firstSourceTimestampMicros ??= timestampMicros);
    const rebasedTimestamp = Math.max(0, timestampMicros - firstSourceTimestamp);
    const previousTimestamp = this.#lastTimestampMicros;
    const decoderTimestamp =
      previousTimestamp == undefined || rebasedTimestamp > previousTimestamp
        ? rebasedTimestamp
        : previousTimestamp + 1;
    this.#lastTimestampMicros = decoderTimestamp;

    try {
      this.#decoder.decode(new EncodedVideoChunk({ type, timestamp: decoderTimestamp, data }));
      return true;
    } catch (error) {
      this.#fail(
        new Error(`Failed to submit H.265 chunk: ${String(error)}`, { cause: error }),
        "decoder",
      );
      return false;
    }
  }

  /** Waits until a seek replay can enqueue another chunk without triggering live overload reset. */
  public async waitForDecodeCapacity(): Promise<boolean> {
    if (this.#closed) {
      return false;
    }
    const decoderGeneration = this.#decoderGeneration;
    const startedAt = performance.now();
    while (
      decoderGeneration === this.#decoderGeneration &&
      this.#decoder.decodeQueueSize >= MAX_DECODE_QUEUE_SIZE
    ) {
      if (performance.now() - startedAt >= TRACK_WRITE_TIMEOUT_MS) {
        return false;
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }
    return decoderGeneration === this.#decoderGeneration;
  }

  public reset(): boolean {
    if (this.#closed) {
      return false;
    }
    try {
      if (this.#decoder.state === "configured") {
        this.#decoder.reset();
        this.#decoder.configure(this.#config);
      }
    } catch (error) {
      this.#fail(
        new Error(`Failed to reset WebCodecs decoder: ${String(error)}`, { cause: error }),
        "decoder",
      );
      return false;
    }
    this.#waitingForKeyframe = true;
    this.#pendingOutput?.close();
    this.#pendingOutput = undefined;
    return true;
  }

  /** Recreates only VideoDecoder while preserving the generator track and its last displayed frame. */
  public reconfigure(config: VideoDecoderConfig): boolean {
    if (this.#closed) {
      return false;
    }
    this.#decoderGeneration += 1;
    if (this.#decoder.state !== "closed") {
      this.#decoder.close();
    }
    this.#config = {
      ...config,
      hardwareAcceleration: this.#config.hardwareAcceleration,
      optimizeForLatency: true,
    };
    this.#decoder = this.#createDecoder();
    try {
      this.#decoder.configure(this.#config);
    } catch (error) {
      this.#fail(
        new Error(`Failed to reconfigure WebCodecs decoder: ${String(error)}`, { cause: error }),
        "decoder",
      );
      return false;
    }
    this.#waitingForKeyframe = true;
    this.#pendingOutput?.close();
    this.#pendingOutput = undefined;
    return true;
  }

  public close(): void {
    if (this.#closed) {
      return;
    }
    this.#closed = true;
    this.#decoderGeneration += 1;
    this.#pendingOutput?.close();
    this.#pendingOutput = undefined;
    if (this.#decoder.state !== "closed") {
      this.#decoder.close();
    }
    this.#track.stop();
    if (this.#video.srcObject === this.#stream) {
      // The DOM API requires null to detach a MediaStream.
      // eslint-disable-next-line no-restricted-syntax
      this.#video.srcObject = null;
    }
    void this.#writer.abort("WebCodecs H.265 track closed").catch(() => {});
  }

  #handleOutput(frame: VideoFrame): void {
    if (this.#closed) {
      frame.close();
      return;
    }
    this.#callbacks.onDecoderOutput(frame);
    if (this.#writeInFlight) {
      this.#pendingOutput?.close();
      this.#pendingOutput = frame;
      return;
    }
    this.#writeFrame(frame);
  }

  #writeFrame(frame: VideoFrame): void {
    this.#writeInFlight = true;
    const timeoutId = setTimeout(() => {
      this.#fail(
        new Error(`Timed out writing VideoFrame to media track after ${TRACK_WRITE_TIMEOUT_MS}ms`),
        "track",
      );
    }, TRACK_WRITE_TIMEOUT_MS);
    void this.#writer
      .write(frame)
      .then(() => {
        this.#callbacks.onFrame();
      })
      .catch((error: unknown) => {
        this.#fail(
          new Error(`Failed to write VideoFrame to media track: ${String(error)}`),
          "track",
        );
      })
      .finally(() => {
        clearTimeout(timeoutId);
        // Current VideoTrackGenerator closes accepted frames automatically. close() is idempotent
        // and also releases frames rejected by legacy MediaStreamTrackGenerator implementations.
        frame.close();
        this.#writeInFlight = false;
        const pending = this.#pendingOutput;
        this.#pendingOutput = undefined;
        if (pending && !this.#closed) {
          this.#writeFrame(pending);
        } else {
          pending?.close();
        }
      });
  }

  #createDecoder(): VideoDecoder {
    const decoderGeneration = ++this.#decoderGeneration;
    return new VideoDecoder({
      output: (frame) => {
        if (decoderGeneration !== this.#decoderGeneration) {
          frame.close();
          return;
        }
        this.#handleOutput(frame);
      },
      error: (error) => {
        if (decoderGeneration !== this.#decoderGeneration) {
          return;
        }
        this.#fail(
          new Error(`WebCodecs decoder failed: ${error.message}`, { cause: error }),
          "decoder",
        );
      },
    });
  }

  #fail(error: Error, scope: "decoder" | "track"): void {
    if (this.#closed) {
      return;
    }
    this.#callbacks.onError(error, scope);
  }
}
