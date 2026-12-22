// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { Chart, ChartDataset, ScatterDataPoint } from "chart.js";
import { TFunction } from "i18next";
import { MutableRefObject } from "react";

import { Immutable, SettingsTreeActionUpdatePayload, Time } from "@lichtblick/suite";
import { PanelContextMenuItem } from "@lichtblick/suite-base/components/PanelContextMenu";
import { TimeBasedChartTooltipData } from "@lichtblick/suite-base/components/TimeBasedChart/TimeBasedChartTooltipContent";
import { OffscreenCanvasRenderer } from "@lichtblick/suite-base/panels/Plot/OffscreenCanvasRenderer";
import type { PlotCoordinator } from "@lichtblick/suite-base/panels/Plot/PlotCoordinator";
import { CurrentCustomDatasetsBuilder } from "@lichtblick/suite-base/panels/Plot/builders/CurrentCustomDatasetsBuilder";
import { CustomDatasetsBuilder } from "@lichtblick/suite-base/panels/Plot/builders/CustomDatasetsBuilder";
import { IndexDatasetsBuilder } from "@lichtblick/suite-base/panels/Plot/builders/IndexDatasetsBuilder";
import { TimestampDatasetsBuilder } from "@lichtblick/suite-base/panels/Plot/builders/TimestampDatasetsBuilder";
import {
  PlotConfig,
  PlotPath,
  PlotXAxisTimeFormat,
} from "@lichtblick/suite-base/panels/Plot/utils/config";
import { Bounds1D } from "@lichtblick/suite-base/types/Bounds";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

import { OriginalValue } from "./utils/datum";

/** Scale 类型 */
export type Scale = {
  min: number;
  max: number;
  left: number;
  right: number;
};

/** BaseInteractionEvent 类型 */
export type BaseInteractionEvent = {
  cancelable: boolean;
  deltaY: number;
  deltaX: number;

  boundingClientRect: DOMRect;
};

/** MouseBase 类型 */
export type MouseBase = BaseInteractionEvent & {
  clientX: number;
  clientY: number;
};

/** WheelInteractionEvent 类型 */
export type WheelInteractionEvent = { type: "wheel" } & BaseInteractionEvent & MouseBase;

/** PanStartInteractionEvent 类型 */
export type PanStartInteractionEvent = { type: "panstart" } & BaseInteractionEvent & {
    center: { x: number; y: number };
  };
/** PanMoveInteractionEvent 类型 */
export type PanMoveInteractionEvent = { type: "panmove" } & BaseInteractionEvent;

/** PanEndInteractionEvent 类型 */
export type PanEndInteractionEvent = { type: "panend" } & BaseInteractionEvent;

/** InteractionEvent 类型 */
export type InteractionEvent =
  | WheelInteractionEvent
  | PanStartInteractionEvent
  | PanMoveInteractionEvent
  | PanEndInteractionEvent;

/** Datum 类型 */
export type Datum = ScatterDataPoint & { value?: OriginalValue };

/** Dataset 类型 */
export type Dataset = ChartDataset<"scatter", Datum[]>;

/** ChartType 类型 */
export type ChartType = Chart<"scatter", Datum[]>;

/** HoverElement 类型 */
export type HoverElement = {
  data: Datum;
  configIndex: number;
};

/** Size 类型 */
export type Size = { width: number; height: number };

/** ReferenceLine 类型 */
export type ReferenceLine = { color: string; value: number };

/** UpdateAction 类型 */
export type UpdateAction = {
  type: "update";
  size?: { width: number; height: number };
  showXAxisLabels?: boolean;
  showYAxisLabels?: boolean;
  xAxisTimeFormat?: PlotXAxisTimeFormat;
  xAxisStartTime?: Time;
  xAxisTimeZone?: string;
  xBounds?: Partial<Bounds1D>;
  yBounds?: Partial<Bounds1D>;
  zoomMode?: "x" | "y" | "xy";
  referenceLines?: ReferenceLine[];
  interactionEvents?: InteractionEvent[];
};

// allows us to override chart.ctx instance field which zoom plugin uses for adding event listeners
/** MutableContext React 上下文 */
export type MutableContext<T> = Omit<Chart, "ctx"> & { ctx: T };

/** PanEvent 类型 */
export type PanEvent = {
  deltaX: number;
  deltaY: number;
};

/** PanStartEvent 类型 */
export type PanStartEvent = PanEvent & {
  center: { x: number; y: number };
  target: {
    getBoundingClientRect(): DOMRect;
  };
};

