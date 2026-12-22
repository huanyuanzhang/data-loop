// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import {
  AppsList20Filled,
  AppsList20Regular,
  ChevronDown20Regular,
  ChevronUp20Regular,
} from "@fluentui/react-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { makeStyles } from "tss-react/mui";

import { type Immutable } from "@lichtblick/suite";
import type {
  IRenderer,
  RendererConfig,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/IRenderer";

const EXTENSION_IDS = {
  markers: "foxglove.Markers",
  polygons: "foxglove.Polygons",
  sceneEntities: "foxglove.SceneEntities",
  pointClouds: "foxglove.PointClouds",
} as const;

import {
  type LegendColor,
  type LegendItem,
  type LegendShape,
  type TopicFallback,
  getLegendItemsForTopics,
  groupLegendItemsByCategory,
} from "./legendTopicMap";
import iconMotorcycle from "../../assets/motor.png";
import iconPedestrian from "../../assets/person.png";

const useStyles = makeStyles()((theme) => {
  const transition = "all 160ms cubic-bezier(0.4, 0, 0.2, 1)";

  return {
    root: {
      position: "absolute",
      bottom: theme.spacing(1.5),
      left: theme.spacing(1.5),
      minWidth: 200,
      maxWidth: 280,
      maxHeight: 380,
      display: "flex",
      flexDirection: "column",
      backgroundColor: "rgba(28, 28, 32, 0.82)",
      backdropFilter: "blur(12px) saturate(180%)",
      WebkitBackdropFilter: "blur(12px) saturate(180%)",
      borderRadius: 10,
      border: "1px solid rgba(255, 255, 255, 0.08)",
      boxShadow: "0 8px 24px rgba(0, 0, 0, 0.4), 0 2px 6px rgba(0, 0, 0, 0.2)",
      pointerEvents: "auto",
      overflow: "hidden",
      zIndex: 5,
      animation: "legendFadeIn 200ms ease-out",
      "@keyframes legendFadeIn": {
        from: { opacity: "0", transform: "translateY(8px) scale(0.96)" },
        to: { opacity: "1", transform: "translateY(0) scale(1)" },
      },
    },
    header: {
      display: "flex",
      alignItems: "center",
      gap: theme.spacing(1),
      padding: theme.spacing(1, 1.25),
      borderBottom: "1px solid rgba(255, 255, 255, 0.06)",
      cursor: "pointer",
      userSelect: "none",
      transition,
      "&:hover": {
        backgroundColor: "rgba(255, 255, 255, 0.04)",
      },
    },
    headerIcon: {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      width: 16,
      height: 16,
      color: "rgba(255, 255, 255, 0.8)",
    },
    headerTitle: {
      flex: 1,
      fontSize: 13,
      fontWeight: 600,
      letterSpacing: "0.02em",
      color: "rgba(255, 255, 255, 0.95)",
    },
    headerCount: {
      fontSize: 11,
      fontWeight: 500,
      color: "rgba(255, 255, 255, 0.5)",
      padding: "1px 6px",
      backgroundColor: "rgba(255, 255, 255, 0.06)",
      borderRadius: 8,
    },
    headerToggle: {
      display: "flex",
      alignItems: "center",
      color: "rgba(255, 255, 255, 0.6)",
      transition,
    },
    content: {
      flex: 1,
      overflowY: "auto",
      overflowX: "hidden",
      padding: theme.spacing(0.5, 0),
      "&::-webkit-scrollbar": {
        width: 6,
      },
      "&::-webkit-scrollbar-track": {
        background: "transparent",
      },
      "&::-webkit-scrollbar-thumb": {
        backgroundColor: "rgba(255, 255, 255, 0.15)",
        borderRadius: 3,
        "&:hover": {
          backgroundColor: "rgba(255, 255, 255, 0.25)",
        },
      },
    },
    category: {
      padding: theme.spacing(0.25, 1.25),
    },
    categoryHeader: {
      display: "flex",
      alignItems: "center",
      gap: theme.spacing(0.75),
      padding: theme.spacing(0.5, 0),
      cursor: "pointer",
      userSelect: "none",
      transition,
      borderRadius: 4,
      "&:hover": {
        backgroundColor: "rgba(255, 255, 255, 0.04)",
      },
    },
    categoryArrow: {
      display: "flex",
      alignItems: "center",
      width: 12,
      height: 12,
      color: "rgba(255, 255, 255, 0.5)",
      transition: "transform 200ms ease",
    },
    categoryArrowCollapsed: {
      transform: "rotate(-90deg)",
    },
    categoryTitle: {
      flex: 1,
      fontSize: 11,
      fontWeight: 600,
      letterSpacing: "0.04em",
      textTransform: "uppercase",
      color: "rgba(255, 255, 255, 0.62)",
    },
    categoryCount: {
      fontSize: 10,
      color: "rgba(255, 255, 255, 0.38)",
    },
    items: {
      padding: theme.spacing(0.25, 0, 0.5, 1.75),
    },
    item: {
      display: "flex",
      flexDirection: "column" as const,
      borderRadius: 4,
      transition,
      "&:hover": {
        backgroundColor: "rgba(255, 255, 255, 0.06)",
      },
    },
    itemRow: {
      display: "flex",
      alignItems: "center",
      gap: theme.spacing(0.75),
      padding: theme.spacing(0.35, 0.5),
    },
    itemRowExpandable: {
      cursor: "pointer",
      userSelect: "none" as const,
    },
    itemChevron: {
      display: "flex",
      alignItems: "center",
      width: 12,
      height: 12,
      flexShrink: 0,
      color: "rgba(255, 255, 255, 0.4)",
      transition: "transform 200ms ease",
    },
    itemChevronCollapsed: {
      transform: "rotate(-90deg)",
    },
    colorBlock: {
      width: 14,
      height: 14,
      borderRadius: 3,
      flexShrink: 0,
      boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.3), 0 1px 2px rgba(0, 0, 0, 0.2)",
      transition,
    },
    colorBlockBlocks: {
      display: "flex",
      gap: 2,
      flexShrink: 0,
    },
    colorBlockBlock: {
      width: 10,
      height: 14,
      borderRadius: 2,
      boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.3), 0 1px 2px rgba(0, 0, 0, 0.2)",
    },
    itemLabel: {
      fontSize: 12,
      fontWeight: 600,
      color: "rgba(255, 255, 255, 0.95)",
      flexShrink: 0,
      minWidth: 64,
    },
    itemTopic: {
      flex: 1,
      fontSize: 10,
      color: "rgba(255, 255, 255, 0.45)",
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    },
    categoricalList: {
      display: "flex",
      flexDirection: "column" as const,
      gap: 2,
      marginTop: 1,
      marginBottom: 4,
      marginLeft: theme.spacing(1.5),
      marginRight: theme.spacing(0.5),
    },
    categoricalEntry: {
      display: "flex",
      alignItems: "center",
      gap: theme.spacing(0.75),
    },
    categoricalColor: {
      width: 10,
      height: 10,
      borderRadius: 2,
      flexShrink: 0,
      boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.3), 0 1px 2px rgba(0, 0, 0, 0.2)",
    },
    categoricalLabel: {
      fontSize: 11,
      color: "rgba(255, 255, 255, 0.75)",
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "pre-line",
    },
    categoricalColorbar: {
      display: "flex",
      flexDirection: "column" as const,
      gap: 1,
    },
    swatchLine: {
      width: 20,
      height: 3,
      borderRadius: 1.5,
      flexShrink: 0,
      boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.25)",
    },
    swatchSvg: {
      flexShrink: 0,
      display: "block",
    },
    swatchImg: {
      flexShrink: 0,
      display: "block",
      width: 22,
      height: 16,
      objectFit: "contain",
    },
    swatchText: {
      width: 12,
      flexShrink: 0,
      fontSize: 11,
      fontWeight: 700,
      lineHeight: 1,
      textAlign: "center" as const,
    },
    swatchAebText: {
      minWidth: 32,
      height: 16,
      padding: "0 2px",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
      backgroundColor: "#fff",
      border: "1px solid #000",
      borderRadius: 2,
      color: "#f00",
      fontSize: 8,
      fontWeight: 800,
      lineHeight: 1,
      textShadow: "1px 0 #000, -1px 0 #000, 0 1px #000, 0 -1px #000",
    },
    swatchPoints: {
      display: "flex",
      alignItems: "center",
      gap: 2,
      flexShrink: 0,
    },
    swatchPoint: {
      width: 5,
      height: 5,
      borderRadius: "50%",
    },
    swatchFence: {
      width: 11,
      height: 11,
      borderRadius: 2,
      border: "1.5px solid",
      flexShrink: 0,
    },
    categoricalHeader: {
      fontSize: 10,
      fontWeight: 600,
      letterSpacing: "0.05em",
      color: "rgba(255, 255, 255, 0.42)",
      marginTop: 4,
      marginBottom: 1,
      paddingTop: 3,
      borderTop: "1px solid rgba(255, 255, 255, 0.08)",
    },
    colorbarWrapper: {
      display: "flex",
      flexDirection: "column" as const,
      gap: 2,
      marginTop: 1,
      marginBottom: 4,
      marginLeft: theme.spacing(1.5),
      marginRight: theme.spacing(0.5),
    },
    colorbarGradient: {
      height: 10,
      borderRadius: 3,
      boxShadow: "0 0 0 1px rgba(0, 0, 0, 0.3), 0 1px 2px rgba(0, 0, 0, 0.2)",
    },
    colorbarLabels: {
      display: "flex",
      justifyContent: "space-between",
      fontSize: 10,
      color: "rgba(255, 255, 255, 0.55)",
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
    },
    empty: {
      padding: theme.spacing(2),
      textAlign: "center" as const,
      fontSize: 12,
      color: "rgba(255, 255, 255, 0.45)",
    },
  };
});

