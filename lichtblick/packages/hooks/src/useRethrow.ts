// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件封装一段可复用的 Hook 逻辑，统一处理当前能力域的状态读取、副作用或订阅行为。

import { useCallback, useState } from "react";

type Fn<A extends unknown[], R> = (...args: A) => R;

/**
 * React error boundaries do not catch errors from user event handlers (clicks, etc).
 * This hook wraps a function which may throw, and re-throws the error within a render context.
 * This allows react error boundaries to capture the error.
 *
 * see: https://github.com/facebook/react/issues/11409
 * @param fn function to wrap in a try/catch
 * @returns wrapped fn with the same signature as fn
 */
export default function useRethrow<Args extends unknown[], Ret>(
  fn: Fn<Args, Ret>,
): Fn<Args, Ret | void> {
  const [, setError] = useState(undefined);
  return useCallback(
    (...args: Args): Ret | void => {
      try {
        return fn(...args);
      } catch (err: unknown) {
        // throwing within a setError happens within a react render context
        setError(() => {
          throw err;
        });
      }
    },
    [fn],
  );
}
