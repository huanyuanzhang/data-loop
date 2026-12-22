// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { createContext, useMemo } from "react";

import { DraggedMessagePath } from "@lichtblick/suite-base/components/PanelExtensionAdapter";

type MessagePathSelectionContext = {
  getSelectedItems: () => DraggedMessagePath[];
};

/** MessagePathSelectionContextInternal 组件 */
export const MessagePathSelectionContextInternal = createContext<
  MessagePathSelectionContext | undefined
>(undefined);

/**
 * 为拖拽多个 message path 提供统一读取入口，避免各面板各自维护选择状态。
 */
export function MessagePathSelectionProvider(
  props: React.PropsWithChildren<{
    getSelectedItems: () => DraggedMessagePath[];
  }>,
): React.JSX.Element {
  const value = useMemo(
    // 仅暴露只读 getter，实际选中状态仍由外层拖拽源维护。
    () => ({ getSelectedItems: props.getSelectedItems }),
    [props.getSelectedItems],
  );

  return (
    <MessagePathSelectionContextInternal.Provider value={value}>
      {props.children}
    </MessagePathSelectionContextInternal.Provider>
  );
}
