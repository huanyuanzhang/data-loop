// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import {
  AppsList20Filled,
  AppsList20Regular,
  Ruler20Filled,
  Ruler20Regular,
  SlideTextRegular,
} from "@fluentui/react-icons";
import GridOnIcon from "@mui/icons-material/GridOn";
import {
  Button,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Paper,
  Tooltip,
  useTheme,
} from "@mui/material";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLongPress } from "react-use";
import tc from "tinycolor2";
import { makeStyles } from "tss-react/mui";

import { LayoutActions } from "@lichtblick/suite";
import {
  PanelContextMenu,
  PanelContextMenuItem,
} from "@lichtblick/suite-base/components/PanelContextMenu";
import PublishGoalIcon from "@lichtblick/suite-base/components/PublishGoalIcon";
import PublishPointIcon from "@lichtblick/suite-base/components/PublishPointIcon";
import PublishPoseEstimateIcon from "@lichtblick/suite-base/components/PublishPoseEstimateIcon";
import { usePanelMousePresence } from "@lichtblick/suite-base/hooks/usePanelMousePresence";
import { HUD } from "@lichtblick/suite-base/panels/ThreeDeeRender/HUD";
import { InfoOverlay } from "@lichtblick/suite-base/panels/ThreeDeeRender/InfoOverlayPanel";
import {
  InfoOverlayConfig,
  InfoOverlayFieldValue,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/infoOverlay";
import { customTypography } from "@lichtblick/theme";

import { InteractionContextMenu, Interactions, SelectionObject, TabType } from "./Interactions";
import { HoverTooltip } from "./Interactions/HoverTooltip";
import type { HoverEntityInfo } from "./Interactions/types";
import { Legend } from "@lichtblick/suite-base/panels/ThreeDeeRender/Legend";
import type { IRenderer } from "@lichtblick/suite-base/panels/ThreeDeeRender/IRenderer";
import type { PickedRenderable } from "./Picker";
import { Renderable } from "./Renderable";
import { useRenderer, useRendererEvent, useRendererProperty } from "./RendererContext";
import { Stats } from "./Stats";
import { ViewHelperOverlay } from "./ViewHelperOverlay";
import { MouseEventObject } from "./camera";
import { PublishClickType } from "./renderables/PublishClickTool";
import { InterfaceMode } from "./types";

const PublishClickIcons: Record<PublishClickType, React.ReactNode> = {
  pose: <PublishGoalIcon fontSize="small" />,
  point: <PublishPointIcon fontSize="small" />,
  pose_estimate: <PublishPoseEstimateIcon fontSize="small" />,
};

const useStyles = makeStyles()((theme) => ({
  root: {
    position: "absolute",
    top: 10,
    right: 10,
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    gap: 10,
    pointerEvents: "none",
  },
  iconButton: {
    position: "relative",
    pointerEvents: "auto",
    aspectRatio: "1/1",
  },
  rulerIcon: {
    transform: "rotate(45deg)",
    display: "flex",
    justifyContent: "center",
    alignItems: "center",
  },
  threeDeeButton: {
    fontFamily: customTypography.fontMonospace,
    fontFeatureSettings: theme.typography.caption.fontFeatureSettings,
    fontSize: theme.typography.caption.fontSize,
    fontWeight: theme.typography.fontWeightBold,
    lineHeight: "1em",
  },
  resetViewButton: {
    position: "absolute",
    bottom: 0,
    right: 0,
    marginBottom: theme.spacing(1),
    marginRight: theme.spacing(1),
  },
  kbd: {
    fontFamily: customTypography.fontMonospace,
    background: tc(theme.palette.common.white).darken(45).toString(),
    padding: theme.spacing(0, 0.5),
    aspectRatio: 1,
    borderRadius: theme.shape.borderRadius,
    marginLeft: theme.spacing(1),
  },
}));

type Props = {
  addPanel: LayoutActions["addPanel"];
  canPublish: boolean;
  canvas: HTMLCanvasElement | ReactNull;
  enableStats: boolean;
  gridVisible: boolean;
  hasGrid: boolean;
  interfaceMode: InterfaceMode;
  infoOverlay: InfoOverlayConfig;
  infoOverlayValues: readonly InfoOverlayFieldValue[];
  measureActive: boolean;
  onChangePublishClickType: (_: PublishClickType) => void;
  onClickMeasure: () => void;
  onClickPublish: () => void;
  onShowTopicSettings: (topic: string) => void;
  onToggleGrid: () => void;
  onToggleInfoOverlay: () => void;
  onTogglePerspective: () => void;
  perspective: boolean;
  publishActive: boolean;
  publishClickType: PublishClickType;
  timezone: string | undefined;
};

/**
 * 提供DOM overlay elements on top of 3D scene (e.g. stats, debug GUI).
 */
export const RendererOverlay = memo(function RendererOverlay(props: Props): React.JSX.Element {
  const { t } = useTranslation("threeDee");
  const { classes } = useStyles();
  const [clickedPosition, setClickedPosition] = useState<{ clientX: number; clientY: number }>({
    clientX: 0,
    clientY: 0,
  });
  const [selectedRenderables, setSelectedRenderables] = useState<PickedRenderable[]>([]);
  const [selectedRenderable, setSelectedRenderable] = useState<PickedRenderable | undefined>(
    undefined,
  );
  const [interactionsTabType, setInteractionsTabType] = useState<TabType | undefined>(undefined);
  const [hoveredEntities, setHoveredEntities] = useState<HoverEntityInfo[]>([]);
  const [hoverPosition, setHoverPosition] = useState<{ clientX: number; clientY: number }>({
    clientX: 0,
    clientY: 0,
  });
  const hoverFrame = useRef<number | undefined>(undefined);
  const pendingHoverPosition = useRef<{ clientX: number; clientY: number } | undefined>(undefined);
  const canvasBoundsRef =
    useRef<Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">>();
  const renderer = useRenderer();

  // 图例：读取 renderer.config 判断是否有可见 topic，决定图例按钮是否显示
  const config = useRendererProperty(
    "config",
    "configChange",
    () => undefined as never,
    renderer,
  ) as IRenderer["config"] | undefined;
  const hasVisibleTopics = useMemo(() => {
    if (config?.scene?.topicsVisible === false) {
      return false;
    }
    const topics = config?.topics;
    if (topics == undefined) {
      return false;
    }
    return Object.values(topics).some((settings) => settings?.visible === true);
  }, [config?.scene?.topicsVisible, config?.topics]);
  const [legendVisible, setLegendVisible] = useState(false);
  // 无可见 topic 时自动隐藏图例
  useEffect(() => {
    if (!hasVisibleTopics) {
      setLegendVisible(false);
    }
  }, [hasVisibleTopics]);

  useEffect(() => {
    const updateCanvasBounds = () => {
      const rect = props.canvas?.getBoundingClientRect();
      if (rect) {
        canvasBoundsRef.current = rect;
      }
    };

    updateCanvasBounds();

    if (typeof window === "undefined") {
      return undefined;
    }

    window.addEventListener("resize", updateCanvasBounds);
    window.addEventListener("scroll", updateCanvasBounds, true);

    if (props.canvas == undefined || typeof ResizeObserver === "undefined") {
      return () => {
        window.removeEventListener("resize", updateCanvasBounds);
        window.removeEventListener("scroll", updateCanvasBounds, true);
      };
    }

    const resizeObserver = new ResizeObserver(() => {
      updateCanvasBounds();
    });
    resizeObserver.observe(props.canvas);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", updateCanvasBounds);
      window.removeEventListener("scroll", updateCanvasBounds, true);
    };
  }, [props.canvas]);

  useEffect(() => {
    return () => {
      if (hoverFrame.current != undefined) {
        cancelAnimationFrame(hoverFrame.current);
      }
    };
  }, []);

  const getHoverEntityId = useCallback((pickedRenderable: PickedRenderable): string => {
    const entityId = (pickedRenderable.renderable.userData as { entityId?: string }).entityId;
    if (entityId != undefined) {
      return entityId;
    }
    const name = pickedRenderable.renderable.name;
    if (name.length === 0) {
      return `object-${pickedRenderable.instanceIndex ?? 0}`;
    }
    return name;
  }, []);

  // Toggle object selection mode on/off in renderer
  useEffect(() => {
    if (renderer) {
      renderer.setPickingEnabled(interactionsTabType != undefined);
    }
  }, [interactionsTabType, renderer]);

  useRendererEvent(
    "renderablesClicked",
    useCallback(
      (selections, cursorCoords) => {
        const rect = props.canvas?.getBoundingClientRect();
        if (rect) {
          setClickedPosition({
            clientX: rect.left + cursorCoords.x,
            clientY: rect.top + cursorCoords.y,
          });
        }
        setSelectedRenderables(selections);
        setSelectedRenderable(selections.length === 1 ? selections[0] : undefined);
      },
      [props.canvas],
    ),
  );

  // Track mouse position at full framerate for smooth tooltip following.
  useRendererEvent(
    "hoverMoved",
    useCallback(
      (cursorCoords) => {
        const rect = canvasBoundsRef.current ?? props.canvas?.getBoundingClientRect();
        if (rect) {
          canvasBoundsRef.current ??= rect;
          pendingHoverPosition.current = {
            clientX: rect.left + cursorCoords.x,
            clientY: rect.top + cursorCoords.y,
          };
          hoverFrame.current ??= requestAnimationFrame(() => {
            hoverFrame.current = undefined;
            const nextPosition = pendingHoverPosition.current;
            if (!nextPosition) {
              return;
            }
            setHoverPosition((prevPosition) =>
              prevPosition.clientX === nextPosition.clientX &&
              prevPosition.clientY === nextPosition.clientY
                ? prevPosition
                : nextPosition,
            );
          });
        }
      },
      [props.canvas],
    ),
  );

  useRendererEvent(
    "renderableHovered",
    useCallback(
      (selections) => {
        const infos: HoverEntityInfo[] = [];
        for (const pickedRenderable of selections) {
          const topic = pickedRenderable.renderable.topic;
          const details: Record<string, unknown> | undefined =
            pickedRenderable.instanceIndex != undefined
              ? (pickedRenderable.renderable.instanceDetails(pickedRenderable.instanceIndex) as
                  | Record<string, unknown>
                  | undefined)
              : (pickedRenderable.renderable.details() as Record<string, unknown> | undefined);

          const metadata: { key: string; value: string }[] = [];

          if (details != undefined) {
            const entityMeta = details.metadata;
            if (Array.isArray(entityMeta)) {
              for (const kv of entityMeta) {
                if (kv != undefined && typeof kv === "object" && "key" in kv && "value" in kv) {
                  metadata.push({
                    key: String((kv as { key: unknown }).key),
                    value: String((kv as { value: unknown }).value),
                  });
                }
              }
            }
            // 然后 add any remaining top-level primitive fields (id, frame_id, etc.)
            for (const [k, v] of Object.entries(details)) {
              if (
                k !== "metadata" &&
                v != undefined &&
                (typeof v === "string" || typeof v === "number" || typeof v === "boolean")
              ) {
                metadata.push({ key: k, value: String(v) });
              }
            }
          }

          // Avoid showing tooltips for non-user-facing objects when hovering empty space.
          // If renderable has no associated topic and no metadata, it doesn't provide useful info.
          if (topic == undefined && metadata.length === 0) {
            continue;
          }

          infos.push({
            topic,
            entityId: getHoverEntityId(pickedRenderable),
            metadata,
          });
        }
        setHoveredEntities(infos);
      },
      [getHoverEntityId],
    ),
  );

  const [showResetViewButton, setShowResetViewButton] = useState(renderer?.canResetView() ?? false);
  useRendererEvent(
    "resetViewChanged",
    useCallback(() => {
      setShowResetViewButton(renderer?.canResetView() ?? false);
    }, [renderer]),
  );
  const onResetView = useCallback(() => {
    renderer?.resetView();
  }, [renderer]);

  const stats = props.enableStats ? (
    <div id="stats" style={{ position: "absolute", bottom: "10px", left: "10px" }}>
      <Stats />
    </div>
  ) : undefined;

  // 转换 list of selected renderables (if any) into MouseEventObjects
  // that can be passed to <InteractionContextMenu>, which shows context menu
  // of candidate objects to select
  const clickedObjects = useMemo<MouseEventObject[]>(
    () =>
      selectedRenderables.map((selection) => ({
        object: {
          pose: selection.renderable.pose,
          scale: selection.renderable.scale,
          color: undefined,
          interactionData: {
            topic: selection.renderable.name,
            highlighted: undefined,
            renderable: selection.renderable,
          },
        },
        instanceIndex: selection.instanceIndex,
      })),
    [selectedRenderables],
  );

  // Once single renderable is selected, convert it to SelectionObject
  // format to populate object inspection dialog (<Interactions>)
  const selectedObject = useMemo<SelectionObject | undefined>(
    () =>
      selectedRenderable
        ? {
            object: {
              pose: selectedRenderable.renderable.pose,
              interactionData: {
                topic: selectedRenderable.renderable.topic,
                highlighted: true,
                originalMessage: selectedRenderable.renderable.details(),
                instanceDetails:
                  selectedRenderable.instanceIndex != undefined
                    ? selectedRenderable.renderable.instanceDetails(
                        selectedRenderable.instanceIndex,
                      )
                    : undefined,
              },
            },
            instanceIndex: selectedRenderable.instanceIndex,
          }
        : undefined,
    [selectedRenderable],
  );

  // Inform Renderer when renderable is selected
  useEffect(() => {
    renderer?.setSelectedRenderable(selectedRenderable);
  }, [renderer, selectedRenderable]);

  const publickClickButtonRef = useRef<HTMLButtonElement>(ReactNull);
  const [publishMenuExpanded, setPublishMenuExpanded] = useState(false);
  const selectedPublishClickIcon = PublishClickIcons[props.publishClickType];

  const onLongPressPublish = useCallback(() => {
    setPublishMenuExpanded(true);
  }, []);
  const longPressPublishEvent = useLongPress(onLongPressPublish);

  const theme = useTheme();

  // Publish control is only available if canPublish prop is true and we have fixed frame in renderer
  const showPublishControl =
    props.interfaceMode === "3d" && props.canPublish && renderer?.fixedFrameId != undefined;
  const publishControls = showPublishControl && (
    <>
      <Tooltip
        placement="left"
        title={props.publishActive ? "Click to cancel" : "Click to publish"}
      >
        <IconButton
          {...longPressPublishEvent}
          className={classes.iconButton}
          size="small"
          color={props.publishActive ? "info" : "inherit"}
          ref={publickClickButtonRef}
          onClick={props.onClickPublish}
          data-testid="publish-button"
        >
          {selectedPublishClickIcon}
          <div
            style={{
              borderBottom: "6px solid currentColor",
              borderRight: "6px solid transparent",
              bottom: 0,
              left: 0,
              height: 0,
              width: 0,
              margin: theme.spacing(0.25),
              position: "absolute",
            }}
          />
        </IconButton>
      </Tooltip>
      <Menu
        id="publish-menu"
        anchorEl={publickClickButtonRef.current}
        anchorOrigin={{ vertical: "top", horizontal: "left" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        open={publishMenuExpanded}
        onClose={() => {
          setPublishMenuExpanded(false);
        }}
        slotProps={{ list: { dense: true } }}
      >
        <MenuItem
          selected={props.publishClickType === "pose_estimate"}
          onClick={() => {
            props.onChangePublishClickType("pose_estimate");
            setPublishMenuExpanded(false);
          }}
        >
          <ListItemIcon>{PublishClickIcons.pose_estimate}</ListItemIcon>
          <ListItemText disableTypography>Publish pose estimate</ListItemText>
        </MenuItem>
        <MenuItem
          selected={props.publishClickType === "pose"}
          onClick={() => {
            props.onChangePublishClickType("pose");
            setPublishMenuExpanded(false);
          }}
        >
          <ListItemIcon>{PublishClickIcons.pose}</ListItemIcon>
          <ListItemText disableTypography>Publish pose</ListItemText>
        </MenuItem>
        <MenuItem
          selected={props.publishClickType === "point"}
          onClick={() => {
            props.onChangePublishClickType("point");
            setPublishMenuExpanded(false);
          }}
        >
          <ListItemIcon>{PublishClickIcons.point}</ListItemIcon>
          <ListItemText disableTypography>Publish point</ListItemText>
        </MenuItem>
      </Menu>
    </>
  );

  const resetViewButton = showResetViewButton && (
    <Button
      className={classes.resetViewButton}
      variant="contained"
      color="secondary"
      onClick={onResetView}
      data-testid="reset-view"
    >
      {t("resetView")}
    </Button>
  );

  const getContextMenuItems = useCallback((): PanelContextMenuItem[] => {
    return renderer?.getContextMenuItems() ?? [];
  }, [renderer]);

  const mousePresenceRef = useRef<HTMLDivElement>(ReactNull);
  const mousePresent = usePanelMousePresence(mousePresenceRef);

  return (
    <>
      {props.interfaceMode === "image" && <PanelContextMenu getItems={getContextMenuItems} />}
      <div ref={mousePresenceRef} className={classes.root}>
        {
          // Only show on hover for image panel
          (props.interfaceMode === "3d" || mousePresent) && (
            <Interactions
              addPanel={props.addPanel}
              interactionsTabType={interactionsTabType}
              onShowTopicSettings={props.onShowTopicSettings}
              selectedObject={selectedObject}
              setInteractionsTabType={setInteractionsTabType}
              timezone={props.timezone}
            />
          )
        }
        {props.interfaceMode === "3d" && (
          <Paper square={false} elevation={4} style={{ display: "flex", flexDirection: "column" }}>
            <Tooltip
              placement="left"
              title={
                <>
                  {`Switch to ${props.perspective ? "2" : "3"}D camera `}
                  <kbd className={classes.kbd}>3</kbd>
                </>
              }
            >
              <IconButton
                className={classes.iconButton}
                size="small"
                color={props.perspective ? "info" : "inherit"}
                onClick={props.onTogglePerspective}
              >
                <span className={classes.threeDeeButton}>3D</span>
              </IconButton>
            </Tooltip>
            <Tooltip
              placement="left"
              title={props.measureActive ? "Cancel measuring" : "Measure distance"}
            >
              <IconButton
                data-testid="measure-button"
                className={classes.iconButton}
                size="small"
                color={props.measureActive ? "info" : "inherit"}
                onClick={props.onClickMeasure}
              >
                <div className={classes.rulerIcon}>
                  {props.measureActive ? <Ruler20Filled /> : <Ruler20Regular />}
                </div>
              </IconButton>
            </Tooltip>

            <Tooltip
              placement="left"
              title={t(props.infoOverlay.visible ? "hideInfoOverlay" : "showInfoOverlay")}
            >
              <IconButton
                className={classes.iconButton}
                size="small"
                color={props.infoOverlay.visible ? "info" : "inherit"}
                onClick={props.onToggleInfoOverlay}
                data-testid="info-overlay-toggle"
              >
                <SlideTextRegular />
              </IconButton>
            </Tooltip>
            {props.hasGrid && (
              <Tooltip placement="left" title={t(props.gridVisible ? "hideGrid" : "showGrid")}>
                <IconButton
                  className={classes.iconButton}
                  size="small"
                  color={props.gridVisible ? "info" : "inherit"}
                  onClick={() => {
                    props.onToggleGrid();
                  }}
                  data-testid="grid-toggle"
                >
                  <GridOnIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
            {hasVisibleTopics && (
              <Tooltip
                placement="left"
                title={legendVisible ? t("hideLegend") : t("showLegend")}
              >
                <IconButton
                  data-testid="legend-button"
                  className={classes.iconButton}
                  size="small"
                  color={legendVisible ? "info" : "inherit"}
                  onClick={() => setLegendVisible((v) => !v)}
                >
                  {legendVisible ? <AppsList20Filled /> : <AppsList20Regular />}
                </IconButton>
              </Tooltip>
            )}
            {publishControls}
          </Paper>
        )}
      </div>
      {clickedObjects.length > 1 && !selectedObject && (
        <InteractionContextMenu
          onClose={() => {
            setSelectedRenderables([]);
          }}
          clickedPosition={clickedPosition}
          clickedObjects={clickedObjects}
          selectObject={(selection) => {
            if (selection) {
              const renderable = (
                selection.object as unknown as { interactionData: { renderable: Renderable } }
              ).interactionData.renderable;
              const instanceIndex = selection.instanceIndex;
              setSelectedRenderables([]);
              setSelectedRenderable({ renderable, instanceIndex });
            }
          }}
        />
      )}
      {props.interfaceMode === "3d" && props.infoOverlay.visible && (
        <InfoOverlay
          columns={props.infoOverlay.columns}
          fontSize={props.infoOverlay.fontSize}
          position={props.infoOverlay.position}
          values={props.infoOverlayValues}
        />
      )}
      {props.interfaceMode === "3d" && legendVisible && hasVisibleTopics && (
        <Legend
          config={config}
          topics={renderer?.topics ?? []}
          renderer={renderer}
        />
      )}
      <HUD renderer={renderer} />
      <HoverTooltip entities={hoveredEntities} position={hoverPosition} canvas={props.canvas} />
      {stats}
      {resetViewButton}
      {props.interfaceMode === "3d" && <ViewHelperOverlay />}
    </>
  );
});
