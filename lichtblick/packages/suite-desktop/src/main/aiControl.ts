// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import crypto from "crypto";
import { BrowserWindow, ipcMain, type IpcMainEvent } from "electron";
import fs from "fs";
import http from "http";
import os from "os";
import path from "path";


import {
  AI_ERROR_CODE,
  AI_RPC_HTTP_PATH,
  DEFAULT_CAPABILITY_LIMITS,
  getCapabilityDescriptor,
  httpStatusForErrorCode,
  type AIErrorCode,
  type AIResponse,
  type CapabilityLimits,
} from "@lichtblick/ai-contracts";
import { PromiseTimeoutError, promiseTimeout } from "@lichtblick/den/async";
import Logger from "@lichtblick/log";

import injectFilesToOpen from "./injectFilesToOpen";

export const DEFAULT_AI_CONTROL_PORT = 52631;

/** Header carrying the per-session credential printed by the desktop app. */
export const AI_CONTROL_TOKEN_HEADER = "x-lichtblick-ai-token";
/** Optional idempotency key for write capabilities. */
export const AI_CONTROL_REQUEST_ID_HEADER = "x-lichtblick-request-id";
/** Header carrying the desktop process instance selected by the client. */
export const AI_CONTROL_INSTANCE_ID_HEADER = "x-lichtblick-instance-id";
/** Predictable session file location shared with the CLI. */
export const AI_CONTROL_SESSION_DIR = path.join(os.homedir(), ".lichtblick-suite");
export const AI_CONTROL_SESSION_FILE = path.join(AI_CONTROL_SESSION_DIR, "ai-control.json");

const WRITE_DEDUPE_TTL_MS = 5 * 60 * 1000;

const log = Logger.getLogger(__filename);

type AIControlRequest = {
  path: string;
  payload?: Record<string, unknown>;
};

type SessionFile = {
  port: number;
  token: string;
  instanceId: string;
  pid: number;
  startedAt: string;
};

const ALLOWED_LEGACY_PATHS: ReadonlySet<string> = new Set([
  AI_RPC_HTTP_PATH,
  "/status",
  "/topics",
  "/topic/schema",
  "/topic/describe",
  "/layouts",
  "/layout/data",
  "/layout/import",
  "/layout/apply",
  "/layout/create",
  "/layout/quick-create",
  "/panel/add",
  "/panel/remove",
  "/panel/config",
  "/panel/schema",
  "/panel/describe",
  "/panel/settings-fields",
  "/panel/settings-set",
  "/panel/settings-action",
  "/panel/select",
  "/panel/templates",
  "/panel/create-for-topic",
  "/inspect",
  "/playback/status",
  "/playback/play",
  "/playback/pause",
  "/playback/seek",
  "/playback/play-until",
  "/playback/speed",
  "/workspace/state",
  "/workspace/sidebar",
  "/workspace/dialog",
  "/workspace/open-panel-settings",
  "/workspace/open-layout-browser",
  "/sources",
  "/source/status",
  "/source/schema",
  "/source/connect",
  "/desktop/open-files",
]);

type AIControlBridgeErrorInit = {
  code: AIErrorCode;
  message: string;
  retryable?: boolean;
  details?: Record<string, unknown>;
};

class AIControlBridgeError extends Error {
  public readonly code: AIErrorCode;
  public readonly retryable: boolean;
  public readonly details?: Record<string, unknown>;

  public constructor(params: AIControlBridgeErrorInit) {
    super(params.message);
    this.name = "AIControlBridgeError";
    this.code = params.code;
    this.retryable = params.retryable ?? false;
    this.details = params.details;
  }
}

function errorEnvelope(error: AIControlBridgeErrorInit): AIResponse<never> {
  return {
    ok: false,
    error: {
      code: error.code,
      message: error.message,
      retryable: error.retryable ?? false,
      ...(error.details != undefined ? { details: error.details } : {}),
    },
  };
}

