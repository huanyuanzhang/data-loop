// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

import isDesktopApp from "@lichtblick/suite-base/util/isDesktopApp";

// Global variable injected by webpack DefinePlugin (see packages/suite-base/webpack.ts
// and src/typings/webpack-defines.d.ts). Used as the documentation-site fallback
// for environments without an http(s) origin outside the packaged Electron app.
declare const LICHTBLICK_DOCS_URL: string | undefined;

const LOCAL_DESKTOP_DOCUMENTATION_LINK = "lichtblick-help://help/help/";

/**
 * 在线文档站地址。
 *
 * - Web 端（http/https）：同域 `/help/` 子路径（Nginx 将 Rspress 产物映射到 `/data/help/`）。
 * - 打包后的 Electron：使用安装包内置的 `lichtblick-help://help/help/`。
 * - 其他环境：回退到构建时注入的 `LICHTBLICK_DOCS_URL`，未注入时保留原官网地址。
 */
function resolveDocumentationLink(): string {
  if (typeof location !== "undefined" && /^https?:$/.test(location.protocol)) {
    return new URL("/help/", location.origin).href;
  }
  if (isDesktopApp()) {
    return LOCAL_DESKTOP_DOCUMENTATION_LINK;
  }
  return LICHTBLICK_DOCS_URL ?? "https://lichtblick-suite.github.io/docs/";
}

/** LICHTBLICK_DOCUMENTATION_LINK 组件 */
export const LICHTBLICK_DOCUMENTATION_LINK = resolveDocumentationLink();
