// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  protocol,
  session,
} from "electron";
import fs from "fs";
import type { Server as HttpServer } from "http";

import Logger from "@lichtblick/log";
import { AppSetting } from "@lichtblick/suite-base/src/AppSetting";
import {
  DEFAULT_LANGUAGE,
  Language,
  initI18n,
  sharedI18nObject as i18n,
} from "@lichtblick/suite-base/src/i18n";

import StudioAppUpdater from "./StudioAppUpdater";
import StudioWindow from "./StudioWindow";
import { startAIControlServer } from "./aiControl";
import { createNewWindow } from "./createNewWindow";
import { isFileToOpen } from "./fileUtils";
import getDevModeIcon from "./getDevModeIcon";
import { getFilesToOpen } from "./getFilesToOpen";
import { HELP_DOCS_SCHEME_PRIVILEGES, registerHelpDocsProtocolHandlers } from "./helpDocs";
import injectFilesToOpen from "./injectFilesToOpen";
import installChromeExtensions from "./installChromeExtensions";
import { NativeVideoSurfaceManager } from "./nativeVideo/NativeVideoSurfaceManager";
import { parseCLIFlags } from "./parseCLIFlags";
import {
  ROS_PACKAGE_SCHEME_PRIVILEGES,
  registerRosPackageProtocolHandlers,
} from "./rosPackageResources";
import { getAppSetting } from "./settings";
import {
  LICHTBLICK_PRODUCT_HOMEPAGE,
  LICHTBLICK_PRODUCT_NAME,
  LICHTBLICK_PRODUCT_VERSION,
} from "../common/webpackDefines";

const log = Logger.getLogger(__filename);
const nativeVideoSurfaceManager = new NativeVideoSurfaceManager();

// This overwrite needs to be done here, before the app is ready, otherwise it will not take effect
const homeOverride = process.argv.find((arg) => arg.startsWith("--home-dir="));
if (homeOverride != undefined) {
  app.setPath("home", homeOverride.split("=")[1]!);
}

const remoteDebuggingPort = process.env["ELECTRON_REMOTE_DEBUGGING_PORT"]?.trim();
let aiControlServerStarted = false;
let aiControlServer: HttpServer | undefined;

function updateNativeColorScheme() {
  const colorScheme = getAppSetting<string>(AppSetting.COLOR_SCHEME) ?? "system";
  nativeTheme.themeSource =
    colorScheme === "dark" ? "dark" : colorScheme === "light" ? "light" : "system";
}

function showVaapiUnavailableNotice(): void {
  if (process.env["LICHTBLICK_VAAPI_STATUS"] !== "unavailable") {
    return;
  }
  void dialog.showMessageBox({
    type: "warning",
    title: "Dviz 部分图像硬件解码不可用",
    message: "部分 H.265 图像无法使用 Chromium VA-API 硬件解码。",
    detail:
      "Dviz 仍可以正常启动；该提示只影响 Chromium 中的 H.265 图像硬解和相关播放路径，不影响其他图像格式或 3D 渲染。原生 MPV 播放会根据当前显卡自动选择可用的硬解后端（例如 NVIDIA NVDEC）。如需启用 Chromium VA-API，请确认 /dev/dri/renderD* 权限、vainfo、libva2、libva-drm2 和对应显卡驱动可用。Intel Arrow Lake (8086:7d51) 还需要 intel-media-va-driver >= 24.3.4；重新安装 Dviz 会自动替换旧的私有 runtime。",
  });
}

