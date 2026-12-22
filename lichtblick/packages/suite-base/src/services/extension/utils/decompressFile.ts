// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件承载不适合放进组件的服务层逻辑，负责当前能力域的副作用、适配或同步行为。

import JSZip from "jszip";

/** 默认导出 async */
export default async function decompressFile(foxeFileData: Uint8Array): Promise<JSZip> {
  const zip = new JSZip();
  return await zip.loadAsync(foxeFileData);
}
