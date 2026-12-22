// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { createContext } from "react";
import { StoreApi, useStore } from "zustand";

import { useGuaranteedContext } from "@lichtblick/hooks";
import { AppSettingsTab } from "@lichtblick/suite-base/components/AppSettingsDialog/types";
import { DataSourceDialogItem } from "@lichtblick/suite-base/components/DataSourceDialog";
import { IDataSourceFactory } from "@lichtblick/suite-base/context/PlayerSelectionContext";

// Workspace store 承载与当前工作区 UI 状态相关、但不应进入布局文件的数据。
/** SidebarItemKeys 组件 */
export const SidebarItemKeys = [
  "account",
  "add-panel",
  "app-bar-tour",
  "app-settings",
  "connection",
  "extensions",
  "help",
  "layouts",
  "panel-settings",
  "logs-settings",
  "variables",
] as const;
/** SidebarItemKey 类型 */
export type SidebarItemKey = (typeof SidebarItemKeys)[number];

/** LeftSidebarItemKeys 组件 */
export const LeftSidebarItemKeys = ["panel-settings", "topics", "alerts", "layouts"] as const;
/** LeftSidebarItemKey 类型 */
export type LeftSidebarItemKey = (typeof LeftSidebarItemKeys)[number];

/** RightSidebarItemKeys 组件 */
export const RightSidebarItemKeys = [
  "events",
  "raw-messages",
  "variables",
  "logs-settings",
  "performance",
] as const;
/** RightSidebarItemKey 类型 */
export type RightSidebarItemKey = (typeof RightSidebarItemKeys)[number];

/** WorkspaceContextStore 类型 */
export type WorkspaceContextStore = {
  dialogs: {
    dataSource: {
      activeDataSource: undefined | IDataSourceFactory;
      item: undefined | DataSourceDialogItem;
      open: boolean;
    };
    preferences: {
      initialTab: undefined | AppSettingsTab;
      open: boolean;
    };
  };
  featureTours: {
    active: undefined | string;
    shown: string[];
  };
  playbackControls: {
    repeat: boolean;
    syncInstances: boolean;
  };
  sidebars: {
    left: {
      item: undefined | LeftSidebarItemKey;
      open: boolean;
      size: undefined | number;
    };
    right: {
      item: undefined | RightSidebarItemKey;
      open: boolean;
      size: undefined | number;
    };
  };
};

/** WorkspaceContext React 上下文 */
export const WorkspaceContext = createContext<undefined | StoreApi<WorkspaceContextStore>>(
  undefined,
);

WorkspaceContext.displayName = "WorkspaceContext";

/** WorkspaceStoreSelectors 组件 */
export const WorkspaceStoreSelectors = {
  // 左侧面板“是否正在显示 panel settings”是高频派生状态，单独抽成 selector 复用。
  selectPanelSettingsOpen: (store: WorkspaceContextStore): boolean => {
    return store.sidebars.left.open && store.sidebars.left.item === "panel-settings";
  },
};

/**
 * 从 zustand workspace store 中读取切片，统一复用 context 绑定逻辑。
 */
export function useWorkspaceStore<T>(selector: (store: WorkspaceContextStore) => T): T {
  const context = useGuaranteedContext(WorkspaceContext);
  return useStore(context, selector);
}
