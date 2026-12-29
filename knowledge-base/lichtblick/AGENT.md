# AGENT.md — lichtblick 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。行号为勘探快照，定位以类名/函数名为准。

## 1. 项目一句话定位

**lichtblick（产品名 Dviz）是 BMW 开源的 Foxglove Studio 系机器人/自动驾驶可视化播放器**，本仓库是 DeepWay 在其上深度定制的分支：以 TypeScript + React 实现「多数据源接入 → 统一消息管线 → 面板/3D 渲染」的录包回放与实时诊断工具，支持 Web、Electron 桌面、Android（Capacitor）三端。DeepWay 定制集中在：ebag 私有录包格式、感知/PNC 消息转换器、百度地图面板、H.265 视频解码、门户登录与远端布局同步、autodrive 默认布局、AI 控制面。

- 上游：`https://github.com/lichtblick-suite/lichtblick`（Lichtblick Suite，BMW AG，MPL-2.0），源自 Foxglove Studio（Cruise LLC Apache-2.0 代码并入）
- 版本：根 `package.json` `version=1.25.15`，`productName=Dviz`
- 技术栈：TypeScript 5.9.3 / React 18.3.1 / zustand 4.5.7 / MUI 7.2.0 / three 0.156.1（patch）/ webpack 5.105.4 / Electron 43.2.0 / yarn 3.6.3 workspaces / node>=20
- 包根：`@lichtblick/suite-base`（核心，约 1521 源码文件）

## 2. 与上游 Foxglove / Lichtblick 的关系

| 维度 | 上游 Lichtblick/Foxglove | 本仓 DeepWay 定制 |
|---|---|---|
| 数据源 | ROS1/ROS2 bag、MCAP、rosbridge、Foxglove WebSocket、Ulog、Velodyne、远程文件 | **新增 ebag**（私有格式，本地+远程 HTTP Range+多文件）；远程工厂支持 `.ebag` |
| 消息转换 | 通用 foxglove schema 转换 | **新增 25+ 自动驾驶 converter**（EM/NN 感知、PNC、定位、雷达、标定），见 `convert-topic-3d-mapping.md` |
| 面板 | 3D/Plot/Image/Map/RawMessages 等 | **新增 BMap（百度地图）/DynamicCharts/SensorFrequency/StatusPanel/DataCollectionDebug/DirectH265Video/RawMessagesVirtual/AiControl** |
| 布局 | 本地 IndexedDB + Foxglove 远端 | **DeepWay 门户登录 + DeepWayLayoutStorage**（`/admin-api/data/visual/layout/*`）+ autodrive 默认布局 |
| 视频 | H.264 WebCodecs | **H.265 四路解码**（WebCodecs/Electron 原生 mpv/Chrome VA-API runtime） |
| 时间 | receiveTime 单时间轴 | **business/receive 双时间基** + timePolicy 过期/时钟域判定 |
| AI | 无 | **lichtblick-ai CLI/MCP + headless-sdk + capability registry + 桌面运行时桥** |

## 3. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/lichtblick`

| 缩写 | 展开 |
|---|---|
| `SB` | `packages/suite-base/src` |
| `SW` | `packages/suite-web/src` |
| `SD` | `packages/suite-desktop/src` |
| `SU` | `packages/suite/src` |
| `DEN` | `packages/den` |
| `WS` | `packages/ws-protocol/src` |
| `MCAP` | `packages/mcap-support/src` |

例：`SB/players/IterablePlayer/IterablePlayer.ts` = 项目根 + 缩写展开拼接。

## 4. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、框架版本、workspace 结构、启动/构建命令 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 面板系统/数据源 Player/消息管线/3D 渲染/状态管理 + 定制点 + mermaid | 改代码前理解架构 |
| [03-data-model.md](03-data-model.md) | MessageEvent/Topic/PlayerState/RenderState/LayoutData/Layout/订阅类型 | 涉及数据结构/状态字段 |
| [04-api.md](04-api.md) | 31 面板清单 + 扩展 API/数据源接口 + 对外集成点（WS/文件/HTTP） | 对接接口/改面板 |
| [05-business-flows.md](05-business-flows.md) | 6 条核心流函数级调用链 + mermaid 时序图 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | 数据流入（文件/WS/ROS）、消息管道、缓存/预加载 | 排查加载/播放/数据去向 |
| [07-config-deploy.md](07-config-deploy.md) | 构建配置、.env 三环境、Dockerfile/nginx、Electron 打包、Android | 改配置/排障/部署 |
| [08-glossary.md](08-glossary.md) | 术语表（panel/topic/schema/frame/transform/converter/ebag…）带代码锚点 | 遇到不懂的黑话 |

## 5. monorepo 模块地图（速查）

