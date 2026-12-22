// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

/**
 * 中文说明：把异步初始化延后到第一次读取，并保证整个生命周期内只触发一次计算。
 *
 * Holds a value generated from a calling a given async function. The function is called at most
 * once and is not called until the first `get()` of the LazilyInitialized object.
 */
export default class LazilyInitialized<T> {
  // The promise and compute function are held separately so the function can be garbage collected
  // when it is no longer needed.
  #state: { promise: Promise<T> } | { promise?: undefined; compute: () => Promise<T> };

  public constructor(compute: () => Promise<T>) {
    this.#state = { compute };
  }

  public async get(): Promise<T> {
    if (this.#state.promise) {
      return await this.#state.promise;
    }
    // 第一次访问时才真正启动计算，后续调用都复用同一个 promise。
    const promise = this.#state.compute();
    this.#state = { promise };
    return await promise;
  }
}
