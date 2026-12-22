// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { useTheme } from "@mui/material";
import { Chart as ChartJS, ChartDataset, ChartOptions } from "chart.js";
import "chart.js/auto";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { makeStyles } from "tss-react/mui";
import { v4 as uuidv4 } from "uuid";

import { toSec } from "@lichtblick/rostime";
import EmptyState from "@lichtblick/suite-base/components/EmptyState";
import { useMessagePipeline } from "@lichtblick/suite-base/components/MessagePipeline";
import Panel from "@lichtblick/suite-base/components/Panel";
import PanelToolbar from "@lichtblick/suite-base/components/PanelToolbar";
import Stack from "@lichtblick/suite-base/components/Stack";
import { PLAYER_CAPABILITIES } from "@lichtblick/suite-base/players/constants";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

import { appendFrequencyEvent, FrequencyPoint } from "./frequency";
import { useSensorFrequencySettings } from "./settings";
import { DEFAULT_SENSOR_FREQUENCY_CONFIG, SensorFrequencyConfig } from "./types";

type SensorKind = "camera" | "lidar" | "radar";
type FrequencySeries = {
  topic: string;
  kind: SensorKind;
  points: FrequencyPoint[];
};

const SERIES_COLORS = [
  "#4fc3f7",
  "#ff7043",
  "#9ccc65",
  "#ba68c8",
  "#ffd54f",
  "#26a69a",
  "#ec407a",
  "#7986cb",
  "#ff8a65",
  "#66bb6a",
  "#ab47bc",
  "#29b6f6",
  "#ffa726",
  "#42a5f5",
  "#d4e157",
  "#7e57c2",
  "#ef5350",
];

const useStyles = makeStyles()((theme) => ({
  root: {
    backgroundColor: theme.palette.background.default,
  },
  content: {
    minHeight: 0,
    padding: theme.spacing(0.75),
  },
  chart: {
    minHeight: 0,
    position: "relative",
    flex: 1,
  },
}));

const SENSOR_FREQUENCY_TOPIC_KINDS: ReadonlyMap<string, SensorKind> = new Map([
  ["/data_interface/sensor/front_long_camera/image_h265compressed", "camera"],
  ["/data_interface/sensor/front_short_camera/image_h265compressed", "camera"],
  ["/data_interface/sensor/front_wide_camera/image_h265compressed", "camera"],
  ["/data_interface/sensor/left_short_camera/image_h265compressed", "camera"],
  ["/data_interface/sensor/leftfront_wide_camera/image_h265compressed", "camera"],
  ["/data_interface/sensor/leftrear_wide_camera/image_h265compressed", "camera"],
  ["/data_interface/sensor/right_short_camera/image_h265compressed", "camera"],
  ["/data_interface/sensor/rightfront_wide_camera/image_h265compressed", "camera"],
  ["/data_interface/sensor/rightrear_wide_camera/image_h265compressed", "camera"],
  ["/data_interface/sensor/front_long_lidar/pointcloud", "lidar"],
  ["/data_interface/sensor/left_lidar/pointcloud", "lidar"],
  ["/data_interface/sensor/right_lidar/pointcloud", "lidar"],
  ["/data_interface/sensor/front_radar", "radar"],
  ["/data_interface/sensor/leftfront_radar", "radar"],
  ["/data_interface/sensor/leftrear_radar", "radar"],
  ["/data_interface/sensor/rightfront_radar", "radar"],
  ["/data_interface/sensor/rightrear_radar", "radar"],
]);

function sensorKind(topic: string): SensorKind | undefined {
  return SENSOR_FREQUENCY_TOPIC_KINDS.get(topic);
}

function topicLabel(topic: string): string {
  const parts = topic.split("/").filter(Boolean);
  const kind = sensorKind(topic);
  const sensorPart =
    kind == undefined ? undefined : parts.find((part) => part.endsWith(`_${kind}`));
  if (sensorPart == undefined || kind == undefined) {
    return topic;
  }
  return `${sensorPart.slice(0, -(kind.length + 1))} ${kind}`;
}

