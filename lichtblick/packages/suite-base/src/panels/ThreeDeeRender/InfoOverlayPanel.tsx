// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { t } from "i18next";
import * as _ from "lodash-es";
import React from "react";
import tc from "tinycolor2";
import { makeStyles } from "tss-react/mui";

import {
  InfoOverlayFieldValue,
  InfoOverlayPosition,
} from "@lichtblick/suite-base/panels/ThreeDeeRender/infoOverlay";
import { INFO_OVERLAY_TOPIC_ALIASES } from "@lichtblick/suite-base/panels/ThreeDeeRender/legacyInfoOverlay";

// ── 字号自适应 ───────────────────────────────────────────────────────────
// Keep the configured font size in CSS pixels. Tying it to the viewport width
// makes a browser resize change the measured content height, which can feed
// back into the layout observer.
const OVERLAY_FONT_MIN_PX = 8;
const MIN_LAYOUT_FONT_SIZE = OVERLAY_FONT_MIN_PX;
const OVERLAY_VERTICAL_GAP_PX = 8;
const VIEW_HELPER_OVERLAY_SIZE_PX = 128;
const COMPACT_PANEL_MAX_FONT_PX = 11;
const COMPACT_PANEL_MAX_WIDTH_PX = 1600;
const COMPACT_PANEL_MAX_HEIGHT_PX = 900;

function toOverlayFontSize(px: number): string {
  return `${Math.max(px, OVERLAY_FONT_MIN_PX)}px`;
}