```
lichtblick/
├── packages/
│   ├── suite-base/      # ★ 应用核心（SB）：panels/players/components/MessagePipeline/
│   │   │                #   dataSources/messageConverters/services/LayoutManager/
│   │   │                #   providers/context/PanelAPI/util/i18n(en+zh-CN)
│   │   └── webpack.ts   # 共享构建配置 + DefinePlugin 环境注入 + /help 中间件
│   ├── suite-web/       # Web 宿主（SW）：WebRoot/index/webpackConfigs + public/autodrive-layouts.json
│   ├── suite-desktop/   # Electron 宿主（SD）：main/preload/renderer/quicklook + nativeVideo + aiControl
│   ├── suite/           # 跨包基础类型（SU/index.ts）：Time/Topic/MessageEvent/RenderState/PanelExtensionContext
│   ├── theme/           # MUI 主题（createMuiTheme/palette/typography）
│   ├── den/             # 工具库：async/collection/format/image/math/video(h264/h265)/worker/urdf/records
│   ├── hooks/           # 通用 React Hook（useGuaranteedContext/useDeepMemo/useShallowMemo）
│   ├── mcap-support/    # MCAP/schema 解析（parseChannel/parseProtobufSchema/parseJsonSchema）
│   ├── ws-protocol/     # Foxglove WebSocket 协议（FoxgloveClient/FoxgloveServer/parse）
│   ├── message-path/    # 消息路径解析（parseMessagePath）
│   ├── log/             # Logger
│   ├── threepro/        # SmoothPolyline（3D 平滑折线）
│   ├── comlink-transfer-handlers/ # 跨线程传输（abortSignal）
│   ├── lichtblick-ai/   # AI CLI + MCP（cli.ts/mcp.ts/client.ts）
│   ├── lichtblick-ai-contracts/   # capability registry/rpc/payloads/jsonSchema
│   ├── lichtblick-headless-sdk/   # 无头客户端（client/api/reading）
│   ├── eslint-plugin-suite/ typescript-transformers/ @types/*
├── web/                 # Web webpack 入口（webpack.config.ts → SW/webpackConfigs）
├── desktop/             # Desktop webpack 入口 + electronBuilderConfig.js
├── android/             # Capacitor Android 工程（gradle）
├── benchmark/           # 性能基准 webpack 应用
├── ci/                  # license-check/lint-dependencies/lint-unused-exports/clean-build
├── e2e/                 # Playwright web+desktop 测试 + fixtures
├── docs/                # ★ INDEX.md + features/(50+) + arch/ + user-guide/ + design/
├── docs-site/           # Rspress 帮助文档站壳（独立安装，不进 workspaces）
├── scripts/             # generate-fds.sh/dump-ebag-frames.ts/check-ebag-remote.mjs/release-notes.mjs…
├── runtime/             # Chrome H.265 VA-API 运行时包说明
├── thirdparty/foxglove-sdk/  electron-private/  patches/  resources/  openspec/
├── Dockerfile  nginx.conf  .env.{development,test,production}
├── AGENTS.md  CLAUDE.md(→AGENTS.md)  convert-topic-3d-mapping.md
└── package.json         # yarn workspaces: desktop/packages/*/web/benchmark
```

## 6. 十条关键架构事实（改代码前必知）

