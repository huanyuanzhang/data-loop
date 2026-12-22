// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Point } from "@lichtblick/suite-base/components/Chart/datasets";

import type { PlotViewport } from "./types";

// This is desired number of data points for each plot across all signals
// and data sources. Beyond this threshold, ChartJS can no longer render at
// 60FPS.
/** MAX_POINTS 组件 */
export const MAX_POINTS = 5_000;

// Each interval can produce up to this many points
const POINTS_PER_INTERVAL = 4;

// Points that appear within this threshold are visually indistinguishable
/** MINIMUM_PIXEL_DISTANCE 组件 */
export const MINIMUM_PIXEL_DISTANCE = 3;

type IntervalItem = { xPixel: number; yPixel: number; label: string | undefined; index: number };

// 包含state of ongoing downsample operation.
/** DownsampleState 状态类型 */
export type DownsampleState = {
  // input to continueDownsample is Iterable<Point> that produces only
  // new points. 换句话说, we don't pass in any points that have already
  // been consumed by downsampling operation. Despite that, we have to be
  // able to calculate indices of conceptual "complete" dataset, since
  // that's what callers use to produce datasets that only contain those
  // indices. To do that, we keep track of number of points that have been
  // consumed and use that to calculate correct index.
  cursor: number;
  pixelPerXValue: number;
  pixelPerYValue: number;
  intFirst: IntervalItem | undefined;
  intLast: IntervalItem | undefined;
  intMin: IntervalItem | undefined;
  intMax: IntervalItem | undefined;
};

/**
 * 计算 size of intervals downsampling operation should use,
 * expressed as ratio of pixels to units in coordinate frame of plot.
 */
export function calculateIntervals(
  view: PlotViewport,
  pointsPerInterval: number,
  maxPoints?: number,
): {
  pixelPerXValue: number;
  pixelPerYValue: number;
} {
  const { bounds, width, height } = view;
  const numPixelIntervals = Math.trunc(width / MINIMUM_PIXEL_DISTANCE);
  // When maxPoints is provided, we should take either that constant or
  // number of pixel-defined intervals, whichever is fewer
  const numPoints = Math.min(
    maxPoints ?? numPixelIntervals * pointsPerInterval,
    numPixelIntervals * pointsPerInterval,
  );
  // We then calculate number of intervals based on number of points we
  // decided on
  const numIntervals = Math.trunc(numPoints / pointsPerInterval);
  return {
    pixelPerXValue: numIntervals / (bounds.x.max - bounds.x.min),
    pixelPerYValue: height / (bounds.y.max - bounds.y.min),
  };
}

/**
 * 初始化stateful downsampling operation with fixed viewport and
 * maximum number of points.
 */
export function initDownsample(view: PlotViewport, maxPoints?: number): DownsampleState {
  const { pixelPerXValue, pixelPerYValue } = calculateIntervals(
    view,
    POINTS_PER_INTERVAL,
    maxPoints,
  );

  return {
    pixelPerXValue,
    pixelPerYValue,
    cursor: 0,
    intFirst: undefined,
    intLast: undefined,
    intMin: undefined,
    intMax: undefined,
  };
}

/**
 * Complete downsampling operation by calculating indices last
 * interval produced.
 */
export function finishDownsample(state: DownsampleState): number[] {
  const indices = [];
  const { intMin, intMax, intLast, intFirst } = state;

  // add min value from previous interval if it doesn't match first or last of that interval
  if (intMin && intMin.yPixel !== intFirst?.yPixel && intMin.yPixel !== intLast?.yPixel) {
    indices.push(intMin.index);
  }

  // add max value from previous interval if it doesn't match first or last of that interval
  if (intMax && intMax.yPixel !== intFirst?.yPixel && intMax.yPixel !== intLast?.yPixel) {
    indices.push(intMax.index);
  }

  // add last value if it doesn't match first
  if (intLast && intFirst?.yPixel !== intLast.yPixel) {
    indices.push(intLast.index);
  }

  // Ensure that indices are in same order they appeared in dataset
  return indices.sort((a, b) => a - b);
}

/**
 * Consume provided `points` and return both indices consuming these
 * points produced and new state of downsampling operation.
 *
 * `points` should consist solely of _new_ points.
 */
