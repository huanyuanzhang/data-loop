// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { ChartData as AbstractChartData } from "chart.js";

import type {
  ObjectData,
  ChartData,
  TypedChartData,
  TypedData,
} from "@lichtblick/suite-base/components/Chart/types";

// alias types for convenience
/** ChartDatasets 类型 */
export type ChartDatasets = ChartData["datasets"];
/** ChartDataset 类型 */
export type ChartDataset = ChartDatasets[0];
/** ChartDatum 类型 */
export type ChartDatum = ChartDataset["data"][0];

/** TypedChartDatasets 类型 */
export type TypedChartDatasets = TypedChartData["datasets"];
/** TypedChartDataset 类型 */
export type TypedChartDataset = TypedChartDatasets[0];

/** Bounds1D 类型 */
export type Bounds1D = { min: number; max: number };
/** Bounds 类型 */
export type Bounds = {
  x: Bounds1D;
  y: Bounds1D;
};

/**
 * PlotViewport represents visible region of plot in terms of its axes
 * and its dimensions on screen.
 */
export type PlotViewport = {
  // dimensions of plot in screen space
  width: number; // px
  height: number; // px
  // and its axes
  bounds: Bounds;
};

/** ProviderState 状态类型 */
export type ProviderState<T> = {
  data: AbstractChartData<"scatter", T>;
  // bounds of data contained in `data` field
  bounds: Bounds;
};
/** ChartProviderState 状态类型 */
export type ChartProviderState = ProviderState<ObjectData>;
/** TypedProviderState 状态类型 */
export type TypedProviderState = ProviderState<TypedData[]>;

/** ProviderStateSetter 类型 */
export type ProviderStateSetter<T> = (state: ProviderState<T>) => void;

/**
 * PlotDataProvider gives user of TimeBasedChart more granular control
 * over data plot displays, including giving it access to current
 * viewport.
 */
export type PlotDataProvider<T> = {
  setView: (view: PlotViewport) => void;
  register: (setter: ProviderStateSetter<T>, addPartial: ProviderStateSetter<T>) => void;
};

/** ObjectDataProvider 上下文 Provider */
export type ObjectDataProvider = PlotDataProvider<ObjectData>;
/** TypedDataProvider 上下文 Provider */
export type TypedDataProvider = PlotDataProvider<TypedData[]>;
