// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { Divider, Paper, Typography } from "@mui/material";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { useStyles } from "./HoverTooltip.style";
import {
  HOVER_TOOLTIP_DWELL_MS,
  HOVER_TOOLTIP_GRACE_PERIOD_MS,
  HOVER_TOOLTIP_LEAVE_DELAY_MS,
  HOVER_TOOLTIP_MAX_H,
  HOVER_TOOLTIP_MAX_W,
  HOVER_TOOLTIP_OFFSET_PX,
} from "./constants";
import { clampTooltipAxis } from "./helpers";
import type { HoverEntityInfo, HoverTooltipProperties, TooltipMode } from "./types";

/**
 * Tooltip that follows mouse cursor and shows metadata for hovered 3D
 * objects. When user moves mouse onto tooltip itself (e.g. to
 * scroll long content), tooltip becomes interactive and stays visible
 * until mouse leaves it. Clicking on tooltip pins it in place until
 * outside click or Escape key dismisses it.
 */
export function HoverTooltip({
  entities,
  position,
  canvas,
}: HoverTooltipProperties): React.JSX.Element | ReactNull {
  const { classes } = useStyles();
  const paperRef = useRef<HTMLDivElement>(ReactNull);
  const graceTimer = useRef<ReturnType<typeof setTimeout>>();
  const dwellTimer = useRef<ReturnType<typeof setTimeout>>();
  const leaveTimer = useRef<ReturnType<typeof setTimeout>>();
  /** Entities queued during grace period; applied when timer expires. */
  const pendingEntities = useRef<HoverEntityInfo[]>([]);
  /**
   * Stable key for currently displayed set of entities. 用于detect
   * when hovered object actually changes vs. same pick being re-sent.
   */
  const lastEntityKey = useRef<string>("");

  const [mode, setMode] = useState<TooltipMode>("hidden");
  const [visibleEntities, setVisibleEntities] = useState<HoverEntityInfo[]>([]);
  const [frozenPosition, setFrozenPosition] = useState(position);
  const [bounds, setBounds] = useState(() =>
    canvas != undefined
      ? canvas.getBoundingClientRect()
      : ({ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight } as Pick<
          DOMRect,
          "left" | "top" | "right" | "bottom"
        >),
  );
  const [tooltipSize, setTooltipSize] = useState({
    width: HOVER_TOOLTIP_MAX_W,
    height: HOVER_TOOLTIP_MAX_H,
  });

  // Keep ref to current mode so timers always read latest value.
  const modeRef = useRef(mode);
  modeRef.current = mode;

  // ---------------------------------------------------------------------------
  // React to incoming entity / position changes from 3D scene
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const currentMode = modeRef.current;

    // Always keep entity key up to date, even while pinned. This avoids
    // stale comparisons after tooltip is dismissed.
    const newKey = entities.map((e) => `${e.topic ?? ""}::${e.entityId}`).join("|");
    const keyChanged = newKey !== lastEntityKey.current;
    lastEntityKey.current = newKey;

    // These modes are fully frozen – user is actively interacting with the
    // tooltip, so we must not disturb its content or position.
    if (currentMode === "click-pinned" || currentMode === "hover-pinned") {
      return;
    }

    if (entities.length > 0) {
      if (currentMode === "hidden" || currentMode === "following") {
        // Fast mode: update content immediately as user browses.
        setVisibleEntities(entities);
        clearTimeout(graceTimer.current);
        if (currentMode === "hidden") {
          setMode("following");
        }
        // 开始 (or reset) dwell timer when hovered object changes or
        // when entering from hidden (to ensure dwell always starts fresh).
        if (keyChanged || currentMode === "hidden") {
          clearTimeout(dwellTimer.current);
          dwellTimer.current = setTimeout(() => {
            if (modeRef.current === "following") {
              setMode("settled");
            }
          }, HOVER_TOOLTIP_DWELL_MS);
        }
      } else if (currentMode === "settled") {
        if (!keyChanged) {
          return; // Still on the same object – stay settled.
        }
        // user moved to different object while settled.
        // Freeze tooltip and give them time to reach it before updating.
        setFrozenPosition(position);
        pendingEntities.current = entities;
        clearTimeout(dwellTimer.current);
        clearTimeout(graceTimer.current);
        setMode("grace");
        graceTimer.current = setTimeout(() => {
          if (modeRef.current !== "grace") {
            return;
          }
          const pending = pendingEntities.current;
          if (pending.length > 0) {
            setVisibleEntities(pending);
            setMode("following");
            // 开始 dwell timer for newly visible object.
            dwellTimer.current = setTimeout(() => {
              if (modeRef.current === "following") {
                setMode("settled");
              }
            }, HOVER_TOOLTIP_DWELL_MS);
          } else {
            setMode("hidden");
            setVisibleEntities([]);
          }
        }, HOVER_TOOLTIP_GRACE_PERIOD_MS);
      } else {
        // 队列 latest entities to be shown when grace period ends.
        pendingEntities.current = entities;
      }
    } else {
      // Entities cleared.
      if (currentMode === "following" || currentMode === "settled") {
        clearTimeout(dwellTimer.current);
        clearTimeout(graceTimer.current);
        setFrozenPosition(position);
        pendingEntities.current = [];
        setMode("grace");
        graceTimer.current = setTimeout(() => {
          if (modeRef.current === "grace") {
            setMode("hidden");
            setVisibleEntities([]);
          }
        }, HOVER_TOOLTIP_GRACE_PERIOD_MS);
      } else if (currentMode === "grace") {
        // Already in grace – just clear pending so timer hides tooltip.
        pendingEntities.current = [];
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entities]);

  // Track position while following/settled so frozen position is current
  // when we transition into grace.
  useEffect(() => {
    if (mode === "following" || mode === "settled") {
      setFrozenPosition(position);
    }
  }, [position, mode]);

  useEffect(() => {
    const updateBounds = () => {
      const nextBounds =
        canvas != undefined
          ? canvas.getBoundingClientRect()
          : {
              left: 0,
              top: 0,
              right: window.innerWidth,
              bottom: window.innerHeight,
            };
      setBounds((prevBounds) =>
        prevBounds.left === nextBounds.left &&
        prevBounds.top === nextBounds.top &&
        prevBounds.right === nextBounds.right &&
        prevBounds.bottom === nextBounds.bottom
          ? prevBounds
          : nextBounds,
      );
    };

    updateBounds();

    if (typeof window === "undefined") {
      return undefined;
    }

    window.addEventListener("resize", updateBounds);
    window.addEventListener("scroll", updateBounds, true);

    if (canvas == undefined || typeof ResizeObserver === "undefined") {
      return () => {
        window.removeEventListener("resize", updateBounds);
        window.removeEventListener("scroll", updateBounds, true);
      };
    }

    const resizeObserver = new ResizeObserver(() => {
      updateBounds();
    });
    resizeObserver.observe(canvas);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", updateBounds);
      window.removeEventListener("scroll", updateBounds, true);
    };
  }, [canvas]);

  useLayoutEffect(() => {
    const tooltipEl = paperRef.current;
    if (!tooltipEl) {
      return undefined;
    }

    const updateTooltipSize = () => {
      const measuredWidth = tooltipEl.offsetWidth;
      const measuredHeight = tooltipEl.offsetHeight;
      const nextSize = {
        width: measuredWidth > 0 ? measuredWidth : HOVER_TOOLTIP_MAX_W,
        height: measuredHeight > 0 ? measuredHeight : HOVER_TOOLTIP_MAX_H,
      };
      setTooltipSize((prevSize) =>
        prevSize.width === nextSize.width && prevSize.height === nextSize.height
          ? prevSize
          : nextSize,
      );
    };

    updateTooltipSize();

    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }

    const resizeObserver = new ResizeObserver(() => {
      updateTooltipSize();
    });
    resizeObserver.observe(tooltipEl);

    return () => {
      resizeObserver.disconnect();
    };
  }, [visibleEntities, mode]);

  // ---------------------------------------------------------------------------
  // Mouse interaction on tooltip paper
  // ---------------------------------------------------------------------------
  const onMouseEnter = useCallback(() => {
    clearTimeout(graceTimer.current);
    clearTimeout(dwellTimer.current);
    clearTimeout(leaveTimer.current);
    const m = modeRef.current;
    if (m === "grace" || m === "following" || m === "settled") {
      setMode("hover-pinned");
    }
  }, []);

  const onMouseLeave = useCallback(() => {
    if (modeRef.current === "click-pinned") {
      return; // click-pinned stays until explicit dismiss
    }
    leaveTimer.current = setTimeout(() => {
      if (modeRef.current === "hover-pinned") {
        setMode("hidden");
        setVisibleEntities([]);
      }
    }, HOVER_TOOLTIP_LEAVE_DELAY_MS);
  }, []);

  const onTooltipClick = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    if (modeRef.current !== "click-pinned") {
      setMode("click-pinned");
    }
  }, []);

  // ---------------------------------------------------------------------------
  // Click outside to dismiss click-pinned tooltip
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (mode !== "click-pinned") {
      return undefined;
    }
    const handler = (e: MouseEvent) => {
      if (paperRef.current && !paperRef.current.contains(e.target as Node)) {
        setMode("hidden");
        setVisibleEntities([]);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => {
      document.removeEventListener("mousedown", handler);
    };
  }, [mode]);

  // ---------------------------------------------------------------------------
  // Escape key dismisses tooltip in any active mode
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (mode === "hidden") {
      return undefined;
    }
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        clearTimeout(graceTimer.current);
        clearTimeout(leaveTimer.current);
        setMode("hidden");
        setVisibleEntities([]);
      }
    };
    document.addEventListener("keydown", handler);
    return () => {
      document.removeEventListener("keydown", handler);
    };
  }, [mode]);

  // ---------------------------------------------------------------------------
  // Smart positioning: keep tooltip inside 3D panel (or viewport)
  // ---------------------------------------------------------------------------
  const displayPos = mode === "following" || mode === "settled" ? position : frozenPosition;

  const tooltipLeft = clampTooltipAxis(
    displayPos.clientX,
    tooltipSize.width,
    bounds.left,
    bounds.right,
    HOVER_TOOLTIP_OFFSET_PX,
  );
  const tooltipTop = clampTooltipAxis(
    displayPos.clientY,
    tooltipSize.height,
    bounds.top,
    bounds.bottom,
    HOVER_TOOLTIP_OFFSET_PX,
  );

  // 清理 timers on unmount.
  useEffect(() => {
    return () => {
      clearTimeout(graceTimer.current);
      clearTimeout(dwellTimer.current);
      clearTimeout(leaveTimer.current);
    };
  }, []);

  if (mode === "hidden" || visibleEntities.length === 0) {
    return ReactNull;
  }

  const interactive = mode !== "following";

  return (
    <Paper
      ref={paperRef}
      className={classes.root}
      elevation={8}
      style={{
        left: tooltipLeft,
        top: tooltipTop,
        pointerEvents: interactive ? "auto" : "none",
        cursor: mode === "click-pinned" ? "default" : undefined,
      }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={onTooltipClick}
    >
      {visibleEntities.map((entity, idx) => (
        <div key={`${entity.topic}::${entity.entityId}::${idx}`} className={classes.entitySection}>
          {idx > 0 && <Divider className={classes.divider} />}
          <Typography variant="caption" className={classes.entityId}>
            {entity.entityId}
          </Typography>
          {entity.topic != undefined && (
            <Typography variant="caption" className={classes.topicLine}>
              {entity.topic}
            </Typography>
          )}
          <table className={classes.table}>
            <tbody>
              {entity.metadata.map((kv, rowIdx) => (
                <tr key={`${entity.entityId}::${kv.key}::${rowIdx}`} className={classes.tableRow}>
                  <td className={classes.keyCell}>{kv.key}</td>
                  <td className={classes.valueCell}>{kv.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {interactive && mode !== "click-pinned" && (
        <Typography variant="caption" className={classes.pinHint}>
          Click to pin
        </Typography>
      )}
    </Paper>
  );
}
