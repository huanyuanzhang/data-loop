// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件定义或承载当前能力域的共享上下文契约，供上游 Provider 和下游消费者协作。

import { createContext } from "react";

/** NativeWindowEvent 类型 */
export type NativeWindowEvent = "enter-full-screen" | "leave-full-screen";

type Handler = () => void;
/** INativeWindow 类型 */
export interface INativeWindow {
  /** https://www.electronjs.org/docs/tutorial/represented-file */
  setRepresentedFilename(filename: string | undefined): Promise<void>;

  on(name: NativeWindowEvent, handler: Handler): void;
}

const NativeWindowContext = createContext<INativeWindow | undefined>(undefined);
NativeWindowContext.displayName = "NativeWindowContext";

/** 默认导出 NativeWindowContext */
export default NativeWindowContext;