function resolveHardwareRenderNode(): string | undefined {
  const override = process.env["LICHTBLICK_RENDER_NODE"]?.trim();
  if (process.platform !== "linux") {
    return override;
  }

  try {
    const renderNodes = fs
      .readdirSync("/dev/dri")
      .filter((entry) => /^renderD\d+$/.test(entry))
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
    const discoveredNodes = renderNodes.map((entry) => `/dev/dri/${entry}`);
    const candidates = [override, ...discoveredNodes].filter(
      (candidate, index, values): candidate is string =>
        candidate != undefined && candidate.length > 0 && values.indexOf(candidate) === index,
    );
    const accessibleNodes = candidates.filter((renderNode) => {
      try {
        fs.accessSync(renderNode, fs.constants.R_OK | fs.constants.W_OK);
        return true;
      } catch {
        return false;
      }
    });
    const readGraphicsInfo = (renderNode: string) => {
      const renderNodeName = renderNode.slice(renderNode.lastIndexOf("/") + 1);
      const devicePath = `/sys/class/drm/${renderNodeName}/device`;
      const vendor = fs.readFileSync(`${devicePath}/vendor`, "utf8").trim();
      let bootVga = false;
      try {
        bootVga = fs.readFileSync(`${devicePath}/boot_vga`, "utf8").trim() === "1";
      } catch {
        // Not all DRM drivers expose boot_vga.
      }
      // Prefer discrete NVIDIA/AMD for general GPU rendering, then Intel.
      // The primary display adapter wins ties when boot_vga is available.
      const vendorRank: Record<string, number> = { "0x10de": 40, "0x1002": 30, "0x8086": 20 };
      return { renderNode, vendor, score: (vendorRank[vendor] ?? 0) + (bootVga ? 5 : 0) };
    };
    const graphicsNodes = accessibleNodes.flatMap((renderNode) => {
      try {
        return [readGraphicsInfo(renderNode)];
      } catch {
        return [];
      }
    });
    if (override && graphicsNodes.some((node) => node.renderNode === override)) {
      return override;
    }
    if (process.env["LICHTBLICK_FORCE_INTEL_GPU"] === "1") {
      return graphicsNodes.find((node) => node.vendor === "0x8086")?.renderNode;
    }
    return [...graphicsNodes].sort((left, right) => right.score - left.score)[0]?.renderNode;
  } catch {
    return undefined;
  }
}

function pinLinuxGraphicsDevice(renderNode: string): void {
  const renderNodeName = renderNode.slice(renderNode.lastIndexOf("/") + 1);
  try {
    const devicePath = `/sys/class/drm/${renderNodeName}/device`;
    const vendor = fs.readFileSync(`${devicePath}/vendor`, "utf8").trim().replace(/^0x/, "");
    const device = fs.readFileSync(`${devicePath}/device`, "utf8").trim().replace(/^0x/, "");
    const selector = `${vendor}:${device}!`;

    // On hybrid systems VA-API and the GL/Vulkan compositor must use the same
    // physical adapter. Otherwise Chromium can decode on Intel and import the
    // resulting DMABUF through NVIDIA, which makes the GPU process unstable.
    process.env["DRI_PRIME"] = selector;
    process.env["MESA_VK_DEVICE_SELECT"] = selector;
    process.env["MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE"] = "1";

    if (vendor === "8086") {
      // GLVND may otherwise select NVIDIA before Mesa evaluates DRI_PRIME.
      // Force both the GLX and EGL vendor paths to Mesa, and explicitly turn
      // off NVIDIA PRIME render offload inherited from the desktop session.
      process.env["__NV_PRIME_RENDER_OFFLOAD"] = "0";
      process.env["__GLX_VENDOR_LIBRARY_NAME"] = "mesa";
      const mesaEglVendor = [
        "/usr/share/glvnd/egl_vendor.d/50_mesa.json",
        "/etc/glvnd/egl_vendor.d/50_mesa.json",
      ].find((candidate) => {
        try {
          fs.accessSync(candidate, fs.constants.R_OK);
          return true;
        } catch {
          return false;
        }
      });
      if (mesaEglVendor) {
        process.env["__EGL_VENDOR_LIBRARY_FILENAMES"] = mesaEglVendor;
      }
      const intelVulkanIcd = [
        "/usr/share/vulkan/icd.d/intel_icd.x86_64.json",
        "/usr/share/vulkan/icd.d/intel_icd.i686.json",
      ].find((candidate) => {
        try {
          fs.accessSync(candidate, fs.constants.R_OK);
          return true;
        } catch {
          return false;
        }
      });
      if (intelVulkanIcd) {
        process.env["VK_DRIVER_FILES"] = intelVulkanIcd;
      }
    }
    log.info(`Forcing Linux graphics device to PCI ${selector} via ${renderNode}`);
  } catch (error) {
    log.warn(`Unable to identify graphics device for ${renderNode}`, error);
  }
}

