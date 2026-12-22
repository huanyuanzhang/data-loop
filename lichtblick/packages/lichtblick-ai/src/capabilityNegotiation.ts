// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import crypto from "crypto";

import type { CapabilityManifest } from "@lichtblick/ai-contracts";
import { AI_ERROR_CODE, getCapabilityDescriptor } from "@lichtblick/ai-contracts";

import { callCapability, getCapabilities } from "./client";

export type NegotiationInfo = {
  capability: string;
  version?: number;
  source: "capability-manifest" | "legacy-endpoint";
  reason?: string;
};

let cachedManifest: CapabilityManifest | undefined;
let manifestFetchTried = false;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "object" && value != undefined && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

function looksLikeManifest(value: unknown): value is CapabilityManifest {
  const record = asRecord(value);
  return (
    record != undefined &&
    typeof record.contractVersion === "number" &&
    typeof record.appVersion === "string" &&
    asRecord(record.capabilities) != undefined &&
    asRecord(record.limits) != undefined
  );
}

function isEnvelopeFailure(response: unknown, codes: string[]): boolean {
  const record = asRecord(response);
  if (record?.ok !== false) {
    return false;
  }
  const error = asRecord(record.error);
  return typeof error?.code === "string" && codes.includes(error.code);
}

export async function fetchCapabilityManifest(): Promise<CapabilityManifest | undefined> {
  if (manifestFetchTried) {
    return cachedManifest;
  }
  manifestFetchTried = true;

  try {
    const response = await callCapability("capabilities");
    const data = asRecord(response)?.data;
    if (looksLikeManifest(data)) {
      cachedManifest = data;
      return cachedManifest;
    }
  } catch {
    return cachedManifest;
  }

  try {
    const legacy = asRecord(await getCapabilities());
    if (legacy?.ok === true && looksLikeManifest(legacy)) {
      cachedManifest = legacy;
    }
  } catch {
    cachedManifest = undefined;
  }
  return cachedManifest;
}

export async function runCapabilityWithFallback(
  capability: string,
  input: Record<string, unknown> | undefined,
  legacy: () => Promise<unknown>,
): Promise<unknown> {
  const manifest = await fetchCapabilityManifest();
  const declaredVersion = manifest?.capabilities[capability];

  if (manifest != undefined && typeof declaredVersion === "number") {
    const descriptor = getCapabilityDescriptor(capability);
    // Write actions are not safe to blindly retry, so give them an idempotency key.
    const requestId = descriptor?.mode === "read" ? undefined : crypto.randomUUID();
    const response = await callCapability(
      capability,
      input,
      requestId != undefined ? { requestId } : undefined,
    );
    if (!isEnvelopeFailure(response, [AI_ERROR_CODE.CAPABILITY_UNAVAILABLE, AI_ERROR_CODE.NOT_IMPLEMENTED])) {
      const record = asRecord(response) ?? { ok: true, data: response };
      return {
        ...record,
        negotiation: { capability, version: declaredVersion, source: "capability-manifest" },
      };
    }
  }

  const legacyResult = await legacy();
  const record = asRecord(legacyResult) ?? { ok: true, data: legacyResult };
  return {
    ...record,
    negotiation: {
      capability,
      source: "legacy-endpoint",
      reason:
        manifest == undefined
          ? "capability-manifest-unavailable (older build or unreachable /rpc)"
          : `capability-${capability}-not-declared`,
    },
  };
}
