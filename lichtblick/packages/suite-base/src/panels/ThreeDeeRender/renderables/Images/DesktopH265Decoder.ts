// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import OsContextSingleton from "@lichtblick/suite-base/OsContextSingleton";

type NativeVideoDecoderConfig = {
  codec: "h265";
  codedWidth: number;
  codedHeight: number;
  maxWidth?: number;
};

type NativeVideoFramePortMessage =
  | {
      type: "ready";
      width: number;
      height: number;
      byteLength: number;
    }
  | {
      type: "buffers-ready";
    }
  | {
      type: "buffers";
      buffers: ArrayBuffer[];
    }
  | {
      type: "recycle";
      buffer: ArrayBuffer;
    }
  | {
      type: "frame";
      requestId: number;
      backend: "vaapi" | "cuvid" | "software";
      format: "rgba";
      width: number;
      height: number;
      buffer: ArrayBuffer;
    }
  | {
      type: "drop";
      requestId: number;
    }
  | {
      type: "error";
      requestId: number;
      message: string;
    };

type NativeVideoFrameInboundMessage = Exclude<
  NativeVideoFramePortMessage,
  { type: "buffers" } | { type: "recycle" }
>;
type NativeVideoFrameReadyMessage = Extract<NativeVideoFramePortMessage, { type: "ready" }>;

type DesktopBridgeWithNativeVideo = {
  createNativeVideoDecoder(config: NativeVideoDecoderConfig): Promise<string>;
  decodeNativeVideoFrame(sessionId: string, data: Uint8Array, requestId: number): Promise<boolean>;
  disposeNativeVideoDecoder(sessionId: string): Promise<void>;
};

type PendingFrame = {
  resolve: (imageBitmap: ImageBitmap | undefined) => void;
  reject: (error: Error) => void;
  resizeWidth?: number;
};

const NATIVE_H265_FRAME_PORT_MESSAGE = "lichtblick-native-h265-frame-port";
const FRAME_BUFFER_COUNT = 3;

function getDesktopBridge(): DesktopBridgeWithNativeVideo | undefined {
  return (global as { desktopBridge?: DesktopBridgeWithNativeVideo }).desktopBridge;
}

export function shouldUseDesktopH265Decoder(format: string): boolean {
  const desktopBridge = getDesktopBridge();
  const platform = OsContextSingleton?.platform;

  // The desktop bridge is only exposed by the Electron preload. In some
  // renderer startup paths ctxbridge is not available yet when this module is
  // evaluated, so the bridge itself is the safe Electron capability check.
  return (
    format === "h265" &&
    typeof desktopBridge?.createNativeVideoDecoder === "function" &&
    (platform === "linux" || platform == undefined)
  );
}

export class DesktopH265Decoder {
  #codedSize: { width: number; height: number } | undefined;
  #sessionId: string | undefined;
  #framePort: MessagePort | undefined;
  #nextRequestId = 0;
  #pendingFrames = new Map<number, PendingFrame>();
  #portReadyPromise: Promise<NativeVideoFrameReadyMessage> | undefined;
  #portReadyResolve: ((message: NativeVideoFrameReadyMessage) => void) | undefined;
  #portReadyReject: ((error: Error) => void) | undefined;
  #buffersReadyPromise: Promise<void> | undefined;
  #buffersReadyResolve: (() => void) | undefined;
  #buffersReadyReject: ((error: Error) => void) | undefined;

  public lastImageBitmap: ImageBitmap | undefined;

  public isInitialized(): boolean {
    return this.#sessionId != undefined;
  }

  public codedSize(): { width: number; height: number } | undefined {
    return this.#codedSize;
  }

  public async init(config: NativeVideoDecoderConfig): Promise<void> {
    const desktopBridge = getDesktopBridge();
    if (!desktopBridge) {
      throw new Error("Desktop bridge is unavailable for native H.265 decoding");
    }

    if (this.#sessionId) {
      await desktopBridge.disposeNativeVideoDecoder(this.#sessionId);
    }
    this.#closeFrameTransport(new Error("Native H.265 decoder reinitialized"));

    const handle = await desktopBridge.createNativeVideoDecoder(config);
    this.#sessionId = handle;
    this.#codedSize = { height: config.codedHeight, width: config.codedWidth };
    await this.#openFrameTransport(handle);
  }

  public async decode(data: Uint8Array, resizeWidth?: number): Promise<ImageBitmap | undefined> {
    const desktopBridge = getDesktopBridge();
    const sessionId = this.#sessionId;
    const framePort = this.#framePort;
    if (!desktopBridge || !sessionId || !framePort) {
      return undefined;
    }

    const requestId = ++this.#nextRequestId;
    const imageBitmapPromise = new Promise<ImageBitmap | undefined>((resolve, reject) => {
      this.#pendingFrames.set(requestId, {
        resolve,
        reject,
        resizeWidth,
      });
    });

