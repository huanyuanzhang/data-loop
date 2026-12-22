// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import { ILayoutStorage, Layout } from "@lichtblick/suite-base/services/ILayoutStorage";

// ts-prune-ignore-next
/** 默认导出 - MockLayoutStorage 类 */
export default class MockLayoutStorage implements ILayoutStorage {
  #layoutsByIdByNamespace: Map<string, Map<string, Layout>>;

  public constructor(namespace: string, layouts: Layout[] = []) {
    this.#layoutsByIdByNamespace = new Map([
      [namespace, new Map(layouts.map((layout) => [layout.id, layout]))],
    ]);
  }

  public async list(namespace: string): Promise<readonly Layout[]> {
    return Array.from(this.#layoutsByIdByNamespace.get(namespace)?.values() ?? []);
  }

  public async get(namespace: string, id: string): Promise<Layout | undefined> {
    return this.#layoutsByIdByNamespace.get(namespace)?.get(id);
  }

  public async put(namespace: string, layout: Layout): Promise<Layout> {
    let layoutsById = this.#layoutsByIdByNamespace.get(namespace);
    if (!layoutsById) {
      layoutsById = new Map();
      this.#layoutsByIdByNamespace.set(namespace, layoutsById);
    }
    layoutsById.set(layout.id, layout);
    return layout;
  }

  public async delete(namespace: string, id: string): Promise<void> {
    this.#layoutsByIdByNamespace.get(namespace)?.delete(id);
  }

  public async importLayouts(): Promise<void> {}
}
