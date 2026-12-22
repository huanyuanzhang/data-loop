// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件是当前目录的导出入口，用来收口 index 相关能力。

import { createContext, useCallback, useLayoutEffect, useReducer, useRef, useState } from "react";
import { getLeaves } from "react-mosaic-component";

import {
  selectWithUnstableIdentityWarning,
  useGuaranteedContext,
  useShallowMemo,
} from "@lichtblick/hooks";
import Logger from "@lichtblick/log";
import { RenderState, VariableValue } from "@lichtblick/suite";
import useShouldNotChangeOften from "@lichtblick/suite-base/hooks/useShouldNotChangeOften";
import toggleSelectedPanel from "@lichtblick/suite-base/providers/CurrentLayoutProvider/toggleSelectedPanel";
import { PanelConfig, PlaybackConfig, UserScripts } from "@lichtblick/suite-base/types/panels";

import {
  AddPanelPayload,
  ChangePanelLayoutPayload,
  ClosePanelPayload,
  CreateTabPanelPayload,
  DropPanelPayload,
  EndDragPayload,
  LayoutData,
  MoveTabPayload,
  SaveConfigsPayload,
  SplitPanelPayload,
  StartDragPayload,
  SwapPanelPayload,
} from "./actions";

type PanelType = string;

export type { LayoutData };

/** SharedPanelState 状态类型 */
export type SharedPanelState = RenderState["sharedPanelState"];

/** UpdatePanelState 状态类型 */
export type UpdatePanelState = (type: PanelType, data: SharedPanelState) => void;

/** SelectedLayout 类型 */
export type SelectedLayout = {
  data: LayoutData | undefined;
  name?: string;
  edited?: boolean;
};
/** LayoutID 类型 */
export type LayoutID = string & { __brand: "LayoutID" };

/** LayoutState 状态类型 */
export type LayoutState = Readonly<{
  /**
   * Monotonic counter used to force-remount the panel tree after destructive layout resets.
   */
  layoutResetCounter?: number;

  /**
   * Transient state shared between panels, keyed by panel type.
   */
  sharedPanelState?: Record<PanelType, SharedPanelState>;

  selectedLayout:
    | {
        id: LayoutID;
        loading?: boolean;
        data: LayoutData | undefined;
        name?: string;
        edited?: boolean;
      }
    | undefined;
}>;

/**
 * Encapsulates mosaic layout, user nodes, and playback settings (everything considered to be
 * part of saved "layout") used by current workspace.
 */
export interface ICurrentLayout {
  addLayoutStateListener: (listener: (_: LayoutState) => void) => void;
  removeLayoutStateListener: (listener: (_: LayoutState) => void) => void;
  addSelectedPanelIdsListener: (listener: (_: readonly string[]) => void) => void;
  removeSelectedPanelIdsListener: (listener: (_: readonly string[]) => void) => void;

  /**
   * We use same mosaicId for all mosaics (at top level and within tabs) to support
   * dragging and dropping between them.
   */
  mosaicId: string;

  getSelectedPanelIds: () => readonly string[];
  setSelectedPanelIds: (
    _: readonly string[] | ((prevState: readonly string[]) => readonly string[]),
  ) => void;

  actions: {
    /**
     * 返回current state - useful for click handlers and callbacks that read state
     * asynchronously and don't want to update every time state changes.
     */
    getCurrentLayoutState: () => LayoutState;
    setSelectedLayoutId: (id: LayoutID | undefined) => void;
    resetCurrentLayoutToDefault: () => Promise<void>;

    /**
     * 更新 transient state associated with particular panel type.
     */
    updateSharedPanelState: UpdatePanelState;

    savePanelConfigs: (payload: SaveConfigsPayload) => void;
    updatePanelConfigs: (panelType: string, updater: (config: PanelConfig) => PanelConfig) => void;
    createTabPanel: (payload: CreateTabPanelPayload) => void;
    changePanelLayout: (payload: ChangePanelLayoutPayload) => void;
    overwriteGlobalVariables: (payload: Record<string, VariableValue>) => void;
    setGlobalVariables: (payload: Record<string, VariableValue>) => void;
    setUserScripts: (payload: Partial<UserScripts>) => void;
    setPlaybackConfig: (payload: Partial<PlaybackConfig>) => void;
    closePanel: (payload: ClosePanelPayload) => void;
    splitPanel: (payload: SplitPanelPayload) => void;
    swapPanel: (payload: SwapPanelPayload) => void;
    moveTab: (payload: MoveTabPayload) => void;
    addPanel: (payload: AddPanelPayload) => void;
    dropPanel: (payload: DropPanelPayload) => void;
    startDrag: (payload: StartDragPayload) => void;
    endDrag: (payload: EndDragPayload) => void;
  };
}

