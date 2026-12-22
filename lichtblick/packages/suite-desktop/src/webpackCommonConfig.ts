// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// 本文件实现 webpackCommonConfig 相关能力，是当前目录中的具体模块实现。

import dotenv from "dotenv";
import { EsbuildPlugin } from "esbuild-loader";
import ForkTsCheckerWebpackPlugin from "fork-ts-checker-webpack-plugin";
import path from "path";
import { DefinePlugin, Configuration } from "webpack";

import { WebpackConfigParams } from "./WebpackConfigParams";

const appEnv = process.env.APP_ENV || "development";
dotenv.config({ path: path.resolve(__dirname, `../../../.env.${appEnv}`) });

export function createCommonWebpackConfig(
  params: WebpackConfigParams,
  { isDev }: { isDev: boolean },
): Partial<Configuration> {
  return {
    devtool: isDev ? "eval-cheap-module-source-map" : params.prodSourceMap,

    module: {
      rules: [
        {
          test: /\.tsx?$/,
          exclude: /node_modules/,
          use: {
            loader: "ts-loader",
            options: {
              transpileOnly: true,
              // https://github.com/TypeStrong/ts-loader#onlycompilebundledfiles
              // avoid looking at files which are not part of the bundle
              onlyCompileBundledFiles: true,
              projectReferences: true,
            },
          },
        },
      ],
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
      new DefinePlugin({
        // Should match webpack-defines.d.ts
        ReactNull: null, // eslint-disable-line no-restricted-syntax
        LICHTBLICK_PRODUCT_NAME: JSON.stringify(params.packageJson.productName),
        LICHTBLICK_PRODUCT_VERSION: JSON.stringify(params.packageJson.version),
        LICHTBLICK_PRODUCT_HOMEPAGE: JSON.stringify(params.packageJson.homepage),
        LICHTBLICK_SUITE_VERSION: JSON.stringify(params.packageJson.version),
        API_URL: process.env.API_URL ? JSON.stringify(process.env.API_URL) : undefined,
        DEV_WORKSPACE: process.env.DEV_WORKSPACE
          ? JSON.stringify(process.env.DEV_WORKSPACE)
          : undefined,
        DATA_VISUAL_API_URL: process.env.DATA_VISUAL_API_URL
          ? JSON.stringify(process.env.DATA_VISUAL_API_URL)
          : undefined,
        USER_API_URL: process.env.USER_API_URL
          ? JSON.stringify(process.env.USER_API_URL)
          : undefined,
        OPEN_LOGIN_DOMAIN: process.env.OPEN_LOGIN_DOMAIN
          ? JSON.stringify(process.env.OPEN_LOGIN_DOMAIN)
          : undefined,
        APP_CODE: process.env.APP_CODE
          ? JSON.stringify(process.env.APP_CODE)
          : undefined,
        POOL_CODE: process.env.POOL_CODE
          ? JSON.stringify(process.env.POOL_CODE)
          : undefined,
      }),
      new ForkTsCheckerWebpackPlugin(),
    ],

    resolve: {
      extensions: [".js", ".ts", ".tsx", ".json"],
    },
  };
}
