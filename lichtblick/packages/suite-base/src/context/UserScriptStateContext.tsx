// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { createContext, useState } from "react";
import { StoreApi, createStore, useStore } from "zustand";

import { useGuaranteedContext } from "@lichtblick/hooks";
import { generateEmptyTypesLib } from "@lichtblick/suite-base/players/UserScriptPlayer/transformerWorker/generateTypesLib";
import { ros_lib_dts } from "@lichtblick/suite-base/players/UserScriptPlayer/transformerWorker/typescript/ros";
import { Diagnostic, UserScriptLog } from "@lichtblick/suite-base/players/UserScriptPlayer/types";

type UserScriptState = {
  rosLib: string;
  typesLib: string;
  scriptStates: {
    [scriptId: string]: {
      diagnostics: readonly Diagnostic[];
      logs: readonly UserScriptLog[];
    };
  };
};

/** UserScriptStore 类型 */
export type UserScriptStore = {
  state: UserScriptState;
  actions: {
    setUserScriptDiagnostics: (scriptId: string, diagnostics: readonly Diagnostic[]) => void;
    addUserScriptLogs: (scriptId: string, logs: readonly UserScriptLog[]) => void;
    clearUserScriptLogs: (scriptId: string) => void;
    setUserScriptRosLib: (rosLib: string) => void;
    setUserScriptTypesLib: (lib: string) => void;
  };
};

const UserScriptStateContext = createContext<StoreApi<UserScriptStore> | undefined>(undefined);
UserScriptStateContext.displayName = "UserScriptStateContext";

function create() {
  return createStore<UserScriptStore>((set) => {
    return {
      state: {
        rosLib: ros_lib_dts,
        typesLib: generateEmptyTypesLib(),
        scriptStates: {},
      },
      actions: {
        setUserScriptDiagnostics: (scriptId: string, diagnostics: readonly Diagnostic[]) => {
          set((prevState) => ({
            state: {
              ...prevState.state,
              scriptStates: {
                ...prevState.state.scriptStates,
                [scriptId]: {
                  logs: [],
                  ...prevState.state.scriptStates[scriptId],
                  diagnostics, // replace diagnostics
                },
              },
            },
          }));
        },
        addUserScriptLogs(scriptId: string, logs: readonly UserScriptLog[]) {
          set((prevState) => ({
            state: {
              ...prevState.state,
              scriptStates: {
                ...prevState.state.scriptStates,
                [scriptId]: {
                  diagnostics: [],
                  ...prevState.state.scriptStates[scriptId],
                  logs: (prevState.state.scriptStates[scriptId]?.logs ?? []).concat(logs), // add logs
                },
              },
            },
          }));
        },
        clearUserScriptLogs(scriptId: string) {
          set((prevState) => ({
            state: {
              ...prevState.state,
              scriptStates: {
                ...prevState.state.scriptStates,
                [scriptId]: {
                  diagnostics: [],
                  ...prevState.state.scriptStates[scriptId],
                  logs: [], // clear logs
                },
              },
            },
          }));
        },
        setUserScriptRosLib(rosLib: string) {
          set((prevState) => ({ state: { ...prevState.state, rosLib } }));
        },
        setUserScriptTypesLib(typesLib: string) {
          set((prevState) => ({ state: { ...prevState.state, typesLib } }));
        },
      },
    };
  });
}

/** UserScriptStateProvider React 组件 */
export function UserScriptStateProvider({ children }: React.PropsWithChildren): React.JSX.Element {
  const [value] = useState(() => create());

  return (
    <UserScriptStateContext.Provider value={value}>{children}</UserScriptStateContext.Provider>
  );
}

/** React Hook，用于管理状态 */
export function useUserScriptState<T>(selector: (arg: UserScriptStore) => T): T {
  const store = useGuaranteedContext(UserScriptStateContext, "UserScriptStateContext");
  return useStore(store, selector);
}
