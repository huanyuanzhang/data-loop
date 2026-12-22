// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件实现 types 相关能力，是当前目录中的具体模块实现。

import { CameraModelBuilder } from "@lichtblick/suite";

export type CameraModelsMap = Map<
  string,
  { extensionId: string; modelBuilder: CameraModelBuilder }
>;