type LegendProps = {
  config: Immutable<RendererConfig> | undefined;
  topics: ReadonlyArray<{ name: string; schemaName?: string }>;
  renderer: IRenderer | undefined;
};

type LegendClasses = ReturnType<typeof useStyles>["classes"];

/** "rgb(r, g, b)" → "rgba(r, g, b, alpha)"，用于 fence 等半透明填充 */
function withCssAlpha(rgb: string, alpha: number): string {
  return rgb.replace(/^rgb\(/, "rgba(").replace(/\)$/, `, ${alpha})`);
}

/**
 * 按几何形状渲染色块，与 3D 中实际图元一致：
 * - block: 方块（包围盒/填充）
 * - line: 线段（车道线/路径/边界）
 * - dashedLine: 虚线（虚线车道线）
 * - arrow: 箭头（朝向/速度矢量）
 * - text: 文字标签
 * - points: 离散点列（历史轨迹）
 * - fence: 半透明面板+实线边（决策围栏）
 * - radar*: 前向 4D 雷达的俯视目标图标
 */
function ShapeSwatch({
  color,
  shape,
  classes,
}: {
  color: string;
  shape: LegendShape | undefined;
  classes: LegendClasses;
}): React.ReactElement {
  switch (shape) {
    case "line":
      return <span className={classes.swatchLine} style={{ backgroundColor: color }} />;
    case "dashedLine":
      return (
        <svg className={classes.swatchSvg} width="22" height="10" viewBox="0 0 22 10">
          <line x1="0" y1="5" x2="22" y2="5" stroke={color} strokeWidth="2" strokeDasharray="5 3" />
        </svg>
      );
    case "arrow":
      return (
        <svg className={classes.swatchSvg} width="22" height="10" viewBox="0 0 22 10">
          <line x1="0" y1="5" x2="14" y2="5" stroke={color} strokeWidth="2" />
          <polygon points="14,1 22,5 14,9" fill={color} />
        </svg>
      );
    case "text":
      return (
        <span className={classes.swatchText} style={{ color }}>
          T
        </span>
      );
    case "aebText":
      return (
        <span className={classes.swatchAebText} style={{ color }}>
          AEB-T
        </span>
      );
    case "points":
      return (
        <span className={classes.swatchPoints}>
          <span className={classes.swatchPoint} style={{ backgroundColor: color }} />
          <span className={classes.swatchPoint} style={{ backgroundColor: color }} />
          <span className={classes.swatchPoint} style={{ backgroundColor: color }} />
        </span>
      );
    case "fence":
      return (
        <span
          className={classes.swatchFence}
          style={{ borderColor: color, backgroundColor: withCssAlpha(color, 0.22) }}
        />
      );
    case "radarPassable":
      return (
        <svg className={classes.swatchSvg} width="22" height="16" viewBox="0 0 22 16">
          <circle cx="11" cy="8" r="5" fill="none" stroke={color} strokeWidth="2" />
        </svg>
      );
    case "radarObstacle":
      return (
        <svg className={classes.swatchSvg} width="22" height="16" viewBox="0 0 22 16">
          <polygon points="11,2 17,8 11,14 5,8" fill={color} />
        </svg>
      );
    case "radarBox":
      return (
        <svg className={classes.swatchSvg} width="22" height="16" viewBox="0 0 22 16">
          <rect
            x="3"
            y="4.5"
            width="16"
            height="7"
            fill={withCssAlpha(color, 0.85)}
            stroke={color}
            strokeWidth="2"
          />
        </svg>
      );
    case "radarSolid":
      return (
        <svg className={classes.swatchSvg} width="22" height="16" viewBox="0 0 22 16">
          <circle cx="11" cy="8" r="5" fill={color} />
        </svg>
      );
    case "radarMotorcycle":
      return (
        <img className={classes.swatchImg} src={iconMotorcycle} alt="motorcycle" />
      );
    case "radarPedestrian":
      return (
        <img className={classes.swatchImg} src={iconPedestrian} alt="pedestrian" />
      );
    case "radarUnknown":
      return (
        <svg className={classes.swatchSvg} width="22" height="16" viewBox="0 0 22 16">
          <circle cx="11" cy="8" r="5" fill={color} />
        </svg>
      );
    default:
      return <span className={classes.categoricalColor} style={{ backgroundColor: color }} />;
  }
}