function sendJson(
  res: http.ServerResponse,
  statusCode: number,
  payload: unknown,
  limits: CapabilityLimits,
): void {
  const text = JSON.stringify(payload) ?? "";
  if (Buffer.byteLength(text, "utf8") > limits.maxResponseBytes) {
    const tooLarge = errorEnvelope({
      code: AI_ERROR_CODE.PAYLOAD_TOO_LARGE,
      message: `Response exceeds maxResponseBytes (${limits.maxResponseBytes})`,
      details: { maxResponseBytes: limits.maxResponseBytes },
    });
    const fallback = JSON.stringify(tooLarge);
    res.writeHead(413, { "content-type": "application/json" });
    res.end(fallback);
    return;
  }
  res.writeHead(statusCode, { "content-type": "application/json" });
  res.end(text);
}

type PendingRendererResponse = {
  senderId: number;
  resolve: (value: unknown) => void;
};

function getTargetWindow(): BrowserWindow | undefined {
  return BrowserWindow.getAllWindows()
    .filter((browserWindow) => !browserWindow.isDestroyed())
    .sort((left, right) => left.webContents.id - right.webContents.id)[0];
}

async function invokeRenderer(
  request: AIControlRequest,
  pendingResponses: Map<string, PendingRendererResponse>,
  timeoutMs: number,
): Promise<unknown> {
  const browserWindow = getTargetWindow();
  if (!browserWindow) {
    throw new AIControlBridgeError({
      code: AI_ERROR_CODE.BRIDGE_NOT_READY,
      message: "No running Lichtblick window found",
    });
  }

  const requestId = crypto.randomUUID();
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingResponses.delete(requestId);
      reject(
        new AIControlBridgeError({
          code: AI_ERROR_CODE.TIMEOUT,
          message: `AI control renderer request timed out after ${timeoutMs}ms`,
          retryable: true,
          details: { requestTimeoutMs: timeoutMs },
        }),
      );
    }, timeoutMs);
    pendingResponses.set(requestId, {
      senderId: browserWindow.webContents.id,
      resolve: (value) => {
        clearTimeout(timer);
        pendingResponses.delete(requestId);
        resolve(value);
      },
    });
    try {
      browserWindow.webContents.send("ai-control-request", { requestId, request });
    } catch (error) {
      clearTimeout(timer);
      pendingResponses.delete(requestId);
      reject(
        new AIControlBridgeError({
          code: AI_ERROR_CODE.TRANSPORT_ERROR,
          message: error instanceof Error ? error.message : String(error),
          retryable: true,
        }),
      );
    }
  });
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  description: string,
): Promise<T> {
  try {
    return await promiseTimeout(promise, timeoutMs);
  } catch (error) {
    if (error instanceof PromiseTimeoutError) {
      throw new AIControlBridgeError({
        code: AI_ERROR_CODE.TIMEOUT,
        message: `AI control request timed out after ${timeoutMs}ms: ${description}`,
        retryable: true,
        details: { requestTimeoutMs: timeoutMs },
      });
    }
    throw error;
  }
}

async function getBridgeStatus(
  pendingResponses: Map<string, PendingRendererResponse>,
): Promise<{
  bridgeReady: boolean;
  hasWindow: boolean;
  windowCount: number;
}> {
  const browserWindow = getTargetWindow();
  if (!browserWindow) {
    return { bridgeReady: false, hasWindow: false, windowCount: 0 };
  }

  const bridgeReady = await invokeRenderer({ path: "/__health" }, pendingResponses, 500).then(
    () => true,
    () => false,
  );
  return {
    bridgeReady,
    hasWindow: true,
    windowCount: BrowserWindow.getAllWindows().length,
  };
}

