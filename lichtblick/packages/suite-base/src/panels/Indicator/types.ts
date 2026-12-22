// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { PanelExtensionContext } from "@lichtblick/suite";

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

/** IndicatorOperator 类型 */
export type IndicatorOperator = "=" | "<" | "<=" | ">" | ">=";

/** IndicatorStyle 类型 */
export type IndicatorStyle = "bulb" | "background";

/** IndicatorRule 类型 */
export type IndicatorRule = {
  color: string;
  label: string;
  operator: IndicatorOperator;
  rawValue: string;
};

/** RawValueIndicator 类型 */
export type RawValueIndicator =
  | undefined
  | boolean
  | bigint
  | number
  | string
  | { data?: boolean | bigint | number | string };

/** IndicatorConfig 配置类型 */
export type IndicatorConfig = {
  fallbackColor: string;
  fallbackLabel: string;
  path: string;
  rules: IndicatorRule[];
  style: IndicatorStyle;
};

/** IndicatorProps 属性类型 */
export type IndicatorProps = {
  context: PanelExtensionContext;
};
