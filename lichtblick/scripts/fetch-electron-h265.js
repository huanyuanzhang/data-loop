// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const packageName = process.env.LICHTBLICK_ELECTRON_NPM_PACKAGE?.trim() || "lichtblick-electron-h265-linux-x64";
const packageVersion = process.env.LICHTBLICK_ELECTRON_NPM_VERSION?.trim() || "43.2.0-h265.20260805";
const registry =
  process.env.LICHTBLICK_ELECTRON_NPM_REGISTRY?.trim() ||
  "http://nexus.deepway-inc.com/repository/npm-group/";
const distPath = path.resolve(
  process.env.LICHTBLICK_ELECTRON_DIST?.trim() || path.join(repoRoot, "electron-private", "dist"),
);
const requiredMarkers = [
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

function fail(message) {
  console.error(`[electron-h265] ${message}`);
  process.exit(1);
}

function archivePath() {
  return path.join(distPath, `electron-v${packageVersion.split("-")[0]}-linux-x64.zip`);
}

function archiveContainsElectron(archive) {
  const result = childProcess.spawnSync("unzip", ["-Z1", archive], { encoding: "utf8" });
  if (result.error || result.status !== 0) {
    return false;
  }
  return result.stdout.split(/\r?\n/).some((entry) => entry.trim() === "electron");
}

function validateDist(candidatePath) {
  const archive = path.join(candidatePath, path.basename(archivePath()));
  const manifestPath = path.join(candidatePath, "manifest.txt");
  const sumsPath = path.join(candidatePath, "SHA256SUMS");
  if (!fs.existsSync(archive) || !fs.existsSync(manifestPath) || !fs.existsSync(sumsPath)) {
    return false;
  }

  const manifest = fs.readFileSync(manifestPath, "utf8");
  return (
    archiveContainsElectron(archive) &&
    requiredMarkers.every((marker) => manifest.includes(marker))
  );
}

function npmEnvironment() {
  const environment = { ...process.env };
  try {
    if (new URL(registry).hostname === "nexus.deepway-inc.com") {
      for (const key of ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"]) {
        delete environment[key];
      }
    }
  } catch {
    // npm will provide the useful URL validation error.
  }
  return environment;
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function verifyChecksum(extractedPath) {
  const sums = fs.readFileSync(path.join(extractedPath, "SHA256SUMS"), "utf8");
  const archive = path.join(extractedPath, path.basename(archivePath()));
  const expected = sums
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .find((parts) => parts[1] === path.basename(archive));
  if (!expected || expected[0] !== sha256(archive)) {
    fail(`SHA256SUMS verification failed for ${archive}`);
  }
}

function run() {
  if (process.platform !== "linux" || process.arch !== "x64") {
    console.log("[electron-h265] Linux x64 artifact is not needed on this host; skipping");
    return;
  }
  if (validateDist(distPath)) {
    console.log(`[electron-h265] using verified local artifact in ${distPath}`);
    return;
  }

  fs.mkdirSync(distPath, { recursive: true });
  const tempPath = fs.mkdtempSync(path.join(os.tmpdir(), "lichtblick-electron-h265-"));
  try {
    console.log(`[electron-h265] fetching ${packageName}@${packageVersion} from ${registry}`);
    const result = childProcess.spawnSync(
      "npm",
      ["pack", `${packageName}@${packageVersion}`, "--ignore-scripts", "--pack-destination", tempPath, "--registry", registry],
      { env: npmEnvironment(), stdio: "inherit" },
    );
    if (result.error || result.status !== 0) {
      fail(`npm pack failed${result.error ? `: ${result.error.message}` : ""}`);
    }

    const tarball = fs.readdirSync(tempPath).find((entry) => entry.endsWith(".tgz"));
    if (!tarball) {
      fail(`npm pack did not produce a package in ${tempPath}`);
    }
    const extract = childProcess.spawnSync("tar", ["-xzf", path.join(tempPath, tarball), "-C", tempPath], {
      stdio: "inherit",
    });
    if (extract.error || extract.status !== 0) {
      fail(`tar extraction failed${extract.error ? `: ${extract.error.message}` : ""}`);
    }
    const extractedPath = path.join(tempPath, "package");
    verifyChecksum(extractedPath);
    if (!validateDist(extractedPath)) {
      fail(`Nexus package is missing required H.265 markers: ${extractedPath}`);
    }

    for (const file of [path.basename(archivePath()), "manifest.txt", "SHA256SUMS"]) {
      fs.copyFileSync(path.join(extractedPath, file), path.join(distPath, file));
    }
    console.log(`[electron-h265] installed verified artifact in ${distPath}`);
  } finally {
    fs.rmSync(tempPath, { recursive: true, force: true });
  }
}

run();
