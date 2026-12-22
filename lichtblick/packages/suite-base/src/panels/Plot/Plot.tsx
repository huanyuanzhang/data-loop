// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Button, Tooltip, Fade, useTheme } from "@mui/material";
import * as _ from "lodash-es";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { v4 as uuidv4 } from "uuid";

import { Immutable } from "@lichtblick/suite";
import KeyListener from "@lichtblick/suite-base/components/KeyListener";
import {
  useMessagePipelineGetter,
  useMessagePipelineSubscribe,
} from "@lichtblick/suite-base/components/MessagePipeline";
import { usePanelContext } from "@lichtblick/suite-base/components/PanelContext";
import { PanelContextMenu } from "@lichtblick/suite-base/components/PanelContextMenu";
import { useSubscribeMessageRange } from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import PanelToolbar from "@lichtblick/suite-base/components/PanelToolbar";
import { PANEL_TOOLBAR_MIN_HEIGHT } from "@lichtblick/suite-base/components/PanelToolbar/constants";
import Stack from "@lichtblick/suite-base/components/Stack";
import TimeBasedChartTooltipContent from "@lichtblick/suite-base/components/TimeBasedChart/TimeBasedChartTooltipContent";
import {
  ExtensionCatalog,
  useExtensionCatalog,
} from "@lichtblick/suite-base/context/ExtensionCatalogContext";
import { useAppTimeFormat } from "@lichtblick/suite-base/hooks/useAppTimeFormat";
import useGlobalVariables from "@lichtblick/suite-base/hooks/useGlobalVariables";
import { VerticalBars } from "@lichtblick/suite-base/panels/Plot/VerticalBars";
import { DEFAULT_SIDEBAR_DIMENSION } from "@lichtblick/suite-base/panels/Plot/constants";
import usePanning from "@lichtblick/suite-base/panels/Plot/hooks/usePanning";
import usePlotInteractionHandlers from "@lichtblick/suite-base/panels/Plot/hooks/usePlotInteractionHandlers";
import { PlotProps, TooltipStateSetter } from "@lichtblick/suite-base/panels/Plot/types";
import { PlayerState } from "@lichtblick/suite-base/players/types";

import { useStyles } from "./Plot.style";
import { PlotCoordinator } from "./PlotCoordinator";
import { PlotLegend } from "./PlotLegend";
import useGlobalSync from "./hooks/useGlobalSync";
import usePlotDataHandling from "./hooks/usePlotDataHandling";
import usePlotPanelSettings from "./hooks/usePlotPanelSettings";
import useRenderer from "./hooks/useRenderer";
import useSubscriptions from "./hooks/useSubscriptions";
import { addConvertedMessagesToPlayerState } from "./utils/messageConversion";

const selectInstalledMessageConverters = (state: ExtensionCatalog) =>
  state.installedMessageConverters ?? [];

