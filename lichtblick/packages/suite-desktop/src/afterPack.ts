// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件实现 afterPack 相关能力，是当前目录中的具体模块实现。

import { exec } from "@actions/exec";
import { downloadTool, extractZip } from "@actions/tool-cache";
import { log, Arch } from "builder-util";
import crypto from "crypto";
import { AfterPackContext, MacPackager } from "electron-builder";
import fs from "fs/promises";
import path from "path";
import plist, { PlistObject } from "plist";

async function getKeychainFile(context: AfterPackContext): Promise<string | undefined> {
  // Ensure it's a macOS packager
  if (context.packager.platform.name !== "mac") {
    log.error("Not a macOS packager.");
    return;
  }

  // Access properties dynamically
  const macPackager = context.packager as MacPackager;
  if (!macPackager.codeSigningInfo.hasValue) {
    log.error("No code signing info available.");
    return;
  }
  return (await macPackager.codeSigningInfo.value).keychainFile ?? undefined;
}

export default async function afterPack(context: AfterPackContext): Promise<void> {
  await configureQuickLookExtension(context);
  await copySpotlightImporter(context);
  await copyLinuxVaapiRuntime(context);
  await configureLinuxLauncher(context);
}

/**
 * When building a universal app, electron-builder uses lipo to merge binaries at the same path.
 * Since our bundled Quick Look and Spotlight extensions already provide universal binaries, we need
 * to strip out other architectures so that lipo doesn't fail when it gets two copies of each slice.
 */
async function extractTargetArchitecture(executablePath: string, context: AfterPackContext) {
  const arch = new Map([
    [Arch.arm64, "arm64"],
    [Arch.x64, "x86_64"],
    [Arch.universal, "universal"],
  ]).get(context.arch);
  if (arch == undefined) {
    throw new Error(`Unsupported arch ${context.arch}`);
  }
  if (arch !== "universal") {
    await exec("lipo", ["-extract", arch, executablePath, "-output", executablePath]);
    log.info({ executablePath }, `Extracted ${arch} from universal executable`);
  }
}

/**
 * Download the Spotlight importer for MCAP files and include it in the app bundle.
 */
async function copySpotlightImporter(context: AfterPackContext) {
  const { electronPlatformName, outDir, appOutDir } = context;
  if (electronPlatformName !== "darwin") {
    return;
  }

  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(appOutDir, `${appName}.app`);
  const spotlightDirPath = path.join(appPath, "Contents", "Library", "Spotlight");
  const zipPath = path.join(outDir, "MCAPSpotlightImporter.mdimporter.zip");
  await fs.unlink(zipPath).catch(() => {});

  const zipURL =
    "https://github.com/foxglove/MCAPSpotlightImporter/releases/download/v1.0.2/MCAPSpotlightImporter.mdimporter.zip";
  const zipSHA = "26cafa3e3069fcbd294864ceeee1bc9899e94456e0d28079f966787b6f05c7a2";
  await downloadTool(zipURL, zipPath);
  const actualSHA = crypto
    .createHash("sha256")
    .update(new Uint8Array(await fs.readFile(zipPath)))
    .digest("hex");
  if (actualSHA !== zipSHA) {
    throw new Error(`SHA mismatch for ${zipURL}: expected ${zipSHA}, got ${actualSHA}`);
  }
  try {
    await extractZip(zipPath, spotlightDirPath);
    const executablePath = path.join(
      spotlightDirPath,
      "MCAPSpotlightImporter.mdimporter",
      "Contents",
      "MacOS",
      "MCAPSpotlightImporter",
    );
    await extractTargetArchitecture(executablePath, context);
  } finally {
    await fs.unlink(zipPath).catch((err: unknown) => {
      log.error((err as Error).toString());
    });
  }
  log.info({ path: spotlightDirPath }, "Copied mdimporter");
}

