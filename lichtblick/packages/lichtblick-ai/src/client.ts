// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import fs from "fs";
import http from "http";
import os from "os";
import { join as joinPath } from "path";

const DEFAULT_PORT = 52631;
const SESSION_FILE = joinPath(os.homedir(), ".lichtblick-suite", "ai-control.json");
export const AI_CONTROL_TOKEN_HEADER = "x-lichtblick-ai-token";
export const AI_CONTROL_REQUEST_ID_HEADER = "x-lichtblick-request-id";
export const AI_CONTROL_INSTANCE_ID_HEADER = "x-lichtblick-instance-id";

type SessionInfo = {
  port?: number;
  token?: string;
  instanceId?: string;
};

function readSessionInfo(): SessionInfo {
  const overrideFile = process.env.LICHTBLICK_AI_SESSION_FILE;
  const file = overrideFile ?? SESSION_FILE;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as SessionInfo;
  } catch {
    return {};
  }
}

export function resolveConnection(): { port: number; token?: string; instanceId?: string } {
  const session = readSessionInfo();
  const port = Number(process.env.LICHTBLICK_AI_PORT ?? session.port ?? DEFAULT_PORT);
  const token = process.env.LICHTBLICK_AI_TOKEN ?? session.token;
  const instanceId = process.env.LICHTBLICK_AI_INSTANCE_ID ?? session.instanceId;
  return { port, token, instanceId };
}

async function requestRaw(
  requestPath: string,
  method: "GET" | "POST",
  body?: unknown,
  extraHeaders?: Record<string, string>,
): Promise<unknown> {
  const { port, token, instanceId } = resolveConnection();
  const payload = body == undefined ? "" : JSON.stringify(body);
  const headers: Record<string, string> = { ...extraHeaders };
  if (method === "POST") {
    headers["content-type"] = "application/json";
    headers["content-length"] = String(Buffer.byteLength(payload));
  }
  if (token != undefined) {
    headers[AI_CONTROL_TOKEN_HEADER] = token;
  }
  if (instanceId != undefined) {
    headers[AI_CONTROL_INSTANCE_ID_HEADER] = instanceId;
  }
  return await new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: requestPath,
        method,
        headers,
      },
      (res) => {
        const chunks: Uint8Array[] = [];
        res.on("data", (chunk: Buffer | string) => {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          chunks.push(new Uint8Array(buffer));
        });
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          try {
            resolve(JSON.parse(text));
          } catch {
            resolve(text);
          }
        });
      },
    );
    req.on("error", reject);
    if (method === "POST" && payload.length > 0) {
      req.write(payload);
    }
    req.end();
  });
}

async function request(path: string, body: unknown = {}): Promise<unknown> {
  return await requestRaw(path, "POST", body);
}

export async function getHealth(): Promise<unknown> {
  return await requestRaw("/health", "GET");
}

export function formatClientError(error: unknown): { code: string; message: string } {
  const nodeError = error as NodeJS.ErrnoException | undefined;
  if (nodeError?.code === "ECONNREFUSED") {
    const { port } = resolveConnection();
    return {
      code: "AI_CONTROL_OFFLINE",
      message: `Cannot connect to Lichtblick AI control on 127.0.0.1:${port}. Start the Lichtblick desktop app first.`,
    };
  }
  return {
    code: "AI_CONTROL_ERROR",
    message: error instanceof Error ? error.message : String(error),
  };
}

export function isFailureResponse(result: unknown): boolean {
  return (
    typeof result === "object" &&
    result != undefined &&
    (result as { ok?: unknown }).ok === false
  );
}

export async function getStatus(): Promise<unknown> {
  return await request("/status");
}

export async function listTopics(): Promise<unknown> {
  return await request("/topics");
}

export async function listLayouts(): Promise<unknown> {
  return await request("/layouts");
}

export async function createLayout(name: string): Promise<unknown> {
  return await request("/layout/create", { name });
}

export async function applyLayout(layoutId: string): Promise<unknown> {
  return await request("/layout/apply", { layoutId });
}

export async function inspect(): Promise<unknown> {
  return await request("/inspect");
}

export async function getLayoutData(): Promise<unknown> {
  return await request("/layout/data");
}

export async function importLayout(layoutData: unknown): Promise<unknown> {
  return await request("/layout/import", layoutData);
}

export async function addPanel(type: string, config?: Record<string, unknown>): Promise<unknown> {
  return await request("/panel/add", { type, config });
}

