// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as _ from "lodash-es";
import { ReactNode, useState } from "react";
import { StoreApi, createStore } from "zustand";
import { persist } from "zustand/middleware";

import { SESSION_STORAGE_LICHTBLICK_WORKSPACE } from "@lichtblick/suite-base/constants/browserStorageKeys";
import {
  WorkspaceContext,
  WorkspaceContextStore,
} from "@lichtblick/suite-base/context/Workspace/WorkspaceContext";
import { migrateV0WorkspaceState } from "@lichtblick/suite-base/context/Workspace/migrations";

/**
 * 生成工作区 UI 状态的默认值；这些状态与布局内容分离，避免混入布局持久化。
 */
export function makeWorkspaceContextInitialState(): WorkspaceContextStore {
  return {
    dialogs: {
      dataSource: {
        activeDataSource: undefined,
        item: undefined,
        open: false,
      },
      preferences: {
        initialTab: undefined,
        open: false,
      },
    },
    featureTours: {
      active: undefined,
      shown: [],
    },
    sidebars: {
      left: {
        item: "panel-settings",
        open: true,
        size: undefined,
      },
      right: {
        item: undefined,
        open: false,
        size: undefined,
      },
    },
    playbackControls: {
      repeat: false,
      syncInstances: false,
    },
  };
}

function createWorkspaceContextStore(
  initialState?: Partial<WorkspaceContextStore>,
  options?: { disablePersistenceForStorybook?: boolean },
): StoreApi<WorkspaceContextStore> {
  const stateCreator = () => {
    const store: WorkspaceContextStore = {
      ...makeWorkspaceContextInitialState(),
      ...initialState,
    };
    return store;
  };
  if (options?.disablePersistenceForStorybook === true) {
    return createStore<WorkspaceContextStore>()(stateCreator);
  }
  return createStore<WorkspaceContextStore>()(
    persist(stateCreator, {
      name: SESSION_STORAGE_LICHTBLICK_WORKSPACE,
      version: 1,
      migrate: migrateV0WorkspaceState,
      partialize: (state) => {
        // 仅持久化少量需要跨刷新保留的 UI 偏好，瞬时对话框状态不进入存储。
        return _.pick(state, ["featureTours", "playbackControls", "sidebars"]);
      },
      merge(persistedState, currentState) {
        // 用深合并把新版本默认值补回旧持久化结构，降低 schema 演进的脆弱性。
        return _.merge(currentState, persistedState);
      },
    }),
  );
}

// Provider 只负责构造一次 store，并允许测试/Storybook 注入替代实现。
/** 默认导出 - WorkspaceContextProvider 函数 */
export default function WorkspaceContextProvider(props: {
  children?: ReactNode;
  disablePersistenceForStorybook?: boolean;
  initialState?: Partial<WorkspaceContextStore>;
  workspaceStoreCreator?: (
    initialState?: Partial<WorkspaceContextStore>,
    options?: { disablePersistenceForStorybook?: boolean },
  ) => StoreApi<WorkspaceContextStore>;
}): React.JSX.Element {
  const { children, initialState, workspaceStoreCreator, disablePersistenceForStorybook } = props;

  const [store] = useState(() =>
    // store 必须在组件生命周期内保持稳定，否则所有 useStore 订阅都会被重建。
    workspaceStoreCreator
      ? workspaceStoreCreator(initialState, { disablePersistenceForStorybook })
      : createWorkspaceContextStore(initialState, { disablePersistenceForStorybook }),
  );

  return <WorkspaceContext.Provider value={store}>{children}</WorkspaceContext.Provider>;
}
