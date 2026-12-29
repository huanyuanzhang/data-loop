# 01 — 项目概览（lichtblick / Dviz）

> 路径约定见 [AGENT.md](AGENT.md)。本文给出定位、框架版本、workspace 结构、启动/构建命令。

## 1. 定位

lichtblick 是 **Foxglove Studio 系的机器人/自动驾驶可视化播放器**（BMW 开源 Lichtblick Suite 的 DeepWay 定制分支，产品名 **Dviz**）。核心能力：

- **多数据源回放与实时连接**：本地/远程录包（ROS1 bag、ROS2 db3、MCAP、**ebag 私有格式**、Ulog）、Foxglove WebSocket、rosbridge、ROS1 TCP、Velodyne UDP、示例数据。
- **统一消息管线**：把异构数据源归一为 `MessageEvent` 流，按订阅分发给面板。
- **面板体系**：3D 场景、Plot 曲线、Image/H.265 视频、地图（Leaflet/百度）、RawMessages、Table、诊断、状态、传感器频率等 31 个内建面板 + 扩展面板。
- **3D 可视化**：three.js 渲染，感知障碍物/车道线/规划轨迹/点云/TF/自车模型/红绿灯/收费杆等自动驾驶专用图层。
- **布局管理**：本地 IndexedDB + 门户远端同步，autodrive 默认布局。
- **三端**：Web（webpack）、Electron 桌面（含原生 H.265 视频窗口）、Android（Capacitor）。
- **AI 控制面**：CLI/MCP + headless SDK，语义排障/自动布局。

上游仓库 `https://github.com/lichtblick-suite/lichtblick`，许可证 MPL-2.0（并入 Cruise LLC Apache-2.0 代码）。本仓定制点详见 [02-architecture.md](02-architecture.md) §6 与根目录 `convert-topic-3d-mapping.md`。

## 2. 框架与关键依赖版本

| 类别 | 技术 | 版本 | 锚点 |
|---|---|---|---|
| 语言 | TypeScript | 5.9.3 | 根 `package.json` devDependencies |
| UI | React | 18.3.1 | `packages/suite-base/package.json` |
| 状态 | zustand | 4.5.7 | 同上（MessagePipeline/Workspace store） |
| 组件库 | @mui/material | 7.2.0 | 同上 |
| 3D | three | 0.156.1（`patches/three.patch`） | 同上 |
| 布局拖拽 | react-mosaic-component | 6.1.0 | 同上 |
| 不可变 | immer | 10.1.1 | 同上 |
| i18n | i18next / react-i18next | 25.4.2 / 15.7.3 | 同上 |
| MCAP | @mcap/core | 2.2.0 | 同上 |
| foxglove schema | @foxglove/schemas | 1.9.0 | 同上 |
| 地图 | leaflet | 1.9.4 | 同上（Map 面板） |
| 构建 | webpack / webpack-cli | 5.105.4 / 7.0.2 | 根 `package.json` |
| 桌面 | electron / electron-builder | 43.2.0 / 26.0.12 | 同上 |
| 移动 | @capacitor/core/cli/android | 8.4.2 | 同上 |
| 测试 | jest / playwright | 30.3.0 / 1.55.1 | 同上 |
| 包管理 | yarn | 3.6.3（workspaces） | 根 `package.json` `packageManager` |
| Node | node | >=20 | 根 `package.json` `engines` |
| 文档站 | Rspress | docs-site 独立安装 | `docs-site/` |

## 3. workspace 结构

根 `package.json` `workspaces.packages`：`desktop`、`packages/*`、`packages/@types/*`、`web`、`benchmark`。

### 3.1 分层（详见 docs/arch/packages-overview.md）

| 层 | 包 | 职责 |
|---|---|---|
| 基础领域 | `suite`、`@types/*` | Time/Topic/MessageEvent/RenderState/PanelExtensionContext/相机模型等跨包类型 |
| 通用能力 | `den`、`hooks`、`log`、`theme`、`typescript-transformers`、`eslint-plugin-suite` | 工具/Hook/日志/主题/构建与 lint |
| 协议解析 | `mcap-support`、`message-path`、`comlink-transfer-handlers`、`ws-protocol` | MCAP/schema 解析、消息路径、跨线程传输、Foxglove WS 协议 |
| 应用核心 | `suite-base` | 工作区/面板/播放器/数据源/上下文/服务/转换器（约 1521 文件） |
| 平台集成 | `suite-web`、`suite-desktop` | Web/Electron 宿主：启动、桥接、存储、环境适配 |
| AI | `lichtblick-ai`、`lichtblick-ai-contracts`、`lichtblick-headless-sdk` | CLI/MCP、capability 契约、无头客户端 |
| 3D 增强 | `threepro` | SmoothPolyline 平滑折线 |

### 3.2 suite-base 内部域（`SB/`）