// Plot 组件串起订阅、坐标同步、交互和渲染器，是图表面板的主数据流入口。
const Plot = (props: PlotProps): React.JSX.Element => {
  const { saveConfig, config } = props;
  const {
    paths: series,
    showLegend,
    xAxisVal: xAxisMode,
    legendDisplay = config.showSidebar === true ? "left" : "floating",
    sidebarDimension = config.sidebarWidth ?? DEFAULT_SIDEBAR_DIMENSION,
  } = config;

  const { classes } = useStyles();
  const theme = useTheme();
  const { t } = useTranslation("plot");

  const { setMessagePathDropConfig } = usePanelContext();
  const draggingRef = useRef(false);

  // When true user can reset plot back to original view
  const [canReset, setCanReset] = useState(false);

  const [activeTooltip, setActiveTooltip] = useState<TooltipStateSetter>();

  const [subscriberId] = useState(() => uuidv4());
  const [canvasDiv, setCanvasDiv] = useState<HTMLDivElement | ReactNull>(ReactNull);
  const [coordinator, setCoordinator] = useState<PlotCoordinator | undefined>(undefined);
  const shouldSync = config.isSynced;
  const renderer = useRenderer(canvasDiv, theme);
  const { globalVariables } = useGlobalVariables();
  const { timeZone } = useAppTimeFormat();
  const getMessagePipelineState = useMessagePipelineGetter();
  const subscribeMessagePipeline = useMessagePipelineSubscribe();
  const subscribeMessageRange = useSubscribeMessageRange();
  const installedMessageConverters = useExtensionCatalog(selectInstalledMessageConverters);

  const {
    onMouseMove,
    onMouseOut,
    onResetView,
    onWheel,
    onClick,
    onClickPath,
    focusedPath,
    keyDownHandlers,
    keyUpHandlers,
    getPanelContextMenuItems,
  } = usePlotInteractionHandlers({
    config,
    coordinator,
    draggingRef,
    setActiveTooltip,
    renderer,
    shouldSync,
    subscriberId,
  });

  usePlotPanelSettings(config, saveConfig, focusedPath);
  useSubscriptions(config, subscriberId);
  useGlobalSync(coordinator, setCanReset, { shouldSync }, subscriberId);
  usePanning(canvasDiv, coordinator, draggingRef);
  const { colorsByDatasetIndex, labelsByDatasetIndex, datasetsBuilder } = usePlotDataHandling(
    config,
    globalVariables,
  );

  useEffect(() => {
    // 拖入消息路径时只更新配置，不直接触碰绘图状态，避免交互期间重建协调器。
    setMessagePathDropConfig({
      getDropStatus(paths) {
        if (paths.some((path) => !path.isLeaf)) {
          return { canDrop: false };
        }
        return { canDrop: true, effect: "add" };
      },
      handleDrop(paths) {
        saveConfig((prevConfig) => ({
          ...prevConfig,
          paths: [
            ...prevConfig.paths,
            ...paths.map((path) => ({
              value: path.path,
              enabled: true,
              timestampMethod: "receiveTime" as const,
            })),
          ],
        }));
      },
    });
  }, [saveConfig, setMessagePathDropConfig]);

  useEffect(() => {
    const convertPlayerState = (playerState: Immutable<PlayerState>, sortedTopics = getMessagePipelineState().sortedTopics) =>
      addConvertedMessagesToPlayerState(
        playerState,
        config,
        sortedTopics,
        installedMessageConverters,
        globalVariables,
      );

    // 配置变化后，暂停态也要重放当前 playerState，确保视图和设置保持一致。
    coordinator?.handleConfig(config, theme.palette.mode, globalVariables, timeZone);

    // When config changes (e.g., series reordering) and player is paused,
    // we need to re-process current player state to update rendered data
    if (coordinator) {
      const pipelineState = getMessagePipelineState();
      coordinator.handlePlayerState(
        convertPlayerState(pipelineState.playerState, pipelineState.sortedTopics),
      );
    }
  }, [
    coordinator,
    config,
    globalVariables,
    theme.palette.mode,
    timeZone,
    getMessagePipelineState,
    installedMessageConverters,
  ]);

  // This effect must come after one above it so coordinator gets latest config before
  // latest player state and can properly initialize if player state already contains the
  // data for display.
  useEffect(() => {
    const convertPlayerState = (playerState: Immutable<PlayerState>, sortedTopics = getMessagePipelineState().sortedTopics) =>
      addConvertedMessagesToPlayerState(
        playerState,
        config,
        sortedTopics,
        installedMessageConverters,
        globalVariables,
      );

    // 协调器负责把消息管线状态转换成可渲染数据；这里接上实时更新。
    if (!coordinator) {
      return;
    }

    const unsub = subscribeMessagePipeline((state) => {
      coordinator.handlePlayerState(convertPlayerState(state.playerState, state.sortedTopics));
    });

    // Subscribing only gets us _new_ updates, so we feed latest state into chart
    const pipelineState = getMessagePipelineState();
    coordinator.handlePlayerState(
      convertPlayerState(pipelineState.playerState, pipelineState.sortedTopics),
    );
    return unsub;
  }, [
    coordinator,
    config,
    getMessagePipelineState,
    globalVariables,
    installedMessageConverters,
    subscribeMessagePipeline,
  ]);

  useEffect(() => {
    if (coordinator) {
      coordinator.setShouldSync({ shouldSync });
    }
  }, [coordinator, shouldSync]);

  useEffect(() => {
    if (!renderer || !canvasDiv) {
      return;
    }

    const contentRect = canvasDiv.getBoundingClientRect();

    // 渲染器只关心画布，PlotCoordinator 负责订阅范围、尺寸变化和数据驱动渲染。
    const plotCoordinator = new PlotCoordinator(renderer, datasetsBuilder, subscribeMessageRange);
    setCoordinator(plotCoordinator);

    plotCoordinator.setSize({
      width: contentRect.width,
      height: contentRect.height,
    });

    const isCanvasTarget = (entry: Immutable<ResizeObserverEntry>) => entry.target === canvasDiv;
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = _.findLast(entries, isCanvasTarget);
      if (entry != undefined) {
        plotCoordinator.setSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    resizeObserver.observe(canvasDiv);

    return () => {
      resizeObserver.disconnect();
      plotCoordinator.destroy();
    };
  }, [canvasDiv, datasetsBuilder, renderer, subscribeMessageRange]);

  const numSeries = config.paths.length;
  const tooltipContent = useMemo(() => {
    return activeTooltip ? (
      <TimeBasedChartTooltipContent
        content={activeTooltip.data}
        multiDataset={numSeries > 1}
        colorsByConfigIndex={colorsByDatasetIndex}
        labelsByConfigIndex={labelsByDatasetIndex}
      />
    ) : undefined;
  }, [activeTooltip, colorsByDatasetIndex, labelsByDatasetIndex, numSeries]);

  const hoveredValuesBySeriesIndex = useMemo(() => {
    if (!config.showPlotValuesInLegend || !activeTooltip?.data) {
      return;
    }

    const values = new Array(config.paths.length).fill(undefined);
    for (const item of activeTooltip.data) {
      values[item.configIndex] ??= item.value;
    }

    return values;
  }, [activeTooltip, config.paths.length, config.showPlotValuesInLegend]);

  return (
    <Stack
      flex="auto"
      alignItems="center"
      justifyContent="center"
      overflow="hidden"
      position="relative"
    >
      <PanelToolbar />
      <Stack
        direction={legendDisplay === "top" ? "column" : "row"}
        flex="auto"
        fullWidth
        style={{ height: `calc(100% - ${PANEL_TOOLBAR_MIN_HEIGHT}px)` }}
        position="relative"
      >
        {/* Pass stable values here for properties when not showing values so that the legend memoization remains stable. */}
        {legendDisplay !== "none" && (
          <PlotLegend
            coordinator={coordinator}
            legendDisplay={legendDisplay}
            onClickPath={onClickPath}
            paths={series}
            saveConfig={saveConfig}
            showLegend={showLegend}
            sidebarDimension={sidebarDimension}
            showValues={config.showPlotValuesInLegend}
            hoveredValuesBySeriesIndex={hoveredValuesBySeriesIndex}
          />
        )}
        <Tooltip
          arrow={false}
          classes={{ tooltip: classes.tooltip }}
          open={tooltipContent != undefined}
          placement="right"
          title={tooltipContent ?? <></>}
          disableInteractive
          followCursor
          slots={{ transition: Fade }}
          slotProps={{ transition: { timeout: 0 } }}
        >
          <div className={classes.verticalBarWrapper} data-testid="vertical-bar-wrapper">
            <div
              className={classes.canvasDiv}
              ref={setCanvasDiv}
              onWheel={onWheel}
              onMouseMove={onMouseMove}
              onMouseOut={onMouseOut}
              onClick={onClick}
              onDoubleClick={onResetView}
            />
            <VerticalBars
              coordinator={coordinator}
              hoverComponentId={subscriberId}
              xAxisIsPlaybackTime={xAxisMode === "timestamp"}
            />
          </div>
        </Tooltip>
        {canReset && (
          <div className={classes.resetZoomButton} data-testid="plot-reset-view-button">
            <Button
              variant="contained"
              color="inherit"
              title="(shortcut: double-click)"
              onClick={onResetView}
            >
              {t("resetView")}
            </Button>
          </div>
        )}
        <PanelContextMenu getItems={getPanelContextMenuItems} />
      </Stack>
      <KeyListener global keyDownHandlers={keyDownHandlers} keyUpHandlers={keyUpHandlers} />
    </Stack>
  );
};

/** 默认导出 Plot */
export default Plot;
