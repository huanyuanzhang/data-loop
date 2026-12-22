// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import Logger from "@lichtblick/log";
import { Layout, layoutIsShared } from "@lichtblick/suite-base/services/ILayoutStorage";
import { RemoteLayout } from "@lichtblick/suite-base/services/IRemoteLayoutStorage";

const log = Logger.getLogger(__filename);

// 先计算同步操作，再由外层按顺序执行，避免在比较阶段夹杂副作用。
/** SyncOperation 类型 */
export type SyncOperation =
  | { local: true; type: "add-to-cache"; remoteLayout: RemoteLayout }
  | { local: true; type: "delete-local"; localLayout: Layout }
  | { local: true; type: "mark-deleted"; localLayout: Layout }
  | { local: false; type: "delete-remote"; localLayout: Layout }
  | { local: false; type: "upload-new"; localLayout: Layout }
  | { local: false; type: "upload-updated"; localLayout: Layout }
  | {
      local: true;
      type: "update-baseline";
      localLayout: Layout & { syncInfo: NonNullable<Layout["syncInfo"]> };
      remoteLayout: RemoteLayout;
    };

/** 默认导出 - computeLayoutSyncOperations 函数 */
export default function computeLayoutSyncOperations(
  localLayouts: readonly Layout[],
  remoteLayouts: readonly RemoteLayout[],
): SyncOperation[] {
  const syncOperations: SyncOperation[] = [];

  const remoteLayoutsById = new Map<string, RemoteLayout>(
    remoteLayouts.map((remoteLayout) => [remoteLayout.id, remoteLayout]),
  );

  for (const localLayout of localLayouts) {
    const remoteLayout = remoteLayoutsById.get(localLayout.id);
    if (remoteLayout) {
      remoteLayoutsById.delete(localLayout.id);
      // 同 id 的布局走冲突解析流程。
      syncRemoteLayout(localLayout, remoteLayout, syncOperations);
    } else {
      // 远端不存在时按本地同步状态决定是上传、标记删除还是直接清理缓存。
      syncLocalLayout(localLayout, syncOperations);
    }
  }

  for (const remoteLayout of remoteLayoutsById.values()) {
    // 只在远端存在的布局直接补进本地缓存。
    syncOperations.push({ local: true, type: "add-to-cache", remoteLayout });
  }

  return syncOperations;
}

function syncRemoteLayout(
  localLayout: Layout,
  remoteLayout: RemoteLayout,
  operations: SyncOperation[],
): void {
  switch (localLayout.syncInfo?.status) {
    case undefined:
    case "new":
      log.warn(
        `Remote layout is present but local has sync status: ${localLayout.syncInfo?.status}`,
      );
      if (layoutIsShared(localLayout)) {
        log.warn(`Shared layout ${localLayout.id} shouldn't be untracked`);
        break;
      }
      operations.push({ local: false, type: "upload-new", localLayout });
      break;
    case "updated":
      operations.push({ local: false, type: "upload-updated", localLayout });
      break;
    case "tracked":
      // 服务端缺失 savedAt 时无法可靠比较版本，这里保守地忽略远端结果。
      if (!remoteLayout.savedAt) {
        break;
      }

      if (localLayout.syncInfo.lastRemoteSavedAt !== remoteLayout.savedAt) {
        operations.push({
          local: true,
          type: "update-baseline",
          localLayout: { ...localLayout, syncInfo: localLayout.syncInfo },
          remoteLayout,
        });
      }
      break;
    case "locally-deleted":
      if (layoutIsShared(localLayout)) {
        log.warn(`Shared layout ${localLayout.id} shouldn't be marked as locally deleted`);
      }
      operations.push({ local: false, type: "delete-remote", localLayout });
      break;
    case "remotely-deleted":
      log.warn(
        `Remote layout is present but cache is marked as remotely deleted: ${localLayout.id}`,
      );
      break;
  }
}

function syncLocalLayout(localLayout: Layout, operations: SyncOperation[]): void {
  switch (localLayout.syncInfo?.status) {
    case undefined:
    case "new":
      if (layoutIsShared(localLayout)) {
        log.warn(`Shared layout ${localLayout.id} should have been uploaded at creation`);
        break;
      }
      // 本地私有布局不会主动上传，保留在当前命名空间即可。
      break;
    case "updated":
      if (!layoutIsShared(localLayout)) {
        operations.push({ local: true, type: "delete-local", localLayout });
      } else {
        operations.push({ local: true, type: "mark-deleted", localLayout });
      }
      break;
    case "tracked":
      if (localLayout.working == undefined || !layoutIsShared(localLayout)) {
        operations.push({ local: true, type: "delete-local", localLayout });
      } else {
        operations.push({ local: true, type: "mark-deleted", localLayout });
      }
      break;
    case "locally-deleted":
      if (layoutIsShared(localLayout)) {
        log.warn(`Shared layout ${localLayout.id} shouldn't be marked as locally deleted`);
      }
      operations.push({ local: true, type: "delete-local", localLayout });
      break;
    case "remotely-deleted":
      if (localLayout.working == undefined) {
        operations.push({ local: true, type: "delete-local", localLayout });
      }
      break;
  }
}
