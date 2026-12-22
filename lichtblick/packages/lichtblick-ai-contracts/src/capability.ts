// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { AIErrorCode } from "./errors";
import type { JsonSchema } from "./jsonSchema";
import type { CapabilityLimits } from "./manifest";

export type CapabilityMode = "read" | "write" | "destructive";

export type CapabilityRisk = "safe" | "low" | "medium" | "high";

export type CapabilityImplementationStatus = "implemented" | "planned";

export type CapabilityTransportHints = {
  httpPath?: string;
  cliCommand?: string;
  mcpTool?: string;
  /**
   * Legacy HTTP routes that predate the capability contract but map to the same
   * behavior. They stay callable for backward compatibility even when the
   * capability itself is not `implemented` yet.
   */
  legacyHttpPaths?: readonly string[];
  /** Legacy CLI commands kept for compatibility with older clients. */
  legacyCliCommands?: readonly string[];
};

export type CapabilityDescriptor = {
  id: string;
  version: number;
  mode: CapabilityMode;
  status: CapabilityImplementationStatus;
  risk: CapabilityRisk;
  requiresConfirmation: boolean;
  summary: string;
  inputSchema: JsonSchema;
  outputSchema: JsonSchema;
  documentation: string;
  /**
   * Stable error codes a caller must be prepared to handle for this capability.
   * Codes carry their own retryability (see `isRetryableByDefault`).
   */
  errorCodes: readonly AIErrorCode[];
  /** Resource caps that apply specifically to this capability. */
  limits?: Partial<CapabilityLimits>;
  transports?: CapabilityTransportHints;
};
