// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * 中文说明：在 `useLayoutEffect` 阶段同步维护 mounted 状态，适合和布局读写逻辑配合使用。
 *
 * Registers and unregisters mounted state during useLayoutEffect instead of useEffect.
 *
 * If you're using useLayoutEffect in your component and want to track your component's
 * mounted state you need to use this instead of useMountedState.
 */
export function useSynchronousMountedState(): () => boolean {
  const mountedRef = useRef<boolean>(false);
  // 返回稳定 getter，避免调用方因为闭包变化而重复绑定。
  const get = useCallback(() => {
    return mountedRef.current;
  }, []);

  useLayoutEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  return get;
}