function secondsSince(
  time: { sec: number; nsec: number },
  start: { sec: number; nsec: number },
): number {
  return toSec(time) - toSec(start);
}

function sameTopics(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((topic, index) => topic === right[index]);
}

function useFrequencySeries(config: SensorFrequencyConfig): FrequencySeries[] {
  const activeData = useMessagePipeline(
    useCallback(({ playerState }) => playerState.activeData, []),
  );
  const setSubscriptions = useMessagePipeline(
    useCallback(({ setSubscriptions: pipelineSetSubscriptions }) => pipelineSetSubscriptions, []),
  );
  const playerCapabilities = useMessagePipeline(
    useCallback(({ playerState }) => playerState.capabilities, []),
  );
  const [subscriberId] = useState(() => uuidv4());
  const [series, setSeries] = useState<FrequencySeries[]>([]);
  const stateRef = useRef<{
    lastSeekTime?: number;
    topics: string[];
    eventsByTopic: Map<string, number[]>;
    pointsByTopic: Map<string, FrequencyPoint[]>;
  }>({
    topics: [],
    eventsByTopic: new Map(),
    pointsByTopic: new Map(),
  });

  const sensorTopics = useMemo(
    () =>
      (activeData?.topics ?? [])
        .map(({ name }) => name)
        .filter((topic) => sensorKind(topic) != undefined)
        .sort(),
    [activeData?.topics],
  );
  const sensorTopicKey = sensorTopics.join("\n");
  const isPlayback = playerCapabilities.includes(PLAYER_CAPABILITIES.playbackControl);

  useEffect(() => {
    const preloadType = isPlayback ? "full" : "partial";
    setSubscriptions(
      subscriberId,
      sensorTopics.map((topic) => ({
        topic,
        fields: ["header"],
        preloadType,
      })),
    );
    return () => {
      setSubscriptions(subscriberId, []);
    };
  }, [isPlayback, sensorTopicKey, sensorTopics, setSubscriptions, subscriberId]);

  useEffect(() => {
    const state = stateRef.current;
    if (activeData == undefined) {
      return;
    }

    if (state.lastSeekTime !== activeData.lastSeekTime || !sameTopics(state.topics, sensorTopics)) {
      state.lastSeekTime = activeData.lastSeekTime;
      state.topics = sensorTopics;
      state.eventsByTopic = new Map();
      state.pointsByTopic = new Map();
    }

    const topicSet = new Set(sensorTopics);
    for (const event of activeData.messages) {
      if (!topicSet.has(event.topic)) {
        continue;
      }
      const x = secondsSince(event.receiveTime, activeData.startTime);
      if (!Number.isFinite(x) || x < 0) {
        continue;
      }

      const events = state.eventsByTopic.get(event.topic) ?? [];
      const lastEvent = events.at(-1);
      if (lastEvent != undefined && x < lastEvent) {
        continue;
      }
      const points = state.pointsByTopic.get(event.topic) ?? [];
      appendFrequencyEvent(events, points, x, config.windowSec, config.maxSamples);
      state.eventsByTopic.set(event.topic, events);
      state.pointsByTopic.set(event.topic, points);
    }

    setSeries(
      sensorTopics.map((topic) => ({
        topic,
        kind: sensorKind(topic)!,
        points: [...(state.pointsByTopic.get(topic) ?? [])],
      })),
    );
  }, [activeData, config.maxSamples, config.windowSec, sensorTopics]);

  return series;
}