function ColorBlock({
  color,
  classes,
}: {
  color: LegendColor;
  classes: LegendClasses;
}): React.ReactElement {
  if (color.kind === "categorical") {
    const first = color.entries[0];
    if (first != undefined && (first.kind === "swatch" || first.kind === undefined)) {
      return <ShapeSwatch color={first.color} shape={first.shape} classes={classes} />;
    }
    return <span className={classes.colorBlock} style={{ backgroundColor: "transparent" }} />;
  }
  if (color.kind === "colorbar") {
    return (
      <span
        className={classes.colorBlock}
        style={{
          background: `linear-gradient(90deg, ${color.stops.join(", ")})`,
          width: 28,
        }}
      />
    );
  }
  if (color.kind === "blocks") {
    return (
      <div className={classes.colorBlockBlocks}>
        {color.colors.map((c, i) => (
          <span key={i} className={classes.colorBlockBlock} style={{ backgroundColor: c }} />
        ))}
      </div>
    );
  }
  if (color.shape != undefined) {
    return <ShapeSwatch color={color.color} shape={color.shape} classes={classes} />;
  }
  return <span className={classes.colorBlock} style={{ backgroundColor: color.color }} />;
}

type RGBA = { r: number; g: number; b: number; a?: number };

function rgbaToCss(color: RGBA | undefined): string | undefined {
  if (color == undefined) return undefined;
  if (typeof color.r !== "number" || typeof color.g !== "number" || typeof color.b !== "number") {
    return undefined;
  }
  if (color.r === 0 && color.g === 0 && color.b === 0) {
    return undefined;
  }
  const r = Math.round(color.r * 255);
  const g = Math.round(color.g * 255);
  const b = Math.round(color.b * 255);
  return `rgb(${r}, ${g}, ${b})`;
}