function configureLinuxVaapiRuntime(driver: string | undefined): void {
  if (process.env["LICHTBLICK_DISABLE_PRIVATE_VAAPI"] === "1") {
    log.info("Private VA-API runtime disabled by launcher; using system VA-API libraries");
    return;
  }

  if (
    process.env["LICHTBLICK_VAAPI_STATUS"] !== "private" &&
    process.env["LICHTBLICK_LIBVA_ROOT"] == undefined
  ) {
    log.info("Using the system-selected VA-API driver");
    return;
  }

  if (driver !== "iHD" && driver !== "radeonsi") {
    return;
  }

  const home = process.env["HOME"];
  const configDir = process.env["XDG_CONFIG_HOME"] ?? (home ? `${home}/.config` : undefined);
  const dataDir = process.env["XDG_DATA_HOME"] ?? (home ? `${home}/.local/share` : undefined);
  const roots = [
    process.env["LICHTBLICK_LIBVA_ROOT"],
    process.env["LICHTBLICK_H265_RUNTIME_DIR"],
    configDir ? `${configDir}/lichtblick/chrome-h265-libva-root` : undefined,
    configDir ? `${configDir}/lichtblick/chrome-h265-runtime-root` : undefined,
    dataDir ? `${dataDir}/lichtblick/chrome-h265-runtime` : undefined,
  ];
  const osRelease = (() => {
    try {
      return fs.readFileSync("/etc/os-release", "utf8");
    } catch {
      return "";
    }
  })();
  const version =
    osRelease.match(/^VERSION_ID=(?:"([^"]+)"|([^\n]+))$/m)?.[1] ??
    osRelease.match(/^VERSION_ID=(?:"([^"]+)"|([^\n]+))$/m)?.[2];
  const architecture = process.arch === "x64" ? "amd64" : undefined;
  const candidates = roots.flatMap((root) => {
    if (!root) {
      return [];
    }
    const configuredRoot = (() => {
      try {
        return fs.readFileSync(root, "utf8").trim();
      } catch {
        return root;
      }
    })();
    return [
      configuredRoot,
      ...(version && architecture ? [`${configuredRoot}/ubuntu-${version}-${architecture}`] : []),
    ];
  });

  for (const root of candidates) {
    const libDir = `${root}/lib/x86_64-linux-gnu`;
    const driverDir = `${libDir}/dri`;
    try {
      fs.accessSync(`${driverDir}/${driver}_drv_video.so`, fs.constants.R_OK);
      process.env["LIBVA_DRIVER_NAME"] ??= driver;
      process.env["LIBVA_DRIVERS_PATH"] ??= driverDir;
      const libraryPaths = (process.env["LD_LIBRARY_PATH"] ?? "").split(":").filter(Boolean);
      if (!libraryPaths.includes(libDir)) {
        libraryPaths.unshift(libDir);
      }
      process.env["LD_LIBRARY_PATH"] = libraryPaths.join(":");
      log.info(`Using Linux VA-API runtime ${root} with driver ${driver}`);
      return;
    } catch {
      // Try the next configured or OS-matched runtime.
    }
  }
}

function hasXWaylandDisplay(): boolean {
  const display = process.env["DISPLAY"]?.trim();
  if (!display) {
    return false;
  }

  // Local XWayland displays normally use :N and expose a Unix socket. Remote
  // DISPLAY values cannot be checked from the socket path, so keep the
  // existing DISPLAY as the best available signal for those sessions.
  const localDisplay = /^:(\d+)(?:\.\d+)?$/.exec(display);
  return localDisplay == undefined || fs.existsSync(`/tmp/.X11-unix/X${localDisplay[1]}`);
}

