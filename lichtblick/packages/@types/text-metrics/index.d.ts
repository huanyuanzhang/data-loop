// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件为相关第三方能力补充本地类型声明，避免业务代码依赖不完整的外部 typings。

declare module "text-metrics" {
  export type Options = {
    multiline?: boolean;
  };

  export type Overrides = {
    fontFamily?: string;
    fontSize?: string;
    fontWeight?: number;
    lineHeight?: string;
    width?: number;
  };

  export class TextMeasure {
    public width(text?: string, options?: Options, overrides?: Overrides): number;
    public height(text: string): number;
    public lines(text: string): string[];
    public maxFontSize(text: string): string;
  }

  function init(el?: Element | Overrides, overrides?: Overrides): TextMeasure;

  export const init;
}
