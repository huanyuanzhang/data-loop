// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import { DraggedMessagePath } from "@lichtblick/suite-base/components/PanelExtensionAdapter";

/** MessagePathDragParams 参数类型 */
export type MessagePathDragParams = {
  /**
   * item represented by 组件 that is using `useMessagePathDrag`. If no items are
   * selected and drag begins on this 组件, this will be used as drag item.
   */
  item: DraggedMessagePath;
  /**
   * 是否this item is currently selected.
   */
  selected: boolean;
};