function enableHardwareHevcDecoding(): void {
  const existingFeatures = process.argv
    .find((arg) => arg.startsWith("--enable-features="))
    ?.slice("--enable-features=".length)
    .split(",")
    .filter(Boolean);
  const features = new Set(existingFeatures);
  features.add("PlatformHEVCDecoderSupport");

  if (process.platform === "linux") {
    const renderNode = resolveHardwareRenderNode();
    let renderNodeVendor: string | undefined;
    if (renderNode) {
      try {
        renderNodeVendor = fs
          .readFileSync(
            `/sys/class/drm/${renderNode.slice(renderNode.lastIndexOf("/") + 1)}/device/vendor`,
            "utf8",
          )
          .trim();
      } catch {
        // The system VA-API loader can still select a driver without sysfs access.
      }
    }

    const hasVaapiRenderNode = renderNodeVendor === "0x8086" || renderNodeVendor === "0x1002";
    const chromiumVaapiEnabled = process.env["LICHTBLICK_DISABLE_CHROMIUM_VAAPI"] !== "1";
    if (renderNode && hasVaapiRenderNode && chromiumVaapiEnabled) {
      // Keep the Chromium H.265 flags used by the original browser launcher
      // when a compatible VA-API device is present. NVIDIA uses the native
      // MPV decoder and must not receive these VAAPI device bindings.
      features.add("VaapiIgnoreDriverChecks");
      features.add("AcceleratedVideoDecodeLinuxGL");
      // Enables X11 GBM/native-pixmap initialization. Chromium's
      // OzoneImageBackingFactory is not registered without this preference,
      // so VA-API DMA-BUF frames cannot become WebCodecs VideoFrames.
      app.commandLine.appendSwitch("enable-native-gpu-memory-buffers");
      app.commandLine.appendSwitch("ignore-gpu-blocklist");
      app.commandLine.appendSwitch("render-node-override", renderNode);
      app.commandLine.appendSwitch("hardware-video-device-path", renderNode);
      process.env["LIBVA_DRM_DEVICE"] = renderNode;
      const driver = renderNodeVendor === "0x8086" ? "iHD" : "radeonsi";
      configureLinuxVaapiRuntime(driver);
      pinLinuxGraphicsDevice(renderNode);
      log.info(`Using Linux hardware video render node ${renderNode}`);
    } else if (renderNode && hasVaapiRenderNode) {
      log.info("Chromium VA-API disabled by LICHTBLICK_DISABLE_CHROMIUM_VAAPI=1");
    } else if (renderNode) {
      log.info(
        `Render node ${renderNode} is not an Intel/AMD VA-API device; ` +
          "leaving Chromium VA-API disabled for native MPV playback",
      );
    } else {
      log.warn("No accessible Linux DRM render node found for Electron H.265 hardware decoding");
    }

    const isNativeX11 =
      process.env["XDG_SESSION_TYPE"] === "x11" ||
      (process.env["DISPLAY"] != undefined && process.env["WAYLAND_DISPLAY"] == undefined);
    const isWayland =
      process.env["XDG_SESSION_TYPE"] === "wayland" || process.env["WAYLAND_DISPLAY"] != undefined;
    const forceXWayland =
      !isNativeX11 &&
      isWayland &&
      process.env["LICHTBLICK_FORCE_XWAYLAND"] !== "0" &&
      hasXWaylandDisplay();
    const useX11 = isNativeX11 || forceXWayland;
    if (useX11) {
      if (forceXWayland) {
        // Electron's ozone switch does not change XDG_SESSION_TYPE. Mark the
        // native video capability explicitly so mpv --wid remains available
        // after a Wayland session is moved to XWayland.
        process.env["LICHTBLICK_NATIVE_VIDEO_X11"] = "1";
        log.info(
          `Wayland session has XWayland display ${process.env["DISPLAY"]}; ` +
            "forcing Electron to X11 for native MPV surfaces",
        );
      }
      app.commandLine.appendSwitch("ozone-platform", "x11");
      if (hasVaapiRenderNode) {
        app.commandLine.appendSwitch("use-gl", "angle");
        // Keep this aligned with scripts/install-chrome-h265.sh. On this hybrid
        // Intel/NVIDIA X11 host, ANGLE's gl-egl backend cannot find a usable EGL
        // config; the launch-time Mesa/DRI environment selects Intel instead.
        app.commandLine.appendSwitch("use-angle", "gl");
        app.commandLine.appendSwitch("enable-unsafe-swiftshader");
      } else {
        // NVIDIA-only hosts do not provide the Intel/AMD VA-API device needed
        // by Chromium's H.265 path, but Chromium GPU rendering is still
        // required by the 3D panel. Keep the original X11 ANGLE arguments so
        // WebGL2 stays on the browser GPU path. Native MPV remains a separate
        // process and uses NVDEC for H.265.
        app.commandLine.appendSwitch("use-gl", "angle");
        app.commandLine.appendSwitch("use-angle", "gl");
        log.info("No Intel/AMD VA-API device; keeping Chromium ANGLE GL for 3D and native MPV");
      }
    }

    if (process.env["LICHTBLICK_H265_VERBOSE"] === "1") {
      app.commandLine.appendSwitch("enable-logging", "stderr");
      app.commandLine.appendSwitch("v", "2");
      app.commandLine.appendSwitch(
        "vmodule",
        "media*=4,video*=4,vaapi*=4,*h265*=4,gpu_video_decode_accelerator_factory*=4",
      );
      log.info("Enabled verbose Chromium H.265/VA-API diagnostics");
    }
  }

  app.commandLine.appendSwitch("enable-features", [...features].join(","));
}

