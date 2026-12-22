// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import fs from "fs";
import path from "path";

import {
  CAPABILITY_REGISTRY,
  CONTRACT_VERSION,
  DEFAULT_CAPABILITY_LIMITS,
  implementedCapabilityVersions,
  type CapabilityDescriptor,
} from "../src";

const OUTPUT_DIR = path.resolve(__dirname, "../generated");

function validateRegistry(registry: readonly CapabilityDescriptor[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const legacyPaths = new Map<string, string>();
  for (const capability of registry) {
    if (seen.has(capability.id)) {
      problems.push(`Duplicate capability id: ${capability.id}`);
    }
    seen.add(capability.id);

    if (capability.documentation.trim().length === 0) {
      problems.push(`Capability ${capability.id} is missing a documentation link`);
    }
    if (capability.summary.trim().length === 0) {
      problems.push(`Capability ${capability.id} is missing a summary`);
    }
    if (Object.keys(capability.inputSchema.properties ?? {}).length === 0) {
      if (capability.mode !== "read") {
        problems.push(`Non-read capability ${capability.id} has an empty input schema`);
      }
    }
    if (capability.mode !== "read") {
      if (capability.risk === "safe" && capability.mode === "destructive") {
        problems.push(`Destructive capability ${capability.id} must declare a risk level above safe`);
      }
      if (!capability.requiresConfirmation && capability.risk === "high") {
        problems.push(`High-risk capability ${capability.id} must require confirmation`);
      }
    }
    if (capability.version < 1) {
      problems.push(`Capability ${capability.id} has an invalid version ${capability.version}`);
    }
    if (capability.inputSchema.type == undefined || capability.outputSchema.type == undefined) {
      problems.push(`Capability ${capability.id} must declare input and output schema types`);
    }
    if (capability.errorCodes.length === 0) {
      problems.push(`Capability ${capability.id} must declare at least one stable error code`);
    }
    for (const legacy of capability.transports?.legacyHttpPaths ?? []) {
      const owner = legacyPaths.get(legacy);
      if (owner != undefined) {
        problems.push(`Legacy route ${legacy} is mapped to multiple capabilities: ${owner}, ${capability.id}`);
      }
      legacyPaths.set(legacy, capability.id);
    }

    if (capability.status === "implemented") {
      const transports = capability.transports;
      if (transports?.httpPath == undefined) {
        problems.push(`Implemented capability ${capability.id} is missing transports.httpPath`);
      }
      if (transports?.cliCommand == undefined) {
        problems.push(`Implemented capability ${capability.id} is missing transports.cliCommand`);
      }
      if (transports?.mcpTool == undefined) {
        problems.push(`Implemented capability ${capability.id} is missing transports.mcpTool`);
      }
    }
  }

  const callable = implementedCapabilityVersions();
  for (const capability of registry) {
    const declared = Object.prototype.hasOwnProperty.call(callable, capability.id);
    if (capability.status === "planned" && declared) {
      problems.push(`Planned capability ${capability.id} must not be exposed in the callable manifest`);
    }
    if (capability.status === "implemented" && !declared) {
      problems.push(`Implemented capability ${capability.id} is missing from the callable manifest`);
    }
  }
  return problems;
}

function jsonSchemaFieldSummary(schema: Record<string, unknown>): string {
  const properties = schema.properties as Record<string, unknown> | undefined;
  if (properties == undefined || Object.keys(properties).length === 0) {
    return "_(none)_";
  }
  const required = new Set((schema.required as string[] | undefined) ?? []);
  return Object.entries(properties)
    .map(([name, value]) => {
      const type = (value as { type?: string | string[] }).type ?? "object";
      const suffix = required.has(name) ? " (required)" : "";
      return `\`${name}\`: ${Array.isArray(type) ? type.join("|") : type}${suffix}`;
    })
    .join(", ");
}

function renderReference(registry: readonly CapabilityDescriptor[]): string {
  const implemented = registry.filter((item) => item.status === "implemented");
  const planned = registry.filter((item) => item.status === "planned");

  const lines: string[] = [
    "# Lichtblick AI Capability Reference",
    "",
    `> Generated from \`@lichtblick/ai-contracts\` registry. Do not edit by hand.`,
    `> Contract version: **${CONTRACT_VERSION}**`,
    "",
    "## Capability negotiation",
    "",
    "Every client (CLI, MCP, skill) must call the `capabilities` capability first and act on the",
    "returned manifest instead of assuming this build supports a command:",
    "",
    "```json",
    JSON.stringify(
      {
        contractVersion: CONTRACT_VERSION,
        appVersion: "<runtime>",
        capabilities: Object.fromEntries(implemented.map((c) => [c.id, c.version])),
        limits: DEFAULT_CAPABILITY_LIMITS,
      },
      undefined,
      2,
    ),
    "```",
    "",
    "## Transport",
    "",
    "- All capabilities are invoked over the local AI control HTTP server via `POST /rpc`",
    "  with body `{\"capability\": \"<id>\", \"input\": { ... }}`.",
    "- Responses use the unified envelope: `{\"ok\": true, \"data\": ...}` or",
    "  `{\"ok\": false, \"error\": {\"code\", \"message\", \"retryable\", \"details?\", \"documentation?\"}}`.",
    "- Legacy endpoints (`/topics`, `/topic/schema`, `/playback/status`, `/capabilities`) remain",
    "  available for older CLI versions and map to the same capability IDs.",
    "",
    "## Implemented capabilities",
    "",
    "| ID | Version | Mode | Risk | CLI | MCP tool | Documentation |",
    "|---|---|---|---|---|---|---|",
    ...implemented.map(
      (capability) =>
        `| \`${capability.id}\` | ${capability.version} | ${capability.mode} | ${capability.risk} | \`${
          capability.transports?.cliCommand ?? "-"
        }\` | \`${capability.transports?.mcpTool ?? "-"}\` | ${capability.documentation} |`,
    ),
    "",
    ...implemented.flatMap((capability) => [
      `### \`${capability.id}\``,
      "",
      capability.summary,
      "",
      `- Input: ${jsonSchemaFieldSummary(capability.inputSchema as Record<string, unknown>)}`,
      `- Output: ${jsonSchemaFieldSummary(capability.outputSchema as Record<string, unknown>)}`,
      `- Error codes: ${
        capability.errorCodes.length > 0
          ? capability.errorCodes.map((code) => `\`${code}\``).join(", ")
          : "_(none declared)_"
      }`,
      ...(capability.limits != undefined
        ? [`- Limits: \`${JSON.stringify(capability.limits)}\``]
        : []),
      ...((capability.transports?.legacyHttpPaths?.length ?? 0) > 0
        ? [`- Legacy routes: ${capability.transports?.legacyHttpPaths?.join(", ")}`]
        : []),
      "",
    ]),
    "## Planned capabilities (declared, not callable yet)",
    "",
    "| ID | Version | Mode | Risk | Summary |",
    "|---|---|---|---|---|",
    ...planned.map(
      (capability) =>
        `| \`${capability.id}\` | ${capability.version} | ${capability.mode} | ${
          capability.risk
        } | ${capability.summary} |`,
    ),
    "",
    "## Legacy route map",
    "",
    "Routes that predate the capability contract and stay callable for older clients:",
    "",
    "| Legacy HTTP route | Capability | Capability status |",
    "|---|---|---|",
    ...registry.flatMap((capability) =>
      (capability.transports?.legacyHttpPaths ?? []).map(
        (legacy) => `| \`${legacy}\` | \`${capability.id}\` | ${capability.status} |`,
      ),
    ),
    "",
    "## User guide backlinks",
    "",
    ...registry.map(
      (capability) =>
        `- \`${capability.id}\` → [${capability.documentation}](/${capability.documentation})`,
    ),
    "",
  ];
  return lines.join("\n");
}

function main(): void {
  const problems = validateRegistry(CAPABILITY_REGISTRY);
  if (problems.length > 0) {
    for (const problem of problems) {
      console.error(`registry problem: ${problem}`);
    }
    process.exitCode = 1;
    return;
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const capabilitiesJson = {
    contractVersion: CONTRACT_VERSION,
    limits: DEFAULT_CAPABILITY_LIMITS,
    capabilities: CAPABILITY_REGISTRY,
  };
  fs.writeFileSync(
    path.join(OUTPUT_DIR, "capabilities.json"),
    `${JSON.stringify(capabilitiesJson, undefined, 2)}\n`,
  );
  fs.writeFileSync(path.join(OUTPUT_DIR, "api-reference.md"), renderReference(CAPABILITY_REGISTRY));

  // eslint-disable-next-line no-restricted-syntax
  console.log(
    `generated ${CAPABILITY_REGISTRY.length} capabilities -> ${path.relative(
      process.cwd(),
      path.join(OUTPUT_DIR, "capabilities.json"),
    )}, api-reference.md`,
  );
}

main();
