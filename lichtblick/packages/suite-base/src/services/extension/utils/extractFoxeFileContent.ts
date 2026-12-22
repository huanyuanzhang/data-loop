// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import JSZip from "jszip";

import { ALLOWED_FILES } from "@lichtblick/suite-base/services/extension/types";

/** 默认导出 async */
export default async function extractFoxeFileContent(
  zip: JSZip,
  file: ALLOWED_FILES,
): Promise<string | undefined> {
  const fileEntry = zip.file(file);
  if (!fileEntry) {
    return undefined;
  }
  return await fileEntry.async("string");
}
