// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const args = process.argv.slice(2);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function readDrmPciIdentity(renderNode) {
  const renderNodeName = path.basename(renderNode);
  const devicePath = `/sys/class/drm/${renderNodeName}/device`;
  const vendor = fs.readFileSync(`${devicePath}/vendor`, "utf8").trim();
  const device = fs.readFileSync(`${devicePath}/device`, "utf8").trim();
  return { vendor, device };
}

function readDrmGraphicsInfo(renderNode) {
  const renderNodeName = path.basename(renderNode);
  const devicePath = `/sys/class/drm/${renderNodeName}/device`;
  const { vendor, device } = readDrmPciIdentity(renderNode);
  let bootVga = false;
  try {
    bootVga = fs.readFileSync(`${devicePath}/boot_vga`, "utf8").trim() === "1";
  } catch {
    // Not all DRM drivers expose boot_vga.
  }
  // Prefer discrete NVIDIA/AMD for general GPU rendering, then Intel. The
  // primary display adapter wins ties when the driver exposes boot_vga.
  const vendorRank = { "0x10de": 40, "0x1002": 30, "0x8086": 20 }[vendor] ?? 0;
  return { renderNode, vendor, device, bootVga, score: vendorRank + (bootVga ? 5 : 0) };
}

function listAccessibleRenderNodes() {
  if (process.platform !== "linux") {
    return [];
  }

  try {
    const discoveredNodes = fs
      .readdirSync("/dev/dri")
      .filter((entry) => /^renderD\d+$/.test(entry))
      .sort((left, right) => left.localeCompare(right, undefined, { numeric: true }))
      .map((entry) => `/dev/dri/${entry}`);
    const configuredNode = process.env.LICHTBLICK_RENDER_NODE?.trim();
    const candidates = [configuredNode, ...discoveredNodes].filter(
      (candidate, index, values) => candidate && values.indexOf(candidate) === index,
    );
    return candidates.flatMap((renderNode) => {
      try {
        fs.accessSync(renderNode, fs.constants.R_OK | fs.constants.W_OK);
        return [readDrmGraphicsInfo(renderNode)];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

function findPreferredRenderNode() {
  const nodes = listAccessibleRenderNodes();
  const configuredNode = process.env.LICHTBLICK_RENDER_NODE?.trim();
  if (configuredNode) {
    const configured = nodes.find((node) => node.renderNode === configuredNode);
    if (configured) {
      return configured;
    }
  }
  return [...nodes].sort((left, right) => right.score - left.score)[0];
}

function firstReadableFile(candidates) {
  return candidates.find((candidate) => {
    try {
      fs.accessSync(candidate, fs.constants.R_OK);
      return true;
    } catch {
      return false;
    }
  });
}

function readConfiguredRuntimeRoot(candidate) {
  if (!candidate) {
    return undefined;
  }
  try {
    if (fs.statSync(candidate).isFile()) {
      return fs.readFileSync(candidate, "utf8").trim();
    }
  } catch {
    // A missing candidate is handled by the runtime validation below.
  }
  return candidate;
}

function getUbuntuVersion() {
  try {
    const osRelease = fs.readFileSync("/etc/os-release", "utf8");
    return (
      osRelease.match(/^VERSION_ID="([^"]+)"$/m)?.[1] ??
      osRelease.match(/^VERSION_ID=([^\n]+)$/m)?.[1]
    );
  } catch {
    return undefined;
  }
}

function applyIntelVaapiRuntime(env, runtimeRoot, driverDir) {
  const libDir = path.dirname(driverDir);
  const currentLibraryPaths = (env.LD_LIBRARY_PATH || "").split(":").filter(Boolean);
  if (!currentLibraryPaths.includes(libDir)) {
    currentLibraryPaths.unshift(libDir);
  }
  if (!env.LICHTBLICK_LIBVA_ROOT) {
    env.LICHTBLICK_LIBVA_ROOT = runtimeRoot;
  }
  env.LIBVA_DRIVER_NAME = "iHD";
  env.LIBVA_DRIVERS_PATH = driverDir;
  env.LD_LIBRARY_PATH = currentLibraryPaths.join(":");
  delete env.LICHTBLICK_DISABLE_PRIVATE_VAAPI;
  console.error(`Using Intel VA-API runtime ${runtimeRoot}`);
}

function probeIntelVaapi(env, renderNode, runtimeRoot) {
  const probeEnv = { ...env, LIBVA_DRM_DEVICE: renderNode };
  delete probeEnv.LIBVA_DRIVER_NAME;
  delete probeEnv.LIBVA_DRIVERS_PATH;
  delete probeEnv.LICHTBLICK_LIBVA_ROOT;

  if (runtimeRoot) {
    const libDir = path.join(runtimeRoot, "lib", "x86_64-linux-gnu");
    probeEnv.LIBVA_DRIVER_NAME = "iHD";
    probeEnv.LIBVA_DRIVERS_PATH = path.join(libDir, "dri");
    probeEnv.LD_LIBRARY_PATH = [libDir, probeEnv.LD_LIBRARY_PATH].filter(Boolean).join(":");
  }

  const result = childProcess.spawnSync("vainfo", ["--display", "drm", "--device", renderNode], {
    encoding: "utf8",
    env: probeEnv,
    timeout: 5000,
  });
  if (result.error?.code === "ENOENT") {
    return undefined;
  }
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  return result.status === 0 && /VAProfileHEVC(?:Main|Main10).*VAEntrypointVLD/.test(output);
}

function configureIntelVaapiRuntime(env) {
  if (process.platform !== "linux" || env.LICHTBLICK_FORCE_INTEL_GPU === "0") {
    return;
  }

  const home = env.HOME;
  const configDir = env.XDG_CONFIG_HOME || (home ? path.join(home, ".config") : undefined);
  const dataDir = env.XDG_DATA_HOME || (home ? path.join(home, ".local", "share") : undefined);
  const roots = [
    env.LICHTBLICK_LIBVA_ROOT,
    env.LICHTBLICK_H265_RUNTIME_DIR,
    configDir ? path.join(configDir, "lichtblick", "chrome-h265-libva-root") : undefined,
    configDir ? path.join(configDir, "lichtblick", "chrome-h265-runtime-root") : undefined,
    dataDir ? path.join(dataDir, "lichtblick", "chrome-h265-runtime") : undefined,
    path.join(repoRoot, "runtime"),
  ]
    .map(readConfiguredRuntimeRoot)
    .filter(Boolean);
  const ubuntuVersion = getUbuntuVersion();
  const runtimeArchitecture = process.arch === "x64" ? "amd64" : undefined;
  const renderNode = env.LICHTBLICK_RENDER_NODE;

  if (renderNode) {
    const systemProbe = probeIntelVaapi(env, renderNode);
    if (systemProbe !== false) {
      delete env.LIBVA_DRIVER_NAME;
      delete env.LIBVA_DRIVERS_PATH;
      delete env.LICHTBLICK_LIBVA_ROOT;
      env.LICHTBLICK_DISABLE_PRIVATE_VAAPI = "1";
      env.LICHTBLICK_VAAPI_STATUS = systemProbe === true ? "system" : "unknown";
      console.error(
        systemProbe === true
          ? `Using system VA-API runtime selected for ${renderNode}`
          : "vainfo is unavailable; using system VA-API without preflight validation.",
      );
      return;
    }
    console.error("System VA-API has no usable HEVC decoder; trying private runtimes.");
  }

  for (const root of roots) {
    const candidates = [
      ubuntuVersion && runtimeArchitecture
        ? path.join(root, `ubuntu-${ubuntuVersion}-${runtimeArchitecture}`)
        : undefined,
      root,
    ].filter(Boolean);
    for (const candidate of candidates) {
      const libDir = path.join(candidate, "lib", "x86_64-linux-gnu");
      const driverDir = path.join(libDir, "dri");
      if (
        fs.existsSync(path.join(driverDir, "iHD_drv_video.so")) &&
        fs.existsSync(path.join(libDir, "libva.so.2")) &&
        renderNode &&
        probeIntelVaapi(env, renderNode, candidate) === true
      ) {
        applyIntelVaapiRuntime(env, candidate, driverDir);
        env.LICHTBLICK_VAAPI_STATUS = "private";
        return;
      }
    }
  }

  // An inherited private driver path is still a candidate, but it must pass
  // the same HEVC capability probe as every discovered bundle.
  const configuredDriverDir = env.LIBVA_DRIVERS_PATH?.trim();
  if (configuredDriverDir && renderNode) {
    const configuredDriver = path.join(configuredDriverDir, "iHD_drv_video.so");
    const configuredRoot =
      env.LICHTBLICK_LIBVA_ROOT?.trim() || path.resolve(configuredDriverDir, "../../..");
    if (
      fs.existsSync(configuredDriver) &&
      probeIntelVaapi(env, renderNode, configuredRoot) === true
    ) {
      applyIntelVaapiRuntime(env, configuredRoot, configuredDriverDir);
      env.LICHTBLICK_VAAPI_STATUS = "private";
      return;
    }
  }

  delete env.LIBVA_DRIVER_NAME;
  delete env.LIBVA_DRIVERS_PATH;
  delete env.LICHTBLICK_LIBVA_ROOT;
  env.LICHTBLICK_DISABLE_PRIVATE_VAAPI = "1";
  env.LICHTBLICK_VAAPI_STATUS = "unavailable";
  console.error("No usable Intel VA-API runtime was found; H.265 hardware decode is unavailable.");
}

function configurePreferredGraphics(env) {
  if (process.platform !== "linux") {
    return undefined;
  }

  const preferredNode =
    env.LICHTBLICK_FORCE_INTEL_GPU === "1"
      ? listAccessibleRenderNodes().find((node) => node.vendor === "0x8086")
      : findPreferredRenderNode();
  if (!preferredNode) {
    if (env.LICHTBLICK_FORCE_INTEL_GPU === "1") {
      fail(
        "LICHTBLICK_FORCE_INTEL_GPU=1 was requested, but no accessible Intel render node exists.",
      );
    }
    fail("No accessible DRM render node was found under /dev/dri.");
  }

  const { renderNode, vendor, device } = preferredNode;
  env.LICHTBLICK_RENDER_NODE = renderNode;
  env.LICHTBLICK_GPU_VENDOR = vendor;
  if (env.LICHTBLICK_FORCE_INTEL_GPU === "1" && vendor !== "0x8086") {
    fail("LICHTBLICK_FORCE_INTEL_GPU=1 was requested, but no accessible Intel render node exists.");
  }
  if (env.LICHTBLICK_DISABLE_CHROMIUM_VAAPI === "1") {
    console.error(`Chromium VA-API and GPU pinning disabled for diagnosis; render node ${renderNode}`);
    return preferredNode;
  }
  if (vendor !== "0x8086") {
    console.error(
      `Auto-selected ${vendor} render node ${renderNode}; Chromium will keep the system ANGLE GPU and native MPV will choose its decoder.`,
    );
    return preferredNode;
  }

  const selector = `${vendor.slice(2)}:${device.slice(2)}!`;
  const mesaEglVendor = firstReadableFile([
    "/usr/share/glvnd/egl_vendor.d/50_mesa.json",
    "/etc/glvnd/egl_vendor.d/50_mesa.json",
  ]);
  const intelVulkanIcd = firstReadableFile([
    "/usr/share/vulkan/icd.d/intel_icd.x86_64.json",
    "/usr/share/vulkan/icd.d/intel_icd.i686.json",
  ]);

  // These must be present before the Electron executable initializes GLVND or
  // starts its GPU process. Overwrite inherited PRIME/NVIDIA settings so a
  // hybrid system cannot composite Intel VA-API frames through NVIDIA.
  env.LICHTBLICK_FORCE_INTEL_GPU = "1";
  env.LIBVA_DRM_DEVICE = renderNode;
  env.DRI_PRIME = selector;
  env.MESA_VK_DEVICE_SELECT = selector;
  env.MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE = "1";
  env["__NV_PRIME_RENDER_OFFLOAD"] = "0";
  env["__GLX_VENDOR_LIBRARY_NAME"] = "mesa";
  if (mesaEglVendor) {
    env["__EGL_VENDOR_LIBRARY_FILENAMES"] = mesaEglVendor;
  }
  if (intelVulkanIcd) {
    env.VK_DRIVER_FILES = intelVulkanIcd;
  }
  console.error(`Forcing Electron graphics and VA-API to Intel ${selector} via ${renderNode}`);
  return preferredNode;
}

function configureXWayland(env) {
  if (env.LICHTBLICK_FORCE_XWAYLAND === "0") {
    return;
  }
  const isWayland = env.XDG_SESSION_TYPE === "wayland" || env.WAYLAND_DISPLAY;
  const display = env.DISPLAY?.trim();
  if (!isWayland || !display) {
    return;
  }

  const localDisplay = /^:(\d+)(?:\.\d+)?$/.exec(display);
  const hasXWayland =
    localDisplay == undefined || fs.existsSync(`/tmp/.X11-unix/X${localDisplay[1]}`);
  if (!hasXWayland) {
    return;
  }

  // Ozone and the GPU process inspect the environment before the Electron
  // main bundle runs. Normalize the session before spawning Electron so an
  // XWayland launch does not initialize Chromium's Wayland GPU backend first.
  env.XDG_SESSION_TYPE = "x11";
  delete env.WAYLAND_DISPLAY;
  env.LICHTBLICK_NATIVE_VIDEO_X11 = "1";
  console.error(
    `Wayland session has XWayland display ${display}; starting Electron through XWayland.`,
  );
}

function ensureUserMpv(env) {
  if (process.platform !== "linux" || env.LICHTBLICK_MPV_PATH?.trim()) {
    return;
  }
  const userMpv = path.join(
    os.homedir(),
    ".local",
    "share",
    "Dviz",
    "mpv",
    "usr",
    "bin",
    "mpv",
  );
  if (!fs.existsSync(userMpv)) {
    const installer = path.join(repoRoot, "scripts", "install-user-mpv.sh");
    if (fs.existsSync(installer)) {
      const result = childProcess.spawnSync("bash", [installer], {
        env: {
          ...env,
          LICHTBLICK_MPV_INSTALL_DIR: path.join(
            os.homedir(),
            ".local",
            "share",
            "Dviz",
            "mpv",
          ),
        },
        stdio: "inherit",
      });
      if (result.error || result.status !== 0) {
        console.error("Unable to install user-local MPV; checking the system executable.");
      }
    }
  }
  if (fs.existsSync(userMpv)) {
    env.LICHTBLICK_MPV_PATH = userMpv;
  }
}

function launch(command, commandArgs) {
  // ANGLE libraries in the Electron runtime are loaded with RTLD_LOCAL,
  // hiding their symbols from dlsym(RTLD_DEFAULT, ...). Preload them with
  // RTLD_GLOBAL so GLDisplayEGL initialization finds eglGetPlatformDisplayEXT
  // from ANGLE instead of the system Mesa EGL library.
  const env = { ...process.env };
  ensureUserMpv(env);
  const preferredGraphics = configurePreferredGraphics(env);
  configureXWayland(env);
  if (
    preferredGraphics?.vendor === "0x8086" &&
    env.LICHTBLICK_DISABLE_CHROMIUM_VAAPI !== "1"
  ) {
    configureIntelVaapiRuntime(env);
  }
  const runtimeDir = path.dirname(command);
  const angleEgl = path.join(runtimeDir, "libEGL.so");
  const angleGles = path.join(runtimeDir, "libGLESv2.so");
  if (
    preferredGraphics?.vendor === "0x8086" &&
    env.LICHTBLICK_DISABLE_ANGLE_PRELOAD !== "1" &&
    fs.existsSync(angleEgl) &&
    fs.existsSync(angleGles)
  ) {
    env["LD_PRELOAD"] =
      `${angleEgl}:${angleGles}${env["LD_PRELOAD"] ? `:${env["LD_PRELOAD"]}` : ""}`;
    console.error(`LD_PRELOAD set for ANGLE libraries: ${env["LD_PRELOAD"]}`);
  }
  const child = childProcess.spawn(command, commandArgs, {
    stdio: "inherit",
    windowsHide: false,
    env,
  });
  child.on("error", (error) => {
    console.error(`Failed to start Electron: ${error.message}`);
    process.exit(1);
  });
  child.on("close", (code, signal) => {
    if (typeof code !== "number") {
      console.error(`Electron exited with signal ${signal ?? "unknown"}`);
      process.exit(1);
    }
    process.exit(code);
  });
}

function isUsableSuidSandbox(sandboxPath) {
  try {
    const stats = fs.statSync(sandboxPath);
    return (
      stats.uid === 0 &&
      stats.gid === 0 &&
      (stats.mode & 0o4000) !== 0 &&
      (stats.mode & 0o111) !== 0
    );
  } catch {
    return false;
  }
}

function configureSandboxHelper(runtimeDir) {
  const sandboxPath = path.join(runtimeDir, "chrome-sandbox");
  if (isUsableSuidSandbox(sandboxPath)) {
    return;
  }

  const configuredHelper = process.env.LICHTBLICK_CHROME_SANDBOX?.trim();
  const candidates = [configuredHelper, "/opt/Dviz/chrome-sandbox"].filter(
    (candidate, index, values) => candidate && values.indexOf(candidate) === index,
  );
  const usableCandidate = candidates.find((candidate) => isUsableSuidSandbox(candidate));
  if (usableCandidate && path.resolve(usableCandidate) !== path.resolve(sandboxPath)) {
    fs.rmSync(sandboxPath, { force: true });
    fs.symlinkSync(usableCandidate, sandboxPath);
    console.error(`Using SUID sandbox helper: ${usableCandidate}`);
    return true;
  }

  if (process.env.LICHTBLICK_ALLOW_NO_SANDBOX === "0") {
    const details = fs.existsSync(sandboxPath)
      ? `The extracted helper is not root-owned and setuid: ${sandboxPath}`
      : `The runtime does not contain a usable chrome-sandbox helper: ${sandboxPath}`;
    fail(
      `${details}\n` +
        "Configure it with either:\n" +
        `  sudo chown root:root ${sandboxPath} && sudo chmod 4755 ${sandboxPath}\n` +
        "or set LICHTBLICK_CHROME_SANDBOX to an existing root-owned 4755 chrome-sandbox.",
    );
  }
  console.error(`No usable SUID sandbox helper found; starting with --no-sandbox (${sandboxPath})`);
  return false;
}

function getElectronVersion() {
  if (process.env.LICHTBLICK_ELECTRON_VERSION?.trim()) {
    return process.env.LICHTBLICK_ELECTRON_VERSION.trim();
  }
  return require(path.join(repoRoot, "node_modules/electron/package.json")).version;
}

function getCustomElectronBinary() {
  if (process.platform !== "linux" || process.arch !== "x64") {
    return undefined;
  }

  const electronVersion = getElectronVersion();
  const configuredArchive = process.env.LICHTBLICK_ELECTRON_ARCHIVE?.trim();
  if (!configuredArchive) {
    const fetchScript = path.join(repoRoot, "scripts", "fetch-electron-h265.js");
    const fetchResult = childProcess.spawnSync(process.execPath, [fetchScript], {
      env: process.env,
      stdio: "inherit",
    });
    if (fetchResult.error || fetchResult.status !== 0) {
      fail(
        "Nexus fetch failed; run yarn electron:h265:fetch or provide LICHTBLICK_ELECTRON_ARCHIVE.",
      );
    }
  }
  const archive = path.resolve(
    configuredArchive ||
      path.join(repoRoot, "electron-private", "dist", `electron-v${electronVersion}-linux-x64.zip`),
  );
  const manifest = path.join(path.dirname(archive), "manifest.txt");
  if (!fs.existsSync(archive)) {
    fail(`Custom H.265 Electron archive is missing: ${archive}`);
  }
  if (!fs.existsSync(manifest)) {
    fail(`Custom Electron manifest is missing: ${manifest}`);
  }

  const manifestText = fs.readFileSync(manifest, "utf8");
  for (const marker of [
    "enable_hevc_parser_and_hw_decoder=true",
    "enable_platform_hevc=true",
    "use_vaapi=true",
    "hevc_vaapi_delegate_compiled=true",
    "0001-synchronous-x11-gbm-init.patch",
    "0004-fallback-x11-gbm-to-render-node.patch",
    "0007-fallback-to-libyuv-for-vaapi-output.patch",
    "0008-use-mappable-gbm-output-for-libyuv.patch",
    "0011-map-vaapi-libyuv-input.patch",
    "0012-create-vaapi-image-mapping-wrapper.patch",
  ]) {
    if (!manifestText.includes(marker)) {
      fail(`Custom Electron manifest is missing build marker: ${marker}`);
    }
  }

  const archiveStat = fs.statSync(archive);
  const cacheRoot = path.resolve(
    process.env.LICHTBLICK_ELECTRON_RUNTIME_DIR?.trim() ||
      path.join(repoRoot, ".cache", "electron-h265", "runtime"),
  );
  const runtimeDir = path.join(
    cacheRoot,
    `electron-v${electronVersion}-linux-x64-${archiveStat.size}-${Math.floor(archiveStat.mtimeMs / 1000)}`,
  );
  const electronBinary = path.join(runtimeDir, "electron");
  if (fs.existsSync(electronBinary)) {
    if (!configureSandboxHelper(runtimeDir) && !args.includes("--no-sandbox")) {
      args.push("--no-sandbox");
    }
    return electronBinary;
  }

  fs.mkdirSync(cacheRoot, { recursive: true });
  const temporaryDir = fs.mkdtempSync(path.join(cacheRoot, ".electron-h265-"));
  try {
    const result = childProcess.spawnSync("unzip", ["-q", archive, "-d", temporaryDir], {
      stdio: "inherit",
    });
    if (result.error) {
      fail(`Failed to extract custom Electron: ${result.error.message}`);
    }
    if (result.status !== 0) {
      fail(`Failed to extract custom Electron archive: ${archive}`);
    }
    const extractedBinary = path.join(temporaryDir, "electron");
    if (!fs.existsSync(extractedBinary)) {
      fail(`The custom Electron archive does not contain an electron binary: ${archive}`);
    }
    fs.chmodSync(extractedBinary, 0o755);
    // A previous interrupted extraction can leave the destination directory
    // present without the Electron binary. Replace that stale cache instead
    // of returning a path that will fail later with ENOENT.
    if (fs.existsSync(runtimeDir)) {
      fs.rmSync(runtimeDir, { recursive: true, force: true });
    }
    fs.renameSync(temporaryDir, runtimeDir);
  } finally {
    if (fs.existsSync(temporaryDir)) {
      fs.rmSync(temporaryDir, { recursive: true, force: true });
    }
  }
  if (!configureSandboxHelper(runtimeDir) && !args.includes("--no-sandbox")) {
    args.push("--no-sandbox");
  }
  return electronBinary;
}

const customElectronBinary = getCustomElectronBinary();
if (customElectronBinary) {
  launch(customElectronBinary, args);
} else {
  launch(process.execPath, [require.resolve("electron/cli.js"), ...args]);
}
