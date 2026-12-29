# 04 — API 与集成点（lichtblick）

> 路径约定见 [AGENT.md](AGENT.md)。本仓是前端播放器，无自有后端 REST API；「API」指：面板清单、扩展/数据源接口、对外集成点（WebSocket/文件/HTTP）。

## 1. 内建面板清单（31 个，`SB/panels/index.ts` `getBuiltin`）

| type（注册名） | 标题 | 目录 | 用途 | 备注 |
|---|---|---|---|---|
| `3D` | 3D | `ThreeDeeRender/` | three.js 场景：障碍物/车道/规划/点云/TF/自车/红绿灯等 | 核心，28 SceneExtension |
| `DiagnosticStatusPanel` | ROS 诊断详情 | `DiagnosticStatus/` | diagnostic_msgs 详情 | hasCustomToolbar |
| `DiagnosticSummary` | ROS 诊断汇总 | `DiagnosticSummary/` | 诊断汇总 | hasCustomToolbar |
| `Image` | 图像 | `Image/` | CompressedImage/视频（H.264/H.265 WebCodecs） | |
| `DirectH265Video` | H.265 直通视频 | `DirectH265Video/` | H.265 专用（WebCodecs/原生 surface） | DeepWay |
| `DynamicCharts` | 动态曲线 | `DynamicCharts/` | `/pnc/planning.debug.charts` 动态规划曲线/polygon | DeepWay，draft |
| `SensorFrequency` | 传感器频率 | `SensorFrequency/` | 9 相机/3 LiDAR/5 Radar 频率曲线 | DeepWay |
| `Indicator` | 指示器 | `Indicator/` | 数值/布尔指示 | |
| `StatusPanel` | 车辆状态 | `StatusPanel/` | `/vehicle/diagnostic_summary` 诊断汇总 | DeepWay，hideOnHttps，当前含 mock |
| `DataCollectionDebug` | 数采调试 | `DataCollectionDebug/` | `/record_bag_st` 主从板/磁盘/录包状态 | DeepWay，hideOnHttps |
| `Gauge` | 仪表 | `Gauge/` | 速度/转速表盘 | |
| `Teleop` | 遥控 | `Teleop/` | 发布 Twist 遥控 | |
| `map` | 地图 | `Map/` | Leaflet + OSM/自定义瓦片，LocationFix/NavSatFix 轨迹 | |
| `BMap` | 百度地图 | `BMap/` | BMapGL WebGL 车辆定位轨迹（国内可用） | DeepWay，GCJ-02→BD-09 |
| `Parameters` | 参数 | `Parameters/` | rosparam 查看/设置 | |
| `Plot` | 曲线 | `Plot/` | 任意 topic/path 曲线，可选 convertTo | |
| `PieChart` | 饼图 | `PieChart/` | 占比 | |
| `Publish` | 发布 | `Publish/` | 向 topic 发布消息 | |
| `CallService` | 服务调用 | `CallService/` | ROS service 调用 | |
| `RawMessages` | 原始消息 | `RawMessages/` | 消息 JSON 树 | hasCustomToolbar |
| `RawMessagesVirtual` | 原始消息(虚拟化) | `RawMessagesVirtual/` | 虚拟化大消息列表 | DeepWay，性能优化 |
| `RosOut` | 日志 | `Log/` | rosout/日志 | |
| `StateTransitions` | 状态迁移 | `StateTransitions/` | 枚举状态随时间迁移 | |
| `Table` | 表格 | `Table/` | 消息字段表格 | hasCustomToolbar |
| `TopicGraph` | 话题图 | `TopicGraph/` | 发布/订阅连接图 | |
| `SourceInfo` | 数据源信息 | `DataSourceInfo/` | 数据源元数据/统计 | |
| `GlobalVariableSliderPanel` | 变量滑块 | `VariableSlider/` | 全局变量滑块 | |
| `NodePlayground` | 用户脚本 | `UserScriptEditor/` | TS 脚本编辑（Monaco） | |
| `Tab` | 标签页 | `Tab/` | 多面板容器（TAB_PANEL_TYPE） | hasCustomToolbar |
| `PlaybackPerformance` | 播放性能 | `PlaybackPerformance/` | 渲染/解码性能统计 | |
| `AiControl` | AI 控制 | `AiControl/` | AI 控制面板初版 | hideFromPanelList，CLI/MCP 为准 |

> 另有 `RawMessagesCommon/`（共享逻辑）、`shared/`、`utils.ts`、`createSyncRoot.tsx`（面板 React 根）。`hideOnHttps` 面板在 HTTPS 云端裁剪（`CurrentLayoutProvider.hiddenPanelTypes`）；`desktopOnly` 仅桌面。

## 2. 扩展 API（`SU/index.ts` + `SB/`）

### 2.1 扩展贡献点（ExtensionContext，SU L655）