/**
 * Configure the .appex for Quick Look bag preview support. The appex itself is copied by
 * electron-builder as part of `extraFiles`.
 *
 * Here we perform the following steps:
 * - Update Info.plist to declare support for .bag file previews
 * - Copy the actual preview implementation (outputs from webpack.quicklook.config.ts)
 * - Re-codesign the app so it is properly sandboxed (macOS refuses to load an extension if it is
 *   not sandboxed)
 */
async function configureQuickLookExtension(context: AfterPackContext) {
  const { electronPlatformName, appOutDir } = context;
  if (electronPlatformName !== "darwin") {
    return;
  }

  const appName = context.packager.appInfo.productFilename;
  const appPath = path.join(appOutDir, `${appName}.app`);
  const appBundleId = context.packager.config.appId;

  const appexPath = path.join(appPath, "Contents", "PlugIns", "PreviewExtension.appex");
  const appexContents = path.join(appexPath, "Contents");
  const appexResources = path.join(appexContents, "Resources");
  const appexInfoPlist = path.join(appexContents, "Info.plist");
  const appexExecutablePath = path.join(appexContents, "MacOS", "PreviewExtension");

  const originalInfo = plist.parse(
    await fs.readFile(appexInfoPlist, { encoding: "utf-8" }),
  ) as PlistObject;
  const newInfo = {
    ...originalInfo,
    CFBundleIdentifier: `${appBundleId}.quicklook`,
    NSExtension: {
      ...(originalInfo.NSExtension as PlistObject),
      NSExtensionAttributes: {
        QLSupportedContentTypes: ["org.ros.bag", "dev.mcap.mcap"],
        QLSupportsSearchableItems: false,
      },
    },
    QLJS: {
      ...(originalInfo.QLJS as PlistObject),
      pagePath: "index.html",
    },
  };
  await fs.writeFile(appexInfoPlist, plist.build(newInfo));
  log.info("Updated appex Info.plist for Quick Look");

  const webpackOutputDir = path.join(context.packager.info.appDir, "quicklook");
  for (const file of await fs.readdir(webpackOutputDir, { withFileTypes: true })) {
    if (!file.isFile()) {
      throw new Error(`Expected only files in Quick Look webpack output, found: ${file.name}`);
    }
    await fs.copyFile(path.join(webpackOutputDir, file.name), path.join(appexResources, file.name));
  }
  log.info("Copied .webpack/quicklook into appex resources");

  await extractTargetArchitecture(appexExecutablePath, context);

  // The notarization step requires a valid signature from our "Developer ID Application"
  // certificate. However this certificate is only available in CI, so for packaging to succeed in a
  // local development workflow, we just use the "-" ad-hoc signing identity.
  //
  // electron-builder's MacPackager creates a temporary keychain to hold the signing info. The
  // certificate is not in the regular system keychain so we have to use the temporary keychain for
  // signing.
  const keychainFile = await getKeychainFile(context);
  if (keychainFile != undefined) {
    await exec("security", ["find-identity", "-v", "-p", "codesigning", keychainFile]);
  }
  const signingArgs =
    process.env.CI != undefined && keychainFile != undefined
      ? ["--keychain", keychainFile, "--sign", "Developer ID Application"]
      : ["--sign", "-"];

  await exec("codesign", [
    ...signingArgs,
    "--force",
    "--options",
    "runtime", // notarization requires Hardened Runtime to be enabled
    "--entitlements",
    path.join(require.resolve("quicklookjs/index.d.ts"), "../dist/PreviewExtension.entitlements"),
    appexPath,
  ]);
  log.info("Re-sandboxed appex");
}

function getOsReleaseValue(osRelease: string, key: string): string | undefined {
  const value = osRelease.match(new RegExp(`^${key}=(?:"([^"]+)"|([^\\n]+))$`, "m"));
  return value?.[1] ?? value?.[2];
}

