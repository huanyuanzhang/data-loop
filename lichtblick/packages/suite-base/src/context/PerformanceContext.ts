// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { createContext, useContext } from "react";
import { Opaque } from "ts-essentials";

// Ensure Symbol.dispose and Symbol.asyncDispose are defined
// https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-2.html
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Symbol as any).dispose ??= Symbol("Symbol.dispose");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(Symbol as any).asyncDispose ??= Symbol("Symbol.asyncDispose");

/** PerformanceMetricID 类型 */
export type PerformanceMetricID = Opaque<number, "PerformanceMetricID">;

/** PerformanceMetric 类型 */
export type PerformanceMetric = {
  id: PerformanceMetricID;
  /** 名称, such as "Execution time" */
  name: string;
  /** Human-readable unit, such as "ms per frame" */
  unit: string;
};

/** An object that records performance timing information. */
export interface IPerformanceRegistry {
  /** 注册new metric with given name and unit */
  registerMetric(metric: Omit<PerformanceMetric, "id">): PerformanceMetricID;
  /** 注销previously registered metric */
  unregisterMetric(metricId: PerformanceMetricID): void;

  /**
   * Record data for metric.
   *
   * @param timestamp milliseconds, e.g. from performance.now()
   * @param value Arbitrary value, displayed with {@link PerformanceMetric.unit} for human-readability
   */
  addMeasurement(metricId: PerformanceMetricID, timestamp: number, value: number): void;

  /**
   * Starts measuring time and returns Disposable that finishes & records measurement when it
   * is disposed at end of enclosing scope. Use with `using timer = scopeTimer(...);`.
   *
   * https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-2.html#using-declarations-and-explicit-resource-management
   */
  scopeTimer(metricId: PerformanceMetricID): Disposable;
}

/** PerformanceContext React 上下文 */
export const PerformanceContext = createContext<IPerformanceRegistry>({
  registerMetric() {
    return NaN as PerformanceMetricID;
  },
  unregisterMetric() {},
  addMeasurement() {},
  scopeTimer() {
    return { [Symbol.dispose]() {} };
  },
});

PerformanceContext.displayName = "PerformanceContext";

// ts-unused-exports:disable-next-line
/** React Hook，Performance */
export function usePerformance(): IPerformanceRegistry {
  return useContext(PerformanceContext);
}