| 方法 | 产物 | 消费方 |
|---|---|---|
| `registerPanel(registration)` | installedPanels | PanelCatalogProvider → 面板列表 |
| `registerMessageConverter(args)` | installedMessageConverters | PanelExtensionAdapter.renderState convertMessage |
| `registerTopicAliasFunction(fn)` | installedTopicAliasFunctions | TopicAliasingPlayer |
| `registerCameraModel(name, model)` | installedCameraModels | 3D ImageMode/相机投影 |

- 扩展加载器 `IExtensionLoader`（`SB/services/extension/IExtensionLoader.ts`）：`IdbExtensionLoader`（IndexedDB org/local）、`RemoteExtensionLoader`（远端 workspace）。
- `ExtensionModule.activate(context)`（SU L684-688）入口。
- 内建 converter 经 `StudioApp` 的 `mockMessageConverters=builtinMessageConverters` 走同一目录。

### 2.2 面板运行时 API（PanelExtensionContext，SU L391）

`subscribe(subscriptions)` / `unsubscribe` / `watch(field)` / `onRender(renderState, done)` / `seekPlayback(time)` / `pauseFrame(name)` / `setParameter` / `publish` / `callService` / `subscribeAppSettings(keys)` / `setSharedPanelState` / `unstable_subscribeMessageRange(args)`（历史区间订阅，TF 预加载）/ `layout.addPanel` / `panelElement` / `dataSourceProfile` / `unstable_getMessageHistory`。

### 2.3 PanelAPI Hooks（`SB/PanelAPI/`）

`useMessagesByTopic({topics, preload})` / `useMessageReducer` / `useBlocksSubscriptions` / `useDataSourceInfo` / `useConfigById`。

## 3. 数据源接口清单

### 3.1 IDataSourceFactory（`SB/context/PlayerSelectionContext.ts`）

```ts
interface IDataSourceFactory {
  id: string; legacyIds?: string[];
  type: "connection" | "file" | "sample";
  displayName: string; description?: string;
  supportsMultiFile?: boolean;
  initialize(args: DataSourceFactoryInitializeArgs): Player | undefined;
}
```

11 个工厂见 [02-architecture.md](02-architecture.md) §3.2。`PlayerManager.selectSource(sourceId, args)` 按 id/legacyIds 查找并 initialize。

### 3.2 Player 接口（`SB/players/types.ts` L46）

见 [03-data-model.md](03-data-model.md) §2。能力位 `PLAYER_CAPABILITIES`（`SB/players/constants.ts`）：playbackControl/setSpeed/advertise/callServices/getParameters/setParameters/assets/connectionGraph。

### 3.3 IIterableSource / IMessageCursor

见 [03-data-model.md](03-data-model.md) §2.3。新增文件源只需实现 `IIterableSource`（initialize/messageIterator/getBackfillMessages）+ 注册工厂 + Worker 入口。

## 4. 对外集成点

### 4.1 Foxglove WebSocket 协议（`WS/`，包 `@lichtblick/ws-protocol`）

- **子协议**：`foxglove.sdk.v1`（`FoxgloveClient.SUPPORTED_SUBPROTOCOL`，FoxgloveClient.ts L61），兼容 `foxglove.websocket.v1`。
- **客户端**：`FoxgloveClient`（WS/FoxgloveClient.ts）——connect/subscribe/advertise/publish/getParameters/setParameters/callService/fetchAsset/subscribeConnectionGraph；事件 open/serverInfo/advertise/unadvertise/subscribe/unsubscribe/messageData/time/status/connectionGraph/parameterValues/serviceCallFailure。
- **服务端**：`FoxgloveServer`（WS/FoxgloveServer.ts）——addChannel/removeChannel/sendMessage/broadcastTime/addService，`IWebSocket` 框架无关接口（可接 ws/uWebSockets.js/Deno）。
- **编码**：控制面 JSON 文本；数据面二进制（小端紧凑）；消息编码 JSON/Protobuf/ROS1/CDR（`WS/parse.ts`/`types.ts`）。
- **播放器**：`FoxgloveWebSocketPlayer`（`SB/players/FoxgloveWebSocketPlayer/index.ts`）经 `WorkerSocketAdapter`+`worker.ts` 在 Web Worker 收发；自动重连 3s；全局时间仅主定位推进（/v2v 排除）。
- 详见 docs/features/data-socket/README.md + impl-websocket-protocol.md。

### 4.2 本地/远程文件

| 格式 | 扩展名 | 源 | 读取 |
|---|---|---|---|
| ROS1 bag | .bag | BagIterableSource | 本地 File / 远程 HTTP Range |
| ROS2 db3 | .db3 | rosdb3/ | SQLite |
| MCAP | .mcap | McapIterableSource（Indexed/Unindexed） | @mcap/core，RemoteFileReadable |
| **ebag** | .ebag | EbagIterableSource | Filelike：BlobReader（本地）/BrowserHttpReader+CachedFilelike（远程 200MiB LRU） |
| Ulog | .ulg | ulog/ | PX4 |
| 远程多文件 | 逗号分隔 URL | RemoteDataSourceFactory → MultiIterableSource | 时间归并/topic 合并/最新回填 |

