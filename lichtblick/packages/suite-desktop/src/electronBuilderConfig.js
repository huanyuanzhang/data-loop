// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件实现 electronBuilderConfig 相关能力，是当前目录中的具体模块实现。

const { version: electronVersion } = require("electron/package.json");
const fs = require("fs");
const path = require("path");

const REQUIRED_H265_BUILD_MARKERS = [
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
];
function assertCustomElectronManifest(distPath) {
  const manifestPath = path.join(distPath, "manifest.txt");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `Custom Electron manifest is missing at ${manifestPath}; rebuild the H.265-enabled Electron before packaging.`,
    );
  }

  const manifest = fs.readFileSync(manifestPath, "utf8");
  const missingMarkers = REQUIRED_H265_BUILD_MARKERS.filter((marker) => !manifest.includes(marker));
  if (missingMarkers.length > 0) {
    throw new Error(
      `Custom Electron artifact at ${distPath} is missing required H.265 build markers: ${missingMarkers.join(", ")}. ` +
        "Rebuild it with electron-private/rebuild-linux-x64.sh before packaging.",
    );
  }
}

function getCustomElectronDist() {
  const configuredPath = process.env["LICHTBLICK_ELECTRON_DIST"]?.trim();
  if (configuredPath) {
    const distPath = path.resolve(configuredPath);
    assertCustomElectronManifest(distPath);
    return distPath;
  }

  // The checked-in Linux x64 build is the default for Linux packaging. Keep
  // other host/target combinations on the normal Electron distribution until
  // a matching custom archive is provided explicitly.
  // The bundled artifact is Linux x64 only. Do not accidentally use it when
  // electron-builder is explicitly producing an arm64 package on an x64 host.
  if (process.platform !== "linux" || process.arch !== "x64" || process.argv.includes("--arm64")) {
    return undefined;
  }

  const bundledDist = path.resolve(__dirname, "../../../electron-private/dist");
  const archive = path.join(bundledDist, `electron-v${electronVersion}-linux-x64.zip`);
  if (fs.existsSync(archive)) {
    try {
      assertCustomElectronManifest(bundledDist);
    } catch (error) {
      if (process.env["LICHTBLICK_ALLOW_SYSTEM_ELECTRON"] === "1") {
        console.warn(
          `${error instanceof Error ? error.message : String(error)}; explicitly allowing the system Electron distribution`,
        );
        return undefined;
      }
      throw error;
    }
    return bundledDist;
  }

  if (process.env["LICHTBLICK_ALLOW_SYSTEM_ELECTRON"] === "1") {
    console.warn(
      `Custom Electron archive is missing at ${archive}; explicitly allowing the system Electron distribution`,
    );
    return undefined;
  }

  throw new Error(
    `Custom Electron archive is required for Linux x64 H.265 packaging: ${archive}. ` +
      "Copy the verified artifact into electron-private/dist or set LICHTBLICK_ELECTRON_DIST. " +
      "Use LICHTBLICK_ALLOW_SYSTEM_ELECTRON=1 only for non-H.265 diagnostics.",
  );
}

/**
 * @param {{appPath: string}} params
 * @returns {import("electron-builder").Configuration}
 */
