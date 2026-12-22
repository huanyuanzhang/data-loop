// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { H265, VideoPlayer } from "@lichtblick/den/video";
import Logger from "@lichtblick/log";

import { DesktopH265Decoder, shouldUseDesktopH265Decoder } from "./DesktopH265Decoder";

const log = Logger.getLogger(__filename);
const MAX_WEBCODECS_H265_TIMEOUTS = 5;
const ELECTRON_H265_DECODE_TIMEOUT_MS = 1000;

export type ElectronH265DecoderConfig = Pick<
  VideoDecoderConfig,
  "codec" | "codedWidth" | "codedHeight" | "displayAspectWidth" | "displayAspectHeight"
> & {
  maxWidth?: number;
};

type DecoderBackend = "webcodecs" | "ffmpeg";

/**
 * WebCodecs decoder used by the custom Electron runtime. VideoPlayer requests
 * prefer-hardware, so a supported configuration is backed by Chromium's
 * hardware media pipeline when VAAPI/NVDEC is available.
 */
class WebCodecsH265Decoder {
  #videoPlayer: VideoPlayer | undefined;
  #lastError: Error | undefined;
  #timestamp = 0;
  #consecutiveTimeouts = 0;
  #firstChunkLogged = false;
  #firstFrameLogged = false;
  #firstConversionLogged = false;

  public isInitialized(): boolean {
    return this.#videoPlayer?.isInitialized() === true;
  }

  public codedSize(): { width: number; height: number } | undefined {
    return this.#videoPlayer?.codedSize();
  }

  public async init(config: ElectronH265DecoderConfig): Promise<boolean> {
    this.#lastError = undefined;
    this.#timestamp = 0;
    this.#consecutiveTimeouts = 0;
    this.#firstChunkLogged = false;
    this.#firstFrameLogged = false;
    this.#firstConversionLogged = false;
    const videoPlayer = this.#getVideoPlayer();
    if (!videoPlayer) {
      return false;
    }

    const initialized = await videoPlayer.init(config, {
      requireHardware: true,
      decodeTimeoutMs: ELECTRON_H265_DECODE_TIMEOUT_MS,
    });
    if (!initialized) {
      this.#throwIfError();
      throw new Error("Electron WebCodecs H.265 hardware configuration was rejected");
    }
    return true;
  }

  public async decode(data: Uint8Array, resizeWidth?: number): Promise<ImageBitmap | undefined> {
    this.#throwIfError();
    const videoPlayer = this.#videoPlayer;
    if (!videoPlayer) {
      throw new Error("Electron WebCodecs H.265 decoder is unavailable");
    }

    const timestamp = this.#timestamp++;
    const chunkType = H265.IsKeyframe(data) ? "key" : "delta";
    if (!this.#firstChunkLogged) {
      this.#firstChunkLogged = true;
      log.info(
        `Electron WebCodecs H.265 submitting first ${chunkType} chunk: bytes=${data.byteLength} timestamp=${timestamp}`,
      );
    }
    const frame = await videoPlayer.decode(data, timestamp, chunkType);
    this.#throwIfError();
    if (!frame) {
      return undefined;
    }

    if (!this.#firstFrameLogged) {
      this.#firstFrameLogged = true;
      log.info(
        `Electron WebCodecs H.265 received first VideoFrame ${frame.codedWidth}x${frame.codedHeight}; converting to ImageBitmap`,
      );
    }

    try {
      const imageBitmap = await self.createImageBitmap(frame, { resizeWidth });
      if (!this.#firstConversionLogged) {
        this.#firstConversionLogged = true;
        log.info(
          `Electron WebCodecs H.265 converted VideoFrame to ImageBitmap ${imageBitmap.width}x${imageBitmap.height}`,
        );
      }
      return imageBitmap;
    } finally {
      frame.close();
    }
  }

  public close(): void {
    this.#videoPlayer?.close();
  }

  #throwIfError(): void {
    const error = this.#lastError;
    if (error instanceof Error) {
      throw error;
    }
  }

  #getVideoPlayer(): VideoPlayer | undefined {
    if (this.#videoPlayer) {
      return this.#videoPlayer;
    }

    try {
      const videoPlayer = new VideoPlayer();
      videoPlayer.on("error", (error) => {
        this.#lastError = error;
      });
      videoPlayer.on("debug", (message) => {
        log.info(`Electron WebCodecs H.265: ${message}`);
      });
      videoPlayer.on("warn", (message) => {
        log.warn(`Electron WebCodecs H.265: ${message}`);
      });
      videoPlayer.on("frame", () => {
        this.#consecutiveTimeouts = 0;
      });
      videoPlayer.on("timeout", () => {
        this.#consecutiveTimeouts++;
        if (this.#consecutiveTimeouts >= MAX_WEBCODECS_H265_TIMEOUTS) {
          this.#lastError = new Error(
            `Electron WebCodecs H.265 decoder timed out ${this.#consecutiveTimeouts} times`,
          );
        }
      });
      this.#videoPlayer = videoPlayer;
      return videoPlayer;
    } catch (error) {
      this.#lastError =
        error instanceof Error
          ? error
          : new Error(`Electron WebCodecs H.265 decoder is unavailable: ${String(error)}`);
      return undefined;
    }
  }
}

