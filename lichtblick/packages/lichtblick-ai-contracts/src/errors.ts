// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

export const AI_ERROR_CODE = {
  INVALID_REQUEST: "INVALID_REQUEST",
  AUTHORIZATION_REQUIRED: "AUTHORIZATION_REQUIRED",
  INSTANCE_MISMATCH: "INSTANCE_MISMATCH",
  CAPABILITY_UNAVAILABLE: "CAPABILITY_UNAVAILABLE",
  TOPIC_NOT_FOUND: "TOPIC_NOT_FOUND",
  SCHEMA_NOT_FOUND: "SCHEMA_NOT_FOUND",
  DATA_SOURCE_NOT_FOUND: "DATA_SOURCE_NOT_FOUND",
  PLAYER_NOT_READY: "PLAYER_NOT_READY",
  UNSUPPORTED_BY_SOURCE: "UNSUPPORTED_BY_SOURCE",
  PAYLOAD_TOO_LARGE: "PAYLOAD_TOO_LARGE",
  TIMEOUT: "TIMEOUT",
  RATE_LIMITED: "RATE_LIMITED",
  NOT_IMPLEMENTED: "NOT_IMPLEMENTED",
  BRIDGE_NOT_READY: "BRIDGE_NOT_READY",
  TRANSPORT_ERROR: "TRANSPORT_ERROR",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;

export type AIErrorCode = (typeof AI_ERROR_CODE)[keyof typeof AI_ERROR_CODE];

export type AIError = {
  code: AIErrorCode;
  message: string;
  retryable: boolean;
  details?: Record<string, unknown>;
  documentation?: string;
};

export type AISuccess<T> = {
  ok: true;
  data: T;
};

export type AIFailure = {
  ok: false;
  error: AIError;
};

export type AIResponse<T> = AISuccess<T> | AIFailure;

export class AIControlError extends Error {
  public readonly code: AIErrorCode;
  public readonly retryable: boolean;
  public readonly details?: Record<string, unknown>;
  public readonly documentation?: string;

  public constructor(params: {
    code: AIErrorCode;
    message: string;
    retryable?: boolean;
    details?: Record<string, unknown>;
    documentation?: string;
  }) {
    super(params.message);
    this.name = "AIControlError";
    this.code = params.code;
    this.retryable = params.retryable ?? false;
    this.details = params.details;
    this.documentation = params.documentation;
  }

  public toAIError(): AIError {
    const error: AIError = {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
    };
    if (this.details != undefined) {
      error.details = this.details;
    }
    if (this.documentation != undefined) {
      error.documentation = this.documentation;
    }
    return error;
  }
}

export function toAIError(error: unknown): AIError {
  if (error instanceof AIControlError) {
    return error.toAIError();
  }
  return {
    code: AI_ERROR_CODE.INTERNAL_ERROR,
    message: error instanceof Error ? error.message : String(error),
    retryable: false,
  };
}

const DEFAULT_RETRYABLE_CODES: ReadonlySet<AIErrorCode> = new Set<AIErrorCode>([
  AI_ERROR_CODE.PLAYER_NOT_READY,
  AI_ERROR_CODE.TIMEOUT,
  AI_ERROR_CODE.RATE_LIMITED,
  AI_ERROR_CODE.BRIDGE_NOT_READY,
  AI_ERROR_CODE.TRANSPORT_ERROR,
]);

export function isRetryableByDefault(code: AIErrorCode): boolean {
  return DEFAULT_RETRYABLE_CODES.has(code);
}

export function httpStatusForErrorCode(code: AIErrorCode): number {
  switch (code) {
    case AI_ERROR_CODE.INVALID_REQUEST:
      return 400;
    case AI_ERROR_CODE.AUTHORIZATION_REQUIRED:
      return 401;
    case AI_ERROR_CODE.INSTANCE_MISMATCH:
      return 409;
    case AI_ERROR_CODE.CAPABILITY_UNAVAILABLE:
    case AI_ERROR_CODE.TOPIC_NOT_FOUND:
    case AI_ERROR_CODE.SCHEMA_NOT_FOUND:
    case AI_ERROR_CODE.DATA_SOURCE_NOT_FOUND:
      return 404;
    case AI_ERROR_CODE.PLAYER_NOT_READY:
      return 409;
    case AI_ERROR_CODE.UNSUPPORTED_BY_SOURCE:
    case AI_ERROR_CODE.NOT_IMPLEMENTED:
      return 501;
    case AI_ERROR_CODE.PAYLOAD_TOO_LARGE:
      return 413;
    case AI_ERROR_CODE.RATE_LIMITED:
      return 429;
    case AI_ERROR_CODE.TIMEOUT:
      return 504;
    case AI_ERROR_CODE.BRIDGE_NOT_READY:
      return 503;
    case AI_ERROR_CODE.TRANSPORT_ERROR:
    case AI_ERROR_CODE.INTERNAL_ERROR:
      return 500;
    default:
      return 500;
  }
}
