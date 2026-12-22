// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/**
 * Ensure the standalone docs-site dependency tree is available before a
 * docs-site command runs. docs-site intentionally lives outside Yarn
 * workspaces, so a root install does not install Rspress for it.
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const docsSiteRoot = path.join(repoRoot, "docs-site");
const rspressBinary = path.join(
  docsSiteRoot,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "rspress.cmd" : "rspress",
);

if (fs.existsSync(rspressBinary)) {
  process.exit(0);
}

const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const result = spawnSync(npmCommand, ["ci", "--prefix", docsSiteRoot], {
  cwd: repoRoot,
  stdio: "inherit",
});

if (result.error) {
  console.error(`Failed to install docs-site dependencies: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
