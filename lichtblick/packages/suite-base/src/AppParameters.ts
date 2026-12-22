// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

/** AppParametersEnum 枚举 */
export enum AppParametersEnum {
  // 指定启动时默认打开的布局。宿主可通过 URL/CLI 等外部输入把布局选择提前注入应用。
  DEFAULT_LAYOUT = "defaultLayout",

  // 指定启动后的初始时间点，常用于回放定位或从外部链接恢复上下文。
  TIME = "time",
}
