// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import type { OsContext } from "@lichtblick/suite-base/OsContext";

type GlobalWithCtx = typeof global & {
  ctxbridge?: OsContext;
};

/** 渲染进程里访问 bridge 能力的全局单例入口。 */
const OsContextSingleton = (global as GlobalWithCtx).ctxbridge;
/** 默认导出 OsContextSingleton */
export default OsContextSingleton;
