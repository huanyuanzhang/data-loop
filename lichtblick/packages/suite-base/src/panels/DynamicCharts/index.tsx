// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  Chart as ChartJS,
  ChartDataset,
  Interaction,
  InteractionItem,
  InteractionModeFunction,
  ChartOptions,
  Plugin,
  ScatterDataPoint,
  TooltipItem,
} from "chart.js";
import "chart.js/auto";
import { getRelativePosition } from "chart.js/helpers";
import { parseMessagePath } from "@lichtblick/message-path";
import { useTheme } from "@mui/material";
import { type Theme } from "@mui/material/styles";
import { makeStyles } from "tss-react/mui";
import { useEffect, useMemo, useRef } from "react";

import Panel from "@lichtblick/suite-base/components/Panel";
import { useMessageDataItem } from "@lichtblick/suite-base/components/MessagePathSyntax/useMessageDataItem";
import { usePanelContext } from "@lichtblick/suite-base/components/PanelContext";
import EmptyState from "@lichtblick/suite-base/components/EmptyState";
import PanelToolbar from "@lichtblick/suite-base/components/PanelToolbar";
import Stack from "@lichtblick/suite-base/components/Stack";
import { dataWithoutWrappingArray } from "@lichtblick/suite-base/panels/RawMessagesCommon/utils";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

import { useDynamicChartsSettings } from "./settings";
import { DEFAULT_DYNAMIC_CHARTS_CONFIG, DynamicChartsConfig } from "./types";

type DynamicChartPoint = {
  x: number;
  y: number;
};

type DynamicChartColor = {
  r?: number;
  g?: number;
  b?: number;
  a?: number;
};

type DynamicChartLine = {
  point?: DynamicChartPoint[];
  label?: string;
  color?: DynamicChartColor;
  line_type?: number;
  hide_label_in_legend?: boolean;
};

type DynamicChartPolygon = {
  point?: DynamicChartPoint[];
  label?: string;
  color?: DynamicChartColor;
  hide_label_in_legend?: boolean;
  properties?: {
    color?: string;
    borderWidth?: number;
  };
};

type DynamicChartAxisOptions = {
  min?: number;
  max?: number;
  label_string?: string;
};

type DynamicChartOptions = {
  legend_display?: boolean;
  x?: DynamicChartAxisOptions;
  y?: DynamicChartAxisOptions;
};

type DynamicChartDefinition = {
  title?: string;
  lines: DynamicChartLine[];
  polygons: DynamicChartPolygon[];
  options?: DynamicChartOptions;
};

type AxisBounds = {
  min?: number;
  max?: number;
};

declare module "chart.js" {
  interface InteractionModeMap {
    dynamicChartsNearestX: InteractionModeFunction;
  }
}

type DynamicChartsPanelProps = {
  config: DynamicChartsConfig;
  saveConfig: SaveConfig<DynamicChartsConfig>;
};

const LATEST_PER_RENDER_TICK_SAMPLING = Object.freeze({
  mode: "latest-per-render-tick" as const,
});

const MIN_CHART_HEIGHT = 300;

const FALLBACK_SERIES_COLORS = [
  "#ef4444",
  "#2563eb",
  "#16a34a",
  "#f59e0b",
  "#9333ea",
  "#0891b2",
  "#dc2626",
  "#4f46e5",
];

const dynamicChartsNearestXMode: InteractionModeFunction = (
  chart,
  event,
  _options,
  useFinalPosition,
) => {
  // chart.js uses a looser internal chart type for getRelativePosition than it exports.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any
  const position = getRelativePosition(event, chart as any);
  const { x, y } = position;
  const { left, right, top, bottom } = chart.chartArea;
  if (x < left || x > right || y < top || y > bottom) {
    return [];
  }

  const datasetIndexToNearest: Array<(InteractionItem & { distance: number }) | undefined> = [];
  Interaction.evaluateInteractionItems(chart, "x", position, (element, datasetIndex, index) => {
    const center = element.getCenterPoint(useFinalPosition);
    const distance = Math.abs(center.x - x);
    if (!Number.isFinite(distance)) {
      return;
    }
    const current = datasetIndexToNearest[datasetIndex];
    if (!current || distance < current.distance) {
      datasetIndexToNearest[datasetIndex] = { element, datasetIndex, index, distance };
    }
  });

  return datasetIndexToNearest.filter(isDefined).map(({ distance: _distance, ...item }) => item);
};

Interaction.modes.dynamicChartsNearestX = dynamicChartsNearestXMode;