function makeElectronBuilderConfig(params) {
  const customElectronDist = getCustomElectronDist();
  const helpDocsPath = path.resolve(__dirname, "../../../docs-site/doc_build");
  if (!fs.existsSync(path.join(helpDocsPath, "index.html"))) {
    throw new Error(
      `Packaged help center is missing at ${helpDocsPath}; run 'yarn docs:build' before packaging.`,
    );
  }

  return {
    electronVersion,
    // A prebuilt Electron distribution can contain one zip per target
    // platform/architecture. electron-builder selects the matching archive
    // and does not compile or download Electron during the app build.
    ...(customElectronDist ? { electronDist: customElectronDist } : {}),
    appId: "dev.lichtblick.suite",
    npmRebuild: false,
    asar: true,
    directories: {
      app: params.appPath,
      buildResources: path.join(__dirname, "../resources"),
    },
    artifactName: "${name}-${version}-${os}-${arch}.${ext}",
    afterPack: path.resolve(__dirname, "afterPack.ts"),
    icon: path.join(__dirname, "../resources/icon/icon.icns"),
    protocols: [
      {
        name: "lichtblick",
        schemes: ["lichtblick"],
      },
    ],
    linux: {
      icon: path.join(__dirname, "../resources/icon/logo-desktop.png"),
      artifactName: "dviz-${version}-${os}-${arch}.${ext}",
      executableName: "dviz",
      desktop: {
        entry: {
          Name: "dviz",
          Icon: "/opt/Dviz/resources/icon/logo-desktop.png",
          StartupWMClass: "dviz",
        },
      },
      target: [
        {
          target: "deb",
          arch: ["x64", "arm64"],
        },
        {
          target: "tar.gz",
          arch: ["x64", "arm64"],
        },
      ],
      fileAssociations: [
        {
          ext: "bag",
          name: "ROS Bag File",
          mimeType: "application/octet-stream",
        },
        {
          ext: "mcap",
          name: "MCAP File",
          mimeType: "application/octet-stream",
        },
        {
          ext: "foxe",
          name: "Lichtblick Extension",
          mimeType: "application/zip",
        },
      ],
    },
    win: {
      target: [
        {
          target: "nsis",
          arch: ["x64", "arm64"],
        },
      ],
      icon: path.join(__dirname, "../resources/icon/icon.png"),
      fileAssociations: [
        {
          ext: "bag",
          name: "ROS Bag File",
          icon: path.join(__dirname, "../resources/icon/BagIcon.ico"),
        },
        {
          ext: "mcap",
          name: "MCAP File",
          icon: path.join(__dirname, "../resources/icon/McapIcon.ico"),
        },
        {
          ext: "foxe",
          name: "Lichtblick Extension",
          mimeType: "application/zip",
        },
      ],
    },
    // The NSIS installer registers the bundled Windows command wrapper in the
    // current user's PATH. The wrapper delegates to the same CLI bundle as
    // Linux and macOS and keeps the app install location configurable.
    nsis: {
      include: path.join(__dirname, "../resources/windows/installer.nsh"),
    },
    mac: {
      target: [
        {
          target: "dmg",
          arch: ["universal"],
        },
        {
          target: "pkg",
          arch: ["universal"],
        },
      ],
      category: "public.app-category.developer-tools",
      icon: path.join(__dirname, "../resources/icon/icon.icns"),
      entitlements: path.join(__dirname, "../resources/mac/entitlements.plist"),
      entitlementsInherit: path.join(__dirname, "../resources/mac/entitlements.plist"),
      extraFiles: [
        {
          from: path.join(
            require.resolve("quicklookjs/index.d.ts"),
            "../dist/PreviewExtension.appex",
          ),
          to: "PlugIns/PreviewExtension.appex",
        },
      ],
      extraResources: [
        { from: path.join(__dirname, "../resources/icon/BagIcon.png"), to: "BagIcon.png" },
        { from: path.join(__dirname, "../resources/icon/McapIcon.png"), to: "McapIcon.png" },
        { from: path.join(__dirname, "../resources/icon/FoxeIcon.png"), to: "FoxeIcon.png" },
      ],
      extendInfo: {
        CFBundleDocumentTypes: [
          {
            CFBundleTypeExtensions: ["bag"],
            CFBundleTypeIconFile: "BagIcon",
            CFBundleTypeName: "ROS Bag File",
            CFBundleTypeRole: "Viewer",
            LSHandlerRank: "Default",
            CFBundleTypeIconSystemGenerated: 1,
            LSItemContentTypes: ["org.ros.bag"],
          },
          {
            CFBundleTypeExtensions: ["mcap"],
            CFBundleTypeIconFile: "McapIcon",
            CFBundleTypeName: "MCAP File",
            CFBundleTypeRole: "Viewer",
            LSHandlerRank: "Owner",
            CFBundleTypeIconSystemGenerated: 1,
            LSItemContentTypes: ["dev.mcap.mcap"],
          },
          {
            CFBundleTypeExtensions: ["foxe"],
            CFBundleTypeIconFile: "FoxeIcon",
            CFBundleTypeName: "Lichtblick Extension File",
            CFBundleTypeRole: "Viewer",
            LSHandlerRank: "Owner",
            CFBundleTypeIconSystemGenerated: 1,
            LSItemContentTypes: ["dev.foxglove.extension"],
          },
        ],
        CFBundleURLTypes: [
          {
            CFBundleURLSchemes: ["foxglove"],
            CFBundleTypeRole: "Viewer",
          },
        ],
        UTExportedTypeDeclarations: [
          {
            UTTypeConformsTo: ["public.data", "public.log", "public.composite-content"],
            UTTypeDescription: "MCAP File",
            UTTypeIcons: { UTTypeIconText: "mcap" },
            UTTypeIdentifier: "dev.mcap.mcap",
            UTTypeTagSpecification: { "public.filename-extension": "mcap" },
            UTTypeReferenceURL: "https://mcap.dev/",
          },
          {
            UTTypeConformsTo: ["public.data", "public.archive", "public.zip-archive"],
            UTTypeDescription: "Lichtblick Extension File",
            UTTypeIcons: { UTTypeIconText: "foxe" },
            UTTypeIdentifier: "dev.foxglove.extension",
            UTTypeTagSpecification: { "public.filename-extension": "foxe" },
            UTTypeReferenceURL: "https://foxglove.dev/docs/studio/extensions/getting-started",
          },
        ],
        UTImportedTypeDeclarations: [
          {
            UTTypeConformsTo: ["public.data", "public.log", "public.composite-content"],
            UTTypeDescription: "ROS 1 Bag File",
            UTTypeIcons: { UTTypeIconText: "bag" },
            UTTypeIdentifier: "org.ros.bag",
            UTTypeTagSpecification: { "public.filename-extension": "bag" },
            UTTypeReferenceURL: "http://wiki.ros.org/Bags",
          },
        ],
      },
    },
    appx: {
      applicationId: "LichtblickSuite",
      backgroundColor: "#f7def6",
      displayName: "Lichtblick",
      identityName: "Lichtblick.Suite",
      publisher: "CN=Lichtblick, O=Lichtblick, L=San Francisco, S=California, C=US",
      publisherDisplayName: "Lichtblick",
      languages: ["en-US"],
      addAutoLaunchExtension: false,
      showNameOnTiles: false,
      setBuildNumber: false,
    },
    // The PKG installer creates the same `lichtblick-ai` command entry as
    // the Linux deb installer. DMG/ZIP installs keep the app self-contained
    // and can use the documented resource path or a user-created symlink.
    pkg: {
      scripts: path.join(__dirname, "../resources/mac/pkg-scripts"),
    },
    dmg: {
      background: path.join(__dirname, "../resources/dmg-background/background.png"),
      contents: [
        { x: 144, y: 170, type: "file" },
        { x: 390, y: 170, type: "link", path: "/Applications" },
      ],
    },
    extraResources: [
      {
        from: path.join(__dirname, "../resources/icon/logo-desktop.png"),
        to: "icon/logo-desktop.png",
      },
      {
        from: path.resolve(__dirname, "../../lichtblick-ai/dist/lichtblick-ai"),
        to: "lichtblick-ai",
      },
      {
        from: path.resolve(__dirname, "../../lichtblick-ai/dist/cli.js"),
        to: "lichtblick-ai.js",
      },
      {
        from: path.join(__dirname, "../resources/windows/lichtblick-ai.cmd"),
        to: "lichtblick-ai.cmd",
      },
      {
        from: path.join(__dirname, "../resources/windows/install-lichtblick-ai.ps1"),
        to: "install-lichtblick-ai.ps1",
      },
      {
        from: path.resolve(__dirname, "../../../scripts/install-electron-vaapi-runtime.sh"),
        to: "install-electron-vaapi-runtime.sh",
      },
      {
        from: path.resolve(__dirname, "../../../scripts/install-user-mpv.sh"),
        to: "install-user-mpv.sh",
      },
      {
        from: helpDocsPath,
        to: "help",
      },
    ],
    deb: {
      packageName: "dviz",
      depends: [
        "ffmpeg",
        "libgtk-3-0",
        "libnotify4",
        "libnss3",
        "libxtst6",
        "xdg-utils",
        "libatspi2.0-0",
        "libdrm2",
        "libgbm1",
        "libxcb-dri3-0",
        "vainfo",
        "libva2",
        "libva-drm2",
        "libva-x11-2",
        "curl",
        "ca-certificates",
      ],
      afterInstall: path.join(__dirname, "../resources/linux/deb/postinst"),
      afterRemove: path.join(__dirname, "../resources/linux/deb/prerm"),
    },
    snap: {
      confinement: "strict",
      grade: "stable",
      summary: "Integrated visualization and diagnosis tool for robotics",
    },
  };
}

module.exports = { makeElectronBuilderConfig };