/** CurrentLayoutActions 类型 */
export type CurrentLayoutActions = ICurrentLayout["actions"];

/** SelectedPanelActions 类型 */
export type SelectedPanelActions = {
  getSelectedPanelIds: () => readonly string[];
  selectedPanelIds: readonly string[];
  setSelectedPanelIds: (
    _: readonly string[] | ((prevState: readonly string[]) => string[]),
  ) => void;
  selectAllPanels: () => void;
  togglePanelSelected: (panelId: string, containingTabId: string | undefined) => void;
};

const log = Logger.getLogger(__filename);

const CurrentLayoutContext = createContext<ICurrentLayout | undefined>(undefined);
CurrentLayoutContext.displayName = "CurrentLayoutContext";

/** React Hook，Panel Mosaic ID */
export function usePanelMosaicId(): string {
  return useGuaranteedContext(CurrentLayoutContext).mosaicId;
}

/** React Hook，当前 Layout Actions */
export function useCurrentLayoutActions(): CurrentLayoutActions {
  return useGuaranteedContext(CurrentLayoutContext).actions;
}

/** React Hook，当前 Layout 选择器 */
export function useCurrentLayoutSelector<T>(selector: (layoutState: LayoutState) => T): T {
  const currentLayout = useGuaranteedContext(CurrentLayoutContext);
  const [, forceUpdate] = useReducer((x: number) => x + 1, 0);

  // Catch locations using unstable function selectors
  useShouldNotChangeOften(selector, () => {
    log.warn(
      "useCurrentLayoutSelector is changing frequently. Rewrite your selector as a stable function.",
    );
  });

  const state = useRef<{ value: T; selector: typeof selector } | undefined>(undefined);
  if (selector !== state.current?.selector) {
    state.current = {
      value: selectWithUnstableIdentityWarning(
        currentLayout.actions.getCurrentLayoutState(),
        selector,
      ),
      selector,
    };
  }
  useLayoutEffect(() => {
    let mounted = true;
    const listener = (layoutState: LayoutState) => {
      // 注意： Our removeLayoutStateListener is is too late if layout state listeners are already
      // being invoked. Our 组件 might become unmounted during state listener invocation
      if (!mounted) {
        return;
      }
      const newValue = selectWithUnstableIdentityWarning(layoutState, selector);
      if (newValue === state.current?.value) {
        return;
      }
      state.current = {
        value: newValue,
        selector,
      };
      forceUpdate();
    };
    // 更新 if necessary, i.e. if state has changed between render and this effect
    listener(currentLayout.actions.getCurrentLayoutState());
    currentLayout.addLayoutStateListener(listener);
    return () => {
      mounted = false;
      currentLayout.removeLayoutStateListener(listener);
    };
  }, [currentLayout, selector]);

  return state.current.value;
}

/** React Hook，Selected Panels */
export function useSelectedPanels(): SelectedPanelActions {
  const currentLayout = useGuaranteedContext(CurrentLayoutContext);
  const [selectedPanelIds, setSelectedPanelIdsState] = useState(() =>
    currentLayout.getSelectedPanelIds(),
  );
  useLayoutEffect(() => {
    const listener = (newIds: readonly string[]) => {
      setSelectedPanelIdsState(newIds);
    };
    currentLayout.addSelectedPanelIdsListener(listener);
    return () => {
      currentLayout.removeSelectedPanelIdsListener(listener);
    };
  }, [currentLayout]);

  const setSelectedPanelIds = useGuaranteedContext(CurrentLayoutContext).setSelectedPanelIds;
  const getSelectedPanelIds = useGuaranteedContext(CurrentLayoutContext).getSelectedPanelIds;
  const { getCurrentLayoutState: getCurrentLayout } = useCurrentLayoutActions();

  const selectAllPanels = useCallback(() => {
    // eslint-disable-next-line no-restricted-syntax
    const panelIds = getLeaves(getCurrentLayout().selectedLayout?.data?.layout ?? null);
    setSelectedPanelIds(panelIds);
  }, [getCurrentLayout, setSelectedPanelIds]);

  const togglePanelSelected = useCallback(
    (panelId: string, containingTabId: string | undefined) => {
      setSelectedPanelIds((selectedIds) => {
        const { selectedLayout } = getCurrentLayout();
        if (!selectedLayout?.data) {
          return selectedIds;
        }
        return toggleSelectedPanel(
          panelId,
          containingTabId,
          selectedLayout.data.configById,
          selectedIds,
        );
      });
    },
    [setSelectedPanelIds, getCurrentLayout],
  );

  return useShallowMemo({
    getSelectedPanelIds,
    selectedPanelIds,
    setSelectedPanelIds,
    selectAllPanels,
    togglePanelSelected,
  });
}

/** 默认导出 CurrentLayoutContext */
export default CurrentLayoutContext;
