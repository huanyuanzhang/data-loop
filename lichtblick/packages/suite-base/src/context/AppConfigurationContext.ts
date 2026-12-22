// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { createContext, useContext } from "react";

// individual app configuration values are basic primitive types
/** AppConfigurationValue 类型 */
export type AppConfigurationValue = string | number | boolean | undefined;

/** ChangeHandler 类型 */
export type ChangeHandler = (newValue: AppConfigurationValue) => void;

// Exposes interface for reading and writing user-configurable options and other persistent application state.
/** IAppConfiguration 类型 */
export interface IAppConfiguration {
  // 获取 current value for key
  get(key: string): AppConfigurationValue;
  // 设置 key to value - This returns Promise to track progress for setting value
  set(key: string, value: AppConfigurationValue): Promise<void>;
  // register change handler for particular key
  addChangeListener(key: string, cb: ChangeHandler): void;
  // remove change handler on given key
  removeChangeListener(key: string, cb: ChangeHandler): void;
}

const AppConfigurationContext = createContext<IAppConfiguration | undefined>(undefined);
AppConfigurationContext.displayName = "AppConfigurationContext";

/** React Hook，App 配置 */
export function useAppConfiguration(): IAppConfiguration {
  const storage = useContext(AppConfigurationContext);
  if (!storage) {
    throw new Error("An AppConfigurationContext provider is required to useAppConfiguration");
  }
  return storage;
}

/** 默认导出 AppConfigurationContext */
export default AppConfigurationContext;
