// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { ChildProcessWithoutNullStreams, spawn, spawnSync } from "child_process";
import { randomUUID } from "crypto";
import { BrowserWindow, IpcMain, IpcMainEvent, MessagePortMain } from "electron";
import fs from "fs";
import os from "os";
import path from "path";

import Logger from "@lichtblick/log";

import {
  NativeVideoSurfaceCapability,
  NativeVideoSurfaceLayout,
  NativeVideoSurfacePortMessage,
  NativeVideoSurfaceStatusMessage,
} from "../../common/types";

const log = Logger.getLogger(__filename);
const MAX_ACCESS_UNIT_BYTES = 16 * 1024 * 1024;
const MAX_SURFACE_SIZE = 16_384;
const MAX_MPV_STDERR_CHARS = 16 * 1024;
const MAX_MPV_EXIT_DIAGNOSTIC_CHARS = 2_048;
const MPV_SHUTDOWN_TIMEOUT_MS = 1_000;

type NativeVideoBackend = "native" | "browser";

type NativeVideoSurfaceSession = {
  ownerContentsId: number;
  parent: BrowserWindow;
  surfaceWindow: BrowserWindow;
  mpv: ChildProcessWithoutNullStreams;
  port?: MessagePortMain;
  awaitingKeyframe: boolean;
  generation: number;
  droppedAccessUnits: number;
  mpvStderr: string;
  videoDataReceived: boolean;
  lastSurfaceOffset?: { x: number; y: number };
  lastLayoutVisible: boolean;
  detachParentListeners: () => void;
};

type IpcOwnerEvent = Pick<IpcMainEvent, "sender">;

