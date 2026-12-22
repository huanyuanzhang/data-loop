> 产品思考见 [design.md](./design.md) · 返回 [README.md](./README.md)

# 实现

## 改动清单

| 文件 | 改动 | 说明 |
| ---- | ---- | ---- |
| `web/webpack.config.ts` | `prodSourceMap: "source-map"` → `false` | web 生产构建不再产出 source map |
| `desktop/webpack.config.ts` | `prodSourceMap: "source-map"` → `false` | 桌面端同上；renderer/quicklook 的 `devtool` 都由该参数驱动 |
| `packages/suite-base/webpack.ts` | `optimization.splitChunks = { chunks: "all" }` | 共享 `makeConfig`，作用于 web / benchmark 主配置（storybook 只取 `resolve/module/plugins`，不继承 `optimization`） |
| `packages/suite-base/package.json` | `sideEffects: ["**/*.css"]` | 例外保留包内 CSS 副作用 |
| `packages/{theme,den,hooks,log,mcap-support,message-path,comlink-transfer-handlers,ws-protocol,threepro,suite,suite-web}/package.json` | `sideEffects: false` | 这些包不含 CSS、polyfill 或全局注册等副作用 |
| `packages/suite-base/package.json` / `packages/suite-base/webpack.ts` | Fluent UI Atomic import transform | 将 `@fluentui/react-icons` 根入口的 barrel import 在 loader 阶段改写为 `svg/<icon-group>` 原子入口，避免单个图标触发整个 `sizedIcons/chunk-N.js` |
| `panels/ThreeDeeRender/{cameraState.ts,renderables/publishSettingsDefaults.ts}` / `services/migrateLayout/migrateLegacyToNewImagePanels.ts` | 迁移配置去除 3D 运行时依赖 | 布局迁移只复用无 Three.js 的默认值，避免启动时把 Three.js/3D SceneExtension 带入异步 suite-base chunk |
| `components/DataSourceDialog/DataSourceDialog.tsx` / `util/quatToEuler.ts` | 启动链路去除非必要 Three.js 依赖 | 节日背景效果改为按需加载，通用四元数展示改用等价数学实现，避免 3D 库进入应用启动 chunk |

### 未改动的相邻配置

- `webpackRendererConfig.ts` / `webpackQuicklookConfig.ts` / `webpackCommonConfig.ts` 各自覆写了 `optimization`，不会继承 `makeConfig` 的 `splitChunks`，本轮保持原样。
- `benchmark/webpack.config.ts` 自己的 `devtool: "source-map"` 与 web 生产链路无关，未动。
- `packages/suite-desktop`、`typescript-transformers` 等非 web 运行时包未加 `sideEffects`。

## 关键约定

### `sideEffects` 与 CSS

`suite-base` 内存在纯副作用导入：

```
suite-base/src/components/CssBaseline.tsx:  import "@lichtblick/suite-base/styles/assets/inter.css"
suite-base/src/components/CssBaseline.tsx:  import "@lichtblick/suite-base/styles/assets/plex-mono.css"
```

因此**不能**给 `suite-base` 写 `sideEffects: false`，否则这些 CSS 会在未被直接引用时被整块丢弃。
webpack 会把不含 `/` 的 pattern 自动补成 `**/`，所以 `"**/*.css"` 能覆盖 `src/styles/assets/*.css`。

### Fluent UI icons 的 Atomic import

`@fluentui/react-icons@2.0.308` 的根入口会重新导出按大块生成的 `sizedIcons/chunk-N.js`。webpack 即使识别出只使用了少数 named exports，也可能因为生成文件中的 export statement 被判定为有副作用而保留整个图标 chunk。项目因此升级到 `2.0.341`，并在共享 webpack 配置中加入 `@fluentui/react-icons-atomic-webpack-loader` 的 `enforce: "pre"` 规则。loader 会把根入口导入改写为 `@fluentui/react-icons/svg/<icon-group>`，将裁剪粒度从约千个图标降低到同组图标。

该规则不能排除 `node_modules`，否则依赖包中的 Fluent UI 图标导入不会被改写。由于该 loader 当前会返回 `source: ""` 的 source map，webpack-dev-server 的 React Refresh loader 会拒绝这个 map，因此 `WEBPACK_SERVE` 模式暂不启用 Atomic loader；生产构建和非 React Refresh 的开发构建仍启用它。若后续升级 Fluent UI 或 loader，需要重新确认 Atomic export map、source map 与 TypeScript/webpack 的解析兼容性，并用生产构建检查 Fluent UI 相关 chunk 的大小。