const polygonOverlayPlugin: Plugin<"scatter"> = {
  id: "dynamic-charts-polygons",
  afterDatasetsDraw(chart) {
    const polygonOptions = (chart.options.plugins as {
      dynamicChartsPolygons?: {
        items?: DynamicChartPolygon[];
        labelColor?: string;
        labelOutlineColor?: string;
      };
    })?.dynamicChartsPolygons;
    const polygons = polygonOptions?.items ?? [];
    if (polygons.length === 0) {
      return;
    }

    const xScale = chart.scales.x;
    const yScale = chart.scales.y;
    if (!xScale || !yScale) {
      return;
    }

    const ctx = chart.ctx;
    ctx.save();

    for (const polygon of polygons) {
      const points = (polygon.point ?? [])
        .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
        .map((point) => ({
          x: xScale.getPixelForValue(point.x),
          y: yScale.getPixelForValue(point.y),
        }));
      if (points.length < 2) {
        continue;
      }

      const stroke =
        polygon.properties?.color ?? colorToStrokeRgba(polygon.color, "rgba(255,99,132,0.9)");
      const lineWidth = polygon.properties?.borderWidth ?? 1;
      const fill = colorToRgba(polygon.color, "rgba(255,99,132,0.12)");

      ctx.beginPath();
      ctx.moveTo(points[0]!.x, points[0]!.y);
      for (const point of points.slice(1)) {
        ctx.lineTo(point.x, point.y);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.fill();
      ctx.stroke();

      if (polygon.label && points[2]) {
        ctx.save();
        ctx.font = "12px sans-serif";
        ctx.textAlign = "right";
        ctx.textBaseline = "bottom";
        ctx.lineWidth = 3;
        ctx.strokeStyle = polygonOptions?.labelOutlineColor ?? "#fff";
        ctx.strokeText(polygon.label, points[2].x, points[2].y);
        ctx.fillStyle = polygonOptions?.labelColor ?? "#000";
        ctx.fillText(polygon.label, points[2].x, points[2].y);
        ctx.restore();
      }
    }

    ctx.restore();
  },
};

const useStyles = makeStyles<{ chartHeight: number; maxChartsPerRow: number }>()(
  (theme, { chartHeight, maxChartsPerRow }) => ({
    root: {
      backgroundColor: theme.palette.background.default,
    },
    grid: {
      display: "grid",
      gridTemplateColumns: `repeat(${Math.max(1, maxChartsPerRow)}, minmax(0, 1fr))`,
      gap: theme.spacing(1.5),
      padding: theme.spacing(1.5),
      alignContent: "start",
    },
    card: {
      minWidth: 0,
      borderRadius: theme.spacing(1),
      border: `1px solid ${theme.palette.divider}`,
      backgroundColor: theme.palette.background.paper,
      overflow: "hidden",
    },
    title: {
      padding: theme.spacing(1, 1.5),
      borderBottom: `1px solid ${theme.palette.divider}`,
      fontSize: theme.typography.subtitle2.fontSize,
      fontWeight: theme.typography.fontWeightMedium,
      color: theme.palette.text.primary,
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
    },
    chartWrap: {
      position: "relative",
      height: Math.max(MIN_CHART_HEIGHT, chartHeight),
      padding: theme.spacing(1),
    },
    content: {
      minHeight: 0,
      overflowY: "auto",
      overflowX: "hidden",
    },
    empty: {
      padding: theme.spacing(2),
    },
  }),
);

function isObject(value: unknown): value is Record<string, unknown> {
  return value != undefined && typeof value === "object" && !Array.isArray(value);
}

function isDefined<T>(value: T | undefined): value is T {
  return value != undefined;
}

function toNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function normalizePoint(value: unknown): DynamicChartPoint | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  const x = toNumber(value.x);
  const y = toNumber(value.y);
  if (x == undefined || y == undefined) {
    return undefined;
  }
  return { x, y };
}

function normalizeColor(value: unknown): DynamicChartColor | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  return {
    r: toNumber(value.r),
    g: toNumber(value.g),
    b: toNumber(value.b),
    a: toNumber(value.a),
  };
}