    try {
      const accepted = await desktopBridge.decodeNativeVideoFrame(sessionId, data, requestId);
      if (!accepted) {
        this.#pendingFrames.delete(requestId);
        return undefined;
      }
    } catch (error) {
      this.#pendingFrames.delete(requestId);
      throw error;
    }

    const imageBitmap = await imageBitmapPromise;
    if (imageBitmap) {
      this.lastImageBitmap = imageBitmap;
    }
    return imageBitmap;
  }

  public async close(): Promise<void> {
    const desktopBridge = getDesktopBridge();
    const sessionId = this.#sessionId;
    this.#sessionId = undefined;
    this.#closeFrameTransport(new Error("Native H.265 decoder session closed"));
    if (!desktopBridge || !sessionId) {
      return;
    }

    await desktopBridge.disposeNativeVideoDecoder(sessionId);
  }

  public releaseImageBitmap(imageBitmap: ImageBitmap): void {
    if (this.lastImageBitmap === imageBitmap) {
      this.lastImageBitmap = undefined;
    }
    imageBitmap.close();
  }

  async #openFrameTransport(sessionId: string): Promise<void> {
    const channel = new MessageChannel();
    this.#framePort = channel.port1;
    this.#portReadyPromise = new Promise<NativeVideoFrameReadyMessage>((resolve, reject) => {
      this.#portReadyResolve = resolve;
      this.#portReadyReject = reject;
    });
    this.#buffersReadyPromise = new Promise<void>((resolve, reject) => {
      this.#buffersReadyResolve = resolve;
      this.#buffersReadyReject = reject;
    });
    channel.port1.onmessage = (event: MessageEvent<NativeVideoFrameInboundMessage>) => {
      void this.#handleFrameMessage(event.data, channel.port1);
    };
    channel.port1.start();

    window.postMessage(
      { type: NATIVE_H265_FRAME_PORT_MESSAGE, sessionId, port: channel.port2 },
      "*",
      [channel.port2],
    );

    const portReadyPromise = this.#portReadyPromise;
    const buffersReadyPromise = this.#buffersReadyPromise;
    if (!portReadyPromise || !buffersReadyPromise) {
      throw new Error("Native H.265 frame transport initialization failed");
    }
    const readyMessage = await portReadyPromise;
    const frameByteLength = readyMessage.byteLength;

    const buffers = Array.from(
      { length: FRAME_BUFFER_COUNT },
      () => new ArrayBuffer(frameByteLength),
    );
    channel.port1.postMessage({ type: "buffers", buffers }, buffers);
    await buffersReadyPromise;
  }

  async #handleFrameMessage(
    message: NativeVideoFrameInboundMessage,
    port: MessagePort,
  ): Promise<void> {
    if (message.type === "ready") {
      this.#portReadyResolve?.(message);
      this.#portReadyResolve = undefined;
      return;
    }
    if (message.type === "buffers-ready") {
      this.#buffersReadyResolve?.();
      this.#buffersReadyResolve = undefined;
      return;
    }
    if (message.type === "drop") {
      this.#pendingFrames.get(message.requestId)?.resolve(undefined);
      this.#pendingFrames.delete(message.requestId);
      return;
    }
    if (message.type === "error") {
      this.#pendingFrames.get(message.requestId)?.reject(new Error(message.message));
      this.#pendingFrames.delete(message.requestId);
      return;
    }

    const pending = this.#pendingFrames.get(message.requestId);
    if (!pending) {
      this.#recycleBuffer(message.buffer, port);
      return;
    }
    this.#pendingFrames.delete(message.requestId);

    try {
      const imageData = new ImageData(
        new Uint8ClampedArray(message.buffer),
        message.width,
        message.height,
      );
      const imageBitmap = await createImageBitmap(imageData, {
        resizeWidth: pending.resizeWidth,
      });
      pending.resolve(imageBitmap);
    } catch (error) {
      pending.reject(error instanceof Error ? error : new Error(String(error)));
    } finally {
      this.#recycleBuffer(message.buffer, port);
    }
  }

  #recycleBuffer(buffer: ArrayBuffer, port = this.#framePort): void {
    if (buffer.byteLength === 0 || !port) {
      return;
    }
    port.postMessage({ type: "recycle", buffer }, [buffer]);
  }

  #closeFrameTransport(error: Error): void {
    this.#portReadyReject?.(error);
    this.#buffersReadyReject?.(error);
    this.#portReadyResolve = undefined;
    this.#portReadyReject = undefined;
    this.#buffersReadyResolve = undefined;
    this.#buffersReadyReject = undefined;
    for (const pending of this.#pendingFrames.values()) {
      pending.reject(error);
    }
    this.#pendingFrames.clear();
    this.#framePort?.close();
    this.#framePort = undefined;
    this.#portReadyPromise = undefined;
    this.#buffersReadyPromise = undefined;
  }
}
