// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as IDB from "idb/with-async-ittr";

import Log from "@lichtblick/log";
import { KEY_WORKSPACE_PREFIX } from "@lichtblick/suite-base/constants/browserStorageKeys";
import { LayoutID } from "@lichtblick/suite-base/context/CurrentLayoutContext";
import { ILayoutStorage, Layout } from "@lichtblick/suite-base/services/ILayoutStorage";
import { migrateLayout } from "@lichtblick/suite-base/services/migrateLayout";

const log = Log.getLogger(__filename);

const DATABASE_NAME = `${KEY_WORKSPACE_PREFIX}lichtblick-layouts`;
const OBJECT_STORE_NAME = "layouts";

interface LayoutsDB extends IDB.DBSchema {
  layouts: {
    key: [namespace: string, id: LayoutID];
    value: {
      namespace: string;
      layout: Layout;
    };
    indexes: {
      namespace: string;
    };
  };
}

/**
 * 使用 IndexedDB 存储布局；主键是 [namespace, id]，便于同一浏览器里隔离多个工作区。
 */
export class IdbLayoutStorage implements ILayoutStorage {
  #db = IDB.openDB<LayoutsDB>(DATABASE_NAME, 1, {
    upgrade(db) {
      const store = db.createObjectStore(OBJECT_STORE_NAME, {
        keyPath: ["namespace", "layout.id"],
      });
      store.createIndex("namespace", "namespace");
    },
  });

  public async list(namespace: string): Promise<readonly Layout[]> {
    const results: Layout[] = [];
    const records = await (
      await this.#db
    ).getAllFromIndex(OBJECT_STORE_NAME, "namespace", namespace);
    for (const record of records) {
      try {
        // 读取阶段顺手做 layout migration，保证旧数据也能以最新结构返回。
        results.push(migrateLayout(record.layout));
      } catch (err: unknown) {
        log.error(err);
      }
    }
    return results;
  }

  public async get(namespace: string, id: LayoutID): Promise<Layout | undefined> {
    const record = await (await this.#db).get(OBJECT_STORE_NAME, [namespace, id]);
    return record == undefined ? undefined : migrateLayout(record.layout);
  }

  public async put(namespace: string, layout: Layout): Promise<Layout> {
    await (await this.#db).put(OBJECT_STORE_NAME, { namespace, layout });
    return layout;
  }

  public async delete(namespace: string, id: LayoutID): Promise<void> {
    await (await this.#db).delete(OBJECT_STORE_NAME, [namespace, id]);
  }

  public async importLayouts({
    fromNamespace,
    toNamespace,
  }: {
    fromNamespace: string;
    toNamespace: string;
  }): Promise<void> {
    const tx = (await this.#db).transaction("layouts", "readwrite");
    const store = tx.objectStore("layouts");

    try {
      // 迁移命名空间时边写新 key 边删旧 key，避免重复布局长期共存。
      for await (const cursor of store.index("namespace").iterate(fromNamespace)) {
        await store.put({ namespace: toNamespace, layout: cursor.value.layout });
        await cursor.delete();
      }
      await tx.done;
    } catch (error) {
      log.error(error);
    }
  }

  public async migrateUnnamespacedLayouts(namespace: string): Promise<void> {
    await this.#migrateFromLocalStorage();

    // IndexedDB 版本从诞生起就带 namespace；这里只保留签名兼容。
    void namespace;
  }

  /**
   * 历史版本曾把布局放在 localStorage，这里负责一次性搬迁到 IndexedDB。
   */
  async #migrateFromLocalStorage() {
    const legacyLocalStorageKeyPrefix = "studio.layouts";
    const keysToMigrate: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(`${legacyLocalStorageKeyPrefix}.`) === true) {
        keysToMigrate.push(key);
      }
    }

    for (const key of keysToMigrate) {
      const layoutJson = localStorage.getItem(key);
      if (layoutJson == undefined) {
        continue;
      }
      try {
        const layout = migrateLayout(JSON.parse(layoutJson));
        const [_prefix1, _prefix2, namespace, id] = key.split(".");
        if (namespace == undefined || id == undefined || id !== layout.id) {
          log.error(`Failed to migrate ${key} from localStorage`);
          continue;
        }
        // 每条记录单独落盘，成功后再删除 localStorage，避免搬迁中断时双边都丢数据。
        await (await this.#db).put("layouts", { namespace, layout });
        localStorage.removeItem(key);
      } catch (err: unknown) {
        log.error(err);
      }
    }
  }
}
