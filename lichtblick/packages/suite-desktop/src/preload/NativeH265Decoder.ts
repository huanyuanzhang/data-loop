// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { ChildProcessWithoutNullStreams, spawn, spawnSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

import Logger from "@lichtblick/log";

import { NativeVideoDecoderConfig, NativeVideoFramePortMessage } from "../common/types";

const log = Logger.getLogger(__filename);

/**
 * Maximum decoded output width. Sources wider than this are downscaled before
 * the raw RGBA frame is copied into a renderer-owned transferable buffer.
 */
const MAX_DECODE_WIDTH = 320;

/**
 * Bound the number of decoded frames waiting for renderer consumption. H.265
 * input frames are still fed to ffmpeg when this limit is reached so
 * reference-frame continuity is preserved; corresponding raw outputs are
 * consumed and discarded in order.
 */
const MAX_PENDING_DECODE_REQUESTS = 2;

function normalizeMaxDecodeWidth(value: number | undefined): number {
  if (value == undefined || !Number.isFinite(value)) {
    return MAX_DECODE_WIDTH;
  }
  return Math.min(4096, Math.max(64, Math.round(value)));
}

/**
 * Scale (width, height) down so width <= maxW, preserving aspect ratio.
 * Height is forced even (required by YUV 4:2:0 / NV12 intermediate formats).
 */
function scaleDown(width: number, height: number, maxW: number): [number, number] {
  const scale = maxW / width;
  const outH = Math.round((height * scale) / 2) * 2;
  return [maxW, outH];
}

type DecoderBackend = "vaapi" | "cuvid" | "software";

type PendingDecode = {
  requestId: number;
  data: Buffer;
  fedAt: number;
};

type ResolvedFfmpegPath = {
  path: string;
  source: "env" | "packaged" | "system";
};

/**
 * Locate a system-installed ffmpeg on PATH and in common bin directories.
 *
 * The system ffmpeg is preferred because hardware HEVC decode
 * (VAAPI / NVDEC cuvid) requires ffmpeg to be dynamically linked against the
 * host GPU driver libraries (libva, the NVIDIA driver's libnvcuvid.so, etc).
 * Statically-linked builds cannot provide those hardware backends and can only
 * do software decode.
 */
function resolveSystemFfmpegPath(): string | undefined {
  const executableName = process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg";

  // Common absolute locations (covers systems with a restricted PATH, e.g. an
  // Electron app launched from the desktop).
  const commonLocations = ["/usr/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/snap/bin/ffmpeg"];
  for (const location of commonLocations) {
    if (fs.existsSync(location)) {
      return location;
    }
  }

  // Search every directory on PATH.
  const pathDirs = (process.env.PATH ?? "").split(process.platform === "win32" ? ";" : ":");
  for (const dir of pathDirs) {
    if (!dir) {
      continue;
    }
    const candidate = path.join(dir, executableName);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return undefined;
}

function resolveFfmpegPath(): ResolvedFfmpegPath {
  const override = process.env.LICHTBLICK_FFMPEG_PATH?.trim();
  if (override) {
    return { path: override, source: "env" };
  }

  // Prefer the system ffmpeg: it is the only build that can do hardware
  // decode. The .deb/.rpm packages already declare a hard dependency on it.
  const systemBinary = resolveSystemFfmpegPath();
  if (systemBinary) {
    return { path: systemBinary, source: "system" };
  }

  const packagedBinary = path.join(
    process.resourcesPath,
    "ffmpeg",
    process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
  );
  if (fs.existsSync(packagedBinary)) {
    return { path: packagedBinary, source: "packaged" };
  }

  return {
    path: process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg",
    source: "system",
  };
}

function resolveVaapiDevice(): string | undefined {
  const override = process.env.LICHTBLICK_VAAPI_DEVICE?.trim();
  if (override) {
    return override;
  }

  const driDir = "/dev/dri";
  if (!fs.existsSync(driDir)) {
    return undefined;
  }

  const renderNodes = fs
    .readdirSync(driDir)
    .filter((entry) => entry.startsWith("renderD"))
    .sort((a, b) => a.localeCompare(b));

  for (const renderNode of renderNodes) {
    const candidate = path.join(driDir, renderNode);
    try {
      fs.accessSync(candidate, fs.constants.R_OK | fs.constants.W_OK);
      return candidate;
    } catch {
      continue;
    }
  }

  return undefined;
}

/**
 * Probe whether VAAPI can actually decode a frame end-to-end on the given
 * device, not merely initialise the device. Many gen9 (CometLake etc.) + iHD
 * driver combinations pass device init but fail at the hwaccel frame-context
 * negotiation, so a real decode probe is required to avoid selecting a backend
 * that errors out on every frame at runtime.
 */
function canInitVaapi(ffmpegPath: string, vaapiDevice: string): boolean {
  const probe = spawnSync(
    ffmpegPath,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-hwaccel",
      "vaapi",
      "-vaapi_device",
      vaapiDevice,
      "-hwaccel_output_format",
      "vaapi",
      "-f",
      "lavfi",
      "-i",
      "color=size=256x256:rate=1",
      "-frames:v",
      "1",
      "-vf",
      "hwdownload,format=nv12,format=rgba",
      "-pix_fmt",
      "rgba",
      "-f",
      "null",
      "-",
    ],
    { stdio: "pipe", timeout: 8000 },
  );

  return probe.status === 0;
}