const useStyles = makeStyles<{
  columns: number;
  fontSize: number;
  position: InfoOverlayPosition;
}>()((theme, { columns, fontSize, position }) => {
  const leftAligned = position === "top-left";
  const centerAligned = position === "top-center";
  const bottomAligned = position === "bottom-right";
  const gridGap = bottomAligned ? theme.spacing(0.5) : theme.spacing(0.75);
  const totalGridGap = theme.spacing((bottomAligned ? 0.5 : 0.75) * Math.max(columns - 1, 0));
  const cardFlexBasis = `calc((100% - ${totalGridGap}) / ${columns})`;

  return {
    root: {
      position: "absolute",
      top: bottomAligned ? undefined : theme.spacing(1),
      bottom: bottomAligned ? theme.spacing(1) : undefined,
      left: centerAligned ? "50%" : leftAligned ? theme.spacing(1) : undefined,
      right: position === "top-right" ? theme.spacing(1) : undefined,
      ...(bottomAligned
        ? { right: `calc(${theme.spacing(1)} + ${VIEW_HELPER_OVERLAY_SIZE_PX}px)` }
        : {}),
      transform: centerAligned ? "translateX(-50%)" : undefined,
      // bottom-right 为贴右的 2 列网格:Safety Control | Guardian 报警/控制 + Safety Monitor。
      // 右侧容器保持受限宽度,防止第一列落到画面中央;各视口仍提供足够的双列文本宽度。
      ...(bottomAligned
        ? {
            width: "min(36vw, 520px)",
            maxWidth: "min(36vw, 520px)",
            "@media (min-width: 1920px) and (max-width: 2559px)": {
              width: "min(34vw, 560px)",
              maxWidth: "min(34vw, 560px)",
            },
            "@media (min-width: 2560px)": {
              width: "min(28vw, 640px)",
              maxWidth: "min(28vw, 640px)",
            },
          }
        : {
            width: "min(96vw, 1440px)",
            maxWidth: "min(96vw, 1440px)",
          }),
      pointerEvents: "none",
      display: "flex",
      flexDirection: "column",
      gap: bottomAligned ? theme.spacing(0.5) : theme.spacing(0.85),
      zIndex: bottomAligned ? 3 : 2,
    },
    row: {
      display: "flex",
      alignItems: "flex-start",
      minWidth: 0,
      width: bottomAligned ? "100%" : undefined,
    },
    rowTitle: {
      flexShrink: 0,
      fontSize: toOverlayFontSize(fontSize - 1),
      lineHeight: 1.2,
      fontWeight: 700,
      color: tc(theme.palette.text.primary).setAlpha(0.92).toRgbString(),
      textShadow: `0 1px 2px ${tc(theme.palette.common.black).setAlpha(0.22).toRgbString()}`,
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
      maxWidth: "22ch",
      marginRight: theme.spacing(1.25),
      paddingTop: theme.spacing(0.2),
    },
    rowGrid: {
      flex: 1,
      display: "flex",
      flexWrap: "wrap",
      gap: gridGap,
      minWidth: 0,
      width: "100%",
      justifyContent: bottomAligned ? "end" : undefined,
      // bottom-right 使用 2 列 grid:Safety Control 在左列，Guardian 相关信息在右列。
      ...(bottomAligned
        ? {
            display: "grid",
            gridTemplateColumns: "minmax(0, 9fr) minmax(0, 11fr)",
            gap: `${theme.spacing(0.75)} ${gridGap}`,
            justifyContent: undefined,
          }
        : {}),
    },
    card: {
      // 顶部宽容器(columns 3, ~1440px)保留 260px 下限;bottom-right 为两列布局,
      // 最小宽度收到 170px(grid/flex 先收缩再换行)。
      minWidth: bottomAligned ? "min(100%, 170px)" : "min(100%, 260px)",
      flex: `1 1 ${cardFlexBasis}`,
      boxSizing: "border-box",
      display: "flex",
      alignItems: "baseline",
      gap: bottomAligned ? theme.spacing(0.4) : theme.spacing(0.75),
      padding: bottomAligned ? theme.spacing(0.22, 0.4) : theme.spacing(0.2, 0.35),
      overflow: "hidden",
    },
    // 多行文本卡(legacy overlay):bottom-right 每行上限 32ch,顶部按 3 列充分利用容器宽度。
    // 大屏(≥2560px)bottom-right 放宽到 42ch(多 10 字符),配合容器上限 1440px 完整显示。
    legacyCard: {
      alignItems: "flex-start",
      flexDirection: "column",
      maxWidth: bottomAligned ? "32ch" : "60ch",
      "@media (min-width: 2560px)": {
        maxWidth: bottomAligned ? "42ch" : "40ch",
      },
    },
    guardianAlarmCard: {
      maxWidth: "none",
      width: "100%",
    },
    // bottom-right 第二列贴底堆叠。Guardian 报警增加时只向上扩展，
    // Guardian 控制和 Safety Monitor 始终保持在底部。
    cardColumn: {
      minWidth: 0,
      display: "flex",
      flexDirection: "column",
      justifyContent: "flex-end",
      gap: theme.spacing(0.5),
    },
    label: {
      flexShrink: 0,
      fontSize: toOverlayFontSize(fontSize - 2),
      lineHeight: 1.25,
      fontWeight: 600,
      color: tc(theme.palette.text.primary).setAlpha(0.84).toRgbString(),
      whiteSpace: "nowrap",
    },
    value: {
      display: "block",
      flex: "1 1 auto",
      minWidth: 0,
      overflow: "hidden",
      fontSize: toOverlayFontSize(fontSize),
      lineHeight: 1.2,
      fontWeight: 700,
      textShadow: `0 1px 2px ${tc(theme.palette.common.black).setAlpha(0.22).toRgbString()}`,
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
      wordBreak: "break-word",
    },
    legacyLines: {
      display: "flex",
      flexDirection: "column",
      width: "100%",
      minWidth: 0,
    },
    legacyLine: {
      minHeight: "1.2em",
      fontSize: toOverlayFontSize(fontSize),
      lineHeight: 1.2,
      fontWeight: 700,
      textShadow: `0 1px 2px ${tc(theme.palette.common.black).setAlpha(0.22).toRgbString()}`,
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
      wordBreak: "break-word",
    },
    missingTopics: {
      display: "flex",
      flexDirection: "column",
      gap: theme.spacing(0.1),
      minWidth: 0,
      marginTop: theme.spacing(0.2),
      paddingLeft: theme.spacing(0.25),
      opacity: 0.72,
      maxWidth: "100%",
    },
    missingTopicsLabel: {
      color: theme.palette.text.secondary,
      fontSize: toOverlayFontSize(fontSize - 3),
      lineHeight: 1.15,
      fontWeight: 500,
    },
    missingTopicsList: {
      color: theme.palette.text.secondary,
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      fontSize: toOverlayFontSize(fontSize - 2),
      lineHeight: 1.2,
      whiteSpace: "pre-wrap",
      overflowWrap: "anywhere",
    },
  };
});

