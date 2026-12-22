// SPDX-FileCopyrightText: Copyright (C) 2023-2026 Bayerische Motoren Werke Aktiengesellschaft (BMW AG)<lichtblick@bmwgroup.com>
// SPDX-License-Identifier: MPL-2.0

// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import fs from "fs";
import type { IncomingMessage, ServerResponse } from "http";
import dotenv from "dotenv";
import { EsbuildPlugin } from "esbuild-loader";
import ForkTsCheckerWebpackPlugin from "fork-ts-checker-webpack-plugin";
import MonacoWebpackPlugin from "monaco-editor-webpack-plugin";
import path from "path";
import ReactRefreshTypescript from "react-refresh-typescript";
import ts from "typescript";
import webpack, { Configuration } from "webpack";

import { createTssReactNameTransformer } from "@lichtblick/typescript-transformers";

import { WebpackArgv } from "./WebpackArgv";

// Load environment variables from .env.{APP_ENV}
const appEnv = process.env.APP_ENV || "development";
dotenv.config({ path: path.resolve(__dirname, `../../.env.${appEnv}`) });

console.log(`[env] APP_ENV=${appEnv}`);
console.log(`[env] OPEN_LOGIN_DOMAIN=${process.env.OPEN_LOGIN_DOMAIN}`);
console.log(`[env] DATA_VISUAL_API_URL=${process.env.DATA_VISUAL_API_URL}`);
console.log(`[env] USER_API_URL=${process.env.USER_API_URL}`);

type Options = {
  // During hot reloading and development it is useful to comment out code while iterating.
  // We ignore errors from unused locals to avoid having to also comment
  // those out while iterating.
  allowUnusedVariables?: boolean;
  /** Specify the app version. */
  version: string;
  /** Specify the path to the tsconfig.json file for ForkTsCheckerWebpackPlugin. If unset, the plugin defaults to finding the config file in the webpack `context` directory. */
  tsconfigPath?: string;
};

function buildEnvVars(): Record<string, string | undefined> {
  return {
    "process.env.DEV_WORKSPACE": JSON.stringify(process.env.DEV_WORKSPACE),
  };
}

// 中文说明：dev server 中间件，把已构建的帮助中心站点（docs-site/doc_build）挂到 /help/，
// 行为对齐生产 nginx 的 try_files（$uri -> $uri.html -> $uri/index.html -> 404.html），
// 让应用内「帮助 -> 文档」入口在本地开发时可用。需先运行 `yarn docs:build`。
function helpDocsContentType(file: string): string {
  const ext = path.extname(file).toLowerCase();
  switch (ext) {
    case ".html":
      return "text/html; charset=utf-8";
    case ".js":
    case ".mjs":
      return "text/javascript; charset=utf-8";
    case ".css":
      return "text/css; charset=utf-8";
    case ".json":
      return "application/json";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".gif":
      return "image/gif";
    case ".webp":
      return "image/webp";
    case ".ico":
      return "image/x-icon";
    case ".mp4":
      return "video/mp4";
    case ".woff":
      return "font/woff";
    case ".woff2":
      return "font/woff2";
    default:
      return "application/octet-stream";
  }
}

