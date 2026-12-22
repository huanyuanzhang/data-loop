// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { useCallback } from "react";
import { makeStyles } from "tss-react/mui";

import { useRenderer } from "./RendererContext";

const useStyles = makeStyles()({
  root: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 128,
    height: 128,
    // 透明白底，仅用于接收 pointer 事件
    pointerEvents: "auto",
    cursor: "pointer",
    zIndex: 1,
  },
});

/**
 * ViewHelperOverlay
 *
 * 右下角 128x128 透明覆盖层，用于捕获点击事件并转发给 ViewHelper gizmo。
 * 不绘制任何内容（gizmo 由 Renderer 在主 canvas 子视口内绘制）。
 *
 * 注意：必须阻止事件冒泡到 canvas，否则会触发主场景的拾取逻辑。
 */
export function ViewHelperOverlay(): React.JSX.Element {
  const { classes } = useStyles();
  const renderer = useRenderer();

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      // 阻止事件冒泡到 canvas，避免触发主场景的点击拾取
      event.stopPropagation();
      const viewHelper = renderer?.cameraHandler.getViewHelper?.();
      if (!viewHelper) {
        return;
      }
      // offsetX/offsetY 相对于本 div（128x128），与 ViewHelper.handleClick 约定一致
      viewHelper.handleClick(event.nativeEvent);
    },
    [renderer],
  );

  const onPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
  }, []);

  return <div className={classes.root} onPointerDown={onPointerDown} onPointerUp={onPointerUp} />;
}
