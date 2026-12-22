// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { createContext } from "react";
import { StoreApi, useStore } from "zustand";

import { useGuaranteedContext } from "@lichtblick/hooks";
import { LogLevel } from "@lichtblick/log";

type StudioLogConfigChannel = { name: string; enabled: boolean };

interface IStudioLogsSettings {
  readonly globalLevel: LogLevel;

  readonly channels: ReadonlyArray<{ name: string; enabled: boolean }>;

  // Enable/disable channel. 名称 is full name of channel.
  enableChannel(name: string): void;
  disableChannel(name: string): void;

  // Enable/disable entire prefix. Any channels with name starting with prefix will be toggled
  enablePrefix(prefix: string): void;
  disablePrefix(prefix: string): void;

  // 设置 global log level for all channels
  // This does not affect whether channel is enabled or disabled
  setGlobalLevel(level: LogLevel): void;
}

const StudioLogsSettingsContext = createContext<undefined | StoreApi<IStudioLogsSettings>>(
  undefined,
);

function useStudioLogsSettings(): IStudioLogsSettings {
  const context = useGuaranteedContext(StudioLogsSettingsContext);
  return useStore(context);
}

export { StudioLogsSettingsContext, useStudioLogsSettings };
export type { IStudioLogsSettings, StudioLogConfigChannel };
