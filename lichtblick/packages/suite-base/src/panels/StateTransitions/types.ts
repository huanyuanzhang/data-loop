// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { Time } from "@lichtblick/rostime";
import { Immutable, SettingsTreeAction, SettingsTreeNodeActionItem } from "@lichtblick/suite";
import { MessageAndData } from "@lichtblick/suite-base/components/MessagePathSyntax/useCachedGetMessagePathDataItems";
import { SaveConfig } from "@lichtblick/suite-base/types/panels";
import { TimestampMethod } from "@lichtblick/suite-base/util/time";

/** StateTransitionPath 类型 */
export type StateTransitionPath = {
  color?: string;
  value: string;
  label?: string;
  enabled?: boolean;
  timestampMethod: TimestampMethod;
};

/** StateTransitionConfig 配置类型 */
export type StateTransitionConfig = {
  isSynced: boolean;
  paths: StateTransitionPath[];
  xAxisMaxValue?: number;
  xAxisMinValue?: number;
  xAxisRange?: number;
  showPoints?: boolean;
};

/** StateTransitionPanelProps 属性类型 */
export type StateTransitionPanelProps = {
  config: StateTransitionConfig;
  saveConfig: SaveConfig<StateTransitionConfig>;
};

/** PathLegendProps 属性类型 */
export type PathLegendProps = {
  paths: StateTransitionPath[];
  heightPerTopic: number;
  setFocusedPath: (value: string[] | undefined) => void;
  saveConfig: SaveConfig<StateTransitionConfig>;
};

/** IUsePanelSettings 设置 */
export interface IUsePanelSettings {
  actionHandler: (action: SettingsTreeAction) => void;
}

/** PathState 状态类型 */
export type PathState = {
  path: StateTransitionPath;
  // 是否data path refers to resolves to more than one value
  isArray: boolean;
};

/** AxisTreeField 类型 */
export type AxisTreeField = {
  value: number | undefined;
  label: string;
  error?: string | undefined;
};

/** SeriesAction 类型 */
export type SeriesAction = Pick<SettingsTreeNodeActionItem, "label" | "icon" | "id">;

/** SeriesActionId 枚举 */
export enum SeriesActionId {
  ADD = "add-series",
  DELETE = "delete-series",
}

/** MessageDatasetArgs 类型 */
export type MessageDatasetArgs = {
  path: StateTransitionPath;
  startTime: Time;
  y: number;
  pathIndex: number;
  blocks: readonly (readonly MessageAndData[] | undefined)[];
  showPoints: boolean;
};

/** ValidQueriedDataValue 类型 */
export type ValidQueriedDataValue = number | string | boolean | bigint;

/** ImmutableDataset 类型 */
export type ImmutableDataset = Immutable<(MessageAndData[] | undefined)[]>;
