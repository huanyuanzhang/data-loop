// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { createContext, useContext } from "react";

import { Immutable } from "@lichtblick/suite";
import { AppParametersEnum } from "@lichtblick/suite-base/AppParameters";

// 宿主侧传入的原始参数集合，键名尚未收敛到应用内部枚举。
/** AppParametersInput 类型 */
export type AppParametersInput = Readonly<Record<string, string>>;

// 应用内部消费的参数视图，仅暴露约定过的参数键。
/** AppParameters 类型 */
export type AppParameters = Readonly<Record<AppParametersEnum, string | undefined>>;

/** AppParametersContext React 上下文 */
export type AppParametersContext = Immutable<AppParameters>;

/** AppParametersContext React 上下文 */
export const AppParametersContext = createContext<undefined | AppParametersContext>(undefined);

// 统一从 context 中读取启动参数，缺失 Provider 时直接抛错以避免静默退化。
/** React Hook，App 参数 */
export function useAppParameters(): AppParameters {
  const context = useContext(AppParametersContext);
  if (context == undefined) {
    throw new Error("useAppParameters must be used within a AppParametersProvider");
  }
  return context;
}
