// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

/** HttpRequestOptions 选项类型 */
export interface HttpRequestOptions extends RequestInit {
  timeout?: number;
  responseType?: "json" | "arraybuffer";
}

/** HttpResponse 类型 */
export interface HttpResponse<T> extends SuccessResponse<T>, Partial<ErrorResponse> {}

type DetailErrorApiResponse = {
  field: string;
  constraints: Record<string, string>;
};

type ErrorResponse = {
  statusCode: number;
  message: string;
  error: string;
  details: DetailErrorApiResponse[];
};

type SuccessResponse<T> = {
  data: T;
  timestamp: string;
  path: string;
};

/** HttpStatus 枚举 */
export enum HttpStatus {
  OK = 200,
  CREATED = 201,
  NO_CONTENT = 204,
  BAD_REQUEST = 400,
  UNAUTHORIZED = 401,
  FORBIDDEN = 403,
  NOT_FOUND = 404,
  CONFLICT = 409,
  INTERNAL_SERVER_ERROR = 500,
}
