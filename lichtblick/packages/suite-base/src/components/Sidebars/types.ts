// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { BadgeProps } from "@mui/material";
import { ComponentProps, PropsWithChildren } from "react";

import { BuiltinIcon } from "@lichtblick/suite-base/components/BuiltinIcon";

/** SidebarItemBadge 类型 */
export type SidebarItemBadge = {
  color?: BadgeProps["color"];
  count: number;
};

/** SidebarItem 类型 */
export type SidebarItem = {
  badge?: SidebarItemBadge;
  component?: React.ComponentType;
  iconName?: ComponentProps<typeof BuiltinIcon>["name"];
  title: string;
  url?: string;
};

/** NewSidebarProps 属性类型 */
export type NewSidebarProps<K> = {
  items: Map<K, SidebarItem>;
  anchor: "right" | "left";
  onClose: () => void;
  activeTab: K | undefined;
  setActiveTab: (newValue: K) => void;
};

/** LayoutNode 类型 */
export type LayoutNode = "leftbar" | "children" | "rightbar";

/** SidebarProps 属性类型 */
export type SidebarProps<OldLeftKey, LeftKey, RightKey> = PropsWithChildren<{
  items: Map<OldLeftKey, SidebarItem>;
  bottomItems: Map<OldLeftKey, SidebarItem>;
  selectedKey: OldLeftKey | undefined;
  onSelectKey: (key: OldLeftKey | undefined) => void;

  leftItems: Map<LeftKey, SidebarItem>;
  selectedLeftKey: LeftKey | undefined;
  onSelectLeftKey: (item: LeftKey | undefined) => void;
  leftSidebarSize: number | undefined;
  setLeftSidebarSize: (size: number | undefined) => void;

  rightItems: Map<RightKey, SidebarItem>;
  selectedRightKey: RightKey | undefined;
  onSelectRightKey: (item: RightKey | undefined) => void;
  rightSidebarSize: number | undefined;
  setRightSidebarSize: (size: number | undefined) => void;
}>;
