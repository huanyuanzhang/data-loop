// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件位于 preload 层，负责在保证边界可控的前提下向渲染进程暴露平台能力。

export type ExtensionPackageJson = {
  name: string;
  version: string;
  main: string;
  publisher?: string;
};

export type PackageName = {
  name: string;
  namespace?: string;
};
