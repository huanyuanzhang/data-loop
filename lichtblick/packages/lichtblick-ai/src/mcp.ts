// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { fromJsonSchema, McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";

import { CAPABILITY_REGISTRY, type CapabilityDescriptor } from "@lichtblick/ai-contracts";

import { callCapability, formatClientError, isFailureResponse } from "./client";

const SERVER_NAME = "lichtblick-ai";
const SERVER_VERSION = "1.0.0";

export type McpTool = {
  name: string;
  description: string;
  inputSchema: unknown;
  annotations: {
    readOnlyHint: boolean;
    destructiveHint: boolean;
    idempotentHint: boolean;
  };
};

function capabilityToTool(capability: CapabilityDescriptor): McpTool | undefined {
  const name = capability.transports?.mcpTool;
  if (name == undefined) {
    return undefined;
  }
  return {
    name,
    description: capability.summary,
    inputSchema: capability.inputSchema,
    annotations: {
      readOnlyHint: capability.mode === "read",
      destructiveHint: capability.mode === "destructive",
      idempotentHint: capability.mode === "read",
    },
  };
}

/** Returns the registry-derived read-only tool catalog used by the server. */
export function listMcpTools(): McpTool[] {
  return CAPABILITY_REGISTRY.filter(
    (capability) => capability.status === "implemented" && capability.mode === "read",
  )
    .map((capability) => capabilityToTool(capability))
    .filter((tool): tool is McpTool => tool != undefined);
}

function getReadOnlyCapability(toolName: string): CapabilityDescriptor | undefined {
  return CAPABILITY_REGISTRY.find(
    (capability) =>
      capability.status === "implemented" &&
      capability.mode === "read" &&
      capability.transports?.mcpTool === toolName,
  );
}

async function callTool(
  capability: CapabilityDescriptor,
  args: Record<string, unknown>,
): Promise<CallToolResult> {
  try {
    const response = await callCapability(capability.id, args);
    if (isFailureResponse(response)) {
      return {
        isError: true,
        content: [
          {
            type: "text",
            text: JSON.stringify({
              error: (response as { error?: unknown }).error,
              nextStep:
                "Read error.code; retry only when error.retryable is true and the action is read-only.",
            }),
          },
        ],
      };
    }
    const payload =
      typeof response === "object" && response != undefined && (response as { ok?: unknown }).ok === true
        ? (response as { data?: unknown }).data
        : response;
    return {
      content: [{ type: "text", text: JSON.stringify(payload) }],
    };
  } catch (error) {
    const formatted = formatClientError(error);
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: JSON.stringify({ error: formatted, nextStep: "Ensure Lichtblick desktop is running." }),
        },
      ],
    };
  }
}

export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    { capabilities: { tools: {} } },
  );

  for (const tool of listMcpTools()) {
    const capability = getReadOnlyCapability(tool.name);
    if (capability == undefined) {
      continue;
    }
    server.registerTool(
      tool.name,
      {
        description: tool.description,
        inputSchema: fromJsonSchema(capability.inputSchema as Record<string, unknown>),
        annotations: tool.annotations,
      },
      async (args) => await callTool(capability, args as Record<string, unknown>),
    );
  }

  return server;
}

/**
 * Starts the MCP v2 stdio server. `legacy: "reject"` makes the selected
 * protocol explicit: clients must use the 2026-07-28 discovery flow instead
 * of silently falling back to the old initialize handshake.
 */
export async function runMcpServer(): Promise<void> {
  const handle = serveStdio(() => createMcpServer(), {
    legacy: "reject",
    onerror: (error) => {
      process.stderr.write(
        `lichtblick-ai mcp: ${error instanceof Error ? error.message : String(error)}\n`,
      );
    },
  });

  await new Promise<void>((resolve) => {
    process.stdin.once("close", () => {
      void handle.close().finally(resolve);
    });
  });
}

// When executed directly (e.g. `node mcp.js` or `lichtblick-ai-mcp`), start
// the stdio server. When imported by cli.ts, main() calls runMcpServer().
if (require.main === module) {
  void runMcpServer().catch((error: unknown) => {
    process.stderr.write(
      `lichtblick-ai mcp failed: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  });
}