function isExecutable(filePath: string): boolean {
  try {
    fs.accessSync(filePath, fs.constants.R_OK | fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolveMpvPath(): string | undefined {
  const override = process.env["LICHTBLICK_MPV_PATH"]?.trim();
  if (override) {
    return isExecutable(override) ? override : undefined;
  }

  const executableName = process.platform === "win32" ? "mpv.exe" : "mpv";
  const userRuntime =
    process.platform === "linux"
      ? path.join(os.homedir(), ".local", "share", "Dviz", "mpv", "usr", "bin", executableName)
      : undefined;
  const candidates = [
    userRuntime,
    "/usr/bin/mpv",
    "/usr/local/bin/mpv",
    ...(process.env.PATH ?? "")
      .split(path.delimiter)
      .map((entry) => path.join(entry, executableName)),
  ].filter((candidate): candidate is string => candidate != undefined);
  return candidates.find(isExecutable);
}

function resolveHwdec(): string {
  // 现场诊断覆盖：直接透传给 --hwdec（非法值会让 mpv 退出并在面板报错，可接受）。
  const override = process.env["LICHTBLICK_MPV_HWDEC"]?.trim();
  if (override) {
    return override;
  }
  // NVIDIA 专有驱动加载后（nouveau 不会创建该文件）改走 NVDEC，完全绕开 Intel
  // VA-API 栈的 DRM modifier 导入与 iHD VPP 兼容坑。选 copy 变体：混合 GPU 机器
  // （NVIDIA 解码、Intel/AMD 出显示）上零拷贝 CUDA-Vulkan interop 不可用，copy
  // 路径与解码/渲染设备解耦；纯 NVIDIA 机器可用 LICHTBLICK_MPV_HWDEC=nvdec 省掉回拷。
  try {
    fs.accessSync("/proc/driver/nvidia/version");
    return "nvdec-copy";
  } catch {
    return "vaapi-copy";
  }
}

const MPV_HWDEC = resolveHwdec();

function resolveVideoOutput(): "gpu-next" | "gpu" {
  const mpvPath = resolveMpvPath();
  if (!mpvPath) {
    return "gpu-next";
  }
  try {
    const result = spawnSync(mpvPath, ["--vo=help"], {
      encoding: "utf8",
      timeout: 3000,
      windowsHide: true,
    });
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
    return /(^|\s)gpu-next(\s|$)/m.test(output) ? "gpu-next" : "gpu";
  } catch {
    return "gpu";
  }
}

const MPV_VIDEO_OUTPUT = resolveVideoOutput();

function hasDiscreteGpu(): boolean {
  if (process.platform !== "linux") {
    return false;
  }
  try {
    return fs
      .readdirSync("/dev/dri")
      .filter((entry) => /^renderD\d+$/.test(entry))
      .some((entry) => {
        const renderNode = `/dev/dri/${entry}`;
        try {
          fs.accessSync(renderNode, fs.constants.R_OK | fs.constants.W_OK);
          const devicePath = `/sys/class/drm/${entry}/device`;
          const vendor = fs.readFileSync(`${devicePath}/vendor`, "utf8").trim();
          if (vendor === "0x10de") {
            return true;
          }
          if (vendor !== "0x1002") {
            return false;
          }
          // On hybrid AMD systems the non-boot VGA adapter is the discrete GPU.
          // If boot_vga is unavailable, stay conservative and keep browser VA-API.
          return fs.readFileSync(`${devicePath}/boot_vga`, "utf8").trim() !== "1";
        } catch {
          return false;
        }
      });
  } catch {
    return false;
  }
}

function capability(): NativeVideoSurfaceCapability {
  if (process.platform !== "linux") {
    return {
      supported: false,
      reason: "Native H.265 surface is currently implemented for Linux X11/XWayland only",
    };
  }
  const hasX11Session =
    process.env["XDG_SESSION_TYPE"] === "x11" ||
    process.env["LICHTBLICK_NATIVE_VIDEO_X11"] === "1" ||
    (process.env["DISPLAY"] != undefined && process.env["WAYLAND_DISPLAY"] == undefined);
  if (!hasX11Session || !process.env.DISPLAY) {
    return {
      supported: false,
      reason: "Native H.265 surface requires an X11 desktop session or Wayland with XWayland",
    };
  }
  if (!resolveMpvPath()) {
    return {
      supported: false,
      reason:
        "mpv executable was not found (install mpv with the system package manager or set LICHTBLICK_MPV_PATH)",
    };
  }
  const preferredBackend: NativeVideoBackend = hasDiscreteGpu() ? "native" : "browser";
  log.info(`Native H.265 auto backend preference: ${preferredBackend}`);
  return { supported: true, preferredBackend };
}

function isValidLayout(layout: NativeVideoSurfaceLayout): boolean {
  return (
    Number.isFinite(layout.x) &&
    Number.isFinite(layout.y) &&
    Number.isFinite(layout.width) &&
    Number.isFinite(layout.height) &&
    Number.isFinite(layout.viewportWidth) &&
    Number.isFinite(layout.viewportHeight) &&
    layout.width >= 1 &&
    layout.height >= 1 &&
    layout.viewportWidth >= 1 &&
    layout.viewportHeight >= 1 &&
    layout.width <= MAX_SURFACE_SIZE &&
    layout.height <= MAX_SURFACE_SIZE
  );
}

function x11WindowId(surfaceWindow: BrowserWindow): string {
  const handle = surfaceWindow.getNativeWindowHandle();
  if (handle.byteLength < 4) {
    throw new Error("Electron did not expose an X11 Window handle");
  }
  return String(handle.readUInt32LE(0));
}

function status(
  session: NativeVideoSurfaceSession,
  message: NativeVideoSurfaceStatusMessage,
): void {
  session.port?.postMessage(message);
}

/**
 * Owns the native child windows and mpv processes. Renderer content only supplies bounds and
 * compressed H.265 access units through a MessagePort; it never receives a native window handle.
 */
export class NativeVideoSurfaceManager {
  readonly #sessions = new Map<string, NativeVideoSurfaceSession>();

  public registerIpc(ipc: IpcMain): void {
    ipc.handle("native-video-surface-capability", () => capability());
    ipc.handle("native-video-surface-create", (event) => this.#create(event));
    ipc.handle("native-video-surface-layout", (event, sessionId: unknown, layout: unknown) => {
      this.#updateLayout(event, sessionId, layout);
    });
    ipc.handle("native-video-surface-dispose", (event, sessionId: unknown) => {
      this.#disposeForOwner(event, sessionId);
    });
    ipc.on("native-video-surface-port", (event, sessionId: unknown) => {
      const port = event.ports[0];
      if (typeof sessionId !== "string" || !port) {
        return;
      }
      this.#attachPort(event, sessionId, port);
    });
    ipc.on("native-video-surface-log", (_event, args: unknown) => {
      log.info("[native-video] renderer:", args);
    });
  }

  public disposeAll(): void {
    for (const sessionId of this.#sessions.keys()) {
      this.#dispose(sessionId);
    }
  }

  #createMpv(surfaceWindow: BrowserWindow): ChildProcessWithoutNullStreams {
    const mpvPath = resolveMpvPath();
    if (!mpvPath) {
      throw new Error("mpv executable was not found");
    }
    // mpv 是独立渲染进程，不经过 Chromium。renderer 只把压缩的 H.265 访问单元交给主进程，
    // 由 mpv 自解码、自渲染到 surface 窗口。因此这里必须剥离 Chromium 为自身 VA-API/合成器
    // 设置的 GPU 选择环境变量（DRI_PRIME、MESA_VK_DEVICE_SELECT 等），让 mpv 用自己探测到
    // 的设备组合。硬解后端由 resolveHwdec() 按驱动状态选择：VA-API 分支下直接用 dmabuf 时
    // ANV 驱动无法导入多平面 modifier 纹理，mpv 会转而走 VA-API 色彩转换，Intel iHD 不支持
    // 该 VPP profile，最终无法输出画面；copy 变体（vaapi-copy/nvdec-copy）仍是硬件解码，
    // 把 nv12 帧回拷系统内存后再由 gpu-next 上传纹理，绕开该类路径。
    const args = [
      "--no-config",
      `--wid=${x11WindowId(surfaceWindow)}`,
      "--force-window=immediate",
      `--vo=${MPV_VIDEO_OUTPUT}`,
      `--hwdec=${MPV_HWDEC}`,
      "--hwdec-codecs=hevc",
      "--profile=low-latency",
      "--untimed",
      "--cache=no",
      "--demuxer-lavf-format=hevc",
      "--no-audio",
      "--osd-level=0",
      "--input-default-bindings=no",
      "--input-vo-keyboard=no",
      "--vd-lavc-threads=0",
      "-",
    ];
    const env = { ...process.env };
    for (const key of [
      // Chromium 为自身 VA-API 解码/合成锁定的 GPU 变量；对独立进程 mpv 无效且会干扰其
      // 设备选择，spawn 时移除。
      "DRI_PRIME",
      "MESA_VK_DEVICE_SELECT",
      "MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE",
      "VK_DRIVER_FILES",
      "__NV_PRIME_RENDER_OFFLOAD",
      "__GLX_VENDOR_LIBRARY_NAME",
      "__EGL_VENDOR_LIBRARY_FILENAMES",
    ]) {
      delete env[key];
    }
    // The packaged launcher preloads Electron's ANGLE EGL/GLES libraries so
    // Chromium can create WebGL contexts. Those libraries belong to Electron,
    // not to the independent MPV process. Preserve any other inherited preload.
    const electronRuntimeDir = path.dirname(process.execPath);
    const electronAngleLibraries = new Set([
      path.join(electronRuntimeDir, "libEGL.so"),
      path.join(electronRuntimeDir, "libGLESv2.so"),
    ]);
    const mpvPreload = env["LD_PRELOAD"]
      ?.split(/[:\s]+/)
      .filter((entry) => entry.length > 0 && !electronAngleLibraries.has(entry));
    if (mpvPreload?.length) {
      env["LD_PRELOAD"] = mpvPreload.join(":");
    } else {
      delete env["LD_PRELOAD"];
    }
    return spawn(mpvPath, args, { stdio: ["pipe", "pipe", "pipe"], env, windowsHide: true });
  }

  #create(event: IpcOwnerEvent): { sessionId: string } {
    const supported = capability();
    if (!supported.supported) {
      throw new Error(supported.reason ?? "Native video surface is unavailable");
    }
    const parent = BrowserWindow.fromWebContents(event.sender);
    if (!parent || parent.isDestroyed()) {
      throw new Error("Could not resolve the owning BrowserWindow");
    }

    // transparent 是几何修正而非视觉效果：Linux X11 上普通 frameless BrowserWindow 自带
    // 每边 10px 的隐形非客户区，真实 X 窗口比 Electron bounds 大 20px（xwininfo 实测，
    // 未映射窗口同样膨胀，与 WM 无关），mpv 会把视频铺满整个窗口导致画面超出 placeholder。
    // transparent:true 的 frameless 窗口走精确几何路径，setBounds 与 X 几何一一对应。
    // 另外不能用 focusable:false：Electron 在 Linux 上会让该窗口脱离 WM 管理（永远置顶于
    // 所有工作区、其他软件无法遮挡、父窗口最小化时也不隐藏）。改为可聚焦 + 鼠标穿透 +
    // showInactive，点击不会抢焦点，层级交给 WM 按普通 transient 子窗口处理。
    const surfaceWindow = new BrowserWindow({
      parent,
      backgroundColor: "#00000000",
      transparent: true,
      frame: false,
      hasShadow: false,
      minimizable: false,
      resizable: false,
      show: false,
      skipTaskbar: true,
      titleBarStyle: "hidden",
      webPreferences: { sandbox: true },
    });
    surfaceWindow.setMenuBarVisibility(false);
    surfaceWindow.setIgnoreMouseEvents(true);
    // mpv 启动前先把 surface 窗口 map 出来并给一个非零尺寸：show:false 创建的 X 窗口
    // 未 map（尺寸为 0），mpv 用 --wid 直接在上面建 Vulkan swapchain，尺寸 0 时
    // presentation 失败，表现为黑屏（手动 resize 后才出图）。先放到屏幕外显示，
    // 之后 updateLayout 会把它移到 placeholder 位置并控制可见性。
    surfaceWindow.setBounds({ x: -32000, y: -32000, width: 320, height: 240 });
    surfaceWindow.showInactive();
    const mpv = this.#createMpv(surfaceWindow);
    const sessionId = randomUUID();
    // transient 子窗口不保证跟随父窗口最小化/隐藏（GNOME/mutter 下 transparent 窗口不会
    // 被自动收起），主进程显式同步可见性。按事件而非查询父窗口状态行动：minimize 事件
    // 触发时 isMinimized() 可能尚未翻转，轮询状态会漏掉隐藏。
    const hideWithParent = (): void => {
      if (!session.surfaceWindow.isDestroyed()) {
        session.surfaceWindow.hide();
      }
    };
    const showWithParent = (): void => {
      if (
        !session.surfaceWindow.isDestroyed() &&
        session.lastLayoutVisible &&
        session.videoDataReceived &&
        !session.surfaceWindow.isVisible()
      ) {
        session.surfaceWindow.showInactive();
      }
    };
    const moveWithParent = (): void => {
      if (session.surfaceWindow.isDestroyed()) {
        return;
      }
      const nextParentBounds = session.parent.getContentBounds();
      const surfaceOffset = session.lastSurfaceOffset;
      if (!surfaceOffset) {
        return;
      }
      session.surfaceWindow.setPosition(
        nextParentBounds.x + surfaceOffset.x,
        nextParentBounds.y + surfaceOffset.y,
      );
    };
    const session: NativeVideoSurfaceSession = {
      ownerContentsId: event.sender.id,
      parent,
      surfaceWindow,
      mpv,
      awaitingKeyframe: true,
      generation: 0,
      droppedAccessUnits: 0,
      mpvStderr: "",
      videoDataReceived: false,
      lastLayoutVisible: false,
      detachParentListeners: () => {
        parent.removeListener("minimize", hideWithParent);
        parent.removeListener("hide", hideWithParent);
        parent.removeListener("restore", showWithParent);
        parent.removeListener("show", showWithParent);
        parent.removeListener("move", moveWithParent);
      },
    };
    this.#sessions.set(sessionId, session);

    // MPV can close stdin before Node has emitted the child "exit" event.
    // EPIPE is emitted asynchronously by the writable stream, so an MPV
    // process error listener alone cannot prevent a main-process exception.
    mpv.stdin.on("error", (error: Error) => this.#handleMpvInputError(sessionId, error));

    surfaceWindow.once("closed", () => {
      this.#dispose(sessionId);
    });
    parent.once("closed", () => {
      this.#dispose(sessionId);
    });
    parent.on("minimize", hideWithParent);
    parent.on("hide", hideWithParent);
    parent.on("restore", showWithParent);
    parent.on("show", showWithParent);
    parent.on("move", moveWithParent);
    mpv.once("exit", (code, signal) => {
      if (!this.#sessions.has(sessionId)) {
        return;
      }
      const exitCode = code ?? "unknown";
      const signalDetail = signal != undefined ? `, ${signal}` : "";
      if (code === 0 && signal == undefined) {
        log.info(`[native-video] session ${sessionId} mpv exited normally`);
        this.#dispose(sessionId);
        return;
      }
      const diagnostic = session.mpvStderr.trim();
      const diagnosticDetail =
        diagnostic.length > 0 ? `: ${diagnostic.slice(-MAX_MPV_EXIT_DIAGNOSTIC_CHARS)}` : "";
      const message = `mpv exited (${exitCode}${signalDetail})${diagnosticDetail}`;
      log.warn(`[native-video] ${message}`);
      status(session, { type: "error", message });
      this.#dispose(sessionId);
    });
    mpv.once("error", (error) => {
      if (!this.#sessions.has(sessionId)) {
        return;
      }
      const message = `mpv process error: ${error.message}`;
      log.warn(`[native-video] ${message}`);
      status(session, { type: "error", message });
      this.#dispose(sessionId);
    });
    mpv.stderr.on("data", (chunk: Buffer) => {
      const output = chunk.toString();
      session.mpvStderr = `${session.mpvStderr}${output}`.slice(-MAX_MPV_STDERR_CHARS);
      const debugOutput = output.trim();
      if (debugOutput) {
        log.debug(`[native-video] mpv ${debugOutput}`);
      }
    });
    return { sessionId };
  }

  #sessionFor(event: IpcOwnerEvent, sessionId: unknown): NativeVideoSurfaceSession | undefined {
    if (typeof sessionId !== "string") {
      return undefined;
    }
    const session = this.#sessions.get(sessionId);
    return session?.ownerContentsId === event.sender.id ? session : undefined;
  }

  #updateLayout(event: IpcOwnerEvent, sessionId: unknown, layout: unknown): void {
    const session = this.#sessionFor(event, sessionId);
    if (session == undefined || typeof layout !== "object" || layout == undefined) {
      return;
    }
    const nextLayout = layout as NativeVideoSurfaceLayout;
    if (!isValidLayout(nextLayout) || session.surfaceWindow.isDestroyed()) {
      return;
    }
    this.#applyLayout(session, nextLayout);
  }

  #applyLayout(session: NativeVideoSurfaceSession, layout: NativeVideoSurfaceLayout): void {
    if (session.surfaceWindow.isDestroyed()) {
      return;
    }
    const contentBounds = session.parent.getContentBounds();
    const scaleX = contentBounds.width / layout.viewportWidth;
    const scaleY = contentBounds.height / layout.viewportHeight;
    const offsetX = Math.round(layout.x * scaleX);
    const offsetY = Math.round(layout.y * scaleY);
    session.lastSurfaceOffset = { x: offsetX, y: offsetY };
    session.lastLayoutVisible = layout.visible;
    session.surfaceWindow.setBounds({
      x: contentBounds.x + offsetX,
      y: contentBounds.y + offsetY,
      width: Math.round(layout.width * scaleX),
      height: Math.round(layout.height * scaleY),
    });
    if (layout.visible && !session.surfaceWindow.isVisible()) {
      // 只有会话收到过可渲染的访问单元后才显示 surface，否则保持隐藏。
      // 空数据的黑块会盖住面板 UI（status 文字），让用户误以为"有画面/卡死"。
      if (session.videoDataReceived) {
        session.surfaceWindow.showInactive();
      }
    } else if (!layout.visible && session.surfaceWindow.isVisible()) {
      session.surfaceWindow.hide();
    }
  }

  #attachPort(event: IpcMainEvent, sessionId: string, port: MessagePortMain): void {
    const session = this.#sessionFor(event, sessionId);
    if (!session) {
      port.close();
      return;
    }
    session.port?.close();
    session.port = port;
    port.on("message", (messageEvent) => {
      this.#handlePortMessage(sessionId, messageEvent.data as unknown);
    });
    port.start();
    log.info(`[native-video] session ${sessionId} port attached`);
    status(session, { type: "ready", backend: "mpv" });
  }

  #handlePortMessage(sessionId: string, message: unknown): void {
    const session = this.#sessions.get(sessionId);
    if (session == undefined || message == undefined || typeof message !== "object") {
      return;
    }
    const portMessage = message as NativeVideoSurfacePortMessage;
    if (portMessage.type === "close") {
      this.#dispose(sessionId);
      return;
    }
    if (portMessage.type === "playing") {
      log.info(
        `[native-video] session ${sessionId} playing=${!!(portMessage as { playing?: boolean }).playing}`,
      );
      return;
    }
    if (portMessage.type === "reset") {
      if (
        !Number.isInteger(portMessage.generation) ||
        portMessage.generation < session.generation
      ) {
        return;
      }
      log.info(`[native-video] session ${sessionId} reset to generation ${portMessage.generation}`);
      session.generation = portMessage.generation;
      session.awaitingKeyframe = true;
      return;
    }
    if (
      !Number.isInteger(portMessage.generation) ||
      portMessage.generation !== session.generation ||
      !(portMessage.data instanceof ArrayBuffer) ||
      portMessage.data.byteLength === 0 ||
      portMessage.data.byteLength > MAX_ACCESS_UNIT_BYTES
    ) {
      return;
    }
    if (session.awaitingKeyframe) {
      if (!portMessage.keyframe || !portMessage.hasParameterSets) {
        session.droppedAccessUnits++;
        if (session.droppedAccessUnits <= 5 || session.droppedAccessUnits % 60 === 0) {
          log.info(
            `[native-video] session ${sessionId} drop while awaiting keyframe ` +
              `(keyframe=${portMessage.keyframe} ps=${portMessage.hasParameterSets} ` +
              `bytes=${portMessage.data.byteLength} dropped=${session.droppedAccessUnits})`,
          );
        }
        status(session, {
          type: "waiting-for-keyframe",
          reason: "native decoder requires a keyframe carrying VPS/SPS/PPS",
        });
        return;
      }
      session.awaitingKeyframe = false;
      log.info(`[native-video] session ${sessionId} accepted first keyframe`);
    }
    // 直接写入 mpv，不把 stdin.write() 的返回值当作拥塞信号：它基于 Node 的
    // highWaterMark（16KB），4K 高码流单帧可能超过 1MB，写大帧总是返回 false。
    // 此前该误判导致关键帧被丢、videoDataReceived 永不置位、surface 永不出图。
    if (session.mpv.stdin.destroyed || session.mpv.stdin.writableEnded) {
      this.#handleMpvInputError(sessionId, new Error("mpv stdin is already closed"));
      return;
    }
    try {
      session.mpv.stdin.write(Buffer.from(portMessage.data), (error) => {
        if (error) {
          this.#handleMpvInputError(sessionId, error);
        }
      });
    } catch (error) {
      this.#handleMpvInputError(
        sessionId,
        error instanceof Error ? error : new Error(String(error)),
      );
      return;
    }
    if (!session.videoDataReceived) {
      session.videoDataReceived = true;
      log.info(`[native-video] session ${sessionId} first access unit written to mpv stdin`);
    }
  }

  #disposeForOwner(event: IpcOwnerEvent, sessionId: unknown): void {
    const session = this.#sessionFor(event, sessionId);
    if (session && typeof sessionId === "string") {
      this.#dispose(sessionId);
    }
  }

  #handleMpvInputError(sessionId: string, error: Error): void {
    const session = this.#sessions.get(sessionId);
    if (!session) {
      return;
    }
    const diagnostic = session.mpvStderr.trim();
    const diagnosticDetail =
      diagnostic.length > 0 ? `: ${diagnostic.slice(-MAX_MPV_EXIT_DIAGNOSTIC_CHARS)}` : "";
    const message = `mpv input pipe failed (${error.message})${diagnosticDetail}`;
    log.warn(`[native-video] session ${sessionId} ${message}`);
    status(session, { type: "error", message });
    this.#dispose(sessionId);
  }

  #dispose(sessionId: string): void {
    const session = this.#sessions.get(sessionId);
    if (!session) {
      return;
    }
    this.#sessions.delete(sessionId);
    if (!session.parent.isDestroyed()) {
      session.detachParentListeners();
    }
    session.port?.close();
    const destroySurface = (): void => {
      if (!session.surfaceWindow.isDestroyed()) {
        session.surfaceWindow.destroy();
      }
    };
    const mpvExited = session.mpv.exitCode != undefined || session.mpv.signalCode != undefined;
    if (!mpvExited) {
      try {
        session.mpv.stdin.end();
      } catch {
        // stdin may already be closed while mpv is exiting.
      }
      const forceKillTimer = setTimeout(() => {
        if (session.mpv.exitCode == undefined && session.mpv.signalCode == undefined) {
          session.mpv.kill("SIGKILL");
        }
        destroySurface();
      }, MPV_SHUTDOWN_TIMEOUT_MS);
      forceKillTimer.unref();
      session.mpv.once("exit", () => {
        clearTimeout(forceKillTimer);
        destroySurface();
      });
      session.mpv.kill("SIGTERM");
    } else {
      destroySurface();
    }
  }
}
