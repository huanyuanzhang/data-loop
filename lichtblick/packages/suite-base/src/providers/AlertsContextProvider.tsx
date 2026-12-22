// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件负责装配当前能力域的状态与动作，并把它们注入到下游 React 组件树。

import { Immutable } from "immer";
import * as _ from "lodash-es";
import { ReactNode, useState } from "react";
import { StoreApi, create } from "zustand";

import {
  AlertsContext,
  AlertsContextStore,
  SessionAlert,
} from "@lichtblick/suite-base/context/AlertsContext";

function createAlertsStore(): StoreApi<AlertsContextStore> {
  return create<AlertsContextStore>((set, get) => {
    return {
      alerts: [],
      actions: {
        clearAlert: (tag: string) => {
          set({
            alerts: get().alerts.filter((al) => al.tag !== tag),
          });
        },
        setAlert: (tag: string, alert: Immutable<SessionAlert>) => {
          const newAlert = { tag, ...alert };
          const alerts = get().alerts;
          const existing = alerts.find((al) => al.tag === tag);
          if (existing && _.isEqual(existing, newAlert)) {
            return;
          }

          set({ alerts: [newAlert, ...alerts.filter((al) => al.tag !== tag)] });
        },
      },
    };
  });
}

/** 默认导出 - AlertsContextProvider 函数 */
export default function AlertsContextProvider({
  children,
}: {
  children?: ReactNode;
}): React.JSX.Element {
  const [store] = useState(createAlertsStore);
  return <AlertsContext.Provider value={store}>{children}</AlertsContext.Provider>;
}