async function logHardwareVideoInfo(browserWindow: BrowserWindow): Promise<void> {
  if (process.platform !== "linux") {
    return;
  }

  try {
    const gpuInfo = await app.getGPUInfo("complete");
    const webglInfo: unknown = await browserWindow.webContents.executeJavaScript(`(() => {
      const canvas = document.createElement("canvas");
      const webgl2 = canvas.getContext("webgl2");
      const gl = webgl2 ?? canvas.getContext("webgl");
      if (!gl) {
        return { available: false, webgl2: false };
      }
      const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        available: true,
        webgl2: webgl2 != undefined,
        version: gl.getParameter(gl.VERSION),
        vendor: gl.getParameter(gl.VENDOR),
        renderer: gl.getParameter(gl.RENDERER),
        unmaskedVendor: debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : undefined,
        unmaskedRenderer: debugInfo
          ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
          : undefined,
      };
    })()`);
    const completeGpuInfo = gpuInfo as {
      gpuDevice?: unknown;
      auxAttributes?: unknown;
    };
    log.info(
      `Electron GPU info: ${JSON.stringify({
        featureStatus: app.getGPUFeatureStatus(),
        gpuDevice: completeGpuInfo.gpuDevice,
        auxAttributes: completeGpuInfo.auxAttributes,
        webglInfo,
      })}`,
    );
  } catch (error) {
    log.warn("Unable to query Electron GPU info", error);
  }
}

// Chromium creates the GPU process while Electron is becoming ready. These
// switches and VA-API environment variables must therefore be installed during
// module evaluation, before main() performs any asynchronous initialization.
// Waiting until after initI18n() can leave the GPU process on its default
// configuration even though the renderer later sees a custom Electron binary.
// https://github.com/electron/electron/issues/28422#issuecomment-987504138
app.commandLine.appendSwitch("enable-experimental-web-platform-features");
enableHardwareHevcDecoding();
if (process.platform === "linux") {
  log.info(
    `Chromium GPU startup: ozone=${app.commandLine.getSwitchValue("ozone-platform") || "auto"}, ` +
      `gl=${app.commandLine.getSwitchValue("use-gl") || "auto"}, ` +
      `angle=${app.commandLine.getSwitchValue("use-angle") || "auto"}, ` +
      `renderNode=${process.env["LICHTBLICK_RENDER_NODE"] || "auto"}, ` +
      `vaapiDevice=${process.env["LIBVA_DRM_DEVICE"] || "none"}`,
  );
  app.on("child-process-gone", (_event, details) => {
    if (details.type === "GPU") {
      log.warn(`Chromium GPU process gone: reason=${details.reason}, exitCode=${details.exitCode}`);
    }
  });
}

async function updateLanguage() {
  const storedLanguage = getAppSetting<Language>(AppSetting.LANGUAGE);
  const language = storedLanguage ?? DEFAULT_LANGUAGE;
  log.info(`Loaded language from settings: ${storedLanguage}, using: ${language}`);
  await i18n.changeLanguage(language);
  log.info(`Set language: ${i18n.language}`);
}