/**
 * Probe whether the ffmpeg binary can decode HEVC via NVIDIA NVDEC (cuvid).
 * This is the most reliable hardware HEVC decode path on Linux machines with
 * the NVIDIA proprietary driver. Unlike VAAPI, cuvid talks directly to the
 * driver and does not require a working libva stack.
 *
 * hevc_cuvid only accepts actual HEVC input and has a 144px minimum resolution,
 * so probing it with a raw lavfi source does not work (the decoder would block
 * forever waiting for HEVC data). Instead we encode one HEVC frame with libx265
 * and try to decode that with hevc_cuvid.
 */
function canInitCuvid(ffmpegPath: string): boolean {
  const sample = path.join(os.tmpdir(), `lichtblick-h265-cuvid-probe-${process.pid}.h265`);
  try {
    const encode = spawnSync(
      ffmpegPath,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "color=size=256x256:rate=1",
        "-frames:v",
        "1",
        "-c:v",
        "libx265",
        "-preset",
        "ultrafast",
        "-x265-params",
        "keyint=1:bframes=0",
        "-f",
        "hevc",
        sample,
      ],
      { stdio: "pipe", timeout: 8000 },
    );
    if (encode.status !== 0 || !fs.existsSync(sample)) {
      return false;
    }
    const decode = spawnSync(
      ffmpegPath,
      ["-hide_banner", "-loglevel", "error", "-c:v", "hevc_cuvid", "-i", sample, "-f", "null", "-"],
      { stdio: "pipe", timeout: 8000 },
    );
    return decode.status === 0;
  } finally {
    try {
      fs.unlinkSync(sample);
    } catch {
      // ignore
    }
  }
}

class NativeH265DecoderSession {
  readonly #config: NativeVideoDecoderConfig;
  readonly #ffmpeg = resolveFfmpegPath();
  readonly #maxDecodeWidth: number;
  /** Output dimensions after optional downscale, used by ffmpeg and diagnostics. */
  readonly #outputWidth: number;
  readonly #outputHeight: number;
  readonly #frameByteLength: number;
  readonly #vaapiDevice = resolveVaapiDevice();

  #backend: DecoderBackend | undefined;
  #process: ChildProcessWithoutNullStreams | undefined;
  #startupPromise: Promise<void> | undefined;

