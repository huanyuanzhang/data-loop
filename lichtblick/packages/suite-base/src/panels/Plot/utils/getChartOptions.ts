// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { ChartOptions } from "chart.js";

import { add as addTime, fromSec, toDate } from "@lichtblick/rostime";
import { Time } from "@lichtblick/suite";
import { ChartOptionsPlot } from "@lichtblick/suite-base/panels/Plot/types";
import { fontMonospace } from "@lichtblick/theme";

function getTickDate(value: string | number, startTime: Time): Date | undefined {
  const relativeSeconds = typeof value === "number" ? value : Number(value);
  if (
    !Number.isFinite(relativeSeconds) ||
    !Number.isFinite(startTime.sec) ||
    !Number.isFinite(startTime.nsec)
  ) {
    return undefined;
  }

  const date = toDate(addTime(startTime, fromSec(relativeSeconds)));
  return Number.isFinite(date.getTime()) ? date : undefined;
}

function formatTimeTick(date: Date, timeZone?: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      fractionalSecondDigits: 3,
      hour12: false,
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );

  return `${parts.hour ?? "00"}:${parts.minute ?? "00"}:${parts.second ?? "00"}.${parts.fractionalSecond ?? "000"}`;
}

/** 将相对播放秒数还原为 UTC 时间并格式化为 时:分:秒.毫秒。 */
export function formatUtcTimeTick(value: string | number, startTime: Time): string {
  const date = getTickDate(value, startTime);
  return date == undefined ? String(value) : formatTimeTick(date, "UTC");
}

/** 将相对播放秒数还原为应用时区时间并格式化为 时:分:秒.毫秒。 */
export function formatLocalTimeTick(
  value: string | number,
  startTime: Time,
  timeZone?: string,
): string {
  const date = getTickDate(value, startTime);
  return date == undefined ? String(value) : formatTimeTick(date, timeZone);
}

/** 获取Chart Options */
export const getChartOptions = ({
  devicePixelRatio,
  gridColor,
  tickColor,
}: ChartOptionsPlot): ChartOptions<"scatter"> => ({
  maintainAspectRatio: false,
  animation: false,
  elements: { line: { tension: 0 } },
  interaction: {
    intersect: false,
    mode: "x",
  },
  devicePixelRatio,
  font: {
    family: fontMonospace,
    size: 10,
  },
  responsive: false,
  scales: {
    x: {
      type: "linear",
      display: true,
      grid: {
        color: gridColor,
      },
      ticks: {
        font: {
          family: fontMonospace,
          size: 10,
        },
        color: tickColor,
        maxRotation: 0,
      },
    },
    y: {
      type: "linear",
      display: true,
      grid: {
        color: gridColor,
      },
      ticks: {
        font: {
          family: fontMonospace,
          size: 10,
        },
        color: tickColor,
        padding: 0,
        precision: 3,
      },
    },
  },
  plugins: {
    decimation: {
      enabled: false,
    },
    tooltip: {
      enabled: false,
    },
    zoom: {
      zoom: {
        enabled: true,
        mode: "x",
        sensitivity: 3,
        speed: 0.1,
      },
      pan: {
        mode: "xy",
        enabled: true,
        speed: 20,
        threshold: 10,
      },
    },
  },
});
