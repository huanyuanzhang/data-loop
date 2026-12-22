// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件负责装配当前能力域的状态与动作，并把它们注入到下游 React 组件树。

import { MutableRefObject, useCallback } from "react";

import {
  ICurrentLayout,
  LayoutState,
  UpdatePanelState,
} from "@lichtblick/suite-base/context/CurrentLayoutContext";

type UseUpdateSharedPanelStateReturn = {
  updateSharedPanelState: UpdatePanelState;
};

const useUpdateSharedPanelState = (
  layoutStateRef: MutableRefObject<Readonly<LayoutState>>,
  setLayoutState: (state: LayoutState) => void,
): UseUpdateSharedPanelStateReturn => {
  const updateSharedPanelState = useCallback<ICurrentLayout["actions"]["updateSharedPanelState"]>(
    (type, newSharedState) => {
      if (layoutStateRef.current.selectedLayout?.data == undefined) {
        return;
      }

      setLayoutState({
        ...layoutStateRef.current,
        sharedPanelState: { ...layoutStateRef.current.sharedPanelState, [type]: newSharedState },
      });
    },
    [setLayoutState, layoutStateRef],
  );
  return { updateSharedPanelState };
};

/** 默认导出 useUpdateSharedPanelState */
export default useUpdateSharedPanelState;
