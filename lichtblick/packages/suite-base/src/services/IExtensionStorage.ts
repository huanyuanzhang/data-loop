// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import { ExtensionInfo } from "@lichtblick/suite-base/types/Extensions";

/** StoredExtension 类型 */
export type StoredExtension = {
  info: ExtensionInfo;
  content: Uint8Array;
  workspace?: string;
  fileId?: string;
  externalId?: string;
};

/** IExtensionStorage 类型 */
export interface IExtensionStorage {
  readonly namespace: string;
  list(): Promise<ExtensionInfo[]>;
  get(id: string): Promise<undefined | StoredExtension>;
  put(extension: StoredExtension): Promise<StoredExtension>;
  delete(id: string): Promise<void>;
}
