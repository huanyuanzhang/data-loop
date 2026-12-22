// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { createContext, useContext } from "react";

import { ILayoutManager } from "@lichtblick/suite-base/services/ILayoutManager";

// 布局管理器负责本地缓存、远端同步和布局生命周期操作。
const LayoutManagerContext = createContext<ILayoutManager | undefined>(undefined);
LayoutManagerContext.displayName = "LayoutManagerContext";

// 核心 runtime 中许多布局操作都依赖 LayoutManager，这里强制要求上层 Provider 存在。
/** React Hook，Layout 管理器 */
export function useLayoutManager(): ILayoutManager {
  const ctx = useContext(LayoutManagerContext);
  if (ctx == undefined) {
    throw new Error("A LayoutManager provider is required to useLayoutManager");
  }
  return ctx;
}

/** 默认导出 LayoutManagerContext */
export default LayoutManagerContext;
