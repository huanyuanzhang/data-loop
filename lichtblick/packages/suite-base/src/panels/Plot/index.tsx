// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/
//
// This file incorporates work covered by the following copyright and
// permission notice:
//
//   Copyright 2018-2021 Cruise LLC
//
//   This source code is licensed under the Apache License, Version 2.0,
//   found at http://www.apache.org/licenses/LICENSE-2.0
//   You may not use this file except in compliance with the License.

import Panel from "@lichtblick/suite-base/components/Panel";

import Plot from "./Plot";
import { DEFAULT_PLOT_CONFIG } from "./constants";

// Plot 面板适配器只负责把 React 组件注册到面板系统，并挂上默认配置。
export default Panel(
  Object.assign(Plot, {
    panelType: "Plot",
    defaultConfig: DEFAULT_PLOT_CONFIG,
  }),
);
