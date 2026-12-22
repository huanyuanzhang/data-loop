// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { ButtonProps } from "@mui/material";
import { AsyncState } from "react-use/lib/useAsyncFn";

import { Immutable } from "@lichtblick/suite";
import { OperationStatus } from "@lichtblick/suite-base/components/types";
import { ExtensionMarketplaceDetail } from "@lichtblick/suite-base/context/ExtensionMarketplaceContext";

/** InstalledExtension 类型 */
export type InstalledExtension = {
  id: string;
  installed: boolean;
  name: string;
  displayName: string;
  description: string;
  publisher: string;
  homepage?: string;
  license?: string;
  version: string;
  keywords?: string[];
  namespace: string;
  qualifiedName: string;
};

/** FocusedExtension 类型 */
export type FocusedExtension = {
  installed: boolean;
  entry: Immutable<ExtensionMarketplaceDetail>;
};

/** EntryGroupedData 类型 */
export type EntryGroupedData = {
  namespace: string;
  entries: Immutable<ExtensionMarketplaceDetail>[];
};

/** UseExtensionSettingsHook 类型 */
export type UseExtensionSettingsHook = {
  setUndebouncedFilterText: (newFilterText: string) => void;
  marketplaceEntries: AsyncState<ExtensionMarketplaceDetail[]>;
  refreshMarketplaceEntries: () => Promise<ExtensionMarketplaceDetail[]>;
  undebouncedFilterText: string;
  namespacedData: EntryGroupedData[];
  groupedMarketplaceData: EntryGroupedData[];
  debouncedFilterText: string;
};

/** UseExtensionOperationsOptions 选项类型 */
export type UseExtensionOperationsOptions = {
  onInstallSuccess?: (extensionId: string) => void;
  onUninstallSuccess?: (extensionId: string) => void;
};

/** UseExtensionOperationsReturnHook 类型 */
export type UseExtensionOperationsReturnHook = {
  handleInstall: (extension: Immutable<ExtensionMarketplaceDetail>) => Promise<void>;
  handleUninstall: (extension: Immutable<ExtensionMarketplaceDetail>) => Promise<void>;
  operationStatus: OperationStatus;
  operatingExtensionId: string | undefined;
  isOperating: (extensionId: string) => boolean;
};

/** ExtensionActionButtonProps 属性类型 */
export type ExtensionActionButtonProps = {
  extension: Immutable<ExtensionMarketplaceDetail>;
  onAction: (extension: Immutable<ExtensionMarketplaceDetail>) => Promise<void>;
  isOperating: boolean;
  operationStatus: OperationStatus;
  className?: string;
  stopPropagation?: boolean;
  color?: ButtonProps["color"];
  variant?: ButtonProps["variant"];
  label: string;
  loadingLabel: string;
};

/** ExtensionActionsLabel 组件 */
export const ExtensionActionsLabel = {
  INSTALL: "Install",
  UNINSTALL: "Uninstall",
};

/** ExtensionOperationStatusLabel 组件 */
export const ExtensionOperationStatusLabel = {
  INSTALLING: "Installing...",
  UNINSTALLING: "Uninstalling...",
};