/** ZoomableChart 类型 */
export type ZoomableChart = Chart & {
  $zoom: {
    panStartHandler(event: PanStartEvent): void;
    panHandler(event: PanEvent): void;
    panEndHandler(): void;
  };
};

/** PlotProps 属性类型 */
export type PlotProps = {
  config: PlotConfig;
  saveConfig: SaveConfig<PlotConfig>;
};

/** ElementAtPixelArgs 类型 */
export type ElementAtPixelArgs = {
  clientX: number;
  clientY: number;
  canvasX: number;
  canvasY: number;
};

/** UseHoverHandlersHook 类型 */
export type UseHoverHandlersHook = {
  onMouseMove: (event: React.MouseEvent<HTMLElement>) => void;
  onMouseOut: () => void;
  onWheel: (event: React.WheelEvent<HTMLElement>) => void;
  onResetView: () => void;
  onClick: (event: React.MouseEvent<HTMLElement>) => void;
  onClickPath: (index: number) => void;
  focusedPath: string[] | undefined;
  keyDownHandlers: {
    v: () => void;
    b: () => void;
  };
  keyUpHandlers: {
    v: () => void;
    b: () => void;
  };
  getPanelContextMenuItems: () => PanelContextMenuItem[];
};

/** TooltipStateSetter 类型 */
export type TooltipStateSetter = {
  x: number;
  y: number;
  data: TimeBasedChartTooltipData[];
};

/** ChartRendererProps 属性类型 */
export type ChartRendererProps = {
  canvas: OffscreenCanvas;
  devicePixelRatio: number;
  gridColor: string;
  tickColor: string;
};

/** ChartOptionsPlot 类型 */
export type ChartOptionsPlot = Omit<ChartRendererProps, "canvas">;

/** VerticalBarsProps 属性类型 */
export type VerticalBarsProps = {
  coordinator?: PlotCoordinator;
  hoverComponentId: string;
  xAxisIsPlaybackTime: boolean;
};

/** UsePlotDataHandling 类型 */
export type UsePlotDataHandling = {
  colorsByDatasetIndex: Record<string, string>;
  labelsByDatasetIndex: Record<string, string>;
  datasetsBuilder:
    | TimestampDatasetsBuilder
    | IndexDatasetsBuilder
    | CustomDatasetsBuilder
    | CurrentCustomDatasetsBuilder;
};

/** UsePlotInteractionHandlersProps 属性类型 */
export type UsePlotInteractionHandlersProps = {
  config: PlotConfig;
  coordinator: PlotCoordinator | undefined;
  draggingRef: MutableRefObject<boolean>;
  renderer: OffscreenCanvasRenderer | undefined;
  setActiveTooltip: (data: TooltipStateSetter | undefined) => void;
  shouldSync: boolean;
  subscriberId: string;
};

/** PlotCoordinatorEventTypes 类型 */
export type PlotCoordinatorEventTypes = {
  timeseriesBounds(bounds: Immutable<Bounds1D>): void;

  /** X scale changed. */
  xScaleChanged(scale: Scale | undefined): void;

  /** 当前 values changed (for displaying in legend) */
  currentValuesChanged(values: readonly unknown[]): void;

  /** Paths with mismatched data lengths were detected */
  pathsWithMismatchedDataLengthsChanged(pathsWithMismatchedDataLengths: string[]): void;

  /** Rendering updated viewport. `canReset` is true if viewport can be reset. */
  viewportChange(canReset: boolean): void;
};

/** ConfigBounds 类型 */
export type ConfigBounds = { x: Partial<Bounds1D>; y: Partial<Bounds1D> };

/** HandleAction 类型 */
export type HandleAction = {
  draft: PlotConfig;
};

/** HandleDeleteSeriesAction 类型 */
export type HandleDeleteSeriesAction = HandleAction & {
  index: number;
};

/** HandleUpdateAction 类型 */
export type HandleUpdateAction = HandleAction & Omit<SettingsTreeActionUpdatePayload, "input">;

/** MakeSeriesNode 类型 */
export type MakeSeriesNode = {
  path: PlotPath;
  index: number;
  canDelete: boolean;
  canReorder: boolean;
  t: TFunction<"plot">;
};

/** MakeRootSeriesNode 类型 */
export type MakeRootSeriesNode = {
  paths: PlotPath[];
  t: TFunction<"plot">;
};

/** HandleMoveSeriesAction 类型 */
export type HandleMoveSeriesAction = HandleAction & {
  index: number;
  direction: "up" | "down";
};
