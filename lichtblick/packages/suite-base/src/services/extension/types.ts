// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

/** ALLOWED_FILES 枚举 */
export enum ALLOWED_FILES {
  EXTENSION = "dist/extension.js",
  PACKAGE = "package.json",
  README = "README.md",
  CHANGELOG = "CHANGELOG.md",
}

/** PackageName 类型 */
export type PackageName = {
  name: string;
  publisher?: string;
};
