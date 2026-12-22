// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import { Namespace } from "@lichtblick/suite-base/types";
import { ExtensionInfo } from "@lichtblick/suite-base/types/Extensions";

/** LoadedExtension 类型 */
export type LoadedExtension = {
  buffer?: Uint8Array;
  raw: string;
};

/** TypeExtensionLoader 类型 */
export type TypeExtensionLoader = "browser" | "server" | "filesystem";

/** InstallExtensionProps 属性类型 */
export type InstallExtensionProps = {
  foxeFileData: Uint8Array;
  file?: File;
  externalId?: string;
};

/**
 * An extension loader is object used by studio to list, install, and uninstall extensions
 * from particular namespace.
 */
export interface IExtensionLoader {
  readonly namespace: Namespace;
  readonly type: TypeExtensionLoader;

  // 获取 extension by id
  getExtension(id: string): Promise<ExtensionInfo | undefined>;

  // 获取 list of installed extensions
  getExtensions(): Promise<ExtensionInfo[]>;

  // load source code for specific extension
  loadExtension(id: string): Promise<LoadedExtension>;

  // install extension contained within file data
  installExtension(data: InstallExtensionProps): Promise<ExtensionInfo>;

  // uninstall extension with id
  uninstallExtension(id: string): Promise<void>;
}