type Props = {
  columns: number;
  fontSize: number;
  position: InfoOverlayPosition;
  values: readonly InfoOverlayFieldValue[];
};

function isLegacyOverlayPath(
  item: InfoOverlayFieldValue,
  alias: string,
  legacyPath: string,
): boolean {
  const paths = [`${alias}.text`, `${legacyPath}.text`];
  return paths.some((path) => item.path === path || item.path.startsWith(`${path}:`));
}

function isSafetyGuardianAlarm(item: InfoOverlayFieldValue): boolean {
  return isLegacyOverlayPath(
    item,
    INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianAlarm,
    "/debug_tool/safety_guardian_alarm_overlay",
  );
}

function useAdaptiveTopFontSize(
  overlayContainerRef: React.MutableRefObject<HTMLDivElement | ReactNull>,
  configuredFontSize: number,
): number {
  const [effectiveFontSize, setEffectiveFontSize] = React.useState(configuredFontSize);
  const effectiveFontSizeRef = React.useRef(configuredFontSize);
  const containerSizeRef = React.useRef<{ height: number; width: number }>();

  React.useLayoutEffect(() => {
    effectiveFontSizeRef.current = configuredFontSize;
    setEffectiveFontSize(configuredFontSize);
  }, [configuredFontSize]);

  React.useLayoutEffect(() => {
    const overlayContainer = overlayContainerRef.current;
    if (overlayContainer == undefined) {
      return;
    }
    const topRoots = (["top-left", "top-center", "top-right"] as const)
      .map((position) =>
        overlayContainer.querySelector<HTMLDivElement>(
          `[data-info-overlay-position="${position}"]`,
        ),
      )
      .filter((root): root is HTMLDivElement => root != undefined);
    if (topRoots.length === 0) {
      return;
    }
    const container = overlayContainer.offsetParent;
    if (container == undefined) {
      return;
    }

    const updateEffectiveFontSize = (): void => {
      const containerRect = container.getBoundingClientRect();
      const compactPanel =
        containerRect.width <= COMPACT_PANEL_MAX_WIDTH_PX ||
        containerRect.height <= COMPACT_PANEL_MAX_HEIGHT_PX;
      const preferredFontSize = compactPanel
        ? Math.min(configuredFontSize, COMPACT_PANEL_MAX_FONT_PX)
        : configuredFontSize;
      const previousContainerSize = containerSizeRef.current;
      const containerSizeChanged =
        previousContainerSize == undefined ||
        Math.abs(previousContainerSize.width - containerRect.width) >= 0.5 ||
        Math.abs(previousContainerSize.height - containerRect.height) >= 0.5;
      containerSizeRef.current = { width: containerRect.width, height: containerRect.height };

      // A genuine panel resize may leave room to restore the configured size.
      // Resizes caused by our own font-size update must only shrink; otherwise
      // a just-fitting layout alternates between the configured and reduced sizes.
      if (containerSizeChanged && effectiveFontSizeRef.current !== preferredFontSize) {
        effectiveFontSizeRef.current = preferredFontSize;
        setEffectiveFontSize(preferredFontSize);
        return;
      }

      const topRects = topRoots.map((root) => root.getBoundingClientRect());
      const topContentHeight = Math.max(
        ...topRoots.map((root, index) => Math.max(root.scrollHeight, topRects[index]!.height)),
      );
      const usableHeight = Math.max(0, containerRect.height - OVERLAY_VERTICAL_GAP_PX * 2);
      const nextFontSize = Math.max(
        MIN_LAYOUT_FONT_SIZE,
        Math.min(
          preferredFontSize,
          effectiveFontSizeRef.current,
          topContentHeight > 0
            ? (effectiveFontSizeRef.current * usableHeight) / topContentHeight
            : preferredFontSize,
        ),
      );
      if (Math.abs(effectiveFontSizeRef.current - nextFontSize) >= 0.1) {
        effectiveFontSizeRef.current = nextFontSize;
        setEffectiveFontSize(nextFontSize);
      }
    };

    let animationFrame: number | undefined;
    const scheduleEffectiveFontSizeUpdate = (): void => {
      if (animationFrame != undefined) {
        cancelAnimationFrame(animationFrame);
      }
      animationFrame = requestAnimationFrame(updateEffectiveFontSize);
    };
    const resizeObserver = new ResizeObserver(scheduleEffectiveFontSizeUpdate);
    resizeObserver.observe(container);
    for (const root of topRoots) {
      resizeObserver.observe(root);
    }
    scheduleEffectiveFontSizeUpdate();
    return () => {
      resizeObserver.disconnect();
      if (animationFrame != undefined) {
        cancelAnimationFrame(animationFrame);
      }
    };
  }, [configuredFontSize, overlayContainerRef]);

  return effectiveFontSize;
}