1. **三层 Player 包装链**：`IDataSourceFactory.initialize()` 产出 basePlayer → `TopicAliasingPlayer`（topic 别名，如 `/sensorparams`→camera_info）→ `UserScriptPlayer`（用户 TS 脚本）→ 交给 `MessagePipelineProvider`。见 `SB/components/PlayerManager.tsx`。
2. **MessagePipeline 是 zustand store + 背压管线**：`player.setListener(listener)`，listener 返回 Promise，UI 渲染完成（`renderDone`）才 resolve，Player 据此节流。消息按 `subscriberIdsByTopic` 分桶到 `messageEventsBySubscriberId`。见 `SB/components/MessagePipeline/{index,store}.tsx/ts`。
3. **面板统一走 PanelExtensionAdapter**：内建面板与扩展面板都用 `initPanel(context)` + `context.watch(field)` + `context.onRender(renderState, done)`。`renderState.ts` 内 `convertMessage` 按 schemaName 应用 messageConverter。见 `SB/components/PanelExtensionAdapter/`。
4. **3D 渲染是 rAF 驱动的场景扩展体系**：`Renderer.ts` 持有 `sceneExtensions` Map + `transformTree`；`addMessageEventBatch`→`queueByKey`→`#handleSubscriptionQueues`→`#frameHandler`→逐扩展 `startFrame/endFrame`→`gl.render`。扩展清单在 `SceneExtensionConfig.ts`（Markers/PointClouds/Images/EgoVehicles/TrackHistory/TrafficLights/TollGates/NNOccupancy 等）。
5. **converter 按 schemaName 匹配，不是 topic**：`builtinConverters.ts` 注册 25+ 转换器，把 DeepWay 私有 proto（EmObstacles/Objects/Planning/TransForms…）转成 foxglove.MarkerArray/PointCloud2/FrameTransforms/LocationFix。topic 由录包+layout 决定。详见 `convert-topic-3d-mapping.md`。
6. **IterablePlayer 是状态机 + Worker 解码 + 块缓存**：状态 preinit/initialize/start-play/idle/seek-backfill/play/close；`IIterableSource`→Buffered→Caching→WorkerSerialized（Comlink）；`BlockLoader` 2GiB/100 块后台预加载；`#tick` 每帧最多读 300ms×speed。见 `SB/players/IterablePlayer/IterablePlayer.ts`。
7. **ebag 是 DeepWay 私有录包格式**：类 ROSBag V2.1（op 0x02-0x07），Filelike 抽象统一本地 BlobReader/远程 BrowserHttpReader+CachedFilelike（200MiB LRU），eager/lazy 双索引模式，bz2/zstd 解压，msg_def→protobuf FileDescriptorSet。见 `SB/players/IterablePlayer/Ebag/`。
8. **布局双层存储 + 类 Git working/baseline**：本地 `NamespacedLayoutStorage→WriteThroughLayoutCache→IdbLayoutStorage`（IndexedDB，namespace 统一 "local"）；远端 `DeepWayLayoutStorage`（登录后经 `RemoteLayoutStorageGate` 注入）；`LayoutManager.syncWithRemote` 差异同步。见 `SB/services/LayoutManager/`。
9. **登录与门户共享 token**：`DeepWayAuthProvider` 处理 `dw-open-token`/`accessToken` 回调→门户 `social-login`/`get-permission-info`；token 存 localStorage `ACCESS_TOKEN`+父域 cookie（`.deepway-inc.com`），与 adc-portal-admin 一致；401 自动跳门户登录。见 `SB/providers/DeepWayAuthProvider.tsx`、`SB/utils/auth.ts`。
10. **环境配置构建期注入**：`.env.{APP_ENV}` 经 `SB/../webpack.ts` dotenv 加载，DefinePlugin 注入 `DATA_VISUAL_API_URL/USER_API_URL/OPEN_LOGIN_DOMAIN/APP_CODE/POOL_CODE`→`SB/constants/config.ts` `APP_CONFIG`。敏感值（APP_CODE/POOL_CODE）仓库内硬编码，文档一律占位符。

## 7. 核心领域概念速览（详见 08-glossary.md）

- **Player**：管理播放状态/订阅/时间/消息流的统一接口（`SB/players/types.ts`）。
- **MessagePipeline**：Player 与面板之间的 zustand 消息管线，负责订阅合并、消息分桶、背压。
- **Panel / PanelExtensionContext**：面板运行时上下文，`watch`+`onRender`+`subscribe`。
- **RenderState**：每帧渲染态（currentFrame/allFrames/currentTime/didSeek/topics/variables…）。
- **SceneExtension / Renderable**：3D 场景扩展与可渲染对象，按 topic/schema 订阅消息。
- **messageConverter**：schemaName→schemaName 的消息转换器（私有 proto→foxglove 标准）。
- **Topic / schemaName / datatype**：话题名 / schema 标识 / ROS 数据类型。
- **frame / transform / TF**：坐标系与坐标变换树（REP-103）。
- **ebag / MCAP / bag**：录包文件格式。
- **Layout / LayoutData / working / baseline**：布局领域对象与类 Git 双层模型。
- **business time / receive time**：业务测量时间 / 落盘到达时间（双时间基）。

## 8. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **adc-data-management**：`DeepWayLayoutStorage` 经 `DATA_VISUAL_API_URL`（adc-gw 网关）调 `/admin-api/data/visual/layout/{list,save,update,delete}` 同步布局；ebag/录包文件由其 viz/数据链路产出（推断）。
- **adc-portal / adc-portal-admin**：登录体系（`OPEN_LOGIN_DOMAIN` 门户登录页、`social-login`/`get-permission-info`/`logout`）；token 共享（localStorage + `.deepway-inc.com` 父域 cookie）；nginx CORS 允许门户域名跨域加载 js/mjs（微前端嵌入）。
- **clip-viewer**：**设计移植参考关系，非运行时依赖**。clip-viewer 的障碍物配色/分类 taxonomy/速度色带/领航车几何/坐标系约定/Overlay 范式显式移植自本仓 `objectTaxonomy.ts`/`colors.ts`/`markerHelpers.ts`/`obstacleConverters.ts`/`RendererOverlay`/`Legend`（见 clip-viewer 知识库 02-architecture.md §7）。
- **数据格式对接**：DeepWay 私有 proto（perception_em_msgs/perception_nn_msgs/pnc/localization_msgs/canbus_sensor_msgs/interface_msgs）+ foxglove schemas + ROS1/ROS2；ebag 私有录包；Foxglove WebSocket 协议（`foxglove.sdk.v1`）。
- **adc-data-mining**：无直接调用；标签能力经 clip-viewer 间接消费。