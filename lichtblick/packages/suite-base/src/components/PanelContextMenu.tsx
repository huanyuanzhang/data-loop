// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Divider, Menu, MenuItem } from "@mui/material";
import { useCallback, useEffect, useRef, useState } from "react";

import { Immutable } from "@lichtblick/suite";
import { PANEL_ROOT_CLASS_NAME } from "@lichtblick/suite-base/components/PanelRoot";

/**
 * 类型 of items that can be included in context menu. Either clickable item
 * or divider.
 */
export type PanelContextMenuItem =
  | {
      /** 类型 of selectable menu items. */
      type: "item";

      /** True if item should be shown but disabled. */
      disabled?: boolean;

      /** Label shown for menu item. */
      label: string;

      /** 回调 triggered by clicking item. */
      onclick: () => void;
    }
  | {
      /** 类型 of item dividers. */
      type: "divider";
    };

type PanelContextMenuProps = {
  /** @returns List of menu items */
  getItems: () => Immutable<PanelContextMenuItem[]>;
};

/**
 * This is convenience 组件 for attaching context menu to panel. It
 * must be child of Panel 组件 to work.
 */
function PanelContextMenuComponent(props: PanelContextMenuProps): React.JSX.Element {
  const { getItems } = props;

  const rootRef = useRef<HTMLDivElement>(ReactNull);

  const [position, setPosition] = useState<undefined | { x: number; y: number }>();

  const handleClose = useCallback(() => {
    setPosition(undefined);
  }, []);

  const [items, setItems] = useState<Immutable<PanelContextMenuItem[]>>([]);

  useEffect(() => {
    const parent = rootRef.current?.closest<HTMLElement>(`.${PANEL_ROOT_CLASS_NAME}`);
    if (!parent) {
      return;
    }

    // 触发menu when right mouse button is released, but not if mouse moved in
    // between press & release
    let rightClickState: "none" | "down" | "canceled" = "none";
    const handleMouseUp = (event: MouseEvent) => {
      if (event.button === 2 && rightClickState === "down") {
        setPosition({ x: event.clientX, y: event.clientY });
        setItems(getItems());
        rightClickState = "none";
      }
    };
    const handleMouseMove = (_event: MouseEvent) => {
      rightClickState = "canceled";
    };
    const handleMouseDown = (event: MouseEvent) => {
      if (event.button === 2) {
        rightClickState = "down";
      }
    };
    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };

    parent.addEventListener("mousedown", handleMouseDown);
    parent.addEventListener("mousemove", handleMouseMove);
    parent.addEventListener("mouseup", handleMouseUp);
    parent.addEventListener("contextmenu", handleContextMenu);
    return () => {
      parent.removeEventListener("mousedown", handleMouseDown);
      parent.removeEventListener("mousemove", handleMouseMove);
      parent.removeEventListener("mouseup", handleMouseUp);
      parent.removeEventListener("contextmenu", handleContextMenu);
    };
  }, [getItems]);

  return (
    <div
      ref={rootRef}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
    >
      <Menu
        open={position != undefined}
        onClose={handleClose}
        anchorReference="anchorPosition"
        anchorPosition={position ? { top: position.y, left: position.x } : undefined}
        slotProps={{
          list: {
            dense: true,
          },
        }}
      >
        {items.map((item, index) => {
          if (item.type === "divider") {
            return <Divider variant="middle" key={`divider_${index}`} />;
          }

          return (
            <MenuItem
              onClick={() => {
                handleClose();
                item.onclick();
              }}
              key={`item_${index}_${item.label}`}
              disabled={item.disabled}
            >
              {item.label}
            </MenuItem>
          );
        })}
      </Menu>
    </div>
  );
}

/** PanelContextMenu 组件 */
export const PanelContextMenu = React.memo(PanelContextMenuComponent);
