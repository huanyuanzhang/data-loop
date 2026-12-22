// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import { LayoutInfo } from "@lichtblick/suite-base/types/layouts";

/**
 * LayoutLoader is object used by lichtblick to load local layouts.
 */
export interface LayoutLoader {
  readonly namespace: "local";

  fetchLayouts: () => Promise<LayoutInfo[]>;
}
