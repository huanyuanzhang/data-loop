// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import EventEmitter from "eventemitter3";

import type LayoutManager from "../LayoutManager";

/** LayoutManagerContext React 上下文 */
export type LayoutManagerContext = {
  busyCount: number;
  emitter: EventEmitter;
};

/**
 * A decorator to emit busy events before and after async operation so UI can show that the
 * operation is in progress.
 */
export function emitBusyStatus<Args extends unknown[], Ret>(
  _prototype: LayoutManager,
  _propertyKey: string,
  descriptor: TypedPropertyDescriptor<(this: LayoutManager, ...args: Args) => Promise<Ret>>,
): void {
  const method = descriptor.value!;
  descriptor.value = async function (...args) {
    try {
      // Access via prototype to avoid property access issues
      (this as unknown as LayoutManagerContext).busyCount++;
      (this as unknown as LayoutManagerContext).emitter.emit("busychange");
      return await method.apply(this, args);
    } finally {
      (this as unknown as LayoutManagerContext).busyCount--;
      (this as unknown as LayoutManagerContext).emitter.emit("busychange");
    }
  };
}
