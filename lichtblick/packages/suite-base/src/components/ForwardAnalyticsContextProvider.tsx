// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { useContext, useEffect, useLayoutEffect, useState } from "react";
import { StoreApi, createStore, useStore } from "zustand";

import { useMustNotChange } from "@lichtblick/hooks";
import AnalyticsContext from "@lichtblick/suite-base/context/AnalyticsContext";
import IAnalytics from "@lichtblick/suite-base/services/IAnalytics";

/** ForwardedAnalytics 类型 */
export type ForwardedAnalytics = StoreApi<{ value: IAnalytics }>;

/**
 * 返回store for forwarding given context's value, which can be passed to
 * `ForwardAnalyticsContextProvider`.
 */
export function useForwardAnalytics(): ForwardedAnalytics {
  const value = useContext(AnalyticsContext);
  const [store] = useState(() => createStore(() => ({ value })));
  useLayoutEffect(() => {
    store.setState({ value });
  }, [store, value]);
  return store;
}

/**
 * Forwards React context values for analytics between separate React trees. This is used for
 * exposing Studio internal analytics context to internal extension panels, which are in their
 * own React trees and otherwise can't access context values from rest of Studio.
 *
 * This 组件 should be rendered in destination tree, with `forwardedAnalytics` prop
 * constructed from `useForwardAnalytics()` hook rendered in source tree.
 */
export function ForwardAnalyticsContextProvider({
  /** 上下文 to forward. Should be return value from useForwardAnalytics in outer tree. */
  forwardedAnalytics,
  children,
}: React.PropsWithChildren<{ forwardedAnalytics: ForwardedAnalytics }>): React.JSX.Element {
  useMustNotChange(forwardedAnalytics);
  const [store] = useState(() =>
    createStore(() => ({ value: forwardedAnalytics.getState().value })),
  );
  useEffect(() => {
    const unsubscribe = forwardedAnalytics.subscribe(() => {
      store.setState({ value: forwardedAnalytics.getState().value });
    });
    return unsubscribe;
  }, [forwardedAnalytics, store]);
  const { value } = useStore(store);
  return <AnalyticsContext.Provider value={value}>{children}</AnalyticsContext.Provider>;
}