function writeSessionFile(port: number, token: string, instanceId: string): void {
  const session: SessionFile = {
    port,
    token,
    instanceId,
    pid: process.pid,
    startedAt: new Date().toISOString(),
  };
  try {
    fs.mkdirSync(AI_CONTROL_SESSION_DIR, { recursive: true, mode: 0o700 });
    fs.writeFileSync(AI_CONTROL_SESSION_FILE, `${JSON.stringify(session, undefined, 2)}\n`, {
      mode: 0o600,
    });
  } catch (error) {
    log.warn(
      `Failed to write AI control session file at ${AI_CONTROL_SESSION_FILE}: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

function removeSessionFile(token: string): void {
  try {
    const session = JSON.parse(fs.readFileSync(AI_CONTROL_SESSION_FILE, "utf8")) as Partial<SessionFile>;
    if (session.token === token) {
      fs.unlinkSync(AI_CONTROL_SESSION_FILE);
    }
  } catch {
    // The file may already be gone or belong to a newer desktop process.
  }
}

/**
 * Generates a fresh per-session credential. Rotating on every app start acts as
 * the regeneration entry point and invalidates stale CLI credentials.
 */
export function createAIControlToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

function tokensMatch(provided: string | undefined, expected: string): boolean {
  if (provided == undefined) {
    return false;
  }
  const a = new Uint8Array(Buffer.from(provided));
  const b = new Uint8Array(Buffer.from(expected));
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function isAllowedOrigin(origin: string | undefined): boolean {
  // A local CLI sends no Origin. Electron file:// pages may send "file://" or "null".
  if (origin == undefined || origin === "" || origin === "null" || origin === "file://") {
    return true;
  }
  return origin.startsWith("file://");
}

function isAllowedHost(host: string | undefined, port: number): boolean {
  if (host == undefined) {
    return false;
  }
  const normalized = host.toLowerCase();
  return (
    normalized === `127.0.0.1:${port}` ||
    normalized === `localhost:${port}` ||
    normalized === `[::1]:${port}`
  );
}

async function readBody(req: http.IncomingMessage, maxRequestBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req as AsyncIterable<Buffer | Uint8Array | string>) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > maxRequestBytes) {
      throw new AIControlBridgeError({
        code: AI_ERROR_CODE.PAYLOAD_TOO_LARGE,
        message: `Request body exceeds maxRequestBytes (${maxRequestBytes})`,
        details: { maxRequestBytes },
      });
    }
    chunks.push(buffer);
  }
  return chunks.length > 0
    ? Buffer.concat(chunks as unknown as readonly Uint8Array[]).toString("utf8")
    : "{}";
}

async function openDesktopFiles(filePaths: unknown): Promise<unknown> {
  if (!Array.isArray(filePaths) || filePaths.length === 0) {
    throw new Error("Missing file paths");
  }

  const browserWindow = getTargetWindow();
  if (!browserWindow) {
    throw new Error("No running Lichtblick window found");
  }

  const normalizedPaths = filePaths.map((filePath) => {
    if (typeof filePath !== "string" || filePath.length === 0) {
      throw new Error("File paths must be non-empty strings");
    }
    return path.resolve(filePath);
  });

  await injectFilesToOpen(browserWindow.webContents.debugger, normalizedPaths);
  return {
    opened: normalizedPaths,
    count: normalizedPaths.length,
  };
}

function stableValue(value: unknown, seen: WeakSet<object>): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stableValue(item, seen));
  }
  if (value != undefined && typeof value === "object") {
    if (seen.has(value)) {
      return "[cyclic]";
    }
    seen.add(value);
    const record = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      output[key] = stableValue(record[key], seen);
    }
    seen.delete(value);
    return output;
  }
  return value;
}

/** Canonical, key-sorted JSON so the same body always hashes the same. */
function stableStringify(value: unknown): string {
  return JSON.stringify(stableValue(value, new WeakSet<object>())) ?? "";
}

function hashPayload(payload: Record<string, unknown> | undefined): string {
  return crypto.createHash("sha256").update(stableStringify(payload ?? {})).digest("hex");
}

export type AIControlServerOptions = {
  port?: number;
  limits?: Partial<CapabilityLimits>;
  token?: string;
  instanceId?: string;
};

export function startAIControlServer(options: AIControlServerOptions = {}): http.Server {
  const port = options.port ?? DEFAULT_AI_CONTROL_PORT;
  const limits: CapabilityLimits = { ...DEFAULT_CAPABILITY_LIMITS, ...options.limits };
  const token = options.token ?? createAIControlToken();
  const instanceId = options.instanceId ?? crypto.randomUUID();
  const pendingResponses = new Map<string, PendingRendererResponse>();
  type IssuedPlan = {
    contentHash: string;
    confirmationToken: string;
    expiresAt: number;
  };
  const issuedPlans = new Map<string, IssuedPlan>();

  const onAIControlResponse = (
    event: IpcMainEvent,
    requestId: unknown,
    response: unknown,
  ): void => {
    if (typeof requestId !== "string") {
      return;
    }
    const pending = pendingResponses.get(requestId);
    if (pending == undefined || pending.senderId !== event.sender.id) {
      return;
    }
    pending.resolve(response);
  };
  ipcMain.on("ai-control-response", onAIControlResponse);

  let inFlight = 0;
  type DedupeEntry =
    | { kind: "pending"; expiresAt: number; contentHash: string; promise: Promise<AIResponse<unknown>> }
    | { kind: "done"; expiresAt: number; contentHash: string; response: AIResponse<unknown> };
  const writeDedupe = new Map<string, DedupeEntry>();

  function planBody(plan: Record<string, unknown>): Record<string, unknown> {
    const { planId: _planId, confirmationToken: _confirmationToken, ...body } = plan;
    return body;
  }

  function prepareRpcPayload(payload: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
    if (payload?.capability !== "layout.apply-plan") {
      return payload;
    }
    const rawInput = payload.input;
    if (rawInput == undefined || typeof rawInput !== "object" || Array.isArray(rawInput)) {
      return payload;
    }
    const input = rawInput as Record<string, unknown>;
    const rawPlan = input.plan;
    if (rawPlan == undefined || typeof rawPlan !== "object" || Array.isArray(rawPlan)) {
      return payload;
    }
    const plan = rawPlan as Record<string, unknown>;
    const planId =
      typeof input.planId === "string"
        ? input.planId
        : typeof plan.planId === "string"
          ? plan.planId
          : undefined;
    const confirmationToken =
      typeof input.confirmationToken === "string"
        ? input.confirmationToken
        : typeof plan.confirmationToken === "string"
          ? plan.confirmationToken
          : undefined;
    if (planId == undefined || confirmationToken == undefined) {
      throw new AIControlBridgeError({
        code: AI_ERROR_CODE.INVALID_REQUEST,
        message: "layout.apply-plan requires a server-issued planId and confirmationToken",
      });
    }
    const issued = issuedPlans.get(planId);
    if (
      issued == undefined ||
      Date.now() > issued.expiresAt ||
      issued.confirmationToken !== confirmationToken ||
      issued.contentHash !== hashPayload(planBody(plan))
    ) {
      issuedPlans.delete(planId);
      throw new AIControlBridgeError({
        code: AI_ERROR_CODE.INVALID_REQUEST,
        message: "The layout plan confirmation is missing, expired, or does not match the plan",
        details: { planId },
      });
    }
    return {
      ...payload,
      input: {
        ...input,
        plan: planBody(plan),
        planId,
        confirmationToken,
        confirm: true,
      },
    };
  }

  function issuePlanReceipt(response: unknown): unknown {
    const envelope = response as AIResponse<unknown>;
    if (!envelope.ok || envelope.data == undefined || typeof envelope.data !== "object") {
      return response;
    }
    const planId = crypto.randomUUID();
    const confirmationToken = crypto.randomBytes(32).toString("hex");
    const data = envelope.data as Record<string, unknown>;
    issuedPlans.set(planId, {
      contentHash: hashPayload(data),
      confirmationToken,
      expiresAt: Date.now() + WRITE_DEDUPE_TTL_MS,
    });
    return {
      ok: true,
      data: { ...data, planId, confirmationToken },
    } satisfies AIResponse<unknown>;
  }

  function pruneDedupe(): void {
    const now = Date.now();
    for (const [key, entry] of writeDedupe) {
      if (now > entry.expiresAt) {
        writeDedupe.delete(key);
      }
    }
  }

  /**
   * Registers a write request id *before* the renderer is invoked so concurrent
   * duplicates share one execution, and keeps tracking the in-flight promise
   * after a timeout so a retry cannot execute the same write twice.
   */
  async function runDeduplicatedWrite(
    key: string,
    request: AIControlRequest,
    contentHash: string,
  ): Promise<AIResponse<unknown>> {
    const tracked = invokeRenderer(request, pendingResponses, limits.requestTimeoutMs)
      .then((data) => {
        const envelope = data as AIResponse<unknown>;
        writeDedupe.set(key, {
          kind: "done",
          expiresAt: Date.now() + WRITE_DEDUPE_TTL_MS,
          contentHash,
          response: envelope,
        });
        return envelope;
      })
      .catch((error: unknown) => {
        // Transport/renderer failures leave no applied write, so allow a retry.
        writeDedupe.delete(key);
        throw error;
      });
    writeDedupe.set(key, {
      kind: "pending",
      expiresAt: Date.now() + WRITE_DEDUPE_TTL_MS,
      contentHash,
      promise: tracked,
    });
    return await tracked;
  }

  function pendingDedupe(key: string): DedupeEntry | undefined {
    const entry = writeDedupe.get(key);
    if (!entry) {
      return undefined;
    }
    if (Date.now() > entry.expiresAt) {
      writeDedupe.delete(key);
      return undefined;
    }
    return entry;
  }

  const server = http.createServer(async (req, res) => {
    const startedAt = Date.now();
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const auditedPath = url.pathname;
    let counted = false;

    try {
      if (!isAllowedHost(req.headers.host, port)) {
        throw new AIControlBridgeError({
          code: AI_ERROR_CODE.AUTHORIZATION_REQUIRED,
          message: `Unexpected Host header: ${req.headers.host ?? "(missing)"}`,
        });
      }
      if (!isAllowedOrigin(req.headers.origin)) {
        throw new AIControlBridgeError({
          code: AI_ERROR_CODE.AUTHORIZATION_REQUIRED,
          message: `Cross-origin AI control requests are not allowed: ${req.headers.origin ?? ""}`,
        });
      }

      const providedToken = req.headers[AI_CONTROL_TOKEN_HEADER];
      if (!tokensMatch(typeof providedToken === "string" ? providedToken : undefined, token)) {
        throw new AIControlBridgeError({
          code: AI_ERROR_CODE.AUTHORIZATION_REQUIRED,
          message: "Missing or invalid AI control token",
          details: { tokenHeader: AI_CONTROL_TOKEN_HEADER },
        });
      }

      const providedInstanceId = req.headers[AI_CONTROL_INSTANCE_ID_HEADER];
      if (typeof providedInstanceId === "string" && providedInstanceId !== instanceId) {
        throw new AIControlBridgeError({
          code: AI_ERROR_CODE.INSTANCE_MISMATCH,
          message: "The requested desktop instance is no longer active",
          details: { instanceId: providedInstanceId },
        });
      }

      if (inFlight >= limits.maxConcurrentRequests) {
        throw new AIControlBridgeError({
          code: AI_ERROR_CODE.RATE_LIMITED,
          message: `Too many concurrent AI control requests (max ${limits.maxConcurrentRequests})`,
          retryable: true,
          details: { maxConcurrentRequests: limits.maxConcurrentRequests },
        });
      }
      inFlight += 1;
      counted = true;

      if (req.method === "GET" && url.pathname === "/health") {
        sendJson(res, 200, { ok: true, data: await getBridgeStatus(pendingResponses) }, limits);
        return;
      }

      if (req.method !== "POST") {
        sendJson(res, 405, errorEnvelope({
          code: AI_ERROR_CODE.INVALID_REQUEST,
          message: "method not allowed",
        }), limits);
        return;
      }

      const body = await readBody(req, limits.maxRequestBytes);
      const payload =
        body.trim().length > 0 ? (JSON.parse(body) as Record<string, unknown>) : undefined;

      if (url.pathname === "/desktop/open-files") {
        const data = await openDesktopFiles(payload?.paths);
        sendJson(res, 200, { ok: true, data }, limits);
        return;
      }

      const rpcPayload =
        url.pathname === AI_RPC_HTTP_PATH ? prepareRpcPayload(payload) : payload;

      if (!ALLOWED_LEGACY_PATHS.has(url.pathname)) {
        throw new AIControlBridgeError({
          code: AI_ERROR_CODE.CAPABILITY_UNAVAILABLE,
          message: `Unsupported AI control path: ${url.pathname}`,
        });
      }

      const requestIdHeader = req.headers[AI_CONTROL_REQUEST_ID_HEADER];
      const requestId = typeof requestIdHeader === "string" ? requestIdHeader : undefined;
      if (url.pathname === AI_RPC_HTTP_PATH && requestId != undefined) {
        const capability = rpcPayload?.capability;
        const descriptor =
          typeof capability === "string" ? getCapabilityDescriptor(capability) : undefined;
        if (descriptor != undefined && descriptor.mode !== "read") {
          pruneDedupe();
          const dedupeKey = `${capability}:${requestId}`;
          const contentHash = hashPayload(payload);
          const existing = pendingDedupe(dedupeKey);
          if (existing != undefined) {
            if (existing.contentHash !== contentHash) {
              throw new AIControlBridgeError({
                code: AI_ERROR_CODE.INVALID_REQUEST,
                message: "Request id reused with different content",
                details: { capability, requestId },
              });
            }
            res.setHeader("x-lichtblick-deduplicated", "true");
            // An in-flight duplicate awaits the original execution instead of
            // starting a second write.
            const cached =
              existing.kind === "done"
                ? existing.response
                : await withTimeout(existing.promise, limits.requestTimeoutMs, url.pathname);
            sendJson(
              res,
              cached.ok ? 200 : httpStatusForErrorCode(cached.error.code),
              cached,
              limits,
            );
            return;
          }
          const tracked = runDeduplicatedWrite(
            dedupeKey,
            { path: url.pathname, payload: rpcPayload },
            contentHash,
          );
          const envelope = await withTimeout(tracked, limits.requestTimeoutMs, url.pathname);
          sendJson(res, envelope.ok ? 200 : httpStatusForErrorCode(envelope.error.code), envelope, limits);
          return;
        }
      }

      const data = await withTimeout(
        invokeRenderer(
          { path: url.pathname, payload: rpcPayload },
          pendingResponses,
          limits.requestTimeoutMs,
        ),
        limits.requestTimeoutMs,
        url.pathname,
      );

      if (url.pathname === AI_RPC_HTTP_PATH) {
        const capability = rpcPayload?.capability;
        const envelope =
          capability === "layout.plan" ? (issuePlanReceipt(data) as AIResponse<unknown>) : (data as AIResponse<unknown>);
        const capabilityName =
          typeof capability === "string" ? capability : "(missing)";
        log.info(
          `AI capability ${envelope.ok ? "ok" : "failed"} id=${capabilityName} durationMs=${
            Date.now() - startedAt
          }`,
        );
        if (envelope.ok) {
          sendJson(res, 200, envelope, limits);
        } else {
          const code = envelope.error.code;
          sendJson(res, httpStatusForErrorCode(code), envelope, limits);
        }
        return;
      }

      sendJson(res, 200, { ok: true, data }, limits);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof AIControlBridgeError) {
        log.warn(
          `AI control request failed [${error.code}] path=${auditedPath} durationMs=${
            Date.now() - startedAt
          }`,
        );
        sendJson(
          res,
          httpStatusForErrorCode(error.code),
          errorEnvelope(error),
          limits,
        );
        return;
      }
      const syntaxError = error instanceof SyntaxError;
      const code = syntaxError ? AI_ERROR_CODE.INVALID_REQUEST : AI_ERROR_CODE.INTERNAL_ERROR;
      log.error(
        `AI control request error [${code}] path=${auditedPath} durationMs=${Date.now() - startedAt}: ${message}`,
      );
      sendJson(res, httpStatusForErrorCode(code), errorEnvelope({ code, message }), limits);
    } finally {
      if (counted) {
        inFlight = Math.max(0, inFlight - 1);
      }
    }
  });

  server.on("error", (error: NodeJS.ErrnoException) => {
    if (error.code === "EADDRINUSE") {
      log.warn(
        `AI control server port ${port} is already in use; continuing without the AI control listener`,
      );
      return;
    }
    log.error(`AI control server failed: ${error.message}`);
  });
  server.on("listening", () => {
    writeSessionFile(port, token, instanceId);
  });
  server.on("close", () => {
    ipcMain.off("ai-control-response", onAIControlResponse);
    pendingResponses.clear();
    removeSessionFile(token);
  });
  server.listen(port, "127.0.0.1", () => {
    log.info(`AI control server listening on 127.0.0.1:${port}`);
  });
  return server;
}
