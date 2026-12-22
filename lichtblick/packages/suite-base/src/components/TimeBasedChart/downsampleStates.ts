// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as R from "ramda";

import { Immutable } from "@lichtblick/suite";
import { Point } from "@lichtblick/suite-base/components/Chart/datasets";

import { calculateIntervals } from "./downsample";
import type { PlotViewport } from "./types";

// 表示point corresponding to 状态 Transition segment.
/** StatePoint 类型 */
export type StatePoint = {
  // x-coordinate of point in coordinate frame of plot
  x: number;
  // index of point in original dataset whose properties this segment
  // should include. If this is undefined, this segment consists of more than
  // one states and it should be rendered as such.
  index: number | undefined;
  states?: string[];
};

type Label = {
  // index at which this label first appeared
  index: number;
  // value of label
  value: string;
};

/**
 * 添加 Label to list of Labels, but not if top of new Label's value
 * matches value of Label at top of stack.
 */
function addLabel(label: Label, labels: Immutable<Label[]>): Immutable<Label[]> {
  const last = labels.at(-1);
  if (last != undefined && label.value === last.value) {
    return labels;
  }

  return [...labels, label];
}

// 包含all of state we need to keep track of for each interval.
type Interval = {
  // x coordinate of beginning of interval
  x: number;
  // pixel coordinate of beginning of interval
  xPixel: number;
  // x coordinate of end of interval
  endX: number;
  // All of labels that appeared in this interval
  labels: Immutable<Label[]>;
  // index of point that started interval
  index: number;
};

/**
 * Downsample state transition data by breaking visible bounds into set
 * of evenly-sized intervals and making note of number of state
 * transitions (between distinct states) that occur in each.
 *
 * If just one occurs, we return StatePoint with x == x-coordinate of the
 * single state transition point and index == index of that point.
 *
 * If more than one does, it's represented in output as two StatePoints:
 * one that matches first point found in interval (except with index ==
 * undefined) and another that matches _last_ point in interval, with x
 * == end of interval in coordinate frame of plot.
 *
 * This allows caller to render intervals that contain more state
 * transitions than we can safely render in different way to make it obvious
 * to user that there is more detail.
 *
 * `maxPoints` parameter works identically to way it does in
 * `downsampleTimeseries`.
 */
export function downsampleStates(
  points: Iterable<Point>,
  view: PlotViewport,
  maxPoints?: number,
): StatePoint[] {
  const { bounds } = view;
  const { pixelPerXValue } = calculateIntervals(view, 2, maxPoints);
  const xValuePerPixel = 1 / pixelPerXValue;

  const indices: StatePoint[] = [];
  let interval: Interval | undefined;

  // We keep points within buffer window around bounds so points near bounds are
  // connected to their peers and available for pan/zoom.
  // Points outside this buffer window are dropped.
  const xRange = bounds.x.max - bounds.x.min;
  const minX = bounds.x.min - xRange * 0.5;
  const maxX = bounds.x.max + xRange * 0.5;

  let firstPastBounds: number | undefined = undefined;

  /**
   * Conclude current interval, producing one or more StatePoint.
   *
   * If interval contained just one state, we leave original point in
   * place.
   *
   * If interval contained multiple states, we produce two points:
   * * One at x-value of first point in interval
   * * One at x-value of end of interval (which is not real point)
   * This allows renderer to draw gray line segment between these two points.
   */
  const finishInterval = () => {
    if (interval == undefined) {
      return;
    }

    const { labels, endX } = interval;
    const [first] = labels;
    const last = labels.at(-1);
    const haveMultiple = labels.length > 1;

    if (first == undefined || last == undefined) {
      return;
    }

    indices.push({
      x: interval.x,
      index: haveMultiple ? undefined : first.index,
      ...(haveMultiple ? { states: R.uniq(labels.map(({ value }) => value)) } : undefined),
    });

    if (!haveMultiple) {
      return;
    }

    indices.push({
      x: endX,
      index: last.index,
    });
  };

  for (const datum of points) {
    const { index, label, x } = datum;

    // track first point before our bounds
    if (datum.x < minX) {
      const point = {
        index,
        x,
      };
      if (indices.length === 0) {
        indices.push(point);
      } else {
        indices[0] = point;
      }
      continue;
    }

    // track first point outside of our bounds
    if (datum.x > maxX) {
      firstPastBounds = index;
      continue;
    }

    // This only seems to occur when we've inserted dummy final point, which
    // we need to add
    if (label == undefined) {
      indices.push({
        x,
        index,
      });
      continue;
    }

    const xPixel = Math.trunc(x * pixelPerXValue);
    const isNew = interval?.xPixel !== xPixel;
    if (interval != undefined && isNew) {
      finishInterval();
    }

    // 开始 new interval if this point falls in new one
    if (interval == undefined || isNew) {
      interval = {
        x,
        endX: xPixel * xValuePerPixel + xValuePerPixel,
        xPixel,
        index,
        labels: [
          {
            index,
            value: label,
          },
        ],
      };
      continue;
    }

    // If we haven't yet moved on, add this point's label
    interval.labels = addLabel(
      {
        index,
        value: label,
      },
      interval.labels,
    );
  }

  if (interval != undefined) {
    finishInterval();
  }

  if (firstPastBounds != undefined) {
    indices.push({
      x: maxX,
      index: firstPastBounds,
    });
  }

  return indices;
}