function collectMarkerTopicColors(renderer: IRenderer | undefined): ReadonlyMap<string, string[]> {
  const result = new Map<string, string[]>();
  if (renderer == undefined) {
    return result;
  }

  const markersExt = renderer.sceneExtensions.get(EXTENSION_IDS.markers);
  const markersRenderables = (markersExt as { renderables?: Map<string, unknown> } | undefined)
    ?.renderables;
  if (markersRenderables != undefined) {
    for (const [topicName, topicMarkers] of markersRenderables) {
      const namespaces = (
        topicMarkers as {
          namespaces?: Map<
            string,
            {
              markersById?: Map<
                number,
                {
                  userData?: {
                    originalMarker?: { color?: RGBA; colors?: RGBA[] };
                    marker?: { color?: RGBA; colors?: RGBA[] };
                  };
                }
              >;
            }
          >;
        }
      ).namespaces;
      if (namespaces == undefined) continue;
      const colorSet = new Set<string>();
      for (const ns of namespaces.values()) {
        const markersById = ns.markersById;
        if (markersById == undefined) continue;
        for (const renderableMarker of markersById.values()) {
          const color = renderableMarker.userData?.originalMarker?.color;
          const css = rgbaToCss(color);
          if (css != undefined) {
            colorSet.add(css);
          }
        }
      }
      if (colorSet.size > 0) {
        result.set(topicName, [...colorSet]);
      }
    }
  }

  const polygonsExt = renderer.sceneExtensions.get(EXTENSION_IDS.polygons);
  const polygonsRenderables = (polygonsExt as { renderables?: Map<string, unknown> } | undefined)
    ?.renderables;
  if (polygonsRenderables != undefined) {
    for (const [topicName, renderable] of polygonsRenderables) {
      if (result.has(topicName)) continue;
      const colorStr = (renderable as { userData?: { settings?: { color?: string } } }).userData
        ?.settings?.color;
      if (typeof colorStr === "string" && colorStr.length > 0) {
        result.set(topicName, [colorStr]);
      }
    }
  }

  const sceneEntitiesExt = renderer.sceneExtensions.get(EXTENSION_IDS.sceneEntities);
  const sceneEntitiesRenderables = (
    sceneEntitiesExt as { renderables?: Map<string, unknown> } | undefined
  )?.renderables;
  if (sceneEntitiesRenderables != undefined) {
    for (const [topicName, topicEntities] of sceneEntitiesRenderables) {
      if (result.has(topicName)) continue;
      const settingsColor = (topicEntities as { userData?: { settings?: { color?: string } } })
        .userData?.settings?.color;
      if (typeof settingsColor === "string" && settingsColor.length > 0) {
        result.set(topicName, [settingsColor]);
        continue;
      }
      const entities = (topicEntities as { entities?: Array<{ color?: RGBA }> }).entities;
      if (entities != undefined) {
        const colorSet = new Set<string>();
        for (const entity of entities) {
          const css = rgbaToCss(entity.color);
          if (css != undefined) {
            colorSet.add(css);
          }
        }
        if (colorSet.size > 0) {
          result.set(topicName, [...colorSet]);
        }
      }
    }
  }

  const pointCloudsExt = renderer.sceneExtensions.get(EXTENSION_IDS.pointClouds);
  const pointCloudsRenderables = (
    pointCloudsExt as { renderables?: Map<string, unknown> } | undefined
  )?.renderables;
  if (pointCloudsRenderables != undefined) {
    for (const [topicName, renderable] of pointCloudsRenderables) {
      if (result.has(topicName)) continue;
      const settings = (
        renderable as { userData?: { settings?: { colorMode?: string; flatColor?: string } } }
      ).userData?.settings;
      if (settings == undefined) continue;
      if (
        settings.colorMode === "flat" &&
        typeof settings.flatColor === "string" &&
        settings.flatColor.length > 0
      ) {
        result.set(topicName, [settings.flatColor]);
      }
    }
  }

  return result;
}

