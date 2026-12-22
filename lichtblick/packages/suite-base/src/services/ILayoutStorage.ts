// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import { LayoutID } from "@lichtblick/suite-base/context/CurrentLayoutContext";
import { LayoutData } from "@lichtblick/suite-base/context/CurrentLayoutContext/actions";

// We use "brand" tags to prevent confusion between string types with distinct meanings
// https://github.com/microsoft/TypeScript/issues/4895
/** ISO8601Timestamp 类型 */
export type ISO8601Timestamp = string & { __brand: "ISO8601Timestamp" };

/** LayoutPermission 类型 */
export type LayoutPermission = "CREATOR_WRITE" | "ORG_READ" | "ORG_WRITE" | "BAG";

/** LayoutSyncStatus 类型 */
export type LayoutSyncStatus =
  | "new"
  | "updated"
  | "tracked"
  | "locally-deleted"
  | "remotely-deleted";

/** LayoutBaseline 类型 */
export type LayoutBaseline = {
  data: LayoutData;
  savedAt: ISO8601Timestamp | undefined;
};

/** LayoutSyncInfo 信息类型 */
export type LayoutSyncInfo = {
  status: LayoutSyncStatus;
  lastRemoteSavedAt: ISO8601Timestamp | undefined;
};

/** Layout 类型 */
export type Layout = {
  id: LayoutID;
  externalId?: string; // Only for remote
  name: string;
  from?: string;
  permission: LayoutPermission;

  /** @已弃用 old field name, migrated to working/baseline */
  data?: LayoutData;
  /** @已弃用 old field name, migrated to working/baseline */
  state?: LayoutData;

  /** last explicitly saved version of this layout. */
  baseline: LayoutBaseline;

  /**
   * working copy of this layout, if it has been edited since last explicit save.
   */
  working: LayoutBaseline | undefined;

  /** 信息 about this layout from remote storage. */
  syncInfo: LayoutSyncInfo | undefined;

  /** Bag name for BAG-level config association (only for BAG permission) */
  bagName?: string;
};

/** ILayoutStorage 类型 */
export interface ILayoutStorage {
  list(namespace: string): Promise<readonly Layout[]>;
  get(namespace: string, id: LayoutID): Promise<Layout | undefined>;
  put(namespace: string, layout: Layout): Promise<Layout>;
  delete(namespace: string, id: LayoutID): Promise<void>;

  /**
   * If applicable, layout manager will call this method to migrate any old existing local
   * layouts into new namespace used for local layouts.
   */
  migrateUnnamespacedLayouts?(namespace: string): Promise<void>;

  /**
   * layout manager will call this method to convert any local layouts to personal layouts when logging in.
   */
  importLayouts(params: { fromNamespace: string; toNamespace: string }): Promise<void>;
}

/** layout Permission Is Shared */
export function layoutPermissionIsShared(
  permission: LayoutPermission,
): permission is Exclude<LayoutPermission, "CREATOR_WRITE"> {
  return permission !== "CREATOR_WRITE";
}

/** layout Is Shared */
export function layoutIsShared(
  layout: Layout,
): layout is Layout & { permission: Exclude<LayoutPermission, "CREATOR_WRITE"> } {
  return layoutPermissionIsShared(layout.permission);
}

/** layout Appears Deleted */
export function layoutAppearsDeleted(layout: Layout): boolean {
  return (
    layout.syncInfo?.status === "locally-deleted" ||
    (layout.syncInfo?.status === "remotely-deleted" && layout.working == undefined)
  );
}
