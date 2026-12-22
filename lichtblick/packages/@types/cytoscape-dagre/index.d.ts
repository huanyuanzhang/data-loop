// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件为相关第三方能力补充本地类型声明，避免业务代码依赖不完整的外部 typings。

import cytoscape from "cytoscape";

declare module "cytoscape-dagre" {
  const CytoscapeDagre: cytoscape.Ext;
  export default CytoscapeDagre;
}