async function readConfiguredRuntimeRoot(candidate: string): Promise<string> {
  try {
    const stats = await fs.stat(candidate);
    if (stats.isFile()) {
      return (await fs.readFile(candidate, "utf8")).trim();
    }
  } catch {
    // A missing candidate is handled by bundle validation below.
  }
  return candidate;
}

async function verifyLinuxVaapiRuntimeBundle(
  bundlePath: string,
  ubuntuVersion: string,
  architecture: string,
): Promise<boolean> {
  try {
    const manifest = await fs.readFile(path.join(bundlePath, "manifest.txt"), "utf8");
    if (
      !manifest.includes(`ubuntu_version=${ubuntuVersion}`) ||
      !manifest.includes(`architecture=${architecture}`)
    ) {
      return false;
    }
    await fs.access(path.join(bundlePath, "lib", "x86_64-linux-gnu", "dri", "iHD_drv_video.so"));

    const checksumLines = (await fs.readFile(path.join(bundlePath, "SHA256SUMS"), "utf8"))
      .split("\n")
      .filter((line) => line.length > 0);
    for (const line of checksumLines) {
      const match = line.match(/^([0-9a-f]{64}) {2}(.+)$/);
      if (!match) {
        return false;
      }
      const expectedHash = match[1]!;
      const relativePath = match[2]!;
      const filePath = path.resolve(bundlePath, relativePath);
      if (!filePath.startsWith(`${path.resolve(bundlePath)}${path.sep}`)) {
        return false;
      }
      const actualHash = crypto
        .createHash("sha256")
        .update(new Uint8Array(await fs.readFile(filePath)))
        .digest("hex");
      if (actualHash !== expectedHash) {
        return false;
      }
    }
    return checksumLines.length > 0;
  } catch {
    return false;
  }
}

async function findLinuxVaapiRuntimeBundle(
  ubuntuVersion: string,
  architecture: string,
): Promise<string | undefined> {
  const home = process.env.HOME;
  const configDir = process.env.XDG_CONFIG_HOME ?? (home ? path.join(home, ".config") : undefined);
  const dataDir =
    process.env.XDG_DATA_HOME ?? (home ? path.join(home, ".local", "share") : undefined);
  const roots = [
    process.env.LICHTBLICK_LIBVA_ROOT,
    process.env.LICHTBLICK_H265_RUNTIME_DIR,
    configDir ? path.join(configDir, "lichtblick", "chrome-h265-libva-root") : undefined,
    configDir ? path.join(configDir, "lichtblick", "chrome-h265-runtime-root") : undefined,
    path.resolve(__dirname, "../../../runtime"),
    dataDir ? path.join(dataDir, "lichtblick", "chrome-h265-runtime") : undefined,
  ];
  const bundleName = `ubuntu-${ubuntuVersion}-${architecture}`;

  for (const root of roots) {
    if (!root) {
      continue;
    }
    const configuredRoot = await readConfiguredRuntimeRoot(root);
    for (const candidate of [path.join(configuredRoot, bundleName), configuredRoot]) {
      if (await verifyLinuxVaapiRuntimeBundle(candidate, ubuntuVersion, architecture)) {
        return candidate;
      }
    }
  }
  return undefined;
}

