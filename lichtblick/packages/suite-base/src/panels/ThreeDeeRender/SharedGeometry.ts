// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as THREE from "three";

/**
 * Class for storing single instance of each geometry to reuse across scene extensions
 * Callers of `getGeometry` will need to specify unique key from which to extract the
 * singleton geometry.
 */
export class SharedGeometry {
  #geometryMap = new Map<string, THREE.BufferGeometry>();

  /**
   * 获取 geometry from map, or create it if it doesn't exist.
   * 注意： this map will not allow overwriting of existing geometries.
   * @param key unique key to identify geometry
   * @param createGeometry - function to create geometry if it does not exist
   * @returns - created geometry if it doesn't exist or existing geometry from map
   */
  public getGeometry<T extends THREE.BufferGeometry>(key: string, createGeometry: () => T): T {
    let geometry = this.#geometryMap.get(key);
    if (!geometry) {
      geometry = createGeometry();
      this.#geometryMap.set(key, geometry);
    }
    return geometry as T;
  }
  // disposes of all geometries and clears map
  public dispose(): void {
    for (const geometry of this.#geometryMap.values()) {
      geometry.dispose();
    }
    this.#geometryMap.clear();
  }
}
