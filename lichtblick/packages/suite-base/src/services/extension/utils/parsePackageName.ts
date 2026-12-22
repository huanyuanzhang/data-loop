// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import { PackageName } from "@lichtblick/suite-base/services/extension/types";

/** 默认导出 - parsePackageName 函数 */
export default function parsePackageName(name: string): PackageName {
  const match = new RegExp(/^@([^/]+)\/(.+)/).exec(name);
  if (!match) {
    return { name };
  }

  return {
    name: match[2]!,
    publisher: match[1],
  };
}