  // rawvideo writes fixed-size RGBA frames. Keep a single partially filled
  // frame between stdout chunks.
  #rawFrameBuffer: Uint8Array;
  #rawFrameOffset = 0;

  #framePort: MessagePort | undefined;
  #freeFrameBuffers: ArrayBuffer[] = [];

  // Every encoded input still produces one raw RGBA output. When the renderer
  // backlog is full, we keep feeding ffmpeg for reference-frame continuity,
  // but count those outputs so a later raw frame cannot be matched to the wrong
  // renderer request.
  #pending: PendingDecode[] = [];
  #discardedOutputCount = 0;
  #stderrBuffer = "";

  // Throughput diagnostics: accumulate decode timings and log once per second
  // so we can see whether latency comes from slow decode or a growing backlog.
  #statsLastReport = Date.now();
  #statsFrames = 0;
  #statsDecodeMs = 0;
  #statsMaxPending = 0;
  #statsDroppedRequests = 0;

  public constructor(config: NativeVideoDecoderConfig) {
    this.#config = config;
    // Cap the decoded output width before the raw frame reaches the renderer.
    this.#maxDecodeWidth = normalizeMaxDecodeWidth(config.maxWidth);
    const cap = this.#maxDecodeWidth;
    const [outW, outH] =
      config.codedWidth > cap
        ? scaleDown(config.codedWidth, config.codedHeight, cap)
        : [config.codedWidth, config.codedHeight];
    this.#outputWidth = outW;
    this.#outputHeight = outH;
    // Electron 43/Linux can produce black ImageBitmaps on the NV12
    // VideoFrame path. Keep the ffmpeg decode backend, but perform the color
    // conversion there and transport tightly packed RGBA to the renderer.
    this.#frameByteLength = this.#outputWidth * this.#outputHeight * 4;
    if (!Number.isInteger(this.#frameByteLength)) {
      throw new Error("Native H.265 RGBA output dimensions must be even");
    }
    this.#rawFrameBuffer = new Uint8Array(this.#frameByteLength);
  }

  public attachFramePort(port: MessagePort): void {
    this.#framePort?.close();
    this.#framePort = port;
    this.#freeFrameBuffers = [];
    port.onmessage = (event: MessageEvent<NativeVideoFramePortMessage>) => {
      const message = event.data;
      if (message.type === "buffers") {
        for (const buffer of message.buffers) {
          if (buffer.byteLength === this.#frameByteLength) {
            this.#freeFrameBuffers.push(buffer);
          }
        }
        port.postMessage({ type: "buffers-ready" } satisfies NativeVideoFramePortMessage);
      } else if (
        message.type === "recycle" &&
        message.buffer.byteLength === this.#frameByteLength
      ) {
        this.#freeFrameBuffers.push(message.buffer);
      }
    };
    port.start();
    port.postMessage({
      type: "ready",
      width: this.#outputWidth,
      height: this.#outputHeight,
      byteLength: this.#frameByteLength,
    } satisfies NativeVideoFramePortMessage);
  }

  public async decode(data: Uint8Array, requestId: number): Promise<boolean> {
    await this.#ensureStarted();

    const subprocess = this.#process;
    if (!subprocess || subprocess.killed) {
      throw new Error("Native H.265 decoder process is not running");
    }
    if (!this.#framePort) {
      throw new Error("Native H.265 frame transport is not connected");
    }

    // Keep feeding every encoded H.265 frame so ffmpeg retains reference-frame
    // continuity, but stop creating promises once the bridge already has a
    // small backlog. Once output is being discarded, wait until all discarded
    // outputs have been consumed before accepting another renderer request;
    // this preserves the one-input/one-output ordering of rawvideo output.
    if (this.#discardedOutputCount > 0 || this.#pending.length >= MAX_PENDING_DECODE_REQUESTS) {
      this.#discardedOutputCount++;
      await new Promise<void>((resolve) => {
        subprocess.stdin.write(Buffer.from(data), (error) => {
          if (error) {
            this.#discardedOutputCount--;
            log.warn(`Dropped H.265 frame could not be fed into ffmpeg: ${error.message}`);
          }
          resolve();
        });
      });
      return false;
    }

    return await new Promise<boolean>((resolve, reject) => {
      const request: PendingDecode = {
        requestId,
        data: Buffer.from(data),
        fedAt: Date.now(),
      };

      this.#pending.push(request);
      if (this.#pending.length > this.#statsMaxPending) {
        this.#statsMaxPending = this.#pending.length;
      }

      subprocess.stdin.write(request.data, (error) => {
        if (error) {
          this.#pending = this.#pending.filter((item) => item !== request);
          reject(
            new Error(
              `Failed to feed H.265 frame into ffmpeg (${this.#backend ?? "unknown"}): ${error.message}`,
            ),
          );
          return;
        }
        resolve(true);
      });
    });
  }

  public async close(): Promise<void> {
    this.#rejectPending(new Error("Native H.265 decoder session closed"));
    this.#discardedOutputCount = 0;
    this.#rawFrameBuffer = new Uint8Array(this.#frameByteLength);
    this.#rawFrameOffset = 0;
    this.#freeFrameBuffers = [];
    this.#framePort?.close();
    this.#framePort = undefined;
    this.#stderrBuffer = "";
    this.#startupPromise = undefined;

    const subprocess = this.#process;
    this.#process = undefined;
    if (!subprocess || subprocess.killed) {
      return;
    }

    await new Promise<void>((resolve) => {
      subprocess.once("exit", () => {
        resolve();
      });
      subprocess.kill("SIGTERM");
    });
  }

  async #ensureStarted(): Promise<void> {
    if (this.#process && !this.#process.killed) {
      return;
    }
    if (!this.#startupPromise) {
      this.#startupPromise = this.#start();
    }
    await this.#startupPromise;
  }

