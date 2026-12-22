// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import Logger from "@lichtblick/log";
import { LayoutID } from "@lichtblick/suite-base/context/CurrentLayoutContext";
import { ILayoutStorage, Layout } from "@lichtblick/suite-base/services/ILayoutStorage";

const log = Logger.getLogger(__filename);

/**
 * 给底层布局存储补上一层 namespace 视图，并在首次访问前完成迁移/导入。
 */
export class NamespacedLayoutStorage {
  #migration: Promise<void>;
  public constructor(
    private storage: ILayoutStorage,
    private namespace: string,
    {
      migrateUnnamespacedLayouts,
      importFromNamespace,
    }: { migrateUnnamespacedLayouts: boolean; importFromNamespace: string | undefined },
  ) {
    this.#migration = (async function () {
      if (migrateUnnamespacedLayouts) {
        // 兼容旧实现中未分命名空间的布局记录。
        await storage.migrateUnnamespacedLayouts?.(namespace).catch((error: unknown) => {
          log.error("Migration failed:", error);
        });
      }

      if (importFromNamespace != undefined) {
        // 登录后可把旧本地空间中的布局迁入新的远端工作区命名空间。
        await storage
          .importLayouts({
            fromNamespace: importFromNamespace,
            toNamespace: namespace,
          })
          .catch((error: unknown) => {
            log.error("Import failed:", error);
          });
      }
    })();
  }

  public async list(): Promise<readonly Layout[]> {
    await this.#migration;
    return await this.storage.list(this.namespace);
  }
  public async get(id: LayoutID): Promise<Layout | undefined> {
    await this.#migration;
    return await this.storage.get(this.namespace, id);
  }
  public async put(layout: Layout): Promise<Layout> {
    await this.#migration;
    return await this.storage.put(this.namespace, layout);
  }
  public async delete(id: LayoutID): Promise<void> {
    await this.#migration;
    await this.storage.delete(this.namespace, id);
  }
}