// main() 是 Electron 主进程总入口。
// 它负责所有“必须在应用壳层解决”的问题：单实例、深链、文件打开、协议、窗口生命周期、
// 原生主题/语言同步，以及把这些平台事件转发给后续的渲染进程应用。
export async function main(): Promise<void> {
  await initI18n({
    context: "electron-main",
    initialLanguage: getAppSetting<Language>(AppSetting.LANGUAGE) ?? DEFAULT_LANGUAGE,
  });
  await updateLanguage();

  // Allow integration tests to override the userData directory
  const userDataOverride = process.argv.find((arg) => arg.startsWith("--user-data-dir="));
  if (userDataOverride != undefined) {
    app.setPath("userData", userDataOverride.split("=")[1]!);
  }

  if (
    remoteDebuggingPort &&
    !process.argv.some((arg) => arg.startsWith("--remote-debugging-port="))
  ) {
    app.commandLine.appendSwitch("remote-debugging-port", remoteDebuggingPort);
  }

  // https://github.com/electron/electron/issues/46538#issuecomment-2808806722
  app.commandLine.appendSwitch("gtk-version", "3");

  const start = Date.now();
  log.info(`${LICHTBLICK_PRODUCT_NAME} ${LICHTBLICK_PRODUCT_VERSION}`);

  const isProduction = process.env.NODE_ENV === "production";

  if ((app as Partial<typeof app>).dock != undefined) {
    const appIcon = getDevModeIcon();
    if (app.dock && appIcon) {
      app.dock.setIcon(appIcon);
    }
  }

  // Suppress Electron Security Warning in development
  // See the comment for the webSecurity setting on browser window
  process.env["ELECTRON_DISABLE_SECURITY_WARNINGS"] = isProduction ? "false" : "true";

  // Handle creating/removing shortcuts on Windows when installing/uninstalling.

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  if (require("electron-squirrel-startup") as boolean) {
    app.quit();
    return;
  }

  // Check if --force-multiple-windows` is set
  const forceMultipleWindows = process.argv.some((arg) => arg === "--force-multiple-windows");

  // If another instance of the app is already open, this call triggers the "second-instance" event
  // in the original instance and returns false.
  // In case of forcing multiple instances, we will open a new window and inject the files and deep links manually.
  if (!app.requestSingleInstanceLock()) {
    if (forceMultipleWindows) {
      log.info(
        `An instance of ${LICHTBLICK_PRODUCT_NAME} is already running. Forcing a new window to run in this instance.`,
      );
    } else {
      log.info(`Another instance of ${LICHTBLICK_PRODUCT_NAME} is already running. Quitting.`);
      app.quit();
    }
    return;
  }

  if (!aiControlServerStarted) {
    aiControlServer = startAIControlServer();
    aiControlServerStarted = true;
  }

  // Forward urls/files opened in a second instance to our default handlers so it's as if we opened them with this instance.
  // In case of forcing multiple instances, we will open a new window and inject the files and deep links manually.
  app.on("second-instance", (_ev, argv, _workingDirectory) => {
    log.debug("Received arguments from second app instance:", argv);

    if (forceMultipleWindows) {
      log.debug("second-instance: Forcing a new window to run in this instance.");
      createNewWindow(argv);
      return;
    }

    // Bring the app to the front
    const someWindow = BrowserWindow.getAllWindows()[0];
    if (someWindow) {
      // A desktop launcher click can arrive while the existing window is
      // minimized or hidden. Restore/show it explicitly before focusing so
      // the second instance does not look like a no-op.
      if (someWindow.isMinimized()) {
        someWindow.restore();
      }
      if (!someWindow.isVisible()) {
        someWindow.show();
      }
      someWindow.moveTop();
      someWindow.focus();
      app.focus({ steal: true });
    }

    const deepLinks = argv.slice(1).filter((arg) => arg.startsWith("lichtblick://"));
    for (const link of deepLinks) {
      app.emit("open-url", { preventDefault() {} }, link);
    }

    const files = argv
      .slice(1)
      .filter((arg) => !arg.startsWith("--")) // Filter out flags
      .filter((arg) => isFileToOpen(arg));
    for (const file of files) {
      app.emit("open-file", { preventDefault() {} }, file);
    }

    // When being asked to open a second instance with no files or deep links then open a blank new
    // window.
    if (files.length === 0 && deepLinks.length === 0) {
      log.debug("second-instance: No files or deeplinks. Opening a new window.");
      new StudioWindow().load();
    }
  });

  if (!app.isDefaultProtocolClient("foxglove")) {
    if (!app.setAsDefaultProtocolClient("foxglove")) {
      log.warn("Could not set app as handler for lichtblick://");
    }
  }

  const filesToOpen = getFilesToOpen(process.argv);

  // indicates the preloader has setup the file input used to inject which files to open
  let preloaderFileInputIsReady = false;

  // This handles user dropping files on the dock icon or double clicking a file when the app
  // is already open.
  //
  // The open-file handler registered earlier will handle adding the file to filesToOpen
  app.on("open-file", async (_ev, filePath) => {
    log.debug("open-file handler", filePath);
    filesToOpen.push(filePath);

    if (preloaderFileInputIsReady) {
      const focusedWindow = BrowserWindow.getFocusedWindow();
      if (focusedWindow) {
        await injectFilesToOpen(focusedWindow.webContents.debugger, filesToOpen);
      } else {
        // On MacOS the user may have closed all the windows so we need to open a new window
        new StudioWindow().load();
      }
    }
  });

  // preload will tell us when it is ready to process the pending open file requests
  // It is important this handler is registered before any windows open because preload will call
  // this handler to get the files we were told to open on startup
  ipcMain.handle("load-pending-files", async (ev) => {
    log.debug("load-pending-files");
    const debug = ev.sender.debugger;
    await injectFilesToOpen(debug, filesToOpen);
    preloaderFileInputIsReady = true;
  });

  ipcMain.handle("setRepresentedFilename", (ev, filePath: string | undefined) => {
    const browserWindow = BrowserWindow.fromId(ev.sender.id);
    browserWindow?.setRepresentedFilename(filePath ?? "");
  });

  const openUrls: string[] = [];

  // works on osx - even when app is closed
  // tho it is a bit strange since it isn't clear when this runs...
  app.on("open-url", (ev, url) => {
    log.debug("open-url handler", url);
    if (!url.startsWith("lichtblick://")) {
      return;
    }

    ev.preventDefault();

    if (url.startsWith("lichtblick://signin-complete")) {
      // When completing sign in from Console, the browser can launch this URL to re-focus the app.
      app.focus({ steal: true });
    } else if (app.isReady()) {
      new StudioWindow([url]).load();
    } else {
      openUrls.push(url);
    }
  });

  // Get the command line flags passed to the app when it was launched
  const parsedCLIFlags = parseCLIFlags(process.argv);

  // support preload lookups for the user data path and home directory
  ipcMain.handle("getUserDataPath", () => app.getPath("userData"));
  ipcMain.handle("getHomePath", () => app.getPath("home"));

  ipcMain.handle("getCLIFlags", () => parsedCLIFlags);

  // Must be called before app.ready event. All custom schemes must be combined
  // into a single call: registerSchemesAsPrivileged only preserves the schemes
  // of the last call in the child-process switches, so a later call (e.g. for
  // package:) would otherwise strip supportFetchAPI from the help scheme and
  // break its fetch()-based local search.
  protocol.registerSchemesAsPrivileged([
    HELP_DOCS_SCHEME_PRIVILEGES,
    ROS_PACKAGE_SCHEME_PRIVILEGES,
  ]);

  ipcMain.handle("updateNativeColorScheme", () => {
    updateNativeColorScheme();
  });

  ipcMain.handle("updateLanguage", () => {
    void updateLanguage();
  });
  nativeVideoSurfaceManager.registerIpc(ipcMain);

  // This method will be called when Electron has finished
  // initialization and is ready to create browser windows.
  // Some APIs can only be used after this event occurs.
  app.on("ready", async () => {
    updateNativeColorScheme();
    const argv = process.argv;
    const deepLinks = argv.filter((arg) => arg.startsWith("lichtblick://"));

    // create the initial window now to display to the user immediately
    // loading the app url happens at the end of ready to ensure we've setup all the handlers, settings, etc
    log.debug(`Elapsed (ms) until new StudioWindow: ${Date.now() - start}`);
    const initialWindow = new StudioWindow([...deepLinks, ...openUrls]);
    // Querying complete GPU information before the first renderer has loaded
    // can initialize Chromium's GPU capability cache while it still reports
    // the temporary in-process/software state. In particular, the VA-API
    // decoder may then see no renderable NV12 output format and fail while
    // creating its ImageProcessor. Wait until the real GPU process and first
    // renderer are initialized; this diagnostic must not affect GPU startup.
    initialWindow.getBrowserWindow().webContents.once("did-finish-load", () => {
      void logHardwareVideoInfo(initialWindow.getBrowserWindow());
    });

    registerRosPackageProtocolHandlers();
    registerHelpDocsProtocolHandlers();

    // Only production builds check for automatic updates
    if (process.env.NODE_ENV !== "production") {
      log.info("Automatic updates disabled (development environment)");
    } else if (/-(dev|nightly)/.test(LICHTBLICK_PRODUCT_VERSION)) {
      log.info("Automatic updates disabled (development version)");
    }

    StudioAppUpdater.Instance().start();

    app.setAboutPanelOptions({
      applicationName: LICHTBLICK_PRODUCT_NAME,
      applicationVersion: LICHTBLICK_PRODUCT_VERSION,
      version: process.platform,
      copyright: undefined,
      website: LICHTBLICK_PRODUCT_HOMEPAGE,
      iconPath: undefined,
    });

    if (!isProduction) {
      await installChromeExtensions();
    }

    // Content Security Policy
    // See: https://www.electronjs.org/docs/tutorial/security
    const contentSecurityPolicy: Record<string, string> = {
      "default-src": "'self'",
      "script-src": `'self' 'unsafe-inline' 'unsafe-eval'`,
      "worker-src": `'self' blob:`,
      "style-src": "'self' 'unsafe-inline'",
      "connect-src": "'self' ws: wss: http: https: package: blob: data: file:",
      "font-src": "'self' data:",
      // Include http in the CSP to allow loading images (i.e. map tiles) from http endpoints like localhost
      "img-src": "'self' data: blob: https: package: x-foxglove-converted-tiff: http:",
      "media-src": "'self' data: https: http: blob: file:",
    };
    const cspHeader = Object.entries(contentSecurityPolicy)
      .map(([key, val]) => `${key} ${val}`)
      .join("; ");

    // Set default http headers
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      const url = new URL(details.url);
      const responseHeaders = { ...details.responseHeaders };

      // don't set CSP for internal URLs
      if (!["chrome-extension:", "devtools:", "data:"].includes(url.protocol)) {
        responseHeaders["Content-Security-Policy"] = [cspHeader];
      }

      callback({ responseHeaders });
    });

    // When we change the focused window we switch the app menu so actions go to the correct window
    app.on("browser-window-focus", (_ev, browserWindow) => {
      const studioWindow = StudioWindow.fromWebContentsId(browserWindow.webContents.id);
      if (studioWindow) {
        Menu.setApplicationMenu(studioWindow.getMenu());
      }
    });

    // This event handler must be added after the "ready" event fires
    // (see https://github.com/electron/electron-quick-start/pull/382)
    app.on("activate", () => {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      if (BrowserWindow.getAllWindows().length === 0) {
        new StudioWindow().load();
      }
    });

    initialWindow.load();
    Menu.setApplicationMenu(initialWindow.getMenu()); // When the app is launching for the first time we don't receive the browser-window-focus event.
    showVaapiUnavailableNotice();
  });

  // Quit when all windows are closed, except on macOS. There, it's common
  // for applications and their menu bar to stay active until the user quits
  // explicitly with Cmd + Q.
  app.on("window-all-closed", () => {
    nativeVideoSurfaceManager.disposeAll();
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  app.on("before-quit", () => {
    aiControlServer?.close();
    aiControlServer = undefined;
  });
}
