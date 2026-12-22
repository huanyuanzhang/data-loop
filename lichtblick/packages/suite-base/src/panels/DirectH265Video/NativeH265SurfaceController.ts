// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

export type NativeH265SurfaceLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  visible: boolean;
};

type NativeVideoSurfaceStatusMessage =
  | { type: "ready"; backend: "mpv" }
  | { type: "waiting-for-keyframe"; reason: string }
  | { type: "congested" }
  | { type: "error"; message: string }
  | { type: "stats"; droppedAccessUnits: number };

type NativeVideoSurfaceBridge = {
  getNativeVideoSurfaceCapability(): Promise<{
    supported: boolean;
    preferredBackend?: "native" | "browser";
    reason?: string;
  }>;
  createNativeVideoSurface(): Promise<{ sessionId: string }>;
  updateNativeVideoSurfaceLayout(sessionId: string, layout: NativeH265SurfaceLayout): Promise<void>;
  disposeNativeVideoSurface(sessionId: string): Promise<void>;
  logToMain?: (...args: unknown[]) => void;
};

type NativeH265SurfaceControllerOptions = {
  onStatus: (status: string) => void;
  onFailure: (reason: string) => void;
  onReady: () => void;
  preferNative: boolean;
};

function desktopBridge(): NativeVideoSurfaceBridge | undefined {
  return (globalThis as unknown as { desktopBridge?: NativeVideoSurfaceBridge }).desktopBridge;
}

/**
 * Renderer-side half of the native video path. It intentionally has no Electron imports so the
 * panel remains loadable on web; the bridge is available only from the desktop preload script.
 */
export class NativeH265SurfaceController {
  readonly #onStatus: (status: string) => void;
  readonly #onFailure: (reason: string) => void;
  readonly #onReady: () => void;
  readonly #preferNative: boolean;
  #bridge: NativeVideoSurfaceBridge | undefined;
  #sessionId: string | undefined;
  #port: MessagePort | undefined;
  #generation = 0;
  #ready = false;
  #disposed = false;
  #waitingForKeyframe = true;
  #lastLayout: NativeH265SurfaceLayout | undefined;
  #keyframeWaitLogCount = 0;

  public constructor(options: NativeH265SurfaceControllerOptions) {
    this.#onStatus = options.onStatus;
    this.#onFailure = options.onFailure;
    this.#onReady = options.onReady;
    this.#preferNative = options.preferNative;
  }