```
SB/
├── App.tsx / SharedRoot.tsx / StudioApp.tsx / Workspace.tsx   # 根装配与工作区
├── index.ts                    # 对外导出（App/SharedRoot/数据源工厂/扩展加载器/initI18n…）
├── panels/                     # 31 内建面板（index.ts getBuiltin 注册表）
│   └── ThreeDeeRender/         # 3D：Renderer/SceneExtension/SceneExtensionConfig/renderables/
├── players/                    # Player 实现：IterablePlayer/FoxgloveWebSocketPlayer/Rosbridge/
│   │                           #   Ros1/Velodyne/UserScriptPlayer/TopicAliasingPlayer
│   └── IterablePlayer/         # 状态机回放 + Ebag/Mcap/rosdb3/ulog 源 + BlockLoader
├── components/
│   ├── MessagePipeline/        # zustand 消息管线（index/store/subscriptions/selectors）
│   ├── PanelExtensionAdapter/  # 面板扩展适配器（renderState/messageProcessing）
│   ├── PlayerManager.tsx       # 数据源选择 + 三层 Player 包装
│   └── Panel.tsx / PanelContext.ts / AppBar/ / TopicList/ …
├── dataSources/                # IDataSourceFactory 工厂（11 个）
├── messageConverters/          # builtinConverters + 感知/PNC/定位/雷达/标定转换器
├── PanelAPI/                   # useMessagesByTopic/useMessageReducer/useBlocksSubscriptions…
├── services/                   # LayoutManager/ILayoutStorage/http/migrateLayout/extension…
├── providers/                  # CurrentLayoutProvider/DeepWayAuthProvider/ExtensionCatalogProvider…
├── context/                    # 各状态 Context 接口
├── api/layouts/                # DeepWayLayoutStorage/LayoutsAPI
├── util/ utils/                # timePolicy/sensorParams/appURLState/auth…
├── i18n/                       # en/ + zh-CN/（每命名空间一文件）
└── types/ hooks/ constants/
```

### 3.3 边缘模块（概览即可）

| 目录 | 用途 |
|---|---|
| `android/` | Capacitor Android 工程（gradle），`yarn android:build` 产出 apk |
| `benchmark/` | 性能基准 webpack 应用（`benchmarks.txt`） |
| `ci/` | license-check / lint-dependencies / lint-unused-exports / bump-nightly-version / clean-build.sh |
| `e2e/` | Playwright web+desktop 测试 + fixtures（如 `launch-websocket.ts`） |
| `docs/` | **INDEX.md 唯一入口** + features/(50+ feature 文档) + arch/ + user-guide/ + design/index.html |
| `docs-site/` | Rspress 帮助站壳，独立安装不进 workspaces，`yarn docs:build` |
| `scripts/` | generate-fds.sh（proto→FDS）/dump-ebag-frames.ts/check-ebag-remote.mjs/release-notes.mjs/sync-docs-site.mjs… |
| `runtime/` | Chrome H.265 VA-API 运行时包说明（ubuntu-20.04/22.04/24.04-amd64） |
| `thirdparty/foxglove-sdk/` | 上游 SDK 第三方代码 |
| `electron-private/` | 私有 Electron H.265 构建 |
| `patches/` | three.patch / react-use.patch / react-dnd.patch |
| `openspec/` | spec 工作流 |

## 4. 启动 / 构建命令（根 package.json scripts）

### Web

```bash
yarn web:serve          # APP_ENV=development webpack serve（dev server，默认 8080，/help 挂帮助站）
yarn web:build:dev      # APP_ENV=development 构建 → web/.webpack
yarn web:build:test     # APP_ENV=test 生产构建
yarn web:build:prod     # APP_ENV=production 生产构建
```

### Desktop（Electron）

```bash
yarn desktop:serve      # APP_ENV=development webpack serve（renderer dev server）
yarn desktop:build:dev  # 先 yarn ai:build，再 webpack 构建 main/preload/renderer/quicklook → desktop/.webpack
yarn desktop:start      # node scripts/start-electron-h265.js desktop/.webpack（启动 Electron，H265 运行时）
yarn desktop:start:debug # ELECTRON_REMOTE_DEBUGGING_PORT=9222
yarn package:darwin     # docs:build + clean + desktop:build:prod + electron-builder --mac
yarn package:win        # --win；package:linux / package:ubuntu（deb x64，先 fetch-electron-h265）
```

### Android

```bash
yarn android:setup      # bash scripts/setup-android.sh
yarn android:sync       # web:build:prod + npx cap sync android
yarn android:build      # android:sync + gradlew assembleDebug
yarn android:install    # adb install -r app-debug.apk
```

### 文档 / AI / 测试 / 质量

```bash
yarn docs:dev / docs:build / docs:preview   # release-notes + sync-docs-site + Rspress
yarn ai:build           # esbuild 打包 lichtblick-ai cli/mcp → dist
yarn storybook          # port 9009
yarn test               # jest（AGENTS.md 约定：默认不跑，优先定向 tsc --noEmit）
yarn test:e2e:web / test:e2e:desktop        # Playwright
yarn lint / lint:ci / lint:unused-exports / lint:dependencies
yarn build:packages     # tsc --build 各包
```

> **验收约定（AGENTS.md）**：默认不跑 jest、不启用 CDP；优先定向 `tsc --noEmit` + 轻量 smoke。浏览器验证仅在用户明确要求时用 chrome-devtools MCP 打开 `http://localhost:8080`。

## 5. 运行链路入口（详见 02/05 文档）

- **Web**：`SW/index.tsx`（兼容性检测+动态加载）→ `SW/WebRoot.tsx`（注册数据源/扩展加载器/LocalStorageAppConfiguration）→ `SB/SharedRoot.tsx` → `SB/StudioApp.tsx`（Provider 装配）→ `SB/Workspace.tsx`。
- **Desktop**：`SD/main/index.ts`（Electron 主进程）→ `SD/renderer/index.tsx` → `SD/renderer/Root.tsx` → `SB/App.tsx` → `SB/Workspace.tsx`。