export function Legend(props: LegendProps): React.ReactElement {
  const { t } = useTranslation("threeDee");
  const { classes, cx } = useStyles();
  const { config, topics, renderer } = props;

  const [panelCollapsed, setPanelCollapsed] = React.useState(false);
  const [collapsedCategories, setCollapsedCategories] = React.useState<Set<string>>(new Set());
  // 展开的图例项（categorical/colorbar 子项默认折叠，点击行展开）
  const [expandedItems, setExpandedItems] = React.useState<Set<string>>(new Set());

  const [markerTopicColors, setMarkerTopicColors] = React.useState<ReadonlyMap<string, string[]>>(
    () => collectMarkerTopicColors(renderer),
  );

  React.useEffect(() => {
    if (renderer == undefined) {
      return;
    }
    setMarkerTopicColors(collectMarkerTopicColors(renderer));

    const update = (): void => {
      setMarkerTopicColors(collectMarkerTopicColors(renderer));
    };
    renderer.on("settingsTreeChange", update);
    renderer.on("endFrame", update);
    return () => {
      renderer.off("settingsTreeChange", update);
      renderer.off("endFrame", update);
    };
  }, [renderer]);

  const visibleTopics = React.useMemo<readonly string[]>(() => {
    if (config?.scene?.topicsVisible === false) {
      return [];
    }
    const result = new Set<string>();
    const configTopics = config?.topics;
    const playerTopicNames = new Set(topics.map((t) => t.name));
    const existingTopics = new Set<string>([...playerTopicNames, ...markerTopicColors.keys()]);
    if (configTopics != undefined) {
      for (const [name, settings] of Object.entries(configTopics)) {
        if (settings?.visible === true && existingTopics.has(name)) {
          result.add(name);
        }
      }
    }
    return Array.from(result);
  }, [config?.scene?.topicsVisible, config?.topics, topics, markerTopicColors]);

  const fallbackByName = React.useMemo<ReadonlyMap<string, TopicFallback>>(() => {
    const map = new Map<string, TopicFallback>();
    for (const t of topics) {
      map.set(t.name, { schemaName: t.schemaName });
    }
    const configTopics = config?.topics;
    if (configTopics != undefined) {
      for (const [name, settings] of Object.entries(configTopics)) {
        const existing = map.get(name);
        const color =
          typeof (settings as { color?: string })?.color === "string"
            ? (settings as { color?: string }).color
            : undefined;
        if (existing != undefined) {
          if (color != undefined) {
            existing.color = color;
          }
        } else if (color != undefined) {
          map.set(name, { color });
        }
      }
    }
    for (const [name, fb] of map) {
      const actualColors = markerTopicColors.get(name);
      if (actualColors != undefined) {
        fb.actualColors = actualColors;
      }
    }
    for (const [name, actualColors] of markerTopicColors) {
      if (!map.has(name)) {
        map.set(name, { actualColors });
      }
    }
    return map;
  }, [topics, config?.topics, markerTopicColors]);

  const legendItems = React.useMemo<LegendItem[]>(() => {
    return getLegendItemsForTopics(visibleTopics, fallbackByName);
  }, [visibleTopics, fallbackByName]);

  const groupedItems = React.useMemo(() => {
    return groupLegendItemsByCategory(legendItems);
  }, [legendItems]);

  const toggleCategory = React.useCallback((category: string) => {
    setCollapsedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }
      return next;
    });
  }, []);

  const toggleItem = React.useCallback((topicName: string) => {
    setExpandedItems((prev) => {
      const next = new Set(prev);
      if (next.has(topicName)) {
        next.delete(topicName);
      } else {
        next.add(topicName);
      }
      return next;
    });
  }, []);

  const togglePanel = React.useCallback(() => {
    setPanelCollapsed((v) => !v);
  }, []);

  const onHeaderKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        togglePanel();
      }
    },
    [togglePanel],
  );

  const totalCount = legendItems.length;

  return (
    <div className={classes.root} role="complementary" aria-label={t("legend")}>
      <div
        className={classes.header}
        onClick={togglePanel}
        onKeyDown={onHeaderKeyDown}
        role="button"
        tabIndex={0}
        aria-expanded={!panelCollapsed}
      >
        <span className={classes.headerIcon}>
          {panelCollapsed ? <AppsList20Regular /> : <AppsList20Filled />}
        </span>
        <span className={classes.headerTitle}>{t("legend")}</span>
        <span className={classes.headerCount}>{totalCount}</span>
        <span className={classes.headerToggle}>
          {panelCollapsed ? <ChevronDown20Regular /> : <ChevronUp20Regular />}
        </span>
      </div>

      {!panelCollapsed && (
        <div className={classes.content}>
          {groupedItems.length === 0 ? (
            <div className={classes.empty}>{t("noLegendItems")}</div>
          ) : (
            groupedItems.map(([category, items]) => {
              const isCollapsed = collapsedCategories.has(category);
              return (
                <div key={category} className={classes.category}>
                  <div
                    className={classes.categoryHeader}
                    onClick={() => toggleCategory(category)}
                    role="button"
                    tabIndex={0}
                    aria-expanded={!isCollapsed}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleCategory(category);
                      }
                    }}
                  >
                    <span
                      className={cx(
                        classes.categoryArrow,
                        isCollapsed && classes.categoryArrowCollapsed,
                      )}
                    >
                      <ChevronDown20Regular />
                    </span>
                    <span className={classes.categoryTitle}>{category}</span>
                    <span className={classes.categoryCount}>{items.length}</span>
                  </div>
                  {!isCollapsed && (
                    <div className={classes.items}>
                      {items.map((item) => {
                        const expandable =
                          item.color.kind === "categorical" || item.color.kind === "colorbar";
                        const isExpanded = expandedItems.has(item.topicName);
                        return (
                          <div
                            key={item.topicName}
                            className={classes.item}
                            title={
                              item.description
                                ? `${item.topicName}\n${item.description}`
                                : item.topicName
                            }
                          >
                            <div
                              className={cx(
                                classes.itemRow,
                                expandable && classes.itemRowExpandable,
                              )}
                              onClick={expandable ? () => toggleItem(item.topicName) : undefined}
                              role={expandable ? "button" : undefined}
                              tabIndex={expandable ? 0 : undefined}
                              aria-expanded={expandable ? isExpanded : undefined}
                              onKeyDown={
                                expandable
                                  ? (e) => {
                                      if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        toggleItem(item.topicName);
                                      }
                                    }
                                  : undefined
                              }
                            >
                              <ColorBlock color={item.color} classes={classes} />
                              <span className={classes.itemLabel}>{item.label}</span>
                              <span className={classes.itemTopic}>{item.topicName}</span>
                              {expandable && (
                                <span
                                  className={cx(
                                    classes.itemChevron,
                                    !isExpanded && classes.itemChevronCollapsed,
                                  )}
                                >
                                  <ChevronDown20Regular />
                                </span>
                              )}
                            </div>

                            {expandable && isExpanded && item.color.kind === "categorical" && (
                              <div className={classes.categoricalList}>
                                {item.color.entries.map((entry) =>
                                  entry.kind === "header" ? (
                                    <div key={entry.label} className={classes.categoricalHeader}>
                                      {entry.label}
                                    </div>
                                  ) : entry.kind === "colorbar" ? (
                                    <div
                                      key={entry.label}
                                      className={classes.categoricalColorbar}
                                      title={entry.description}
                                    >
                                      <span className={classes.categoricalLabel}>
                                        {entry.label}
                                      </span>
                                      <div
                                        className={classes.colorbarGradient}
                                        style={{
                                          background: `linear-gradient(90deg, ${entry.stops.join(", ")})`,
                                        }}
                                      />
                                      <div className={classes.colorbarLabels}>
                                        <span>
                                          {entry.min} {entry.unit}
                                        </span>
                                        <span>
                                          {entry.max} {entry.unit}
                                        </span>
                                      </div>
                                    </div>
                                  ) : (
                                    <div
                                      key={entry.label}
                                      className={classes.categoricalEntry}
                                      title={entry.description}
                                    >
                                      <ShapeSwatch
                                        color={entry.color}
                                        shape={entry.shape}
                                        classes={classes}
                                      />
                                      <span className={classes.categoricalLabel}>
                                        {entry.label}
                                      </span>
                                    </div>
                                  ),
                                )}
                              </div>
                            )}

                            {expandable && isExpanded && item.color.kind === "colorbar" && (
                              <div className={classes.colorbarWrapper}>
                                <div
                                  className={classes.colorbarGradient}
                                  style={{
                                    background: `linear-gradient(90deg, ${item.color.stops.join(", ")})`,
                                  }}
                                />
                                <div className={classes.colorbarLabels}>
                                  <span>
                                    {item.color.min} {item.color.unit}
                                  </span>
                                  <span>
                                    {item.color.max} {item.color.unit}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