  async #start(): Promise<void> {
    // Pick the best available hardware decode backend. Preference order:
    //   1. cuvid  — NVIDIA NVDEC, most reliable on Linux with the proprietary
    //               driver; talks directly to the driver, no libva needed.
    //   2. vaapi  — Intel/AMD via libva. Often broken by driver/firmware
    //               mismatches (e.g. gen9 + iHD driver), hence only a fallback.
    //   3. software
    let preferredBackend: DecoderBackend = "software";
    if (canInitCuvid(this.#ffmpeg.path)) {
      preferredBackend = "cuvid";
    } else if (this.#vaapiDevice && canInitVaapi(this.#ffmpeg.path, this.#vaapiDevice)) {
      preferredBackend = "vaapi";
    }
    this.#backend = preferredBackend;

    // Optional software downscale filter for cuvid/software paths. Empty when
    // the source is already within MAX_DECODE_WIDTH.
    const scaling =
      this.#outputWidth !== this.#config.codedWidth
        ? `scale=${this.#outputWidth}:${this.#outputHeight},`
        : "";
    const vaapiScaling =
      this.#outputWidth !== this.#config.codedWidth
        ? `scale_vaapi=w=${this.#outputWidth}:h=${this.#outputHeight}:format=nv12,`
        : "";

    const args =
      preferredBackend === "cuvid"
        ? [
            "-hide_banner",
            "-loglevel",
            "error",
            "-fflags",
            "nobuffer",
            "-flags",
            "low_delay",
            "-analyzeduration",
            "0",
            "-probesize",
            "32",
            "-c:v",
            "hevc_cuvid",
            "-f",
            "hevc",
            "-i",
            "pipe:0",
            "-vf",
            `format=nv12,${scaling}format=rgba`,
            "-pix_fmt",
            "rgba",
            "-f",
            "rawvideo",
            "pipe:1",
          ]
        : preferredBackend === "vaapi" && this.#vaapiDevice
          ? [
              "-hide_banner",
              "-loglevel",
              "error",
              "-fflags",
              "nobuffer",
              "-flags",
              "low_delay",
              "-analyzeduration",
              "0",
              "-probesize",
              "32",
              "-hwaccel",
              "vaapi",
              "-hwaccel_device",
              this.#vaapiDevice,
              "-hwaccel_output_format",
              "vaapi",
              "-f",
              "hevc",
              "-i",
              "pipe:0",
              "-vf",
              `${vaapiScaling}hwdownload,format=nv12,format=rgba`,
              "-pix_fmt",
              "rgba",
              "-f",
              "rawvideo",
              "pipe:1",
            ]
          : [
              "-hide_banner",
              "-loglevel",
              "error",
              "-fflags",
              "nobuffer",
              "-flags",
              "low_delay",
              "-threads",
              "auto",
              "-analyzeduration",
              "0",
              "-probesize",
              "32",
              "-f",
              "hevc",
              "-i",
              "pipe:0",
              "-vf",
              `${scaling}format=rgba`,
              "-pix_fmt",
              "rgba",
              "-f",
              "rawvideo",
              "pipe:1",
            ];

    log.info(
      `Starting native H.265 decoder with backend=${preferredBackend} ffmpeg=${this.#ffmpeg.path} source=${this.#ffmpeg.source}` +
        ` maxWidth=${this.#maxDecodeWidth} output=${this.#outputWidth}x${this.#outputHeight}` +
        (this.#vaapiDevice ? ` device=${this.#vaapiDevice}` : ""),
    );

    const subprocess = spawn(this.#ffmpeg.path, args, {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.#process = subprocess;

    subprocess.stdout.on("data", (chunk: Uint8Array) => {
      this.#consumeRawChunk(chunk);
    });

    subprocess.stderr.on("data", (chunk: Uint8Array) => {
      const text = Buffer.from(chunk).toString("utf8");
      this.#stderrBuffer = `${this.#stderrBuffer}${text}`.slice(-4000);
      if (text.trim().length > 0) {
        log.warn(`ffmpeg (${this.#backend ?? "unknown"}): ${text.trim()}`);
      }
    });

    subprocess.once("error", (error) => {
      this.#process = undefined;
      this.#startupPromise = undefined;
      this.#discardedOutputCount = 0;
      const hint =
        error.message.includes("ENOENT") && this.#ffmpeg.source === "system"
          ? " (system ffmpeg not found; set LICHTBLICK_FFMPEG_PATH or install ffmpeg)"
          : "";
      this.#rejectPending(
        new Error(
          `Failed to start ffmpeg for native H.265 decode: ${error.message}; path=${this.#ffmpeg.path}; source=${this.#ffmpeg.source}${hint}`,
        ),
      );
    });

    subprocess.once("exit", (code, signal) => {
      this.#process = undefined;
      this.#startupPromise = undefined;
      this.#discardedOutputCount = 0;
      const stderr = this.#stderrBuffer.trim();
      const details = stderr ? `: ${stderr}` : "";
      this.#rejectPending(
        new Error(
          `ffmpeg ${this.#backend ?? "unknown"} decoder exited (code=${code ?? "null"}, signal=${
            signal ?? "null"
          })${details}`,
        ),
      );
    });
  }

