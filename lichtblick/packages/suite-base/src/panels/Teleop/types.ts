// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import { PanelExtensionContext } from "@lichtblick/suite";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";

/** TeleopPanelProps 属性类型 */
export type TeleopPanelProps = {
  context: PanelExtensionContext;
};

/** TeleopConfig 配置类型 */
export type TeleopConfig = {
  topic: undefined | string;
  publishRate: number;
  upButton: { field: string; value: number };
  downButton: { field: string; value: number };
  leftButton: { field: string; value: number };
  rightButton: { field: string; value: number };
};

/** DirectionalPadAction 枚举 */
export enum DirectionalPadAction {
  UP,
  DOWN,
  LEFT,
  RIGHT,
}

/** DirectionalPadProps 属性类型 */
export type DirectionalPadProps = {
  disabled?: boolean;
  onAction?: (action?: DirectionalPadAction) => void;
};

/** TeleopPanelAdapterProps 属性类型 */
export type TeleopPanelAdapterProps = {
  config: unknown;
  saveConfig: SaveConfig<unknown>;
};