function colorToRgba(color: DynamicChartColor | undefined, fallback: string): string {
  if (!color) {
    return fallback;
  }
  const normalizeChannel = (value: number | undefined): number => {
    const raw = value ?? 1;
    const scaled = raw <= 1 ? raw * 255 : raw;
    return Math.max(0, Math.min(255, Math.round(scaled)));
  };
  const r = normalizeChannel(color.r);
  const g = normalizeChannel(color.g);
  const b = normalizeChannel(color.b);
  const a = color.a ?? 1;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function colorToStrokeRgba(color: DynamicChartColor | undefined, fallback: string): string {
  if (!color) {
    return fallback;
  }
  return colorToRgba(
    {
      ...color,
      a: color.a != undefined && color.a > 0 ? color.a : 1,
    },
    fallback,
  );
}

function normalizeCharts(value: unknown): DynamicChartDefinition[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item) => {
      if (!isObject(item)) {
        return undefined;
      }

      const lines = Array.isArray(item.lines)
        ? item.lines
            .map((line) => {
              if (!isObject(line)) {
                return undefined;
              }
              return {
                point: Array.isArray(line.point)
                  ? line.point.map(normalizePoint).filter(isDefined)
                  : [],
                label: typeof line.label === "string" ? line.label : undefined,
                color: normalizeColor(line.color),
                line_type: toNumber(line.line_type),
                hide_label_in_legend: Boolean(line.hide_label_in_legend),
              } satisfies DynamicChartLine;
            })
            .filter(isDefined)
        : [];

      const polygons = Array.isArray(item.polygons)
        ? item.polygons
            .map((polygon) => {
              if (!isObject(polygon)) {
                return undefined;
              }
              return {
                point: Array.isArray(polygon.point)
                  ? polygon.point.map(normalizePoint).filter(isDefined)
                  : [],
                label: typeof polygon.label === "string" ? polygon.label : undefined,
                color: normalizeColor(polygon.color),
                hide_label_in_legend: Boolean(polygon.hide_label_in_legend),
                properties: isObject(polygon.properties)
                  ? {
                      color:
                        typeof polygon.properties.color === "string"
                          ? polygon.properties.color
                          : undefined,
                      borderWidth: toNumber(polygon.properties.borderWidth),
                    }
                  : undefined,
              } satisfies DynamicChartPolygon;
            })
            .filter(isDefined)
        : [];

      return {
        title: typeof item.title === "string" ? item.title : "Chart",
        lines,
        polygons,
        options: isObject(item.options)
          ? {
              legend_display: Boolean(item.options.legend_display),
              x: isObject(item.options.x)
                ? {
                    min: toNumber(item.options.x.min),
                    max: toNumber(item.options.x.max),
                    label_string:
                      typeof item.options.x.label_string === "string"
                        ? item.options.x.label_string
                        : undefined,
                  }
                : undefined,
              y: isObject(item.options.y)
                ? {
                    min: toNumber(item.options.y.min),
                    max: toNumber(item.options.y.max),
                    label_string:
                      typeof item.options.y.label_string === "string"
                        ? item.options.y.label_string
                        : undefined,
                  }
                : undefined,
            }
          : undefined,
      } satisfies DynamicChartDefinition;
    })
    .filter(isDefined);
}

function getBorderDash(lineType?: number): number[] | undefined {
  if (lineType === 1) {
    return [6, 4];
  }
  if (lineType === 2) {
    return [2, 3];
  }
  return undefined;
}

function collectYValues(chart: DynamicChartDefinition): number[] {
  const values: number[] = [];
  for (const line of chart.lines) {
    for (const point of line.point ?? []) {
      values.push(point.y);
    }
  }
  for (const polygon of chart.polygons) {
    for (const point of polygon.point ?? []) {
      values.push(point.y);
    }
  }
  return values.filter((value) => Number.isFinite(value));
}

function padBounds(min: number, max: number): AxisBounds {
  if (min === max) {
    const delta = Math.abs(min) > 0 ? Math.abs(min) * 0.1 : 1;
    return { min: min - delta, max: max + delta };
  }
  const padding = (max - min) * 0.08;
  return {
    min: min - padding,
    max: max + padding,
  };
}

function getYAxisBounds(chart: DynamicChartDefinition): AxisBounds {
  const values = collectYValues(chart);
  const optionMin = chart.options?.y?.min;
  const optionMax = chart.options?.y?.max;

  if (values.length === 0) {
    return { min: optionMin, max: optionMax };
  }

  const dataMin = Math.min(...values);
  const dataMax = Math.max(...values);
  const dataRange = dataMax - dataMin;
  const optionRange =
    optionMin != undefined && optionMax != undefined ? optionMax - optionMin : undefined;

  const optionClipsData =
    (optionMin != undefined && optionMin > dataMin) || (optionMax != undefined && optionMax < dataMax);
  if (optionClipsData) {
    return padBounds(dataMin, dataMax);
  }

  const hasPolygons = chart.polygons.length > 0;
  const optionIsTooWide =
    !hasPolygons &&
    optionRange != undefined &&
    dataRange > 0 &&
    optionRange / dataRange > 3;
  if (optionIsTooWide) {
    return padBounds(dataMin, dataMax);
  }

  return { min: optionMin, max: optionMax };
}

