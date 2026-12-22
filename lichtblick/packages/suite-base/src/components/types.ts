// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { ErrorInfo } from "react";

import { Immutable } from "@lichtblick/suite";
import { MessagePathDropConfig } from "@lichtblick/suite-base/components/PanelExtensionAdapter";
import { ExtensionMarketplaceDetail } from "@lichtblick/suite-base/context/ExtensionMarketplaceContext";
import { OpenSiblingPanel, PanelConfig, SaveConfig } from "@lichtblick/suite-base/types/panels";

/** GenericPanelProps 属性类型 */
export type GenericPanelProps<Config> = {
  childId?: string;
  overrideConfig?: Config;
  tabId?: string;
};

/** PanelStatics 类型 */
export interface PanelStatics<Config> {
  panelType: string;
  defaultConfig: Config;
}

/** SetVisibleLogs 类型 */
export type SetVisibleLogs = {
  show: boolean;
};

/** PanelContextType 类型 */
export type PanelContextType<T> = {
  showLogs?: boolean;
  setShowLogs?: (options: SetVisibleLogs) => void;
  logError?: (message: string, error?: Error) => void;
  logCount?: number;
  type: string;
  id: string;
  title: string;
  tabId?: string;

  config: PanelConfig;
  saveConfig: SaveConfig<T>;

  updatePanelConfigs: (panelType: string, updateConfig: (config: T) => T) => void;
  openSiblingPanel: OpenSiblingPanel;
  replacePanel: (panelType: string, config: Record<string, unknown>) => void;

  enterFullscreen: () => void;
  exitFullscreen: () => void;
  isFullscreen: boolean;

  /** 用于adjust z-index settings on parent panels when children are fullscreen */
  // eslint-disable-next-line @lichtblick/no-boolean-parameters
  setHasFullscreenDescendant: (hasFullscreenDescendant: boolean) => void;

  connectToolbarDragHandle?: (el: Element | ReactNull) => void;

  setMessagePathDropConfig: (config: MessagePathDropConfig | undefined) => void;
};

/** PanelErrorBoundaryProps 属性类型 */
export type PanelErrorBoundaryProps = {
  showErrorDetails?: boolean;
  hideErrorSourceLocations?: boolean;
  onResetPanel: () => void;
  onRemovePanel: () => void;
  onLogError?: (message: string, error?: Error) => void;
};

/** PanelErrorBoundaryState 状态类型 */
export type PanelErrorBoundaryState = {
  currentError: { error: Error; errorInfo: ErrorInfo } | undefined;
};

/** PanelLog 类型 */
export type PanelLog = { timestamp: string; message: string; error?: Error };

/** PanelLogsProps 属性类型 */
export type PanelLogsProps = {
  logs: PanelLog[];
  onClose: () => void;
  onClear: () => void;
  initialHeight?: number;
  onHeightChange?: (height: number) => void;
};

/** OperationStatus 枚举 */
export enum OperationStatus {
  IDLE = "idle",
  INSTALLING = "installing",
  UNINSTALLING = "uninstalling",
}

/** ExtensionDetail */
export type ExtensionDetailsProps = {
  installed: boolean;
  extension: Immutable<ExtensionMarketplaceDetail>;
  onClose: () => void;
};
