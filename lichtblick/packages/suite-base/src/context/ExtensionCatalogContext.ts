// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { createContext } from "react";
import { StoreApi, useStore } from "zustand";

import { CameraModelsMap } from "@lichtblick/den/image/types";
import { useGuaranteedContext } from "@lichtblick/hooks";
import { ExtensionPanelRegistration, Immutable, PanelSettings } from "@lichtblick/suite";
import { ExtensionSettings } from "@lichtblick/suite-base/components/PanelSettings/types";
import { TopicAliasFunctions } from "@lichtblick/suite-base/players/TopicAliasingPlayer/TopicAliasingPlayer";
import { TypeExtensionLoader } from "@lichtblick/suite-base/services/extension/IExtensionLoader";
import { Namespace } from "@lichtblick/suite-base/types";
import { ExtensionInfo } from "@lichtblick/suite-base/types/Extensions";
import { InstalledMessageConverter } from "@lichtblick/suite-base/types/messageConverters";

/** ExtensionData 类型 */
export type ExtensionData = {
  buffer: Uint8Array;
  file?: File;
  namespace?: Namespace;
};

/** RegisteredPanel 类型 */
export type RegisteredPanel = {
  extensionId: string;
  extensionName: string;
  extensionNamespace?: Namespace;
  registration: ExtensionPanelRegistration;
};

/** InstallExtensionsResult 结果类型 */
export type InstallExtensionsResult = {
  success: boolean;
  info?: ExtensionInfo;
  error?: unknown;
  extensionName?: string;
  loaderResults?: (Pick<LoadExtensionsResult, "loaderType" | "success"> & { error?: unknown })[];
};

/** LoadExtensionsResult 结果类型 */
export type LoadExtensionsResult = {
  loaderType: TypeExtensionLoader;
  success: boolean;
  error?: Error;
  info?: ExtensionInfo;
};

/** UseInstallingExtensionsState 状态类型 */
export type UseInstallingExtensionsState = {
  installFoxeExtensions: (extensionsData: ExtensionData[]) => Promise<void>;
};

/** UseInstallingExtensionsStateProps 属性类型 */
export type UseInstallingExtensionsStateProps = {
  isPlaying: boolean;
  playerEvents: {
    play: (() => void) | undefined;
  };
};

/** ExtensionSnackbar 类型 */
export type ExtensionSnackbar = {
  name: string;
  namespace: Namespace;
  error: string;
  success: string;
  warning: string;
};

/** ExtensionCatalog 类型 */
export type ExtensionCatalog = Immutable<{
  downloadExtension: (url: string) => Promise<Uint8Array>;
  installExtensions: (
    namespace: Namespace,
    extensions: ExtensionData[],
  ) => Promise<InstallExtensionsResult[]>;
  isExtensionInstalled: (extensionId: string) => boolean;
  markExtensionAsInstalled: (extensionId: string) => void;
  mergeState: (info: ExtensionInfo, contributionPoints: ContributionPoints) => void;
  refreshAllExtensions: () => Promise<void>;
  uninstallExtension: (namespace: Namespace, id: string) => Promise<void>;
  unMarkExtensionAsInstalled: (extensionId: string) => void;

  loadedExtensions: Set<string>;
  installedExtensions: undefined | ExtensionInfo[];
  installedPanels: undefined | Record<string, RegisteredPanel>;
  installedMessageConverters: undefined | InstalledMessageConverter[];
  installedTopicAliasFunctions: undefined | TopicAliasFunctions;
  installedCameraModels: CameraModelsMap;
  panelSettings: undefined | ExtensionSettings;
}>;

/** ContributionPoints 类型 */
export type ContributionPoints = {
  panels: Record<string, RegisteredPanel>;
  messageConverters: InstalledMessageConverter[];
  topicAliasFunctions: TopicAliasFunctions;
  panelSettings: ExtensionSettings;
  cameraModels: CameraModelsMap;
};

/** ExtensionCatalogContext React 上下文 */
export const ExtensionCatalogContext = createContext<undefined | StoreApi<ExtensionCatalog>>(
  undefined,
);

/** React Hook，Extension Catalog */
export function useExtensionCatalog<T>(selector: (registry: ExtensionCatalog) => T): T {
  const context = useGuaranteedContext(ExtensionCatalogContext);
  return useStore(context, selector);
}

const EMPTY_PANEL_SETTINGS: ExtensionSettings = {};

/** 获取Extension Panel Settings */
export function getExtensionPanelSettings(
  reg: ExtensionCatalog,
): Record<string, Record<string, PanelSettings<unknown>>> {
  return reg.panelSettings ?? EMPTY_PANEL_SETTINGS;
}
