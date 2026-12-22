// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// Events that are forwarded from the main process
// 本文件实现 types 相关能力，是当前目录中的具体模块实现。

export type ForwardedMenuEvent =
  | "open"
  | "open-file"
  | "open-connection"
  | "open-demo"
  | "open-help-about"
  | "open-help-docs"
  | "open-help-general";

export type ForwardedWindowEvent =
  | "enter-full-screen"
  | "leave-full-screen"
  | "maximize"
  | "unmaximize";

/** Registering an event listener returns a function that will un-register the listener */
export type UnregisterFn = () => void;

export type AIControlRendererRequest = {
  requestId: string;
  request: {
    path: string;
    payload?: Record<string, unknown>;
  };
};

interface NativeMenuBridge {
  /**
   * Events from the native window are available in the main process but not the renderer, so we
   * forward them through the bridge.
   *
   * Return a function to remove the registered event handler.
   *
   * NOTE: We use an unregister function return value because the preload <-> renderer bridge
   * intercepts the function. This changes the reference value of the _handler_ function and breaks
   * the conventional event emitter API of using `.off(event, handler)` to unregister an event
   * handler since the handler function that renderer would provided will get wrapped and won't
   * resolve to the same instance as the one in the `.on` call.
   *
   * https://www.electronjs.org/docs/latest/api/context-bridge#parameter--error--return-type-support
   */
  addIpcEventListener(eventName: ForwardedMenuEvent, handler: () => void): UnregisterFn;
}

// Items suitable for storage
type StorageContent = string | Uint8Array;

interface Storage {
  // list items in the datastore
  list(datastore: string): Promise<string[]>;
  // get all the items in the datastore
  all(datastore: string): Promise<StorageContent[]>;
  // get a single item from the datastore
  get(
    datastore: string,
    key: string,
    options?: { encoding: undefined },
  ): Promise<Uint8Array | undefined>;
  get(datastore: string, key: string, options: { encoding: "utf8" }): Promise<string | undefined>;
  // put a single item into the datastore
  // This will replace any existing item with the same key
  put(datastore: string, key: string, value: StorageContent): Promise<void>;
  // remove an item from the datastore
  delete(datastore: string, key: string): Promise<void>;
}

type DesktopExtension = {
  id: string;
  packageJson: unknown;
  directory: string;
  readme: string;
  changelog: string;
};

type DesktopLayout = {
  layoutJson: unknown;
  from: string;
};

export type CLIFlags = Readonly<Record<string, string>>;

export type LoadedExtension = {
  buffer?: Uint8Array;
  raw: string;
};

export type NativeVideoDecoderConfig = {
  codec: "h265";
  codedWidth: number;
  codedHeight: number;
  /** Optional decoded output width cap; defaults to 320. */
  maxWidth?: number;
};

/** Messages transferred over the native H.265 frame MessagePort. */
export type NativeVideoFramePortMessage =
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

/** DOM message used to transfer the renderer-owned frame port to preload. */
export const NATIVE_H265_FRAME_PORT_MESSAGE = "lichtblick-native-h265-frame-port";

export type NativeVideoSurfaceCapability = {
  supported: boolean;
  preferredBackend?: "native" | "browser";
  reason?: string;
};

export type NativeVideoSurfaceLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
  visible: boolean;
};

export type NativeVideoSurfaceSession = {
  sessionId: string;
};

export type NativeVideoSurfacePortMessage =
  | {
      type: "access-unit";
      generation: number;
      timestampMicros: number;
      keyframe: boolean;
      hasParameterSets: boolean;
      data: ArrayBuffer;
    }
  | { type: "reset"; generation: number }
  | { type: "playing"; playing: boolean }
  | { type: "close" };

export type NativeVideoSurfaceStatusMessage =
  | { type: "ready"; backend: "mpv" }
  | { type: "waiting-for-keyframe"; reason: string }
  | { type: "congested" }
  | { type: "error"; message: string }
  | { type: "stats"; droppedAccessUnits: number };

/** DOM message used to transfer the renderer-owned native surface port to preload. */
export const NATIVE_VIDEO_SURFACE_PORT_MESSAGE = "lichtblick-native-video-surface-port";

interface Desktop {
  /** https://www.electronjs.org/docs/tutorial/represented-file */
  setRepresentedFilename(path: string | undefined): Promise<void>;

  addIpcEventListener(eventName: ForwardedWindowEvent, handler: () => void): UnregisterFn;

  addAIControlRequestListener(
    handler: (request: AIControlRendererRequest) => void,
  ): UnregisterFn;

  sendAIControlResponse(requestId: string, response: unknown): void;

  /**
   * Notify the app that the color scheme setting has changed and the native theme may need to be
   * updated.
   */
  updateNativeColorScheme(): Promise<void>;

  // Get an array of deep links provided on app launch
  getDeepLinks: () => string[];

  // Reset the deep links. After reset, `getDeepLinks` will return an empty array.
  resetDeepLinks: () => void;

  // Get an array of available extensions and parsed package.json files
  getExtensions: () => Promise<DesktopExtension[]>;

  // Load the source code for an extension
  loadExtension: (id: string) => Promise<LoadedExtension>;

  // Fetch default layouts from local folder
  fetchLayouts: () => Promise<DesktopLayout[]>;

  // Install a Lichtblick extension (.foxe file) locally. The extension id is returned
  installExtension: (foxeFileData: Uint8Array) => Promise<DesktopExtension>;

  // Uninstall an extension. Returns true if the extension was found and uninstalled, or false if it
  // was not found (i.e. already uninstalled)
  uninstallExtension: (id: string) => Promise<boolean>;

  // Get CLI flags passed when the app was launched
  getCLIFlags: () => Promise<CLIFlags>;

  /** Handle a double-click on the custom title bar */
  handleTitleBarDoubleClick(): void;

  createNativeVideoDecoder(config: NativeVideoDecoderConfig): Promise<string>;
  decodeNativeVideoFrame(sessionId: string, data: Uint8Array, requestId: number): Promise<boolean>;
  disposeNativeVideoDecoder(sessionId: string): Promise<void>;

  getNativeVideoSurfaceCapability(): Promise<NativeVideoSurfaceCapability>;
  createNativeVideoSurface(): Promise<NativeVideoSurfaceSession>;
  updateNativeVideoSurfaceLayout(
    sessionId: string,
    layout: NativeVideoSurfaceLayout,
  ): Promise<void>;
  disposeNativeVideoSurface(sessionId: string): Promise<void>;

  /** Forward renderer-side diagnostics (e.g. DirectH265Video panel) into the main process log. */
  logToMain(...args: unknown[]): void;

  isMaximized(): boolean;
  minimizeWindow(): void;
  maximizeWindow(): void;
  unmaximizeWindow(): void;
  closeWindow(): void;
  reloadWindow(): void;

  /** Notify the app that the language setting has been changed */
  updateLanguage(): void;
}

export type { Desktop, DesktopExtension, DesktopLayout, NativeMenuBridge, Storage, StorageContent };