function renderCard(options: {
  classes: ReturnType<typeof useStyles>["classes"];
  item: InfoOverlayFieldValue;
  key: string;
}): React.JSX.Element {
  const { classes, item, key } = options;
  const isLegacyBlock = item.legacyValue != undefined || item.value.includes("\n");
  const isGuardianAlarm = isSafetyGuardianAlarm(item);
  return (
    <div
      className={
        isLegacyBlock
          ? `${classes.card} ${classes.legacyCard}${
              isGuardianAlarm ? ` ${classes.guardianAlarmCard}` : ""
            }`
          : classes.card
      }
      key={key}
    >
      {item.label.trim().length > 0 && <span className={classes.label}>{item.label}</span>}
      {item.legacyValue != undefined ? (
        <div
          className={classes.legacyLines}
          style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }}
        >
          {item.legacyValue.map((line, lineIndex) => (
            <span
              className={classes.legacyLine}
              key={lineIndex}
              style={{ color: line.color ?? item.color }}
            >
              {line.text.length > 0 ? line.text : "\u00a0"}
            </span>
          ))}
        </div>
      ) : (
        <span
          className={classes.value}
          style={{
            color: item.color,
            ...(isLegacyBlock
              ? {
                  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
                  whiteSpace: "pre-wrap",
                  width: "100%",
                }
              : {}),
          }}
        >
          {item.value}
        </span>
      )}
    </div>
  );
}