  public async start(): Promise<boolean> {
    this.#bridge = desktopBridge();
    if (!this.#bridge) {
      return false;
    }
    const capability = await this.#bridge.getNativeVideoSurfaceCapability();
    if (!capability.supported) {
      this.#onFailure(capability.reason ?? "Native H.265 surface is unavailable");
      return false;
    }
    if (!this.#preferNative && capability.preferredBackend === "browser") {
      return false;
    }
    const { sessionId } = await this.#bridge.createNativeVideoSurface();
    if (this.#disposed) {
      await this.#bridge.disposeNativeVideoSurface(sessionId);
      return false;
    }
    const channel = new MessageChannel();
    this.#sessionId = sessionId;
    this.#port = channel.port1;
    this.#port.onmessage = (event: MessageEvent<NativeVideoSurfaceStatusMessage>) => {
      this.#handleStatus(event.data);
    };
    this.#port.start();
    window.postMessage(
      { type: "lichtblick-native-video-surface-port", sessionId, port: channel.port2 },
      "*",
      [channel.port2],
    );
    return true;
  }

  public isActive(): boolean {
    return this.#ready && !this.#disposed;
  }

  public isWaitingForKeyframe(): boolean {
    return this.#waitingForKeyframe;
  }

  public updateLayout(layout: NativeH265SurfaceLayout): void {
    if (!this.#sessionId || !this.#bridge || this.#disposed) {
      return;
    }
    const unchanged =
      this.#lastLayout?.x === layout.x &&
      this.#lastLayout.y === layout.y &&
      this.#lastLayout.width === layout.width &&
      this.#lastLayout.height === layout.height &&
      this.#lastLayout.viewportWidth === layout.viewportWidth &&
      this.#lastLayout.viewportHeight === layout.viewportHeight &&
      this.#lastLayout.visible === layout.visible;
    if (unchanged) {
      return;
    }
    this.#lastLayout = layout;
    void this.#bridge
      .updateNativeVideoSurfaceLayout(this.#sessionId, layout)
      .catch((error: unknown) => {
        this.#fail(error);
      });
  }

  public reset(): void {
    this.#generation += 1;
    this.#waitingForKeyframe = true;
    this.#port?.postMessage({ type: "reset", generation: this.#generation });
  }

  public setPlaying({ playing }: { playing: boolean }): void {
    this.#port?.postMessage({ type: "playing", playing });
  }

  public sendAccessUnit({
    data,
    timestampMicros,
    keyframe,
    hasParameterSets,
  }: {
    data: Uint8Array;
    timestampMicros: number;
    keyframe: boolean;
    hasParameterSets: boolean;
  }): boolean {
    if (!this.isActive()) {
      this.#bridge?.logToMain?.("[direct-h265] native drop: not active");
      return false;
    }
    if (this.#waitingForKeyframe) {
      if (!keyframe || !hasParameterSets) {
        this.#keyframeWaitLogCount++;
        if (this.#keyframeWaitLogCount <= 5 || this.#keyframeWaitLogCount % 20 === 0) {
          this.#bridge?.logToMain?.("[direct-h265] native drop waiting keyframe", {
            keyframe,
            hasParameterSets,
            bytes: data.byteLength,
            head: Array.from(data.slice(0, 8)),
          });
        }
        return true;
      }
      this.#bridge?.logToMain?.("[direct-h265] native accepted first keyframe", {
        bytes: data.byteLength,
        hasParameterSets,
      });
      this.#waitingForKeyframe = false;
    }
    try {
      // 不 transfer data：经 preload 转发的 MessagePort 上带 transferable 的 postMessage
      // 无法到达主进程（reset/playing 等无 transfer 消息都正常），改为结构化克隆。
      this.#port!.postMessage({
        type: "access-unit",
        generation: this.#generation,
        timestampMicros,
        keyframe,
        hasParameterSets,
        data: data.slice().buffer,
      });
    } catch (error) {
      this.#bridge?.logToMain?.("[direct-h265] postMessage threw", String(error));
      return false;
    }
    return true;
  }

  public dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#port?.postMessage({ type: "close" });
    this.#port?.close();
    const sessionId = this.#sessionId;
    this.#sessionId = undefined;
    if (sessionId && this.#bridge) {
      void this.#bridge.disposeNativeVideoSurface(sessionId);
    }
  }

  #handleStatus(message: NativeVideoSurfaceStatusMessage): void {
    if (this.#disposed) {
      return;
    }
    if (message.type === "ready") {
      this.#ready = true;
      this.#onReady();
      this.#onStatus("Backend: native mpv hardware decode");
      return;
    }
    if (message.type === "waiting-for-keyframe") {
      this.#waitingForKeyframe = true;
      this.#onStatus("Native decoder waiting for a keyframe with VPS/SPS/PPS…");
      return;
    }
    if (message.type === "congested") {
      // 不能在这里 reset：背压说明 mpv 的 stdin 还没消化完，reset 会让主进程丢弃
      // 后续关键帧，形成 congested→reset→等关键帧→再 congested 的循环（generation 疯涨）。
      // 保持原状，等 mpv 排空缓冲后由主进程继续写。
      this.#onStatus("Native decoder congested; waiting for mpv to drain…");
      return;
    }
    if (message.type === "error") {
      this.#fail(new Error(message.message));
    }
  }

  #fail(error: unknown): void {
    if (this.#disposed) {
      return;
    }
    this.#ready = false;
    this.#onFailure(error instanceof Error ? error.message : String(error));
  }
}
