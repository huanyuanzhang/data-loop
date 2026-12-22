// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件负责装配当前能力域的状态与动作，并把它们注入到下游 React 组件树。

import { useCallback, useMemo, useRef, useState } from "react";

import { useShallowMemo } from "@lichtblick/hooks";
import CurrentLayoutContext, {
  ICurrentLayout,
  LayoutID,
  LayoutState,
  SelectedLayout,
} from "@lichtblick/suite-base/context/CurrentLayoutContext";
import {
  LayoutData,
  PanelsActions,
} from "@lichtblick/suite-base/context/CurrentLayoutContext/actions";
import { defaultLayout } from "@lichtblick/suite-base/providers/CurrentLayoutProvider/defaultLayout";
import { defaultPlaybackConfig } from "@lichtblick/suite-base/providers/CurrentLayoutProvider/reducers";

import panelsReducer from "./reducers";

/**
 * An alternative implementation of CurrentLayoutProvider, for use in tests, which performs actions
 * synchronously and doesn't require LayoutManager.
 */
export default function MockCurrentLayoutProvider({
  children,
  initialState,
  onAction,
  onResetCurrentLayoutToDefault,
}: React.PropsWithChildren<{
  initialState?: Partial<LayoutData>;
  onAction?: (action: PanelsActions) => void;
  onResetCurrentLayoutToDefault?: () => void;
}>): React.JSX.Element {
  const layoutStateListeners = useRef(new Set<(_: LayoutState) => void>());
  const addLayoutStateListener = useCallback((listener: (_: LayoutState) => void) => {
    layoutStateListeners.current.add(listener);
  }, []);
  const removeLayoutStateListener = useCallback((listener: (_: LayoutState) => void) => {
    layoutStateListeners.current.delete(listener);
  }, []);

  const [layoutState, setLayoutStateInternal] = useState<LayoutState>({
    layoutResetCounter: 0,
    selectedLayout: {
      id: "mock-layout" as LayoutID,
      data: {
        configById: {},
        globalVariables: {},
        userNodes: {},
        playbackConfig: defaultPlaybackConfig,
        ...initialState,
      },
    },
  });
  const layoutStateRef = useRef(layoutState);
  const setLayoutState = useCallback((newState: LayoutState) => {
    const nextState: LayoutState = {
      layoutResetCounter: layoutStateRef.current.layoutResetCounter ?? 0,
      ...newState,
    };
    setLayoutStateInternal(nextState);

    // listeners rely on being able to getCurrentLayoutState() in副作用s that may run before we 重新渲染
    layoutStateRef.current = nextState;

    for (const listener of [...layoutStateListeners.current]) {
      listener(nextState);
    }
  }, []);

  const setCurrentLayout = useCallback(
    (newLayout: SelectedLayout | undefined) => {
      setLayoutState({
        selectedLayout: {
          data: newLayout?.data,
          id: "mock-id" as LayoutID,
          edited: newLayout?.edited,
          name: newLayout?.name,
        },
      });
    },
    [setLayoutState],
  );

  const updateSharedPanelState = useCallback<ICurrentLayout["actions"]["updateSharedPanelState"]>(
    (type, newSharedState) => {
      setLayoutState({
        ...layoutStateRef.current,
        sharedPanelState: { ...layoutStateRef.current.sharedPanelState, [type]: newSharedState },
      });
    },
    [setLayoutState],
  );

  const performAction = useCallback(
    (action: PanelsActions) => {
      onAction?.(action);
      setLayoutState({
        ...layoutStateRef.current,
        selectedLayout: {
          ...layoutStateRef.current.selectedLayout,
          id: layoutStateRef.current.selectedLayout?.id ?? ("mock-id" as LayoutID),
          data: layoutStateRef.current.selectedLayout?.data
            ? panelsReducer(layoutStateRef.current.selectedLayout.data, action)
            : undefined,
        },
      });
    },
    [onAction, setLayoutState],
  );

  const actions: ICurrentLayout["actions"] = useMemo(
    () => ({
      setSelectedLayoutId: () => {
        throw new Error("Not implemented in MockCurrentLayoutProvider");
      },
      resetCurrentLayoutToDefault: async () => {
        onResetCurrentLayoutToDefault?.();
        setLayoutState({
          layoutResetCounter: (layoutStateRef.current.layoutResetCounter ?? 0) + 1,
          selectedLayout: {
            data: defaultLayout,
            id: layoutStateRef.current.selectedLayout?.id ?? ("mock-id" as LayoutID),
            edited: true,
            name: layoutStateRef.current.selectedLayout?.name,
          },
        });
      },
      getCurrentLayoutState: () => layoutStateRef.current,

      setCurrentLayout,
      updateSharedPanelState,

      savePanelConfigs: (payload) => {
        performAction({ type: "SAVE_PANEL_CONFIGS", payload });
      },
      updatePanelConfigs: (panelType, perPanelFunc) => {
        performAction({ type: "SAVE_FULL_PANEL_CONFIG", payload: { panelType, perPanelFunc } });
      },
      createTabPanel: (payload) => {
        performAction({ type: "CREATE_TAB_PANEL", payload });
      },
      changePanelLayout: (payload) => {
        performAction({ type: "CHANGE_PANEL_LAYOUT", payload });
      },
      overwriteGlobalVariables: (payload) => {
        performAction({ type: "OVERWRITE_GLOBAL_DATA", payload });
      },
      setGlobalVariables: (payload) => {
        performAction({ type: "SET_GLOBAL_DATA", payload });
      },
      setUserScripts: (payload) => {
        performAction({ type: "SET_USER_NODES", payload });
      },
      setPlaybackConfig: (payload) => {
        performAction({ type: "SET_PLAYBACK_CONFIG", payload });
      },
      closePanel: (payload) => {
        performAction({ type: "CLOSE_PANEL", payload });
      },
      splitPanel: (payload) => {
        performAction({ type: "SPLIT_PANEL", payload });
      },
      swapPanel: (payload) => {
        performAction({ type: "SWAP_PANEL", payload });
      },
      moveTab: (payload) => {
        performAction({ type: "MOVE_TAB", payload });
      },
      addPanel: (payload) => {
        performAction({ type: "ADD_PANEL", payload });
      },
      dropPanel: (payload) => {
        performAction({ type: "DROP_PANEL", payload });
      },
      startDrag: (payload) => {
        performAction({ type: "START_DRAG", payload });
      },
      endDrag: (payload) => {
        performAction({ type: "END_DRAG", payload });
      },
    }),
    [
      onResetCurrentLayoutToDefault,
      performAction,
      setCurrentLayout,
      setLayoutState,
      updateSharedPanelState,
    ],
  );

  const value: ICurrentLayout = useShallowMemo({
    addLayoutStateListener,
    removeLayoutStateListener,
    addSelectedPanelIdsListener: useCallback(() => {}, []),
    removeSelectedPanelIdsListener: useCallback(() => {}, []),
    mosaicId: "mockMosaicId",
    getSelectedPanelIds: useCallback(() => [], []),
    setSelectedPanelIds: useCallback(() => {
      // no-op
    }, []),
    actions,
  });
  return <CurrentLayoutContext.Provider value={value}>{children}</CurrentLayoutContext.Provider>;
}
