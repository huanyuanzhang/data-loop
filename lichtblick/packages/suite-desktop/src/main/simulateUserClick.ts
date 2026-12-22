// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件位于主进程侧，负责窗口、生命周期、系统事件或平台级协调逻辑。

import { BrowserWindow } from "electron";

import delay from "@lichtblick/suite-base/src/util/delay";

// <input> elements can only be opened on user interaction
// This fakes a uesr interaction which allows us to invoke input.click() in renderer threads
export async function simulateUserClick(win: BrowserWindow): Promise<void> {
  win.webContents.sendInputEvent({
    type: "mouseDown",
    x: -1,
    y: -1,
  });
  win.webContents.sendInputEvent({
    type: "mouseUp",
    x: -1,
    y: -1,
  });
  await delay(10);
}
