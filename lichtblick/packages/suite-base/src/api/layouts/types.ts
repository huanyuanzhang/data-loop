// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { LayoutData, LayoutID } from "@lichtblick/suite-base/context/CurrentLayoutContext";
import {
  ISO8601Timestamp,
  Layout,
  LayoutPermission,
} from "@lichtblick/suite-base/services/ILayoutStorage";
import { RemoteLayout } from "@lichtblick/suite-base/services/IRemoteLayoutStorage";

// =============================================================================
// API 数据 Transfer Objects (DTOs)
// =============================================================================

/**
 * Layout data returned from server API
 */
export interface LayoutApiData {
  /** Server-generated unique identifier */
  id: string;
  /** Layout identifier used by client */
  layoutId: LayoutID;
  /** Human-readable layout name */
  name: string;
  /** Layout configuration data */
  data: LayoutData;
  /** User workspace */
  workspace: string;
  /** Permission level for layout */
  permission: LayoutPermission;
  /** 源 or origin information */
  from: string;
  /** User who created layout */
  createdBy: string;
  /** User who last updated layout */
  updatedBy: string;
}

// =============================================================================
// API 请求 类型
// =============================================================================

/**
 * 请求 payload for creating new layout
 */
export interface CreateLayoutRequest {
  /** Layout identifier */
  layoutId: LayoutID;
  /** Human-readable layout name */
  name: string;
  /** Layout configuration data */
  data: LayoutData;
  /** Permission level for layout */
  permission: LayoutPermission;
}

/**
 * 请求 payload for updating existing layout
 */
export interface UpdateLayoutRequest {
  /** Client-side layout identifier */
  id: LayoutID;
  /** Server-side external identifier */
  externalId: string;
  /** Updated layout name (optional) */
  name?: string;
  /** Updated layout data (optional) */
  data?: LayoutData;
  /** Updated permission level (optional) */
  permission?: LayoutPermission;
  /** Timestamp when layout was saved */
  savedAt: ISO8601Timestamp;
  /** Bag name for BAG-level config (required when permission is BAG) */
  bagName?: string;
}

/**
 * 请求 body for updating existing layout via HTTP
 */
export interface UpdateLayoutRequestBody {
  /** Updated layout name */
  name?: string;
  /** Updated layout data */
  data?: LayoutData;
  /** Updated permission level */
  permission?: LayoutPermission;
}

// =============================================================================
// API 响应 类型
// =============================================================================

/**
 * 响应 from layout update operation
 */
export type UpdateLayoutResponse =
  | { status: "success"; newLayout: RemoteLayout }
  | { status: "conflict" };

/**
 * 响应 from layout creation/update operations containing server data
 */
export type LayoutApiResponse = LayoutApiData;

/** WorkspaceLayoutResponse 类型 */
export type WorkspaceLayoutResponse = {
  layout: LayoutApiData;
};

// =============================================================================
// 服务 Layer 类型
// =============================================================================

/**
 * 参数 for saving new layout (service layer)
 */
export type SaveNewLayoutParams = Pick<Layout, "id" | "name" | "permission"> & {
  /** New layout data */
  data: LayoutData;
  /** Bag name for BAG-level config (required when permission is BAG) */
  bagName?: string;
};
