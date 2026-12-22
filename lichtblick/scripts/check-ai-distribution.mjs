#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";

const repoRoot = path.resolve(import.meta.dirname, "..");
const aiRoot = path.join(repoRoot, "packages", "lichtblick-ai");
const distRoot = path.join(aiRoot, "dist");
const requiredFiles = [
  "cli.js",
  "mcp.js",
  "lichtblick-ai/cli.js",
  "lichtblick-ai/mcp.js",
  "lichtblick-ai/SKILL.md",
  "lichtblick-ai/skill.md",
  "lichtblick-ai/README.md",
];

for (const relativePath of requiredFiles) {
  const filePath = path.join(distRoot, relativePath);
  if (!fs.existsSync(filePath)) {
    throw new Error(`AI distribution is missing ${relativePath}; run yarn ai:build first`);
  }
}

const cli = fs.readFileSync(path.join(distRoot, "cli.js"), "utf8");
const mcp = fs.readFileSync(path.join(distRoot, "mcp.js"), "utf8");
if (!cli.includes("AI_CONTROL_INSTANCE_ID_HEADER")) {
  throw new Error("Bundled CLI does not contain instance binding support");
}
if (!mcp.includes("server/discover") || !mcp.includes("2026-07-28")) {
  throw new Error("Bundled MCP server does not contain the modern discovery flow");
}

const manifest = JSON.parse(
  fs.readFileSync(
    path.join(repoRoot, "packages", "lichtblick-ai-contracts", "generated", "capabilities.json"),
    "utf8",
  ),
);
const implementedReadCapabilities = (manifest.capabilities ?? manifest).filter(
  (capability) => capability.status === "implemented" && capability.mode === "read",
);
if (implementedReadCapabilities.length === 0) {
  throw new Error("Generated capability manifest has no implemented read capabilities");
}

console.log(
  `AI distribution check passed: ${requiredFiles.length} files, ${implementedReadCapabilities.length} implemented read capabilities`,
);