export function continueDownsample(
  points: Iterable<Point>,
  state: DownsampleState,
): [number[], DownsampleState] {
  const { pixelPerXValue, pixelPerYValue, cursor } = state;
  let { intFirst, intLast, intMin, intMax } = state;

  const indices: number[] = [];
  let numPoints = 0;

  for (const datum of points) {
    const { index: relativeIndex, label } = datum;
    const index = cursor + relativeIndex;
    numPoints++;

    // Benchmarking shows, at least as of time of this writing, that Math.trunc is
    // *much* faster than Math.round on this data.
    const x = Math.trunc(datum.x * pixelPerXValue);
    const y = Math.trunc(datum.y * pixelPerYValue);

    // interval has ended, we determine whether to write additional points for min/max/last. Always
    // create new interval when encountering new label to preserve transition from one label to another
    if (intFirst?.xPixel !== x || (intLast?.label != undefined && intLast.label !== datum.label)) {
      // add min value from previous interval if it doesn't match first or last of that interval
      const newPoints: number[] = [];
      if (intMin && intMin.yPixel !== intFirst?.yPixel && intMin.yPixel !== intLast?.yPixel) {
        newPoints.push(intMin.index);
      }

      // add max value from previous interval if it doesn't match first or last of that interval
      if (intMax && intMax.yPixel !== intFirst?.yPixel && intMax.yPixel !== intLast?.yPixel) {
        newPoints.push(intMax.index);
      }

      // add last value if it doesn't match first
      if (intLast && intFirst?.yPixel !== intLast.yPixel) {
        newPoints.push(intLast.index);
      }

      // always add first datum of new interval
      newPoints.push(index);

      indices.push(...newPoints.sort((a, b) => a - b));

      intFirst = { xPixel: x, yPixel: y, index, label };
      intLast = { xPixel: x, yPixel: y, index, label };
      intMin = { xPixel: x, yPixel: y, index, label };
      intMax = { xPixel: x, yPixel: y, index, label };
      continue;
    }

    intLast ??= { xPixel: x, yPixel: y, index, label };
    intLast.xPixel = x;
    intLast.yPixel = y;
    intLast.index = index;
    intLast.label = label;

    if (intMin && y < intMin.yPixel) {
      intMin.yPixel = y;
      intMin.index = index;
      intMin.label = label;
    }

    if (intMax && y > intMax.yPixel) {
      intMax.yPixel = y;
      intMax.index = index;
      intMax.label = label;
    }
  }

  return [
    indices,
    {
      ...state,
      cursor: cursor + numPoints,
      intMax,
      intMin,
      intFirst,
      intLast,
    },
  ];
}

/**
 * Downsample timeseries dataset by returning indices of subset of
 * points that are deemed to be representative of original dataset when
 * rendered with given viewport.
 *
 * This function assumes that points are sorted and that x- values are
 * monotonically increasing.
 *
 * If `maxPoints` is provided, downsampleTimeseries will return only up to `maxPoints` points.
 *
 * downsampled data preserves shape of original data. algorithm does this by
 * downsampling within interval. Each interval tracks first datum of interval,
 * minimum y-value datum, maximum y-value datum, and last datum of interval.
 *
 * For each datum within dataset, we determine first if it falls within current interval.
 * - If datum falls within current interval we update min/max y or last values. 然后 move
 *   to next datum.
 * - If datum falls outside current interval, we determine whether to add min/max and
 *   last datum to downsampled dataset, and then move to next datum.
 * - If first/min/max/last are all same datum, then only one datum appears in downsampled
 *   dataset.
 *
 * By tracking first/min/max/last within interval, shape of original data is preserved.
 * Points before interval connect into interval with same slope line as original
 * dataset, and interval connects to next interval with same slope line as original
 * data. min/max entries preserve spikes within data.
 */
export function downsampleTimeseries(
  points: Iterable<Point>,
  view: PlotViewport,
  maxPoints?: number,
): number[] {
  const [indices, state] = continueDownsample(points, initDownsample(view, maxPoints));
  return [...indices, ...finishDownsample(state)];
}

/** downsample Scatter */
export function downsampleScatter(points: Iterable<Point>, view: PlotViewport): number[] {
  const { bounds, width, height } = view;

  const pixelPerXValue = width / (bounds.x.max - bounds.x.min);
  const pixelPerYValue = height / (bounds.y.max - bounds.y.min);
  const pixelPerRow = width;

  const indices: number[] = [];

  // downsampling tracks sparse array of x/y locations
  const sparse: boolean[] = [];

  for (const datum of points) {
    // Out-of-bounds scatter points are ignored. We don't filter on y
    // because y values are needed to allow chart to auto scale to correct
    // height.
    if (datum.x > bounds.x.max || datum.x < bounds.x.min) {
      continue;
    }

    const x = Math.round(datum.x * pixelPerXValue);
    const y = Math.round(datum.y * pixelPerYValue);

    // locator is x/y pixel value as one number
    const locator = y * pixelPerRow + x;
    if (sparse[locator] === true) {
      continue;
    }
    sparse[locator] = true;
    indices.push(datum.index);
  }

  return indices;
}