export function createHelpDocsMiddleware(docsRoot?: string) {
  const root = docsRoot ?? path.resolve(__dirname, "..", "..", "docs-site", "doc_build");
  return (req: IncomingMessage, res: ServerResponse): void => {
    const rawUrl = (req.url ?? "/").split("?")[0]?.split("#")[0] ?? "/";
    let rel: string;
    try {
      rel = decodeURIComponent(rawUrl).replace(/^\/+/, "");
    } catch {
      res.statusCode = 400;
      res.end("Bad request");
      return;
    }
    const resolveIn = (candidate: string): string | undefined => {
      const full = path.resolve(root, candidate);
      return full === root || full.startsWith(root + path.sep) ? full : undefined;
    };
    const candidates =
      rel === "" || rel === "index"
        ? ["index.html"]
        : [rel, `${rel}.html`, path.posix.join(rel, "index.html")];
    for (const candidate of candidates) {
      const full = resolveIn(candidate);
      if (full && fs.existsSync(full) && fs.statSync(full).isFile()) {
        const stat = fs.statSync(full);
        res.setHeader("Content-Type", helpDocsContentType(full));
        res.setHeader("Accept-Ranges", "bytes");
        const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ""));
        if (req.headers.range && range && (range[1] || range[2])) {
          const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
          const end = range[1] && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
          if (start > end || start >= stat.size) {
            res.statusCode = 416;
            res.setHeader("Content-Range", `bytes */${stat.size}`);
            res.end();
            return;
          }
          res.statusCode = 206;
          res.setHeader("Content-Range", `bytes ${start}-${end}/${stat.size}`);
          res.setHeader("Content-Length", String(end - start + 1));
          fs.createReadStream(full, { start, end }).pipe(res);
          return;
        }
        res.setHeader("Content-Length", String(stat.size));
        fs.createReadStream(full).pipe(res);
        return;
      }
    }
    res.statusCode = 404;
    const notFound = resolveIn("404.html");
    if (notFound && fs.existsSync(notFound)) {
      res.setHeader("Content-Type", helpDocsContentType(notFound));
      fs.createReadStream(notFound).pipe(res);
    } else {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Documentation site not built for this route. Run: yarn docs:build");
    }
  };
}

// Create a partial webpack configuration required to build app using webpack.
// Returns a webpack configuration containing resolve, module, plugins, and node fields.
export function makeConfig(
  _: unknown,
  argv: WebpackArgv,
  options: Options,
): Pick<
  Configuration,
  "resolve" | "module" | "optimization" | "plugins" | "node" | "ignoreWarnings"