function SensorFrequencyChart({ series }: { series: FrequencySeries[] }): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(ReactNull);
  const chartRef = useRef<ChartJS<"line"> | undefined>();
  const theme = useTheme();
  const [hiddenTopics, setHiddenTopics] = useState<Set<string>>(new Set());

  const datasets = useMemo<ChartDataset<"line", FrequencyPoint[]>[]>(
    () =>
      series.map((item, index) => {
        const color = SERIES_COLORS[index % SERIES_COLORS.length]!;
        return {
          label: topicLabel(item.topic),
          data: item.points,
          hidden: hiddenTopics.has(item.topic),
          parsing: false,
          borderColor: color,
          backgroundColor: color,
          pointRadius: 0,
          borderWidth: 1.5,
          tension: 0.15,
        };
      }),
    [hiddenTopics, series],
  );

  const options = useMemo<ChartOptions<"line">>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      normalized: true,
      interaction: { mode: "nearest", intersect: false },
      scales: {
        x: {
          type: "linear",
          title: { display: true, text: "Playback time (s)" },
          ticks: { color: theme.palette.text.secondary },
          grid: { color: theme.palette.divider },
        },
        y: {
          beginAtZero: true,
          title: { display: true, text: "Frequency (Hz)" },
          ticks: { color: theme.palette.text.secondary },
          grid: { color: theme.palette.divider },
        },
      },
      plugins: {
        legend: {
          display: true,
          position: "bottom",
          labels: {
            color: theme.palette.text.primary,
            usePointStyle: true,
            pointStyle: "circle",
            boxWidth: 8,
            boxHeight: 8,
          },
          onClick: (_event, legendItem) => {
            const datasetIndex = legendItem.datasetIndex;
            if (datasetIndex == undefined) {
              return;
            }
            const topic = series[datasetIndex]?.topic;
            if (topic == undefined) {
              return;
            }
            setHiddenTopics((current) => {
              const next = new Set(current);
              if (next.has(topic)) {
                next.delete(topic);
              } else {
                next.add(topic);
              }
              return next;
            });
          },
        },
        tooltip: {
          enabled: true,
          mode: "nearest",
          intersect: false,
          callbacks: {
            title: (items) => items[0]?.dataset.label ?? "",
            label: (context) =>
              `${context.parsed.x.toFixed(2)} s: ${context.parsed.y.toFixed(2)} Hz`,
          },
        },
      },
    }),
    [series, theme.palette.divider, theme.palette.text.primary, theme.palette.text.secondary],
  );

  useEffect(() => {
    if (!canvasRef.current) {
      return;
    }
    chartRef.current = new ChartJS(canvasRef.current, {
      type: "line",
      data: { datasets },
      options,
    });
    return () => {
      chartRef.current?.destroy();
      chartRef.current = undefined;
    };
    // The chart instance is intentionally created once; datasets and options are updated below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!chartRef.current) {
      return;
    }
    chartRef.current.data.datasets = datasets;
    chartRef.current.options = options;
    chartRef.current.update("none");
  }, [datasets, options]);

  return <canvas ref={canvasRef} />;
}

type SensorFrequencyProps = {
  config: SensorFrequencyConfig;
  saveConfig: SaveConfig<SensorFrequencyConfig>;
};

function SensorFrequency(props: SensorFrequencyProps): React.JSX.Element {
  const { config, saveConfig } = props;
  const { classes } = useStyles();
  const series = useFrequencySeries(config);
  useSensorFrequencySettings(config, saveConfig);

  return (
    <Stack fullHeight className={classes.root}>
      <PanelToolbar />
      <Stack fullHeight className={classes.content}>
        {series.length === 0 ? (
          <EmptyState>Waiting for camera, lidar, or radar topics…</EmptyState>
        ) : (
          <div className={classes.chart}>
            <SensorFrequencyChart series={series} />
          </div>
        )}
      </Stack>
    </Stack>
  );
}

export default Panel(
  Object.assign(SensorFrequency, {
    panelType: "SensorFrequency",
    defaultConfig: DEFAULT_SENSOR_FREQUENCY_CONFIG,
  }),
);
