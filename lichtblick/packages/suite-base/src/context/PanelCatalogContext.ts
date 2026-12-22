// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { ComponentType, createContext, useContext } from "react";

import { PanelStatics } from "@lichtblick/suite-base/components/types";
import { Namespace } from "@lichtblick/suite-base/types";
import { PanelConfig } from "@lichtblick/suite-base/types/panels";

/** PanelComponent 类型 */
export type PanelComponent = ComponentType<{ childId?: string; tabId?: string }> &
  PanelStatics<PanelConfig>;

/** PanelInfo 信息类型 */
export type PanelInfo = {
  title: string;
  type: string;
  description?: string;
  thumbnail?: string;
  help?: React.ReactNode;

  /** Whether this built-in panel should only be exposed by the Electron app. */
  desktopOnly?: boolean;

  /** Whether this built-in panel should be hidden when the app runs over HTTPS. */
  hideOnHttps?: boolean;

  /** Hide this built-in panel from the add-panel list while keeping it loadable by type. */
  hideFromPanelList?: boolean;

  /** 设置 this to true if panel has custom toolbar items and so cannot be renamed. */
  hasCustomToolbar?: boolean;

  /**
   * panel module is function to load panel.
   * This is to support our lazy built-in panels
   */
  module: () => Promise<{ default: PanelComponent }>;
  config?: PanelConfig;
  extensionNamespace?: Namespace;
};

/** PanelCatalog describes interface for getting available panels */
export interface PanelCatalog {
  /** 获取 list of available panels */
  getPanels(): readonly PanelInfo[];

  /** 获取 panel information for specific panel type (i.e. 3d, map, image, etc) */
  getPanelByType(type: string): PanelInfo | undefined;
}

const PanelCatalogContext = createContext<PanelCatalog | undefined>(undefined);
PanelCatalogContext.displayName = "PanelCatalogContext";

/** React Hook，Panel Catalog */
export function usePanelCatalog(): PanelCatalog {
  const panelCatalog = useContext(PanelCatalogContext);
  if (!panelCatalog) {
    throw new Error("A PanelCatalogContext provider is required to usePanelCatalog");
  }

  return panelCatalog;
}

/** 默认导出 PanelCatalogContext */
export default PanelCatalogContext;
