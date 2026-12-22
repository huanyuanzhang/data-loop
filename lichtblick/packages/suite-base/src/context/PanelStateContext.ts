// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { createContext } from "react";
import { StoreApi, useStore } from "zustand";

import { useGuaranteedContext } from "@lichtblick/hooks";
import { Immutable, SettingsTree } from "@lichtblick/suite";

/** ImmutableSettingsTree 类型 */
export type ImmutableSettingsTree = Immutable<SettingsTree>;

/** PanelStateStore 类型 */
export type PanelStateStore = {
  /**
   * Used for forcing remounts on panels to make panels reload their saved configs. This is necessary
   * because panels are free to ignore updates to their config in layout and maintain their own
   * internal state but we need some way of overriding this and forcing panel to remount.
   */
  sequenceNumbers: Record<string, number>;

  /**
   * Per-panel settings UI trees.
   */
  settingsTrees: Record<string, ImmutableSettingsTree | undefined>;

  /** Per-panel default titles. */
  defaultTitles: Record<string, string | undefined>;

  /**
   * Increments sequence number for panel, forcing remount.
   */
  incrementSequenceNumber: (panelId: string) => void;

  /**
   * 更新settings UI for given panel.
   */
  updateSettingsTree: (panelId: string, settingsTree: ImmutableSettingsTree | undefined) => void;

  /** 更新default title for given panel. */
  updateDefaultTitle: (panelId: string, title: string | undefined) => void;
};

/** PanelStateContext React 上下文 */
export const PanelStateContext = createContext<undefined | StoreApi<PanelStateStore>>(undefined);

/** React Hook，Panel 状态 存储 */
export function usePanelStateStore<T>(selector: (store: PanelStateStore) => T): T {
  const context = useGuaranteedContext(PanelStateContext);
  return useStore(context, selector);
}