export async function removePanel(panelId: string): Promise<unknown> {
  return await request("/panel/remove", { panelId });
}

export async function getPanelConfig(panelId: string): Promise<unknown> {
  return await request("/panel/config", { panelId });
}

export async function setPanelConfig(
  panelId: string,
  config: Record<string, unknown>,
): Promise<unknown> {
  return await request("/panel/config", { panelId, config });
}

export async function getPanelSchema(type: string): Promise<unknown> {
  return await request("/panel/schema", { type });
}

export async function describePanel(panelId: string): Promise<unknown> {
  return await request("/panel/describe", { panelId });
}

export async function applyPanelSettingsAction(
  panelId: string,
  action: Record<string, unknown>,
): Promise<unknown> {
  return await request("/panel/settings-action", { panelId, action });
}

export async function getPanelSettingsFields(panelId: string): Promise<unknown> {
  return await request("/panel/settings-fields", { panelId });
}

export async function setPanelSetting(
  panelId: string,
  path: string | string[],
  value: unknown,
  input?: string,
): Promise<unknown> {
  return await request("/panel/settings-set", { panelId, path, value, input });
}

export async function selectPanels(panelIds: string[]): Promise<unknown> {
  return await request("/panel/select", { panelIds });
}

export async function getTopicSchema(topic: string): Promise<unknown> {
  return await request("/topic/schema", { topic });
}

export async function describeTopic(topic: string): Promise<unknown> {
  return await request("/topic/describe", { topic });
}

export async function getPanelTemplates(): Promise<unknown> {
  return await request("/panel/templates");
}

export async function createPanelForTopic(
  topic: string,
  type?: string,
  config?: Record<string, unknown>,
): Promise<unknown> {
  return await request("/panel/create-for-topic", { topic, type, config });
}

export async function quickCreateLayout(params: {
  name?: string;
  panels: Array<{ type?: string; topic?: string; config?: Record<string, unknown> }>;
  direction?: "row" | "column";
}): Promise<unknown> {
  return await request("/layout/quick-create", params);
}

export async function getCapabilities(): Promise<unknown> {
  return await request("/capabilities");
}

export async function callCapability(
  capability: string,
  input?: Record<string, unknown>,
  options?: { requestId?: string },
): Promise<unknown> {
  return await requestRaw(
    "/rpc",
    "POST",
    { capability, input: input ?? {} },
    options?.requestId != undefined
      ? { [AI_CONTROL_REQUEST_ID_HEADER]: options.requestId }
      : undefined,
  );
}

export async function listSources(): Promise<unknown> {
  return await request("/sources");
}

export async function getSourceStatus(): Promise<unknown> {
  return await request("/source/status");
}

export async function getSourceSchema(sourceId: string): Promise<unknown> {
  return await request("/source/schema", { sourceId });
}

export async function connectSource(
  sourceId: string,
  params?: Record<string, string | undefined>,
): Promise<unknown> {
  return await request("/source/connect", { sourceId, params });
}

export async function openDesktopFiles(paths: string[]): Promise<unknown> {
  return await request("/desktop/open-files", { paths });
}

export async function getPlaybackStatus(): Promise<unknown> {
  return await request("/playback/status");
}

export async function startPlayback(): Promise<unknown> {
  return await request("/playback/play");
}

export async function pausePlayback(): Promise<unknown> {
  return await request("/playback/pause");
}

export async function seekPlayback(time: { sec: number; nsec: number } | number): Promise<unknown> {
  return await request("/playback/seek", { time });
}

export async function playUntil(time: { sec: number; nsec: number } | number): Promise<unknown> {
  return await request("/playback/play-until", { time });
}

export async function setPlaybackSpeed(speed: number): Promise<unknown> {
  return await request("/playback/speed", { speed });
}

export async function getWorkspaceState(): Promise<unknown> {
  return await request("/workspace/state");
}

export async function setWorkspaceSidebar(params: {
  side: "left" | "right";
  item?: string;
  open?: boolean;
  size?: number;
}): Promise<unknown> {
  return await request("/workspace/sidebar", params);
}

export async function updateWorkspaceDialog(params: {
  dialog: "dataSource" | "preferences";
  action: "open" | "close";
  item?: string;
  initialTab?: string;
}): Promise<unknown> {
  return await request("/workspace/dialog", params);
}

export async function openPanelSettings(): Promise<unknown> {
  return await request("/workspace/open-panel-settings");
}

export async function openLayoutBrowser(): Promise<unknown> {
  return await request("/workspace/open-layout-browser");
}