function PositionedOverlay(props: Props): React.JSX.Element {
  const { classes } = useStyles({
    columns: props.columns,
    fontSize: props.fontSize,
    position: props.position,
  });
  const missingTopics = React.useMemo(
    () => [...new Set(props.values.flatMap((item) => item.missingTopics ?? []))],
    [props.values],
  );
  const visibleRows = React.useMemo(() => {
    const grouped = _.groupBy(props.values, (item) => item.row);
    return Object.entries(grouped)
      .map(([rowKey, values]) => ({
        row: Number(rowKey),
        title: values.find((item) => item.sectionTitle.trim().length > 0)?.sectionTitle ?? "",
        values,
      }))
      .sort((a, b) => a.row - b.row);
  }, [props.values]);
  if (props.values.length === 0) {
    return <></>;
  }

  return (
    <div className={classes.root} data-info-overlay-position={props.position}>
      {visibleRows.map((row) => (
        <div className={classes.row} key={row.row}>
          {row.title.length > 0 && <div className={classes.rowTitle}>{row.title}</div>}
          <div className={classes.rowGrid}>
            {(() => {
              const safetyControl = row.values.find((item) =>
                isLegacyOverlayPath(
                  item,
                  INFO_OVERLAY_TOPIC_ALIASES.safetyControl,
                  "/debug_tool/safety_control_overlay",
                ),
              );
              const guardianAlarm = row.values.find(isSafetyGuardianAlarm);
              const guardianControl = row.values.find((item) =>
                isLegacyOverlayPath(
                  item,
                  INFO_OVERLAY_TOPIC_ALIASES.safetyGuardianControl,
                  "/debug_tool/safety_guardian_control_overlay",
                ),
              );
              const safetyMonitor = row.values.find((item) =>
                isLegacyOverlayPath(
                  item,
                  INFO_OVERLAY_TOPIC_ALIASES.safetyMonitor,
                  "/debug_tool/safety_monitor_overlay",
                ),
              );
              const isSafetyLayout =
                props.position === "bottom-right" &&
                safetyControl != undefined &&
                guardianControl != undefined &&
                safetyMonitor != undefined;
              if (isSafetyLayout) {
                const safetyItems = new Set([
                  safetyControl,
                  guardianAlarm,
                  guardianControl,
                  safetyMonitor,
                ]);
                const extraItems = row.values.filter((item) => !safetyItems.has(item));
                return (
                  <>
                    <div className={classes.cardColumn} key={`${row.row}:safety-control`}>
                      {renderCard({
                        classes,
                        item: safetyControl,
                        key: `${row.row}:safety-control:card`,
                      })}
                    </div>
                    <div className={classes.cardColumn} key={`${row.row}:safety-details`}>
                      {guardianAlarm != undefined &&
                        renderCard({
                          classes,
                          item: guardianAlarm,
                          key: `${row.row}:guardian-alarm`,
                        })}
                      {renderCard({
                        classes,
                        item: guardianControl,
                        key: `${row.row}:guardian-control`,
                      })}
                      {renderCard({
                        classes,
                        item: safetyMonitor,
                        key: `${row.row}:safety-monitor`,
                      })}
                    </div>
                    {extraItems.map((item, index) =>
                      renderCard({ classes, item, key: `${row.row}:extra:${index}:${item.label}` }),
                    )}
                  </>
                );
              }
              return row.values.map((item, index) => {
                const key = `${row.row}:${index}:${item.label}`;
                return renderCard({ classes, item, key });
              });
            })()}
          </div>
        </div>
      ))}
      {missingTopics.length > 0 && (
        <div className={classes.missingTopics}>
          <span className={classes.missingTopicsLabel}>{t("threeDee:missingTopics")}</span>
          <span className={classes.missingTopicsList}>{missingTopics.join("\n")}</span>
        </div>
      )}
    </div>
  );
}

export function InfoOverlay(props: Props): React.JSX.Element {
  const overlayContainerRef = React.useRef<HTMLDivElement>(ReactNull);
  const valuesByPosition = React.useMemo(
    () => _.groupBy(props.values, (item) => item.position ?? props.position),
    [props.position, props.values],
  );
  const fontSize = useAdaptiveTopFontSize(overlayContainerRef, props.fontSize);

  return (
    <div
      ref={overlayContainerRef}
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
    >
      {Object.entries(valuesByPosition).map(([position, values]) => (
        <PositionedOverlay
          columns={props.columns}
          fontSize={fontSize}
          key={position}
          position={position as InfoOverlayPosition}
          values={values}
        />
      ))}
    </div>
  );
}
