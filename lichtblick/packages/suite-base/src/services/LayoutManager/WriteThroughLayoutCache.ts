// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { LazilyInitialized } from "@lichtblick/den/async";
import { LayoutID } from "@lichtblick/suite-base/context/CurrentLayoutContext";
import { ILayoutStorage, Layout } from "@lichtblick/suite-base/services/ILayoutStorage";

/**
 * 按 namespace 做懒加载缓存，读走内存、写穿透到底层存储。
 * 这个实现默认自己是底层存储的唯一协调者，否则缓存可能和外部写入失步。
 */
export default class WriteThroughLayoutCache implements ILayoutStorage {
  #cacheByNamespace = new Map<string, LazilyInitialized<Map<string, Layout>>>();

  public constructor(private storage: ILayoutStorage) {}

  #getOrCreateCache(namespace: string): LazilyInitialized<Map<string, Layout>> {
    let cache = this.#cacheByNamespace.get(namespace);
    if (!cache) {
      // 首次访问某个 namespace 时才把底层列表提升为内存 Map。
      cache = new LazilyInitialized(
        async () =>
          await this.storage
            .list(namespace)
            .then((layouts) => new Map(layouts.map((layout) => [layout.id, layout]))),
      );
      this.#cacheByNamespace.set(namespace, cache);
    }
    return cache;
  }

  public async importLayouts(params: {
    fromNamespace: string;
    toNamespace: string;
  }): Promise<void> {
    await this.storage.importLayouts(params);
  }

  public async migrateUnnamespacedLayouts(namespace: string): Promise<void> {
    await this.storage.migrateUnnamespacedLayouts?.(namespace);
  }

  public async list(namespace: string): Promise<readonly Layout[]> {
    return Array.from((await this.#getOrCreateCache(namespace).get()).values());
  }

  public async get(namespace: string, id: LayoutID): Promise<Layout | undefined> {
    return (await this.#getOrCreateCache(namespace).get()).get(id);
  }

  public async put(namespace: string, layout: Layout): Promise<Layout> {
    const result = await this.storage.put(namespace, layout);
    // 写底层成功后再更新缓存，保证缓存只反映已落盘的数据。
    (await this.#getOrCreateCache(namespace).get()).set(result.id, result);
    return result;
  }

  public async delete(namespace: string, id: LayoutID): Promise<void> {
    await this.storage.delete(namespace, id);
    (await this.#getOrCreateCache(namespace).get()).delete(id);
  }
}