新增包内 CSS 时必须确认它落在 allowlist 内；新增“只靠 import 生效”的模块（polyfill、全局注册、`chart.js/auto` 之类）时，该包需要改成 allowlist 而不能用 `false`。

### chunk 命名

`splitChunks` 刻意不给 cacheGroup 指定 `name`。详见 [design.md](./design.md) 的取舍说明；一旦改成具名 `vendors`，monaco/three 会被并入首屏同步 chunk。

## 量化结果

在 2026-09-16 的干净构建上做 A/B（`yarn web:build:prod`）：

| 指标 | 改动前 | 仅 splitChunks（关 map） | splitChunks + sideEffects |
| ---- | ---- | ---- | ---- |
| 产物总大小 | 181 MB | 46 MB | **45 MB** |
| 文件数 | 419 | 227 | **227** |
| `.js.map` | 195 个 / 135 MB | 0 | **0** |
| `.js` 原始总量 | 43,519,570 B | 43,170,111 B | **41,799,596 B** |
| `.js` gzip 总量 | — | 11,080,894 B | **10,786,248 B** |
| 首屏 entrypoint | 1.67 MiB（单文件 1.75 MB） | 1.67 MiB / 4 assets | 1.67 MiB / 3 assets |

结论：

- source map 是体积主因，关闭后 181 MB → 46 MB。
- `sideEffects` 额外省下约 1.4 MB 原始 / 0.3 MB gzip（约 3%）。
- `splitChunks` 对总量影响很小，主要收益是把 vendor 拆成可长期缓存的独立 chunk：
  `main` 由 1.75 MB 降到 950 KB，React/MUI vendor 独立成 788 KB 的 `4724.*.js`。

最终首屏引用顺序（`index.html`）：

```
1919.*.js   ← runtime（约 15 KB）
4724.*.js   ← vendors / React + MUI（约 788 KB）
main.*.js   ← 业务代码（约 950 KB）
```

## 验证方式

本轮使用轻量验证，未跑 `jest`：

1. `yarn web:build:prod` 成功，`main compiled with 2 warnings`（仅 size-limit 提示，与改动前同源）。
2. 产物检查：`web/.webpack` 为 45 MB / 227 文件，无 `.map`；`index.html` 正确引用 3 个 entry chunk。
3. CSS 未被误删：产物中仍可检索到 `IBM Plex Mono`、`mosaic-window`、`Inter` 等样式标记。
4. 资源完整性：`.wasm`（5）、`custom-ros2-msgs.json`、各 `.png`/`.ttf`/`.ico` 均正常产出。
5. `npx eslint packages/suite-base/webpack.ts web/webpack.config.ts desktop/webpack.config.ts` 无新增错误（存量 import/order、console 规则告警与本次改动无关）。

Atomic import transform 已通过生产构建验证：webpack 构建成功，入口由原来的约 1.67 MiB 降至约 1.25 MiB；产物中不再出现 `sizedIcons/chunk-N.js` 或 `react-icons/lib` 的根入口聚合引用，实际使用的图标被分布到原子图标组 chunk 中。

2026-09-20 重新检查启动链路时发现，`index.html` 的 3 个入口脚本之后，`suite-web/src/index.tsx` 还会在渲染前通过两个 `Promise.all()` 拉取 suite-base 依赖。将布局迁移的默认相机/发布配置移出 3D 运行时、将节日 Snow 背景改为懒加载、并移除通用四元数格式化对 Three.js 的依赖后，启动阶段异步 JS 约由 **5.70 MiB / 1.64 MiB gzip** 降至 **5.08 MiB / 1.34 MiB gzip**，包含入口脚本的渲染前总量约由 **6.96 MiB / 2.28 MiB gzip** 降至 **6.33 MiB / 2.12 MiB gzip**。最大的启动 chunk 由约 3.69 MiB 降至约 3.05 MiB，Three.js 不再出现在该启动 chunk 中；Monaco worker 等只在编辑器功能使用时加载的大文件仍保持异步。

## 后续维护要点

- 接入 source map 消费方（如 Sentry）时，把 `prodSourceMap` 改为 `"hidden-source-map"`，并在构建后上传 map、从发布产物中删除，不要直接改回 `"source-map"`。
- 如果继续压缩首屏，方向是按路由/面板把 React、MUI 基础依赖也拆成懒加载，而不是继续加大 `splitChunks` 的粒度。
- 新增 workspace 包时同步判断是否需要 `sideEffects`，并登记到本文件改动清单。
- 复查命令：

  ```bash
  yarn web:build:prod
  du -sh web/.webpack
  ls web/.webpack | sed 's/.*\.//' | sort | uniq -c | sort -rn
  ```