  #consumeRawChunk(chunk: Uint8Array): void {
    let chunkOffset = 0;
    while (chunkOffset < chunk.byteLength) {
      const copyLength = Math.min(
        this.#frameByteLength - this.#rawFrameOffset,
        chunk.byteLength - chunkOffset,
      );
      this.#rawFrameBuffer.set(
        chunk.subarray(chunkOffset, chunkOffset + copyLength),
        this.#rawFrameOffset,
      );
      this.#rawFrameOffset += copyLength;
      chunkOffset += copyLength;

      if (this.#rawFrameOffset !== this.#frameByteLength) {
        continue;
      }

      this.#resolveFrame(this.#rawFrameBuffer);
      this.#rawFrameOffset = 0;
    }
  }

  #resolveFrame(frame: Uint8Array): void {
    const request = this.#pending.shift();
    if (!request) {
      if (this.#discardedOutputCount > 0) {
        // This raw frame corresponds to an input frame that was fed while the
        // renderer backlog was full. Consume its output slot without resolving
        // a newer request.
        this.#discardedOutputCount--;
        this.#statsDroppedRequests++;
      } else {
        log.warn("Native H.265 decoder produced an unexpected raw output");
      }
      return;
    }
    // Decode latency = time from feeding ffmpeg stdin to receiving the full
    // raw RGBA frame on stdout.
    this.#statsFrames++;
    this.#statsDecodeMs += Date.now() - request.fedAt;

    const frameBuffer = this.#freeFrameBuffers.shift();
    if (!frameBuffer || !this.#framePort) {
      this.#postMessage({ type: "drop", requestId: request.requestId });
      this.#statsDroppedRequests++;
    } else {
      new Uint8Array(frameBuffer).set(frame);
      this.#postMessage(
        {
          type: "frame",
          requestId: request.requestId,
          backend: this.#backend ?? "software",
          format: "rgba",
          width: this.#outputWidth,
          height: this.#outputHeight,
          buffer: frameBuffer,
        },
        [frameBuffer],
      );
    }

    // Report throughput diagnostics once per second.
    const now = Date.now();
    if (now - this.#statsLastReport >= 1000) {
      const fps = this.#statsFrames;
      const avgMs = this.#statsFrames > 0 ? this.#statsDecodeMs / this.#statsFrames : 0;
      log.info(
        `h265 stats: backend=${this.#backend ?? "?"} ` +
          `out=${this.#outputWidth}x${this.#outputHeight} ` +
          `fps=${fps} avgDecode=${avgMs.toFixed(1)}ms ` +
          `pending=${this.#pending.length} maxPending=${this.#statsMaxPending} ` +
          `inFlightDrops=${this.#discardedOutputCount} ` +
          `dropped=${this.#statsDroppedRequests}`,
      );
      this.#statsLastReport = now;
      this.#statsFrames = 0;
      this.#statsDecodeMs = 0;
      this.#statsMaxPending = this.#pending.length;
      this.#statsDroppedRequests = 0;
    }
  }

  #postMessage(message: NativeVideoFramePortMessage, transfer: ArrayBuffer[] = []): void {
    if (!this.#framePort) {
      return;
    }
    this.#framePort.postMessage(message, transfer);
  }

  #rejectPending(error: Error): void {
    const pending = this.#pending.splice(0);
    for (const request of pending) {
      this.#postMessage({ type: "error", requestId: request.requestId, message: error.message });
    }
  }
}

export class NativeH265DecoderManager {
  readonly #sessions = new Map<string, NativeH265DecoderSession>();
  #sessionCounter = 0;

  public async create(config: NativeVideoDecoderConfig): Promise<string> {
    const sessionId = `native-h265-${++this.#sessionCounter}`;
    const session = new NativeH265DecoderSession(config);
    this.#sessions.set(sessionId, session);
    return sessionId;
  }

  public attachFramePort(sessionId: string, port: MessagePort): void {
    this.#sessions.get(sessionId)?.attachFramePort(port);
  }

  public async decode(sessionId: string, data: Uint8Array, requestId: number): Promise<boolean> {
    const session = this.#sessions.get(sessionId);
    if (!session) {
      throw new Error(`Unknown native H.265 decoder session: ${sessionId}`);
    }
    return await session.decode(data, requestId);
  }

  public async dispose(sessionId: string): Promise<void> {
    const session = this.#sessions.get(sessionId);
    this.#sessions.delete(sessionId);
    await session?.close();
  }
}
