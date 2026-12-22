// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { createContext, useContext } from "react";

import { LayoutData } from "@lichtblick/suite-base/context/CurrentLayoutContext/actions";
import { Player, PlayerMetricsCollectorInterface } from "@lichtblick/suite-base/players/types";
import { RegisteredIconNames } from "@lichtblick/suite-base/types/Icons";
import type { MessageTimeBasis } from "@lichtblick/suite-base/util/timePolicy";

// 数据源工厂初始化时拿到的统一输入，屏蔽“文件/连接”等来源差异。
/** DataSourceFactoryInitializeArgs 类型 */
export type DataSourceFactoryInitializeArgs = {
  metricsCollector: PlayerMetricsCollectorInterface;
  file?: File;
  files?: File[];
  params?: Record<string, string | undefined>;
  messageTimeBasis?: MessageTimeBasis;
};

/** DataSourceFactoryType 类型 */
export type DataSourceFactoryType = "file" | "connection" | "sample";

// 数据源表单字段定义，驱动连接对话框的动态渲染与校验。
/** Field 类型 */
export type Field = {
  id: string;
  label: string;
  defaultValue?: string;
  placeholder?: string;
  description?: string;

  /**
   * 可选的validate function
   *
   * function is called with value and can return 错误 if value should
   * be rejected. If function returns `undefined`, then value is accepted.
   */
  validate?: (value: string) => Error | undefined;
};

/** IDataSourceFactory 类型 */
export interface IDataSourceFactory {
  id: string;

  // 兼容历史 deep-link 或旧配置中使用过的 source id。
  legacyIds?: string[];

  type: DataSourceFactoryType;
  displayName: string;
  iconName?: RegisteredIconNames;
  description?: string;
  docsLinks?: { label?: string; url: string }[];
  disabledReason?: string | React.JSX.Element;
  badgeText?: string;
  hidden?: boolean;
  warning?: string | React.JSX.Element;

  sampleLayout?: LayoutData;

  formConfig?: {
    // 表单提交后会按字段 id 填充到 initialize() 的 params 中。
    fields: Field[];
  };

  // 支持“打开文件”工作流时，列出可接受的扩展名。
  supportedFileTypes?: string[];

  supportsMultiFile?: boolean;

  // 工厂的最终职责是构造一个 Player 实例。
  initialize: (args: DataSourceFactoryInitializeArgs) => Player | undefined;
}

/**
 * Recently selected source information
 *
 * _id_ is opaque and up to PlayerSelectionContext implementation.
 */
export type RecentSource = {
  id: string;
  title: string;
  label?: string;
};

// 文件型数据源既可以吃 File 对象，也可以吃文件句柄。
type FileDataSourceArgs = {
  type: "file";
  files?: File[];
  handles?: FileSystemFileHandle[]; // foxglove-depcheck-used: @types/wicg-file-system-access
};

type ConnectionDataSourceArgs = {
  type: "connection";
  params?: Record<string, string | undefined>;
};

/** DataSourceArgs 类型 */
export type DataSourceArgs = FileDataSourceArgs | ConnectionDataSourceArgs;

// Player 选择层把可用数据源目录和切换入口统一暴露给 UI。
/** PlayerSelection 类型 */
export interface PlayerSelection {
  selectSource: (sourceId: string, args?: DataSourceArgs) => void;
  selectRecent: (recentId: string) => void;

  /** 当前选中的 data source */
  selectedSource?: IDataSourceFactory;

  /** List of available data sources */
  availableSources: readonly IDataSourceFactory[];

  /** Recently selected sources */
  recentSources: readonly RecentSource[];
}

const PlayerSelectionContext = createContext<PlayerSelection>({
  selectSource: () => {},
  selectRecent: () => {},
  availableSources: [],
  recentSources: [],
});
PlayerSelectionContext.displayName = "PlayerSelectionContext";

/** React Hook，Player Selection */
export function usePlayerSelection(): PlayerSelection {
  return useContext(PlayerSelectionContext);
}

/** 默认导出 PlayerSelectionContext */
export default PlayerSelectionContext;