> {
  const isDev = argv.mode === "development";
  const isServe = argv.env?.WEBPACK_SERVE ?? false;

  const { allowUnusedVariables = isDev && isServe, version, tsconfigPath } = options;

  return {
    resolve: {
      extensions: [".js", ".ts", ".jsx", ".tsx"],
      alias: {
        "@lichtblick/suite-base": path.resolve(__dirname, "src"),
      },
      fallback: {
        path: require.resolve("path-browserify"),
        stream: require.resolve("readable-stream"),
        assert: false,
        zlib: require.resolve("browserify-zlib"),
        crypto: require.resolve("crypto-browserify"),
        vm: require.resolve("vm-browserify"),

        // TypeScript tries to use this when running in node
        perf_hooks: false,
        // Yarn patches these imports into TypeScript for PnP support
        // https://github.com/microsoft/TypeScript/pull/35206
        // https://github.com/yarnpkg/berry/pull/2889#issuecomment-849905154
        module: false,

        // These are optional for react-mosaic-component
        "@blueprintjs/core": false,
        "@blueprintjs/icons": false,
        domain: false,

        // don't inject these things into our web build
        fs: false,
        pnpapi: false,

        // punycode is a dependency for some older webpack v4 browser libs
        // It adds unecessary bloat to the build so we make sure it isn't included
        punycode: false,

        // Workaround for https://github.com/react-dnd/react-dnd/issues/3423
        "react/jsx-runtime": "react/jsx-runtime.js",
        "react/jsx-dev-runtime": "react/jsx-dev-runtime.js",
      },
    },
    module: {
      rules: [
        // The official loader emits a source map with an empty source in webpack-dev-server;
        // React Refresh rejects it. Production builds still use the transform.
        ...(isServe
          ? []
          : [
              {
                // Rewrite Fluent UI barrel imports to atomic per-icon imports before TypeScript
                // and other loaders run. This rule intentionally includes node_modules because
                // the official loader also transforms icon imports inside dependencies.
                test: /\.[mc]?[jt]sx?$/,
                enforce: "pre" as const,
                use: ["@fluentui/react-icons-atomic-webpack-loader"],
              },
            ]),
        // Add support for native node modules
        {
          test: /\.node$/,
          use: "node-loader",
        },
        {
          test: /\.wasm$/,
          type: "asset/resource",
        },
        {
          test: /\.tsx?$/,
          exclude: /node_modules/,
          resourceQuery: { not: [/raw/] },
          use: [
            {
              loader: "ts-loader", // foxglove-depcheck-used: ts-loader
              options: {
                transpileOnly: true,
                // https://github.com/TypeStrong/ts-loader#onlycompilebundledfiles
                // avoid looking at files which are not part of the bundle
                onlyCompileBundledFiles: true,
                projectReferences: true,
                // Note: configFile should not be overridden, it needs to differ between web,
                // desktop, etc. so that files specific to each build (not just shared files) are
                // also type-checked. The default behavior is to find it from the webpack `context`
                // directory.
                compilerOptions: {
                  sourceMap: true,
                  jsx: isDev ? "react-jsxdev" : "react-jsx",
                },
                getCustomTransformers: (program: ts.Program) => ({
                  before: [
                    // only include refresh plugin when using webpack server
                    isServe && ReactRefreshTypescript(),
                    isDev && createTssReactNameTransformer(program),
                  ].filter(Boolean),
                }),
              },
            },
          ],
        },
        {
          // "?raw" imports are used to load the original un-modified source
          // https://webpack.js.org/guides/asset-modules/#replacing-inline-loader-syntax
          resourceQuery: /raw/,
          type: "asset/source",
        },
        { test: /\.(md|template)$/, type: "asset/source" },
        {
          test: /\.svg$/,
          loader: "@svgr/webpack", // foxglove-depcheck-used: @svgr/webpack
          options: {
            svgo: {
              plugins: [{ removeViewBox: false }, { removeDimensions: false }],
            },
          },
        },
        { test: /\.ne$/, loader: "nearley-loader" }, // foxglove-depcheck-used: nearley-loader
        {
          test: /\.(png|jpg|gif)$/i,
          type: "asset",
          parser: {
            dataUrlCondition: {
              maxSize: 8 * 1024, // 8kb
            },
          },
        },
        {
          test: /\.css$/,
          loader: "style-loader", // foxglove-depcheck-used: style-loader
          sideEffects: true,
        },
        {
          test: /\.css$/,
          loader: "css-loader", // foxglove-depcheck-used: css-loader
          options: { sourceMap: true },
        },
        {
          test: /\.css$/,
          loader: "esbuild-loader", // foxglove-depcheck-used: esbuild-loader
          options: { loader: "css", minify: !isDev },
        },
        { test: /\.woff2?$/, type: "asset/inline" },
        { test: /\.(glb|bag|ttf|bin)$/, type: "asset/resource" },
        {
          // TypeScript uses dynamic requires()s when running in node. We can disable these when we
          // bundle it for the renderer.
          // https://github.com/microsoft/TypeScript/issues/39436
          // Prettier's TS parser also bundles the same code: https://github.com/prettier/prettier/issues/11076
          test: /[\\/]node_modules[\\/]typescript[\\/]lib[\\/]typescript\.js$|[\\/]node_modules[\\/]prettier[\\/]plugins[\\/]typescript\.m?js$/,
          loader: "string-replace-loader", // foxglove-depcheck-used: string-replace-loader
          options: {
            multiple: [
              {
                search: /etwModule\s*=\s*require\(etwModulePath\);/,
                replace:
                  "throw new Error('[Foxglove] This module is not supported in the browser.');",
              },
              {
                search: `typescript-etw";r=require(i)`,
                replace: `typescript-etw";throw new Error('[Foxglove] This module is not supported in the browser.');`,
              },
              {
                search:
                  "return { module: require(modulePath), modulePath: modulePath, error: undefined };",
                replace:
                  "throw new Error('[Foxglove] This module is not supported in the browser.');",
              },
              {
                search: `return{module:require(n),modulePath:n,error:void 0}`,
                replace:
                  "throw new Error('[Foxglove] This module is not supported in the browser.');",
              },
              {
                search: `return { module:   require(modulePath), modulePath, error: void 0 };`,
                replace: `throw new Error('[Foxglove] This module is not supported in the browser.');`,
              },
              {
                search: `getModuleResolver=function(e){let t;try{t=require(e)}`,
                replace:
                  "getModuleResolver=function(e){let t;try{throw new Error('[Foxglove] This module is not supported in the browser.')}",
              },
            ],
          },
        },
      ],
    },
    optimization: {
      removeAvailableModules: true,

      // 中文说明：webpack 生产默认 `splitChunks.chunks: "async"`，只拆分异步 chunk，
      // 所有同步依赖都会堆进 entry（例如 main），导致入口过大且跨 chunk 无法复用。
      // 这里改为对所有 chunk 生效，并沿用 webpack 内置 cacheGroups（node_modules 走
      // `defaultVendors`，被多处引用的模块走 `default`），把 MUI/three/monaco 等共享依赖
      // 提取成独立 chunk，缩小入口体积并提升长期缓存命中率。
      // 注意：这里不给 cacheGroup 指定固定 `name`，否则会把异步加载的巨型依赖
      // （monaco、three）也并进首屏同步 chunk。
      splitChunks: {
        chunks: "all",
      },

      minimizer: [
        new EsbuildPlugin({
          target: "es2022",
          minify: true,
        }),
      ],
    },
    plugins: [
      new webpack.ProvidePlugin({
        // since we avoid "import React from 'react'" we shim here when used globally
        React: "react",
        // the buffer module exposes the Buffer class as a property
        Buffer: ["buffer", "Buffer"],
        process: ["@lichtblick/suite-base/util/process", "default"],
        setImmediate: ["@lichtblick/suite-base/util/setImmediate", "default"],
      }),
      new webpack.DefinePlugin({
        // Should match webpack-defines.d.ts
        ReactNull: null, // eslint-disable-line no-restricted-syntax
        LICHTBLICK_SUITE_VERSION: JSON.stringify(version),
        API_URL: JSON.stringify(process.env.API_URL),
        DEV_WORKSPACE: JSON.stringify(process.env.DEV_WORKSPACE),
        DATA_VISUAL_API_URL: JSON.stringify(process.env.DATA_VISUAL_API_URL),
        USER_API_URL: JSON.stringify(process.env.USER_API_URL),
        OPEN_LOGIN_DOMAIN: JSON.stringify(process.env.OPEN_LOGIN_DOMAIN),
        APP_CODE: JSON.stringify(process.env.APP_CODE),
        POOL_CODE: JSON.stringify(process.env.POOL_CODE),
        LICHTBLICK_DOCS_URL: JSON.stringify(process.env.LICHTBLICK_DOCS_URL),
        ...buildEnvVars(),
      }),
      // https://webpack.js.org/plugins/ignore-plugin/#example-of-ignoring-moment-locales
      new webpack.IgnorePlugin({
        resourceRegExp: /^\.[\\/]locale$/,
        contextRegExp: /moment$/,
      }),
      new MonacoWebpackPlugin({
        // available options: https://github.com/Microsoft/monaco-editor-webpack-plugin#options
        languages: ["typescript", "javascript"],

        // Output filenames should include content hashes in order to avoid caching issues with
        // downstream users of the suite-base package.
        filename: "[name].worker.[contenthash].js",
      }),
      new ForkTsCheckerWebpackPlugin({
        typescript: {
          configFile: tsconfigPath,
          configOverwrite: {
            compilerOptions: {
              noUnusedLocals: !allowUnusedVariables,
              noUnusedParameters: !allowUnusedVariables,
              jsx: isDev ? "react-jsxdev" : "react-jsx",
            },
          },
        },
      }),
    ],
    node: {
      __dirname: true,
      __filename: true,
    },
    ignoreWarnings: [
      {
        module: /node_modules\/typescript\/lib\/typescript\.js$/,
        message: /Critical dependency: the request of a dependency is an expression/,
      },
    ],
  };
}