- 允许扩展名：`SB/constants/allowedFileExtensions.ts`。
- 远程读取：`SB/util/{BrowserHttpReader,readHttpRanges,FetchReader,CachedFilelike}.ts`；HTTP Range 206 校验、CORS 兼容（Accept-Ranges 未暴露时 bytes=0-0 探测）。
- 文件拖拽/选择：`Workspace.tsx` + `PlayerManager.selectSource({type:"file",files|handles})`；FileSystemAccess handles 权限请求。

### 4.3 ROS 实时连接

- **rosbridge**：`RosbridgePlayer`（`SB/players/RosbridgePlayer.ts`，roslibjs），capabilities advertise+callServices。
- **ROS1 TCP**：`Ros1Player`（`SB/players/Ros1Player.ts`，@lichtblick/ros1 + @lichtblick/electron-socket），**仅桌面**（原生 socket）。
- **Velodyne UDP**：`VelodynePlayer`（`SB/players/VelodynePlayer.ts`，@lichtblick/velodyne-cloud），topic `/velodyne_points`。

### 4.4 HTTP（DeepWay 门户/布局，出站）

| 端点 | 方法 | 用途 | 锚点 |
|---|---|---|---|
| `{DATA_VISUAL_API_URL}/admin-api/data/visual/layout/list` | POST | 拉布局列表（分页） | `SB/api/layouts/DeepWayLayoutStorage.ts` L98 |
| `…/layout/save` | POST | 新建布局→serverId | L121 |
| `…/layout/update` | POST | 更新布局 | L151 |
| `…/layout/delete` | POST | 删除布局 | L171 |
| `{DATA_VISUAL_API_URL}/admin-api/system/auth/get-permission-info` | GET | 门户用户信息 | `SB/providers/DeepWayAuthProvider.tsx` |
| `…/admin-api/system/auth/social-login` | POST | dw-open-token 换门户令牌 | L38 |
| `…/admin-api/system/auth/logout` | POST | 退出 | DeepWayAuthProvider signOut |
| `{OPEN_LOGIN_DOMAIN}/login?redirect=` | 跳转 | 门户登录页 | DeepWayAuthProvider/DeepWayHttpService 401 |

- 传输：`DeepWayHttpService`（`SB/services/http/DeepWayHttpService.ts`），`Authorization: Bearer <token>`，`credentials:"omit"`，`ApiResponse{code,msg,data}`（code 0/200 成功），401→removeToken+跳登录。
- token：`SB/utils/auth.ts` localStorage `ACCESS_TOKEN`/`REFRESH_TOKEN` + 父域 cookie（`.deepway-inc.com`）回退，与 adc-portal-admin 共享。
- 旧 `LayoutsAPI.ts`（Foxglove REST）保留未使用。

### 4.5 AI 控制接口（桌面运行时，`SD/main/aiControl.ts`）

- 本地 HTTP 服务，`DEFAULT_AI_CONTROL_PORT=52631`，鉴权头 `x-lichtblick-ai-token`（AI_CONTROL_TOKEN_HEADER）。
- capability registry：`packages/lichtblick-ai-contracts/src/{capabilityIds,registry,rpc,payloads}.ts`；`CAPABILITY_ID.TOPIC_LIST/TOPIC_SCHEMA/TOPIC_SAMPLE/TOPIC_LATEST/LAYOUT_*/PANEL_*/PLAYBACK_*` 等。
- 客户端：`packages/lichtblick-headless-sdk/src/client.ts` `createLichtblickClient(transport)`（CapabilityTransport 传输中立）；`api.ts` AppApi/DataSourceApi/PlaybackApi/TopicApi。
- 入口：`packages/lichtblick-ai/src/cli.ts`（CLI）/`mcp.ts`（MCP stdio）；`capabilityNegotiation.ts` 能力协商+回退。
- 桥：`SD/renderer/AIControlBridge.tsx`/`aiControlCapabilities.ts`/`aiLayoutPlanner.ts`；ipcMain↔renderer。
- 详见 docs/features/ai-control/README.md（in-progress，CLI/MCP 为受支持入口）。

### 4.6 微前端/部署集成

- nginx CORS map 允许 `adc-portal-test.deepway-inc.com`/`adc-portal.deepway-inc.com` 跨域加载 js/mjs（`Cross-Origin-Resource-Policy: cross-origin`），供门户微前端嵌入（根 `nginx.conf`）。
- Docker entrypoint 用 `/lichtblick/default-layout.json` 替换 index.html 的 `/*LICHTBLICK_SUITE_DEFAULT_LAYOUT_PLACEHOLDER*/`（根 `Dockerfile`）。
- 帮助站 `/help/`（Rspress docs-site 构建产物，nginx alias /data/help/）。