/**
 * Electron H.265 decoder. The custom Electron build gets the first chance to
 * decode through WebCodecs; systems where Chromium cannot initialize a real
 * hardware backend fall back to the existing ffmpeg bridge.
 */
export class ElectronH265Decoder {
  readonly #webCodecsDecoder = new WebCodecsH265Decoder();
  readonly #ffmpegDecoder = new DesktopH265Decoder();
  #backend: DecoderBackend | undefined;
  #config: ElectronH265DecoderConfig | undefined;
  #hardwareFrameLogged = false;
  #initializationPromise: Promise<void> | undefined;

  public lastImageBitmap: ImageBitmap | undefined;

  public isInitialized(): boolean {
    return this.#backend === "webcodecs"
      ? this.#webCodecsDecoder.isInitialized()
      : this.#backend === "ffmpeg" && this.#ffmpegDecoder.isInitialized();
  }

  public codedSize(): { width: number; height: number } | undefined {
    return this.#backend === "webcodecs"
      ? this.#webCodecsDecoder.codedSize()
      : this.#backend === "ffmpeg"
        ? this.#ffmpegDecoder.codedSize()
        : undefined;
  }

  public async init(config: ElectronH265DecoderConfig): Promise<void> {
    // ImageRenderable can submit several messages while the first frame is
    // still configuring WebCodecs. Join the existing initialization instead
    // of closing and reconfiguring the same VideoDecoder concurrently.
    const inProgress = this.#initializationPromise;
    if (inProgress) {
      await inProgress;
      return;
    }

    const initializationPromise = this.#initialize(config);
    this.#initializationPromise = initializationPromise;
    try {
      await initializationPromise;
    } finally {
      if (this.#initializationPromise === initializationPromise) {
        this.#initializationPromise = undefined;
      }
    }
  }

  async #initialize(config: ElectronH265DecoderConfig): Promise<void> {
    this.#config = config;
    this.#backend = undefined;
    this.#hardwareFrameLogged = false;
    this.lastImageBitmap = undefined;
    this.#webCodecsDecoder.close();
    await this.#ffmpegDecoder.close();

    try {
      if (await this.#webCodecsDecoder.init(config)) {
        this.#backend = "webcodecs";
        log.info(
          `Electron WebCodecs accepted H.265 hardware configuration for ${config.codedWidth}x${config.codedHeight}; waiting for the first decoded frame`,
        );
        return;
      }
    } catch (error) {
      await this.#activateFfmpeg(
        `Electron WebCodecs H.265 initialization failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }

    await this.#activateFfmpeg("WebCodecs configuration is unsupported");
  }

  public async decode(data: Uint8Array, resizeWidth?: number): Promise<ImageBitmap | undefined> {
    if (this.#backend === "webcodecs") {
      try {
        const imageBitmap = await this.#webCodecsDecoder.decode(data, resizeWidth);
        if (imageBitmap) {
          this.lastImageBitmap = imageBitmap;
          if (!this.#hardwareFrameLogged) {
            this.#hardwareFrameLogged = true;
            log.info(
              `Electron WebCodecs H.265 hardware decoder produced its first frame ${imageBitmap.width}x${imageBitmap.height}`,
            );
          }
        }
        return imageBitmap;
      } catch (error) {
        await this.#activateFfmpeg(
          `Electron WebCodecs H.265 decoding failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }

    if (this.#backend === "ffmpeg") {
      const imageBitmap = await this.#ffmpegDecoder.decode(data, resizeWidth);
      if (imageBitmap) {
        this.lastImageBitmap = imageBitmap;
      }
      return imageBitmap;
    }

    throw new Error("Electron H.265 decoder is not initialized");
  }

  public async close(): Promise<void> {
    const initializationPromise = this.#initializationPromise;
    if (initializationPromise) {
      try {
        await initializationPromise;
      } catch {
        // Continue closing any partially initialized backend.
      }
    }
    this.#backend = undefined;
    this.#hardwareFrameLogged = false;
    this.lastImageBitmap = undefined;
    this.#webCodecsDecoder.close();
    await this.#ffmpegDecoder.close();
  }

  public releaseImageBitmap(imageBitmap: ImageBitmap): void {
    if (this.lastImageBitmap === imageBitmap) {
      this.lastImageBitmap = undefined;
    }
    if (this.#backend === "ffmpeg" && this.#ffmpegDecoder.lastImageBitmap === imageBitmap) {
      this.#ffmpegDecoder.releaseImageBitmap(imageBitmap);
    } else {
      imageBitmap.close();
    }
  }

  async #activateFfmpeg(reason: string): Promise<void> {
    if (!this.#config || !shouldUseDesktopH265Decoder("h265")) {
      throw new Error(reason);
    }

    log.warn(`${reason}; falling back to the ffmpeg H.265 decoder`);
    this.#webCodecsDecoder.close();
    await this.#ffmpegDecoder.init({
      codec: "h265",
      codedWidth: this.#config.codedWidth ?? 0,
      codedHeight: this.#config.codedHeight ?? 0,
      maxWidth: this.#config.maxWidth,
    });
    this.#backend = "ffmpeg";
  }
}
