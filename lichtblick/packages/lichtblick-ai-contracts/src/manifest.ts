// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

export const CONTRACT_VERSION = 1;

export type CapabilityLimits = {
  maxResponseBytes: number;
  maxRequestBytes: number;
  maxSamples: number;
  maxSchemaDepth: number;
  maxTopicsReturned: number;
  maxConcurrentRequests: number;
  requestTimeoutMs: number;
};

export const DEFAULT_CAPABILITY_LIMITS: CapabilityLimits = {
  maxResponseBytes: 4_194_304,
  maxRequestBytes: 5_242_880,
  maxSamples: 100,
  maxSchemaDepth: 3,
  maxTopicsReturned: 2000,
  maxConcurrentRequests: 8,
  requestTimeoutMs: 10_000,
};

export type CapabilityManifest = {
  contractVersion: number;
  appVersion: string;
  capabilities: Record<string, number>;
  limits: CapabilityLimits;
};

export function buildCapabilityManifest(params: {
  appVersion: string;
  capabilities: Readonly<Record<string, number>>;
  limits?: Partial<CapabilityLimits>;
}): CapabilityManifest {
  return {
    contractVersion: CONTRACT_VERSION,
    appVersion: params.appVersion,
    capabilities: { ...params.capabilities },
    limits: { ...DEFAULT_CAPABILITY_LIMITS, ...params.limits },
  };
}
