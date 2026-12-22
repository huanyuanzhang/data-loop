// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件负责装配当前能力域的状态与动作，并把它们注入到下游 React 组件树。

import { ContributionPoints } from "@lichtblick/suite-base/context/ExtensionCatalogContext";
import { TypeExtensionLoader } from "@lichtblick/suite-base/services/extension/IExtensionLoader";
import { ExtensionInfo } from "@lichtblick/suite-base/types/Extensions";

/** SingleLoaderInstallResult 结果类型 */
export type SingleLoaderInstallResult =
  | {
      loaderType: TypeExtensionLoader;
      success: true;
      info: ExtensionInfo;
      contributionPoints: ContributionPoints;
      externalId: string | undefined;
    }
  | {
      loaderType: TypeExtensionLoader;
      success: false;
      error: Error;
    };
