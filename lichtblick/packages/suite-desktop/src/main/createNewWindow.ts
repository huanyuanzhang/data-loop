// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import Logger from "@lichtblick/log";

import StudioWindow from "./StudioWindow";
import { isFileToOpen } from "./fileUtils";
import { getFilesToOpen } from "./getFilesToOpen";
import injectFilesToOpen from "./injectFilesToOpen";

const log = Logger.getLogger(__filename);

// 中文说明：桌面端二开实例时，新窗口需要同时接住 deep link 和待打开的本地文件。
export const createNewWindow = (argv: string[]): void => {
  const deepLinks = argv.slice(1).filter((arg) => arg.startsWith("lichtblick://"));

  const files = argv
    .slice(1)
    .filter((arg) => !arg.startsWith("--")) // Filter out flags
    .filter((arg) => !arg.startsWith("lichtblick://")) // Filter out deep links
    .filter((arg) => isFileToOpen(arg));

  log.debug("Files extracted from second instance:", files);

  const newWindow = new StudioWindow(deepLinks);

  const filesToOpen = getFilesToOpen(argv);

  // 必须等 renderer 完成首屏加载后再注入文件，否则 DevTools debugger 通道可能尚未就绪。
  // Wait for the window to be ready before injecting files
  newWindow.getBrowserWindow().webContents.once("did-finish-load", async () => {
    if (filesToOpen.length > 0) {
      log.debug("Injecting files into new window:", filesToOpen);
      await injectFilesToOpen(newWindow.getBrowserWindow().webContents.debugger, filesToOpen);
    }
  });

  newWindow.load();
};