function createDatasets(chart: DynamicChartDefinition): ChartDataset<"scatter">[] {
  return chart.lines
    .filter((line) => (line.point?.length ?? 0) > 0)
    .map((line, index) => {
      const fallbackColor = FALLBACK_SERIES_COLORS[index % FALLBACK_SERIES_COLORS.length]!;
      const color = colorToStrokeRgba(line.color, fallbackColor);
      const hideInLegend = line.hide_label_in_legend === true || !line.label;

      return {
        type: "scatter",
        label: hideInLegend ? "" : line.label ?? `Series ${index + 1}`,
        data: (line.point ?? []) as ScatterDataPoint[],
        showLine: true,
        pointRadius: 0,
        pointHoverRadius: 2,
        borderWidth: 2,
        borderDash: getBorderDash(line.line_type),
        borderColor: color,
        backgroundColor: color,
        tension: 0.18,
      };
    });
}

function createChartOptions(
  chart: DynamicChartDefinition,
  theme: Theme,
  showPolygons: boolean,
): ChartOptions<"scatter"> {
  const textColor = theme.palette.text.secondary;
  const gridColor = theme.palette.divider;
  const yBounds = getYAxisBounds(chart);
  const hasLegendItems = chart.lines.some(
    (line) => Boolean(line.label) && line.hide_label_in_legend !== true,
  ) ||
    (showPolygons &&
      chart.polygons.some(
        (polygon) => Boolean(polygon.label) && polygon.hide_label_in_legend !== true,
      ));

  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    normalized: true,
    parsing: false,
    interaction: {
      intersect: false,
      mode: "dynamicChartsNearestX",
    },
    scales: {
      x: {
        type: "linear",
        min: chart.options?.x?.min,
        max: chart.options?.x?.max,
        grid: {
          color: gridColor,
          drawOnChartArea: false,
        },
        ticks: {
          color: textColor,
          maxTicksLimit: 8,
        },
        title: {
          display: Boolean(chart.options?.x?.label_string),
          text: chart.options?.x?.label_string ?? "",
          color: textColor,
        },
      },
      y: {
        type: "linear",
        min: yBounds.min,
        max: yBounds.max,
        grid: {
          color: gridColor,
          drawOnChartArea: false,
        },
        ticks: {
          color: textColor,
          maxTicksLimit: 6,
        },
        title: {
          display: Boolean(chart.options?.y?.label_string),
          text: chart.options?.y?.label_string ?? "",
          color: textColor,
        },
      },
    },
    plugins: {
      legend: {
        display: hasLegendItems,
        onClick(event, legendItem, legend) {
          // Polygon entries describe the overlay only; they do not have a Chart.js dataset to toggle.
          if (legendItem.datasetIndex == undefined) {
            return;
          }
          ChartJS.defaults.plugins.legend.onClick.call(this, event, legendItem, legend);
        },
        labels: {
          color: textColor,
          usePointStyle: false,
          boxWidth: 18,
          boxHeight: 2,
          filter: (item) => Boolean(item.text),
          generateLabels(chartInstance) {
            const lineLegendItems = ChartJS.defaults.plugins.legend.labels.generateLabels(chartInstance);
            const polygonLegendItems = showPolygons
              ? chart.polygons
                  .filter(
                    (polygon) => Boolean(polygon.label) && polygon.hide_label_in_legend !== true,
                  )
                  .map((polygon) => {
                    const color =
                      polygon.properties?.color ??
                      colorToStrokeRgba(polygon.color, "rgba(255,99,132,0.9)");
                    return {
                      text: polygon.label!,
                      fillStyle: color,
                      strokeStyle: color,
                      lineWidth: polygon.properties?.borderWidth ?? 1,
                      hidden: false,
                    };
                  })
              : [];
            return [...lineLegendItems, ...polygonLegendItems];
          },
        },
      },
      tooltip: {
        intersect: false,
        mode: "dynamicChartsNearestX",
        itemSort: (a, b) => (b.parsed.y ?? 0) - (a.parsed.y ?? 0),
        callbacks: {
          title(items) {
            const x = items[0]?.parsed.x;
            return x != undefined ? `x: ${x.toFixed(3)}` : "";
          },
          label(context: TooltipItem<"scatter">) {
            const x = context.parsed.x;
            const y = context.parsed.y;
            return `${context.dataset.label}: (${x.toFixed(3)}, ${y.toFixed(3)})`;
          },
        },
      },
      dynamicChartsPolygons: {
        items: showPolygons ? chart.polygons : [],
        labelColor: theme.palette.text.primary,
        labelOutlineColor: theme.palette.background.paper,
      },
    } as ChartOptions<"scatter">["plugins"] & {
      dynamicChartsPolygons: {
        items: DynamicChartPolygon[];
        labelColor: string;
        labelOutlineColor: string;
      };
    },
    elements: {
      line: {
        borderJoinStyle: "round",
      },
    },
  };
}

