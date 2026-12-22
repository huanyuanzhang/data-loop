// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件负责主题变量、样式规则或视觉系统相关导出，确保界面外观保持一致。

import { PaletteOptions } from "@mui/material/styles";
import { CSSProperties } from "react";

declare module "@mui/material/styles" {
  interface Palette {
    name: string;
    appBar: {
      main: CSSProperties["color"];
      primary: CSSProperties["color"];
      text: CSSProperties["color"];
    };
  }
  interface PaletteOptions {
    name: string;
    appBar: {
      main: CSSProperties["color"];
      primary: CSSProperties["color"];
      text: CSSProperties["color"];
    };
  }
  interface TypeBackground {
    menu: CSSProperties["color"];
  }
}

// 车载高亮反光环境深色主题：提高对比度，确保在强光/反光环境下可读
const DARK_PAGE_BACKGROUND = "#202a33";
const DARK_PANEL_BACKGROUND = "#26343e";
const DARK_HEADER_BACKGROUND = "#2b3945";

export const dark: PaletteOptions = {
  name: "dark",
  mode: "dark",
  tonalOffset: 0.15,
  appBar: {
    main: DARK_HEADER_BACKGROUND,
    primary: "#949494",
    text: "#ffffff",
  },
  primary: { main: "#ff974f" },
  secondary: { main: "#c8c8c8" },
  error: { main: "#ff5e7a" },
  warning: { main: "#ffc107" },
  success: { main: "#a8d65e" },
  info: { main: "#40c9f0" },
  text: {
    primary: "#f0f0f3",
    secondary: "#c0bfc8",
  },
  divider: "#6b6b76",
  background: {
    default: DARK_PAGE_BACKGROUND,
    paper: DARK_PANEL_BACKGROUND,
    menu: DARK_HEADER_BACKGROUND,
  },
  grey: {
    50: "#0a0a0f",
    100: "#0f0f14",
    200: "#18181d",
    300: "#1e1e23",
    400: "#24242a",
    500: "#2a2a30",
    600: "#303038",
    700: "#383840",
    800: "#42424a",
    900: "#50505a",
    A100: "#2a2a32",
    A200: "#707580",
    A400: "#c0c4cc",
    A700: "#e0e3eb",
  },
};

export const light: PaletteOptions = {
  name: "light",
  mode: "light",
  tonalOffset: 0.22,
  appBar: {
    main: "#27272b",
    primary: "#404040",
    text: "#ffffff",
  },
  primary: { main: "#EF833A" },
  secondary: { main: "#404040" },
  error: { main: "#db3553" },
  warning: { main: "#eba800" },
  success: { main: "#107c10" },
  info: { main: "#1EA7FD" },
  background: {
    default: "#f4f4f5",
    paper: "#ffffff",
    menu: "#ffffff",
  },
  text: {
    primary: "#393939",
    secondary: "#6f6d79",
  },
  divider: "#D6d6d6",
  grey: {
    50: "#fafafa",
    100: "#f5f5f5",
    200: "#eeeeee",
    300: "#e0e0e0",
    400: "#bdbdbd",
    500: "#9e9e9e",
    600: "#757575",
    700: "#616161",
    800: "#424242",
    900: "#212121",
    A100: "#d5d5d5",
    A200: "#aaaaaa",
    A400: "#616161",
    A700: "#303030",
  },
};
