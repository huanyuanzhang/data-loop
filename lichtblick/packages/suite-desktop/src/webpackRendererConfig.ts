// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

// 本文件实现 webpackRendererConfig 相关能力，是当前目录中的具体模块实现。

import ReactRefreshPlugin from "@pmmmwh/react-refresh-webpack-plugin";
import CopyPlugin from "copy-webpack-plugin";
import { EsbuildPlugin } from "esbuild-loader";
import HtmlWebpackPlugin from "html-webpack-plugin";
import path from "path";
import { Configuration, WebpackPluginInstance } from "webpack";

import type { WebpackArgv } from "@lichtblick/suite-base/WebpackArgv";
import { makeConfig } from "@lichtblick/suite-base/webpack";
import * as palette from "@lichtblick/theme/src/palette";

import { WebpackConfigParams } from "./WebpackConfigParams";

export const webpackRendererConfig =
  (params: WebpackConfigParams) =>
  (env: unknown, argv: WebpackArgv): Configuration => {
    const isDev = argv.mode === "development";
    const isServe = argv.env?.WEBPACK_SERVE ?? false;

    const allowUnusedVariables = isDev;

    const plugins: WebpackPluginInstance[] = [];

    if (isServe) {
      plugins.push(new ReactRefreshPlugin());
    }

    const appWebpackConfig = makeConfig(env, argv, {
      allowUnusedVariables,
      version: params.packageJson.version,
    });

    const config: Configuration = {
      ...appWebpackConfig,

      // force web target instead of electron-render
      // Fixes "require is not defined" errors if nodeIntegration is off
      // https://gist.github.com/msafi/d1b8571aa921feaaa0f893ab24bb727b
      target: "web",
      context: params.rendererContext,
      entry: params.rendererEntrypoint,
      devtool: isDev ? "eval-cheap-module-source-map" : params.prodSourceMap,

      output: {
        publicPath: isServe ? "/renderer/" : "",
        path: path.join(params.outputPath, "renderer"),
      },

      optimization: {
        removeAvailableModules: true,
        minimizer: [
          new EsbuildPlugin({
            target: "es2022",
            minify: true,
          }),
        ],
      },

      plugins: [
        ...plugins,
        ...(appWebpackConfig.plugins ?? []),
        new CopyPlugin({
          patterns: [
            {
              from: path.resolve(__dirname, "../../suite-web/public/autodrive-layouts.json"),
              to: path.join(params.outputPath, "renderer", "autodrive-layouts.json"),
            },
            {
              // @deprecated 仅复制遗留 DB3 自定义消息定义；不得作为新消息兼容的发布产物。
              from: path.resolve(__dirname, "../../suite-web/public/custom-ros2-msgs.json"),
              to: path.join(params.outputPath, "renderer", "custom-ros2-msgs.json"),
            },
          ],
        }),
        new HtmlWebpackPlugin({
          templateContent: `
  <!doctype html>
  <html>
    <head><meta charset="utf-8"></head>
    <script>
      global = globalThis;
    </script>
    <style>
      html, body {
        background-color: ${palette.light.background?.default};
        color: ${palette.light.text?.primary};
      }
      @media (prefers-color-scheme: dark) {
        html, body {
          background-color: ${palette.dark.background?.default};
          color: ${palette.dark.text?.primary};
        }
      }
    </style>
    <body>
      <div id="root"></div>
    </body>
  </html>
  `,
        }),
      ],
    };

    return config;
  };
