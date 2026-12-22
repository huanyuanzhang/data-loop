// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { ScaleOptions } from "chart.js";
import { RefCallback, useEffect, useMemo } from "react";
import { useResizeDetector } from "react-resize-detector";

import { StateTransitionConfig } from "@lichtblick/suite-base/panels/StateTransitions/types";
import { Bounds } from "@lichtblick/suite-base/types/Bounds";

type UseChartScalesAndBounds = {
  yScale: ScaleOptions<"linear">;
  xScale: ScaleOptions<"linear">;
  databounds: Bounds | undefined;
  width: number | undefined;
  sizeRef: RefCallback<HTMLDivElement>;
};

const useChartScalesAndBounds = (
  minY: number | undefined,
  currentTimeSinceStart: number | undefined,
  endTimeSinceStart: number | undefined,
  config: StateTransitionConfig,
): UseChartScalesAndBounds => {
  const yScale = useMemo<ScaleOptions<"linear">>(() => {
    return {
      ticks: {
        // 隐藏 all y-axis ticks since each bar on y-axis is just separate path.
        display: false,
      },
      grid: {
        display: false,
      },
      type: "linear",
      min: minY,
      max: -3,
    };
  }, [minY]);

  const xScale = useMemo<ScaleOptions<"linear">>(() => {
    return {
      type: "linear",
      border: {
        display: false,
      },
    };
  }, []);

  // 计算 fixed bounds (either via min/max x-axis config or end time since start).
  //
  // For recordings, bounds are actually fixed but for live connections "endTimeSinceStart"
  // will increase and these bounds are not technically fixed. But in those instances there is also
  // new data coming in when bounds are changing.
  //
  // We need to keep fixedBounds reference stable (if it can be stable) for databounds memo
  // below, otherwise playing through recording will update currentTimeSince start and return
  // new fixedBounds reference which causes expensive downstream rendering.
  const fixedBounds = useMemo(() => {
    if (endTimeSinceStart == undefined) {
      return undefined;
    }

    if (config.xAxisMinValue != undefined || config.xAxisMaxValue != undefined) {
      return {
        x: {
          min: config.xAxisMinValue ?? 0,
          max: config.xAxisMaxValue ?? endTimeSinceStart,
        },
        y: { min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER },
      };
    }

    // If we have no configured xAxis min/max or range, then we set x axis max to end time
    // This will mirror plot behavior of showing full x-axis for data time range rather
    // than constantly adjusting end time to latest loaded state transition while data
    // is loading.
    return {
      x: { min: 0, max: endTimeSinceStart },
      y: { min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER },
    };
  }, [config.xAxisMaxValue, config.xAxisMinValue, endTimeSinceStart]);

  // 计算 data bounds. bounds are either fixed amount of lookback from current time
  // or they are fixed bounds with specific range.
  const databounds: undefined | Bounds = useMemo(() => {
    if (config.xAxisRange != undefined && currentTimeSinceStart != undefined) {
      return {
        x: { min: currentTimeSinceStart - config.xAxisRange, max: currentTimeSinceStart },
        y: { min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER },
      };
    }

    return fixedBounds;
  }, [config.xAxisRange, currentTimeSinceStart, fixedBounds]);

  // Use debounce and 0 refresh rate to avoid triggering resize observation while handling
  // existing resize observation.
  // https://github.com/maslianok/react-resize-detector/issues/45
  const { width, ref: sizeRef } = useResizeDetector<HTMLDivElement>({
    handleHeight: false,
    refreshRate: 0,
    refreshMode: "debounce",
  });

  // 禁用wheel event for chart wrapper div (which is where we use sizeRef)
  //
  // chart 组件 uses wheel events for zoom and pan. After adding more series, logic
  // expands chart element beyond visible area of panel. When this happens, scrolling on
  // chart also scrolls chart wrapper div and results in zooming that chart AND scrolling
  // panel. This behavior is undesirable.
  //
  // This effect registers wheel event handler for wrapper div to prevent scrolling. To scroll
  // panel user will use scrollbar.
  useEffect(() => {
    const el = sizeRef.current;
    const handler = (ev: WheelEvent) => {
      ev.preventDefault();
    };

    el?.addEventListener("wheel", handler);
    return () => {
      el?.removeEventListener("wheel", handler);
    };
  }, [sizeRef]);

  return { yScale, xScale, databounds, width, sizeRef };
};

/** 默认导出 useChartScalesAndBounds */
export default useChartScalesAndBounds;
