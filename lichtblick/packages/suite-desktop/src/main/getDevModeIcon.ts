// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件位于主进程侧，负责窗口、生命周期、系统事件或平台级协调逻辑。

import { NativeImage, nativeImage } from "electron";
import fs from "fs";
import path from "path";

/** The application icon used by the Electron process. */
export default function getDevModeIcon(): NativeImage | undefined {
  try {
    const iconPath = [
      path.join(process.resourcesPath, "icon/logo-desktop.png"),
      path.resolve(__dirname, "../../resources/icon/logo-desktop.png"),
      path.resolve(__dirname, "../../../packages/suite-desktop/resources/icon/logo-desktop.png"),
    ].find((candidate) => fs.existsSync(candidate));

    if (!iconPath) {
      return undefined;
    }

    const icon = nativeImage.createFromPath(iconPath);
    return icon.isEmpty() ? undefined : icon;
  } catch (error) {
    console.error("Unable to create dev mode icon", error);
    return undefined;
  }
}