/** Copy the host-matched private Intel runtime into Linux x64 packages. */
async function copyLinuxVaapiRuntime(context: AfterPackContext): Promise<void> {
  const { electronPlatformName, appOutDir } = context;
  if (electronPlatformName !== "linux" || context.arch !== Arch.x64) {
    return;
  }

  const osRelease = await fs.readFile("/etc/os-release", "utf8");
  const osId = getOsReleaseValue(osRelease, "ID")?.toLowerCase();
  const ubuntuVersion = getOsReleaseValue(osRelease, "VERSION_ID");
  if (osId !== "ubuntu" || !ubuntuVersion) {
    log.warn(
      `Skipping build-time VA-API runtime bundling on ${osId ?? "unknown"}; ` +
        "the deb postinst script will install the target Ubuntu runtime when available.",
    );
    return;
  }

  const architecture = "amd64";
  const bundlePath = await findLinuxVaapiRuntimeBundle(ubuntuVersion, architecture);
  if (!bundlePath) {
    log.warn(
      `No verified Intel VA-API runtime was found for Ubuntu ${ubuntuVersion} ${architecture}; ` +
        "the deb postinst script will install the target runtime when available.",
    );
    return;
  }

  const destinationRoot = path.join(appOutDir, "resources", "vaapi");
  const destinationBundle = path.join(destinationRoot, `ubuntu-${ubuntuVersion}-${architecture}`);
  await fs.rm(destinationRoot, { recursive: true, force: true });
  await fs.mkdir(destinationRoot, { recursive: true });
  // Runtime bundles may contain absolute symlinks into the build workspace.
  // Dereference them so the installed package is self-contained and never
  // points back to the machine that produced the deb.
  await fs.cp(bundlePath, destinationBundle, { dereference: true, recursive: true });
  log.info({ from: bundlePath, to: destinationBundle }, "Bundled verified Intel VA-API runtime");
}

/**
 * On Linux, replace the Electron binary with a wrapper script that ensures a valid CWD and
 * handles VA-API initialization and sandbox fallback. This addresses two common zygote crashes:
 *
 * 1. "Check failed: . : Invalid argument (22)" — Chromium's zygote host checks that the
 *    current working directory is accessible. If the app is launched from a deleted directory
 *    or a special filesystem, stat(".") returns EINVAL and the process FATAL-crashes.
 *
 * 2. "LaunchProcess: failed to execvp" — When neither the SUID chrome-sandbox nor user
 *    namespace sandbox is available, zygote initialization fails.
 *
 * This follows the same pattern as Google Chrome's launcher script.
 */
