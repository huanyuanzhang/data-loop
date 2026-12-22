// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { ScatterDataPoint, ChartData as ChartJsChartData } from "chart.js";

type Datum = ScatterDataPoint & {
  // chart.js supported properties to show label above datapoint
  // used by state transition panel to show label above transition datum
  label?: string;
  labelColor?: string;

  // Our additional properties
  // value is original value (而不是plot x/y value) for datum (used by state transitions)
  value?: string | number | bigint | boolean;
  // Constant name for datum (used by state transitions)
  constantName?: string | undefined;

  // 包含all of distinct states present in this line segment. Only for
  // state transition data.
  states?: string[];
};
/** ObjectData 类型 */
export type ObjectData = (Datum | undefined)[];
/** ChartData 类型 */
export type ChartData = ChartJsChartData<"scatter", ObjectData>;

/** TypedData 类型 */
export type TypedData = {
  x: Float32Array;
  y: Float32Array;
  value: (string | number | bigint | boolean | undefined)[];
  constantName?: string[];
};
/** TypedChartData 类型 */
export type TypedChartData = ChartJsChartData<"scatter", TypedData[]>;

/** RpcScale 类型 */
export type RpcScale = {
  // min scale value
  min: number;
  // max scale value
  max: number;
  // pixel coordinate within 组件 that corresponds to min
  pixelMin: number;
  // pixel coordinate within 组件 that corresponds to max
  pixelMax: number;
};

/** RpcScales 类型 */
export type RpcScales = {
  x?: RpcScale;
  y?: RpcScale;
};

/** RpcElement 类型 */
export type RpcElement = {
  data?: Datum;
  datasetIndex: number;
  index: number;
  view: {
    x: number;
    y: number;
  };
};

/** EventListenerHandler 类型 */
export type EventListenerHandler = (eventName: string, fn?: () => void) => void;