function DynamicChartCanvas(props: {
  chart: DynamicChartDefinition;
  height: number;
  showPolygons: boolean;
}) {
  const { chart, height, showPolygons } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chartRef = useRef<ChartJS<"scatter"> | null>(null);
  const theme = useTheme();

  const datasets = useMemo(() => createDatasets(chart), [chart]);
  const options = useMemo(
    () => createChartOptions(chart, theme, showPolygons),
    [chart, theme, showPolygons],
  );

  useEffect(() => {
    if (!canvasRef.current) {
      return;
    }

    const instance = new ChartJS(canvasRef.current, {
      type: "scatter",
      data: { datasets },
      options,
      plugins: [polygonOverlayPlugin],
    });
    chartRef.current = instance;

    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!chartRef.current) {
      return;
    }
    chartRef.current.data = { datasets };
    chartRef.current.options = options;
    chartRef.current.update("none");
  }, [datasets, options]);

  return <canvas ref={canvasRef} style={{ width: "100%", height }} />;
}

function DynamicChartsPanel(props: DynamicChartsPanelProps): React.JSX.Element {
  const { config, saveConfig } = props;
  const { isFullscreen, setMessagePathDropConfig } = usePanelContext();
  const pathParseError =
    config.topicPath.length > 0 && !parseMessagePath(config.topicPath) ? "Invalid message path" : undefined;

  useDynamicChartsSettings(config, saveConfig, pathParseError);

  useEffect(() => {
    setMessagePathDropConfig({
      getDropStatus(paths) {
        if (paths.length !== 1) {
          return { canDrop: false };
        }
        return { canDrop: true, effect: "replace" };
      },
      handleDrop(paths) {
        const path = paths[0];
        if (path) {
          saveConfig({ topicPath: path.path });
        }
      },
    });
    return () => {
      setMessagePathDropConfig(undefined);
    };
  }, [saveConfig, setMessagePathDropConfig]);

  const matches = useMessageDataItem(pathParseError ? "" : config.topicPath, {
    historySize: 1,
    samplingRequest: LATEST_PER_RENDER_TICK_SAMPLING,
  });

  const latestItem = matches[matches.length - 1];
  const latestValue = latestItem
    ? dataWithoutWrappingArray(latestItem.queriedData.map(({ value }) => value))
    : undefined;
  const charts = useMemo(() => normalizeCharts(latestValue), [latestValue]);
  const { classes } = useStyles({
    chartHeight: Math.max(MIN_CHART_HEIGHT, config.chartHeight),
    maxChartsPerRow: isFullscreen ? config.maxChartsPerRow : 1,
  });

  let content: React.JSX.Element;
  if (config.topicPath.length === 0) {
    content = <EmptyState>No topic selected</EmptyState>;
  } else if (pathParseError) {
    content = <EmptyState>{pathParseError}</EmptyState>;
  } else if (!latestItem) {
    content = <EmptyState>Waiting for next message…</EmptyState>;
  } else if (charts.length === 0) {
    content = <EmptyState>Path did not resolve to a chart array.</EmptyState>;
  } else {
    content = (
      <div className={classes.grid}>
        {charts.map((chart, index) => (
          <div className={classes.card} key={`${chart.title ?? "Chart"}-${index}`}>
            <div className={classes.title}>{chart.title ?? `Chart ${index + 1}`}</div>
            <div className={classes.chartWrap}>
              <DynamicChartCanvas
                chart={chart}
                height={Math.max(MIN_CHART_HEIGHT, config.chartHeight) - 16}
                showPolygons={config.showPolygons}
              />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <Stack fullHeight className={classes.root}>
      <PanelToolbar />
      <Stack flex="auto" className={classes.content}>
        {content}
      </Stack>
    </Stack>
  );
}

export default Panel(
  Object.assign(DynamicChartsPanel, {
    panelType: "DynamicCharts",
    defaultConfig: DEFAULT_DYNAMIC_CHARTS_CONFIG,
  }),
);