async function configureLinuxLauncher(context: AfterPackContext) {
  const { electronPlatformName, appOutDir } = context;
  if (electronPlatformName !== "linux") {
    return;
  }

  // LinuxPackager uses the configured `linux.executableName` ("dviz") for the
  // unpacked binary. Use productFilename instead of inferring the package name,
  // because the Debian package and executable names are configured separately.
  const executableName = context.packager.appInfo.productFilename;
  const realBinary = path.join(appOutDir, `${executableName}.bin`);
  const wrapperScript = path.join(appOutDir, executableName);

  // The binary is at <appOutDir>/dviz — rename it to dviz.bin
  const originalBinary = path.join(appOutDir, executableName);
  await fs.rename(originalBinary, realBinary);
  log.info({ from: originalBinary, to: realBinary }, "Renamed Linux binary for launcher wrapper");

  // Create a wrapper script that replaces the original binary name
  const wrapperContent = `#!/usr/bin/env bash
# Wrapper script for ${executableName} — ensures a safe launch environment before
# handing control to the real Electron binary.
set -e

HERE="$(dirname "$(readlink -f "$0")")"
REAL_BIN="\${HERE}/${executableName}.bin"
ORIGINAL_LD_LIBRARY_PATH="\${LD_LIBRARY_PATH:-}"

# Electron's GPU process reads the session backend before the main bundle can
# append ozone switches. On Wayland desktops with XWayland, normalize the
# environment before exec so Chromium and native mpv --wid use the same X11
# display path. Set LICHTBLICK_FORCE_XWAYLAND=0 to retain native Wayland.
if [ "\${LICHTBLICK_FORCE_XWAYLAND:-1}" != "0" ] && \
   [ "\${XDG_SESSION_TYPE:-}" = "wayland" ] && [ -n "\${DISPLAY:-}" ]; then
  XWAYLAND_DISPLAY="\${DISPLAY#:}"
  XWAYLAND_DISPLAY="\${XWAYLAND_DISPLAY%%.*}"
  if [ "\${DISPLAY#*:}" = "\${DISPLAY}" ] || \
     [ -S "/tmp/.X11-unix/X\${XWAYLAND_DISPLAY}" ]; then
    export XDG_SESSION_TYPE=x11
    unset WAYLAND_DISPLAY
    export LICHTBLICK_NATIVE_VIDEO_X11=1
    echo "\${0##*/}: Wayland session has XWayland display \${DISPLAY}; starting Electron through XWayland." >&2
  fi
fi

# Prefer a user-local MPV downloaded from a public Ubuntu mirror. This keeps
# the native video path independent of both root permissions and company-only
# package registries. The Debian package does not install MPV system-wide;
# an existing /usr/bin/mpv remains a fallback when the user download fails.
USER_MPV_INSTALLER="\${HERE}/resources/install-user-mpv.sh"
USER_MPV_RUNTIME="\${HOME:-}/.local/share/Dviz/mpv/usr/bin/mpv"
if [ -z "\${LICHTBLICK_MPV_PATH:-}" ] && [ ! -x "\${USER_MPV_RUNTIME}" ] && [ -f "\${USER_MPV_INSTALLER}" ]; then
  LICHTBLICK_MPV_INSTALL_DIR="\${HOME:-}/.local/share/Dviz/mpv" \
    bash "\${USER_MPV_INSTALLER}" || \
    echo "\${0##*/}: warning: unable to install a user-local MPV; checking system mpv." >&2
fi
if [ -z "\${LICHTBLICK_MPV_PATH:-}" ] && [ -x "\${USER_MPV_RUNTIME}" ]; then
  export LICHTBLICK_MPV_PATH="\${USER_MPV_RUNTIME}"
fi

# Match the development launcher. Electron's ANGLE libraries are loaded with
# RTLD_LOCAL; preloading them globally lets Chromium's GL initialization find
# the EGL entry points before the GPU process starts. Without this, packaged
# launches can fall back to a disabled GL backend and show a blank renderer.
ANGLE_EGL="\${HERE}/libEGL.so"
ANGLE_GLES="\${HERE}/libGLESv2.so"
if [ "\${LICHTBLICK_DISABLE_ANGLE_PRELOAD:-0}" != "1" ] && \
   [ -f "\${ANGLE_EGL}" ] && [ -f "\${ANGLE_GLES}" ]; then
  export LD_PRELOAD="\${ANGLE_EGL}:\${ANGLE_GLES}\${LD_PRELOAD:+:\${LD_PRELOAD}}"
  echo "\${0##*/}: Preloading Electron ANGLE libraries: \${LD_PRELOAD}" >&2
fi

# Chromium can create its GPU process before the Electron main bundle runs.
# Resolve a private Intel VA-API runtime before exec'ing the real binary, but
# validate it first. A bundled libva/iHD pair can be present yet fail
# vaInitialize on a newer host GPU; forcing that pair would disable hardware
# decoding even though the system VA-API stack works.
resolve_vaapi_runtime() {
  local base="$1"
  local candidate
  if [ -z "\${base}" ]; then
    return 1
  fi
  if [ -f "\${base}" ] && [ ! -d "\${base}" ]; then
    base="$(cat "\${base}")"
  fi
  for candidate in \
    "\${base}/ubuntu-\${HOST_UBUNTU_VERSION}-\${RUNTIME_ARCH}" \
    "\${base}"; do
    if [ -f "\${candidate}/lib/x86_64-linux-gnu/dri/iHD_drv_video.so" ] && \
       [ -f "\${candidate}/lib/x86_64-linux-gnu/libva.so.2" ]; then
      printf '%s\\n' "\${candidate}"
      return 0
    fi
  done
  return 1
}

validate_vaapi_runtime() {
  local runtime_root="$1"
  local lib_dir="\${runtime_root}/lib/x86_64-linux-gnu"
  local driver_dir="\${lib_dir}/dri"
  local output
  local -a vainfo_args=(--display drm)
  if [ -n "\${LIBVA_DRM_DEVICE:-}" ]; then
    vainfo_args+=(--device "\${LIBVA_DRM_DEVICE}")
  fi
  if ! command -v vainfo >/dev/null 2>&1; then
    # Minimal production images may not ship vainfo. In that case retain the
    # file-based behavior and let Chromium perform the validation.
    return 0
  fi
  if command -v timeout >/dev/null 2>&1; then
    output="$(timeout 5s env \
      LIBVA_DRIVER_NAME=iHD \
      LIBVA_DRIVERS_PATH="\${driver_dir}" \
      LD_LIBRARY_PATH="\${lib_dir}\${LD_LIBRARY_PATH:+:\${LD_LIBRARY_PATH}}" \
      vainfo "\${vainfo_args[@]}" 2>&1)" || return 1
  else
    output="$(env \
      LIBVA_DRIVER_NAME=iHD \
      LIBVA_DRIVERS_PATH="\${driver_dir}" \
      LD_LIBRARY_PATH="\${lib_dir}\${LD_LIBRARY_PATH:+:\${LD_LIBRARY_PATH}}" \
      vainfo "\${vainfo_args[@]}" 2>&1)" || return 1
  fi
  grep -Eq 'VAProfileHEVC(Main|Main10).*VAEntrypointVLD' <<< "\${output}"
}

validate_system_vaapi() {
  local output
  local -a vainfo_args=(--display drm)
  if [ -n "\${LIBVA_DRM_DEVICE:-}" ]; then
    vainfo_args+=(--device "\${LIBVA_DRM_DEVICE}")
  fi
  if ! command -v vainfo >/dev/null 2>&1; then
    return 2
  fi
  output="$(timeout 5s env \
    -u LIBVA_DRIVER_NAME \
    -u LIBVA_DRIVERS_PATH \
    -u LICHTBLICK_LIBVA_ROOT \
    LIBVA_DRM_DEVICE="\${LIBVA_DRM_DEVICE:-}" \
    LD_LIBRARY_PATH="\${ORIGINAL_LD_LIBRARY_PATH}" \
    vainfo "\${vainfo_args[@]}" 2>&1)" || return 1
  grep -Eq 'VAProfileHEVC(Main|Main10).*VAEntrypointVLD' <<< "\${output}"
}

if [ "\${LICHTBLICK_DISABLE_CHROMIUM_VAAPI:-0}" != "1" ]; then
  INTEL_RENDER_NODE=""
  for render_node in /dev/dri/renderD*; do
    if [ -r "\${render_node}" ] && [ -w "\${render_node}" ]; then
      render_name="\${render_node##*/}"
      vendor_file="/sys/class/drm/\${render_name}/device/vendor"
      if [ -r "\${vendor_file}" ] && [ "$(cat "\${vendor_file}")" = "0x8086" ]; then
        INTEL_RENDER_NODE="\${render_node}"
        break
      fi
    fi
  done

  if [ -n "\${INTEL_RENDER_NODE}" ]; then
    # Chromium needs the Intel VA-API device and loader environment before its
    # GPU process is created. MPV is independent: NativeVideoSurfaceManager
    # removes Chromium's GPU-selection variables before spawning MPV, so MPV
    # keeps its own automatic hwdec/device selection.
    export LICHTBLICK_FORCE_INTEL_GPU=1
    INTEL_RENDER_NAME="\${INTEL_RENDER_NODE##*/}"
    INTEL_VENDOR="$(cat "/sys/class/drm/\${INTEL_RENDER_NAME}/device/vendor")"
    INTEL_DEVICE="$(cat "/sys/class/drm/\${INTEL_RENDER_NAME}/device/device")"
    INTEL_SELECTOR="\${INTEL_VENDOR#0x}:\${INTEL_DEVICE#0x}!"
    export LICHTBLICK_RENDER_NODE="\${INTEL_RENDER_NODE}"
    export LIBVA_DRM_DEVICE="\${INTEL_RENDER_NODE}"
    export DRI_PRIME="\${INTEL_SELECTOR}"
    export MESA_VK_DEVICE_SELECT="\${INTEL_SELECTOR}"
    export MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE=1
    export __NV_PRIME_RENDER_OFFLOAD=0
    export __GLX_VENDOR_LIBRARY_NAME=mesa
    if [ -r /usr/share/glvnd/egl_vendor.d/50_mesa.json ]; then
      export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/50_mesa.json
    elif [ -r /etc/glvnd/egl_vendor.d/50_mesa.json ]; then
      export __EGL_VENDOR_LIBRARY_FILENAMES=/etc/glvnd/egl_vendor.d/50_mesa.json
    fi
    if [ -r /usr/share/vulkan/icd.d/intel_icd.x86_64.json ]; then
      export VK_DRIVER_FILES=/usr/share/vulkan/icd.d/intel_icd.x86_64.json
    fi
    echo "\${0##*/}: Binding Chromium VA-API to Intel \${INTEL_SELECTOR} via \${INTEL_RENDER_NODE}" >&2
  else
    # No usable Intel render node: do not force Chromium onto Intel. MPV can
    # still select its own backend, including NVDEC on NVIDIA systems.
    export LICHTBLICK_FORCE_INTEL_GPU=0
    echo "\${0##*/}: No accessible Intel render node found; Electron GPU selection is unchanged." >&2
  fi

  HOST_UBUNTU_VERSION="$(sed -n 's/^VERSION_ID=//p' /etc/os-release 2>/dev/null | head -n 1 | tr -d '"')"
  case "$(uname -m)" in
    x86_64|amd64) RUNTIME_ARCH=amd64 ;;
    *) RUNTIME_ARCH=unsupported ;;
  esac

  RUNTIME_ROOT=""
  CONFIG_HOME="\${XDG_CONFIG_HOME:-\${HOME:-}/.config}"
  DATA_HOME="\${XDG_DATA_HOME:-\${HOME:-}/.local/share}"
  if validate_system_vaapi; then
    unset LIBVA_DRIVER_NAME LIBVA_DRIVERS_PATH LICHTBLICK_LIBVA_ROOT
    export LICHTBLICK_DISABLE_PRIVATE_VAAPI=1
    export LD_LIBRARY_PATH="\${ORIGINAL_LD_LIBRARY_PATH}"
    export LICHTBLICK_VAAPI_STATUS=system
    echo "\${0##*/}: Using system VA-API runtime selected for this GPU." >&2
  elif [ "$?" -eq 2 ]; then
    unset LIBVA_DRIVER_NAME LIBVA_DRIVERS_PATH LICHTBLICK_LIBVA_ROOT
    export LICHTBLICK_DISABLE_PRIVATE_VAAPI=1
    export LD_LIBRARY_PATH="\${ORIGINAL_LD_LIBRARY_PATH}"
    export LICHTBLICK_VAAPI_STATUS=unknown
    echo "\${0##*/}: vainfo is unavailable; using system VA-API libraries without preflight validation." >&2
  elif [ "\${LICHTBLICK_DISABLE_PRIVATE_VAAPI:-0}" = "1" ]; then
    export LICHTBLICK_VAAPI_STATUS=unavailable
    echo "\${0##*/}: System VA-API is unavailable and private runtime is disabled." >&2
  else
    echo "\${0##*/}: System VA-API has no usable HEVC decoder; trying private runtimes." >&2
    RUNTIME_BASES=(
      "\${LICHTBLICK_LIBVA_ROOT:-}"
      "\${LICHTBLICK_H265_RUNTIME_DIR:-}"
      "\${CONFIG_HOME}/lichtblick/chrome-h265-libva-root"
      "\${CONFIG_HOME}/lichtblick/chrome-h265-runtime-root"
      "\${HERE}/resources/vaapi"
      "\${DATA_HOME}/lichtblick/chrome-h265-runtime"
    )
    for runtime_base in "\${RUNTIME_BASES[@]}"; do
      candidate_root="$(resolve_vaapi_runtime "\${runtime_base}" || true)"
      if [ -n "\${candidate_root}" ]; then
        if validate_vaapi_runtime "\${candidate_root}"; then
          RUNTIME_ROOT="\${candidate_root}"
          break
        fi
        echo "\${0##*/}: Private Intel VA-API runtime has no usable HEVC decoder at \${candidate_root}." >&2
      fi
    done

    if [ -n "\${RUNTIME_ROOT}" ]; then
      LIBVA_LIB_DIR="\${RUNTIME_ROOT}/lib/x86_64-linux-gnu"
      export LICHTBLICK_LIBVA_ROOT="\${RUNTIME_ROOT}"
      export LIBVA_DRIVER_NAME=iHD
      export LIBVA_DRIVERS_PATH="\${LIBVA_LIB_DIR}/dri"
      case ":\${LD_LIBRARY_PATH:-}:" in
        *":\${LIBVA_LIB_DIR}:"*) ;;
        *) export LD_LIBRARY_PATH="\${LIBVA_LIB_DIR}\${LD_LIBRARY_PATH:+:\${LD_LIBRARY_PATH}}" ;;
      esac
      unset LICHTBLICK_DISABLE_PRIVATE_VAAPI
      export LICHTBLICK_VAAPI_STATUS=private
      echo "\${0##*/}: Using private Intel VA-API runtime \${RUNTIME_ROOT}" >&2
    else
      unset LIBVA_DRIVER_NAME LIBVA_DRIVERS_PATH LICHTBLICK_LIBVA_ROOT
      export LICHTBLICK_DISABLE_PRIVATE_VAAPI=1
      export LD_LIBRARY_PATH="\${ORIGINAL_LD_LIBRARY_PATH}"
      export LICHTBLICK_VAAPI_STATUS=unavailable
      echo "\${0##*/}: No usable Intel VA-API runtime found; H.265 hardware decoding is unavailable." >&2
    fi
  fi
fi

# Fix for "Check failed: . : Invalid argument (22)" in zygote_host_impl_linux.cc.
# Chromium's zygote host stats the current directory; if CWD is deleted or on a
# filesystem that returns EINVAL, the process crashes before main() runs.
cd /

# Detect whether any sandbox method is available.
# Chromium prefers user namespaces, then falls back to the SUID chrome-sandbox.
# If neither works, spawn renderers without a sandbox (logged as a warning).
HAS_SUID=false
USERNS_OK=false

SANDBOX_HELPER="\${HERE}/chrome-sandbox"
if [ -u "\${SANDBOX_HELPER}" ] && [ -x "\${SANDBOX_HELPER}" ]; then
  HAS_SUID=true
fi

if [ -r /proc/sys/kernel/unprivileged_userns_clone ]; then
  if [ "$(cat /proc/sys/kernel/unprivileged_userns_clone)" = "1" ]; then
    USERNS_OK=true
  fi
else
  # Kernels >= 4.15 may not expose this sysctl — try to probe directly.
  if unshare --user --pid echo >/dev/null 2>&1; then
    USERNS_OK=true
  fi
fi

if [ "\${HAS_SUID}" != "true" ] && [ "\${USERNS_OK}" != "true" ]; then
  echo "\${0##*/}: No usable sandbox found (chrome-sandbox SUID check failed and user namespaces are unavailable)." >&2
  echo "\${0##*/}: Falling back to --no-sandbox. Renderer processes will not be sandboxed." >&2
  exec -a "$0" "\${REAL_BIN}" --no-sandbox "$@"
fi

exec -a "$0" "\${REAL_BIN}" "$@"
`;

  await fs.writeFile(wrapperScript, wrapperContent, { mode: 0o755 });
  log.info({ path: wrapperScript }, "Created Linux launcher wrapper script");
}
