# 02 — 核心架构（lichtblick）

> 路径约定见 [AGENT.md](AGENT.md)。五大子系统：面板系统、数据源抽象 Player、消息管线与转换、3D 渲染、状态管理；外加 DeepWay 定制点。

## 1. 总体架构

```mermaid
flowchart TB
    subgraph 平台宿主
        WEB[suite-web WebRoot<br/>注册数据源/扩展/配置]
        DESK[suite-desktop Root<br/>Electron 桥接/原生窗口]
    end
    WEB --> SR[SharedRoot]
    DESK --> APP[App]
    SR --> SA[StudioApp<br/>Provider 装配]
    APP --> SA
    SA --> PM[PlayerManager]
    SA --> CLP[CurrentLayoutProvider]
    SA --> ECP[ExtensionCatalogProvider<br/>+builtinMessageConverters]
    SA --> WS[Workspace 工作区编排]
    subgraph 数据源层
        DSF[IDataSourceFactory×11]
        BP[basePlayer<br/>IterablePlayer/FoxgloveWebSocketPlayer/…]
        TAP[TopicAliasingPlayer]
        USP[UserScriptPlayer]
    end
    PM --> DSF --> BP --> TAP --> USP
    USP --> MP[MessagePipelineProvider<br/>zustand store + 背压]
    MP --> PEA[PanelExtensionAdapter<br/>renderState + convertMessage]
    PEA --> PANELS[31 内建面板 + 扩展面板]
    PANELS --> TDR[ThreeDeeRender<br/>Renderer + SceneExtension×28]
    CLP --> LM[LayoutManager<br/>本地 IndexedDB + 远端 DeepWay]
    ECP --> PEA
```

**核心思想**：平台宿主只负责启动与环境桥接；`suite-base` 实现一份产品能力；数据源差异被 `Player` 接口隔离；面板消费被 `MessagePipeline` + `PanelExtensionContext` 隔离；状态按域分散到 Provider/Context/zustand store，而非单一全局 store。

## 2. 面板系统（PanelExtension）

### 2.1 注册表

`SB/panels/index.ts` `getBuiltin(t)` 返回 `PanelInfo[]`（31 项），每项含 `title/type/description/thumbnail/module(懒加载)/hasCustomToolbar/hideOnHttps/desktopOnly/hideFromPanelList`。`PanelCatalogProvider` 合并内建面板与扩展面板（`ExtensionCatalogContext.installedPanels`）。完整清单见 [04-api.md](04-api.md)。

### 2.2 统一适配器 PanelExtensionAdapter

**内建面板与扩展面板共用同一运行时**（`SB/components/PanelExtensionAdapter/PanelExtensionAdapter.tsx`，836 行）：

1. 面板模块导出 `initPanel(context: BuiltinPanelExtensionContext)`（如 `SB/panels/ThreeDeeRender/index.tsx` 的 `initPanel` 用 `createSyncRoot` 把 React 组件挂到 `context.panelElement`）。
2. Adapter 构造 `PanelExtensionContext`（`SU/index.ts` L391）：暴露 `subscribe/unsubscribe/watch/onRender/seekPlayback/pauseFrame/setParameter/publish/callService/subscribeAppSettings/setSharedPanelState/unstable_subscribeMessageRange/layout.addPanel` 等。
3. **config 只在初始化时给一次**（`useLatest(config)` 放 ref），之后面板自维护，避免 React config 变化重挂载。
4. `initRenderStateBuilder()`（`renderState.ts`）生成「按输入计算最新渲染态」的 reducer 式函数；`useLayoutEffect` 中 `buildRenderState({currentFrame, messageConverters, watchedFields, playerState, …})` → `renderFn(renderState, done)`。
5. **背压**：渲染前 `pauseFrame(panelId)` 拿 `resumeFrame`，面板调 `done()` 才 resume；`renderingRef` 锁防止重入，跟不上则 `setSlowRender(true)`。
6. **消息转换**：`renderState.ts` 内 `convertMessage`（`messageProcessing.ts`）按 `schemaName` 匹配 `installedMessageConverters`，`watch("currentFrame")` 的订阅可带 `convertTo` 强制转换；转换后 `MessageEvent.originalMessageEvent` 保留原始消息。

### 2.3 面板消费 Hook（PanelAPI）

`SB/PanelAPI/`：`useMessagesByTopic`（按 topic 订阅+累积）、`useMessageReducer`（reducer 式消费）、`useBlocksSubscriptions`（块预加载订阅）、`useDataSourceInfo`、`useConfigById`。底层都走 `useMessagePipeline(selector)` 读 zustand store。

### 2.4 扩展机制

`ExtensionCatalogProvider`（`SB/providers/ExtensionCatalogProvider/ExtensionCatalogProvider.tsx`）加载 `IExtensionLoader`（`IdbExtensionLoader("org"/"local")`、`RemoteExtensionLoader`），执行扩展 `activate(extensionContext)`，收集贡献点：`installedPanels / installedMessageConverters / installedTopicAliasFunctions / installedCameraModels`。`ExtensionContext.registerPanel/registerMessageConverter/registerTopicAliasFunction/registerCameraModel`（`SU/index.ts` L655）。**内建 converter 也走同一通道**：`StudioApp.tsx` 把 `builtinMessageConverters` 作为 `mockMessageConverters` 注入 ExtensionCatalogProvider。

## 3. 数据源抽象 Player

### 3.1 Player 接口（`SB/players/types.ts` L46）

```
setListener(listener: (PlayerState) => Promise<void>)  // 背压核心
close() / setSubscriptions(SubscribePayload[]) / setPublishers(AdvertiseOptions[])
setParameter / publish / callService / sendSocketMessage? / fetchAsset?
startPlayback? / pausePlayback? / seekPlayback? / playUntil? / setPlaybackSpeed?
setGlobalVariables / getMetadata? / getBatchIterator(topic, {start,end})
```

`PlayerState`：`presence`(NOT_PRESENT/INITIALIZING/RECONNECTING/BUFFERING/PRESENT/ERROR)、`progress`、`capabilities`、`profile`(ros1/ros2/ulog…)、`playerId`、`activeData`（messages/currentTime/startTime/endTime/isPlaying/speed/lastSeekTime/topics/topicStats/datatypes/parameters）。详见 [03-data-model.md](03-data-model.md)。

### 3.2 数据源工厂（`SB/dataSources/`，11 个）

`IDataSourceFactory`（`SB/context/PlayerSelectionContext.ts`）：`id/type(connection|file|sample)/displayName/initialize(args)→Player`。Web 端注册清单见 `SW/WebRoot.tsx` L67-77：

| 工厂 | id/类型 | Player | 说明 |
|---|---|---|---|
| Ros1LocalBagDataSourceFactory | file | IterablePlayer(BagIterableSource) | ROS1 .bag |
| Ros2LocalBagDataSourceFactory | file | IterablePlayer(rosdb3) | ROS2 .db3 |
| **EbagLocalDataSourceFactory** | file | IterablePlayer(EbagIterableSource) | **DeepWay .ebag** |
| McapLocalDataSourceFactory | file | IterablePlayer(McapIterableSource) | .mcap |
| UlogLocalDataSourceFactory | file | IterablePlayer(ulog) | PX4 .ulg |
| **RemoteDataSourceFactory** | connection(url) | IterablePlayer | 远程 .bag/.mcap/.ebag/.db3，HTTP Range，多 URL |
| FoxgloveWebSocketDataSourceFactory | connection(url) | FoxgloveWebSocketPlayer | foxglove.sdk.v1 |
| RosbridgeDataSourceFactory | connection(url) | RosbridgePlayer | rosbridge_suite |
| Ros1SocketDataSourceFactory | connection | Ros1Player | ROS1 TCP（仅桌面） |
| VelodyneDataSourceFactory | connection | VelodynePlayer | Velodyne UDP |
| SampleNuscenesDataSourceFactory | sample | IterablePlayer | nuScenes 示例 |

### 3.3 三层包装链（`SB/components/PlayerManager.tsx`）

```
selectSource(sourceId, args) → factory.initialize({params|file|files, metricsCollector, messageTimeBasis})
  → basePlayer
  → new TopicAliasingPlayer(basePlayer)   // setAliasFunctions(builtin + 扩展)
  → new UserScriptPlayer(topicAliasPlayer, userScriptActions, perfRegistry)  // setUserScripts(layout.userNodes)
  → MessagePipelineProvider player={userScriptPlayer}
```

- `TopicAliasingPlayer`（`SB/players/TopicAliasingPlayer/TopicAliasingPlayer.ts`）：按别名函数派生 topic（`aliasedFromName`），内建 `sensorParamsCameraInfoAliasFunction`（`builtinTopicAliasFunctions.ts`）把 `/sensorparams` 标定转成各相机 `camera_info` alias。
- `UserScriptPlayer`（`SB/players/UserScriptPlayer/index.ts`）：在 Worker 中运行用户 TS 脚本（NodePlayground 面板编辑），`transformerWorker` 编译，脚本可订阅/发布/改消息。
- `messageTimeBasis`（business/receive）变化时重建 basePlayer（`PlayerManager` useEffect）。

### 3.4 IterablePlayer 状态机（`SB/players/IterablePlayer/IterablePlayer.ts`，1316 行）

```mermaid
stateDiagram-v2
    [*] --> preinit
    preinit --> initialize: #stateInitialize
    initialize --> start_play: 初始化成功+delay(100ms)
    start_play --> play: #stateStartPlay
    play --> idle: pause
    idle --> play: startPlayback
    play --> seek_backfill: seekPlayback
    idle --> seek_backfill: seekPlayback
    seek_backfill --> play: 回填完成+isPlaying
    seek_backfill --> idle: 回填完成+!isPlaying
    play --> reset_playback_iterator: 订阅变化
    reset_playback_iterator --> play
    play --> close: close
    idle --> close
```

- `#runState()`（L502）循环消费 `#nextState`；非 play/idle 状态丢弃 playbackIterator。
- `#stateInitialize()`（L573）：`bufferedSource.initialize()` → start/end/topics/profile/topicStats/datatypes；去重 topic、高频告警；建 `DeserializingIterableSource`（messageRangeSource）；`enablePreload` 时建 `BlockLoader`（2GiB/100 块）；`freezeMetadata` 主线程冻结。
- `#tick()`（L1009）：按 `performance.now()` 差×speed 计算读取窗口（**最多 300ms**，0.9/0.1 平滑），从迭代器读消息到 `targetTime`，`#queueEmitState`。
- `#stateSeekBackfill()`（L874）：`getBackfillMessages({topics, time})` 反向取每 topic 最新一条；100ms 未完成先 emit BUFFERING  ack；完成后 `#resetPlaybackIterator`。
- `#emitStateImpl()`（L941）：组装 PlayerState 调 listener，**await listener Promise 实现背压**。
- 源链：`IIterableSource`（`IIterableSource.ts`：initialize/messageIterator/getBackfillMessages/IMessageCursor 批量读）→ `BufferedIterableSource` → `CachingIterableSource` → `WorkerSerializedIterableSource`（Comlink Worker，`WorkerSerializedIterableSourceWorker.ts`）→ `DeserializingIterableSource`（反序列化+normalizeMessageTimestamps）。

### 3.5 FoxgloveWebSocketPlayer（`SB/players/FoxgloveWebSocketPlayer/index.ts`，1617 行）

- `FoxgloveClient`（`WS/FoxgloveClient.ts`，子协议 `foxglove.sdk.v1` + 兼容 `foxglove.websocket.v1`）经 `WorkerSocketAdapter`（`worker.ts` 在 Web Worker 内收发 WebSocket，ArrayBuffer transfer）隔离主线程。
- 事件：`open`（重置会话态）/`serverInfo`（capabilities/sessionId/supportedEncodings/ROS_DISTRO→profile）/`advertise`（channels→topics/datatypes）/`subscribe`/`messageData`（二进制解码）/`time`（canonical clock）/`status`/`connectionGraph`/`parameters`/`services`/`assets`。
- **自动重连**：close 后 3s `#open`；连接 10s 超时 abort。
- **全局时间边界（DeepWay 定制）**：只允许主定位消息推进 canonical clock，`/v2v/localization/output` 作普通消息分发但不改全局时间轴（见 docs/features/data-socket/README.md）。
- 能力：advertise/callServices/parameters/assets/connectionGraph 按 serverInfo.capabilities 动态启用。

## 4. 消息管线与转换

### 4.1 MessagePipeline（`SB/components/MessagePipeline/`）

```mermaid
sequenceDiagram
    participant P as Player
    participant L as createPlayerListener
    participant S as zustand store
    participant R as React 渲染
    participant A as PanelExtensionAdapter
    P->>L: listener(PlayerState)
    L->>L: MessageOrderTracker/EventTimeStatsTracker 校验
    L->>S: dispatch update-player-state
    S->>S: updatePlayerStateAction 按 subscriberIdsByTopic 分桶
    S->>R: useStore(selector) 触发渲染
    R->>A: useLayoutEffect buildRenderState
    A->>A: convertMessage + renderFn(renderState, done)
    A->>S: done() → resumeFrame
    R->>L: renderDone() (useLayoutEffect)
    L->>L: setTimeout(剩余帧时间) → pauseFrameForPromises
    L-->>P: resolve Promise（Player 继续下一帧）
```

- `index.tsx`：`MessagePipelineProvider` 按 player 重建 store；`mergeSubscriptions([...subscriptions, ...getSensorParamsSubscriptions(sortedTopics)])`（**内建自动订阅 /sensorparams**，`SB/util/sensorParams.ts`）；0ms debounce `player.setSubscriptions`；`MESSAGE_RATE` 限制 fps（默认 60）；`createPlayerListener` 提取到模块级防 V8 闭包内存泄漏。
- `store.ts`：`updatePlayerStateAction`（L352）把 `activeData.messages` 按 `subscriberIdsByTopic` 分桶到 `messageEventsBySubscriberId`，维护 `lastMessageEventByTopic`（新订阅者补发最后一条）；`updateSubscriberAction`（L257）重建订阅索引；`pauseFrame(name)` 用 Condvar 注册帧暂停 Promise。
- `subscriptions.ts`：`mergeSubscriptions` 合并同 topic 订阅；`samplingGuard.ts`：**`latest-per-render-tick` 采样请求只有 `samplingAuthorized===true`（可信内部链路）才保留**，否则剥离。
- `selectors.ts`：`getTopicToSchemaNameMap` 等派生选择器。

### 4.2 消息转换（messageConverters）

`SB/messageConverters/builtinConverters.ts` 注册 25+ 转换器（`RegisterMessageConverterArgs`，`SU/index.ts` L620：`fromSchemaName/toSchemaName/converter`）。**按 schemaName 匹配**，把 DeepWay 私有 proto 转 foxglove 标准：

| 转换器文件 | 输入 schema（举例） | 输出 | 消费面板 |
|---|---|---|---|
| `tfConverter.ts` | TFMessage | foxglove.FrameTransforms | 3D TF |
| `calibrationConverter.ts` | TransForms(/sensorparams) | foxglove.FrameTransforms | 3D 外参 |
| `sensorParamsCameraInfoConverter.ts` | TransForms | sensor_msgs/CameraInfo | 3D 相机模型 |
| `pointCloudSourceTypeConverter.ts` | PointCloud2(按 source_type) | PointCloud2(写死 frame_id) | 3D 点云 |
| `radarConverter.ts` | DeepwayRadarObsArray | PointCloud2 | 3D 雷达点 |
| `obstacleConverters.ts` | EmObstacles/OccObstacles/PredictionObstacles/Objects/SensorFrameMessage/TrailerDetection/PredictionLeadVehicles/PscStateOutput | MarkerArray | 3D 障碍物 |
| `laneAndPathConverters.ts` | EmLanes/LaneLines/Planning/LocalizeOutput/GlobalLocalizeResult/SensorGps/LocalLocalizeResult | MarkerArray/LocationFix/PoseInFrame | 3D 车道/路径、Map/BMap |
| `pncConverters.ts` | ReferenceLines/SafetyOutput/Control/RoutingInfo/Planning/Control | MarkerArray/PlanningDebugPlots/ControlDebugPlots | 3D、Plot/DynamicCharts |

辅助：`objectTaxonomy.ts`（EM 分类 taxonomy）、`colors.ts`（配色/EM_TYPE_COLORS）、`markerHelpers.ts`（marker 几何/速度色带 TRAJ_COLOR_BAR）、`coordinateFrames.ts`、`obstacleDecisionCache.ts`。**完整 topic↔converter↔展示映射见根目录 `convert-topic-3d-mapping.md`**。

### 4.3 时间策略（DeepWay 定制）

- `SB/util/timePolicy.ts`：`TimeBasis`(timelineTime/eventTime)、`MessageTimeBasis`(business/receive)、`TopicTimeClass`(realtime/low-rate/event/static)、`getTopicStaleTimeout`、`areTimeDomainsComparable`（server 时钟与设备业务时钟不可直接比较）。
- `SB/players/normalizeMessageTimestamps.ts`：`computeMessageTimeInfo`（业务时间元数据+质量）、`normalizeMessageTimestampsInPlace`（DeepWay `common_header.timestamp_sec` 归一为 header.stamp；receive 模式用 receiveTime 覆盖）。
- `SB/players/normalizeMessageFrameIds.ts`：frame_id 归一。
- `SB/panels/ThreeDeeRender/staleTopics.ts`：`isStaleTopicMessage`（currentTime-receiveTime>timeout 判过期，3D 隐藏滞后内容）。

## 5. 3D 渲染（ThreeDeeRender）

### 5.1 组件链

`SB/panels/ThreeDeeRender/index.tsx`（initPanel+createSyncRoot）→ `ThreeDeeRender.tsx`（1480 行，React 组件）→ `Renderer.ts`（1856 行，three.js 渲染器）。

- `ThreeDeeRender.tsx`：`context.onRender`（L704）接收 RenderState→setCurrentTime/setCurrentFrameMessages/setTopics/setDidSeek；`context.watch("currentFrame"/"allFrames"/"currentTime"/"didSeek"/"topics"/"parameters"/"colorScheme"/"sharedPanelState"/"appSettings")`；按 `renderer.getSubscriptions()`+config.topics 可见性+boardMode 构建订阅（L756），`context.subscribe`/`unstable_subscribeMessageRange`（TF 预加载）。
- `Renderer.ts`：持有 `gl`(WebGLRenderer)、`sceneExtensions` Map、`transformTree`(TransformTree+ObjectPool)、`topicSubscriptions`/`schemaSubscriptions`、`cameraHandler`、`settings`(SettingsManager)、`hud`、`modelCache`、`labelPool`/`markerPool`/`sharedGeometry`。

### 5.2 渲染循环

```mermaid
flowchart LR
    MSG[MessageEvent 批] --> AMB[addMessageEventBatch L1145]
    AMB --> AF[addMessageEvent<br/>抽取 frame_id→addCoordinateFrame]
    AMB --> QK[queueByKey<br/>按 topic/schema 入队]
    RAF[animationFrame rAF L1352<br/>MIN_3D_FRAME_INTERVAL_MS 节流] --> FH[#frameHandler L1399]
    QK --> HSQ[#handleSubscriptionQueues L1439<br/>逐订阅 handler 处理队列]
    FH --> HSQ
    FH --> SF[emit startFrame<br/>逐 SceneExtension.startFrame L1421<br/>updatePose 对齐 TF]
    SF --> GL[gl.render scene,camera]
    GL --> EF[emit endFrame]
```

- `addMessageEventBatch`（L1145）：过滤过期消息（`#isSuppressedStaleMessage`）→逐条 `addMessageEvent` 抽 frame_id→按 topic/schema 分组→`queueByKey` 入订阅队列。
- `#frameHandler`（L1399）：`#handleSubscriptionQueues`（处理队列调 handler 更新 Renderable）→`#updateFrameErrors`/`#updateFixedFrameId`/`#updateResolution`→`gl.clear`→emit startFrame→逐扩展 `startFrame(currentTime, renderFrameId, fixedFrameId)`（内部 `updatePose` 用 transformTree 对齐）→`gl.render`→选中物 backdrop 二次渲染→emit endFrame。
- `animationFrame`（L1352）：rAF 驱动，3D 模式按 `MIN_3D_FRAME_INTERVAL_MS` 节流对齐刷新边界；`queueAnimationFrame` 按需触发。
- `handleSeek`（L575）/`handleAllFramesMessages`（L692）：seek 时清状态、用 allFrames 重建。

### 5.3 SceneExtension 体系

- `SceneExtension.ts`（293 行）：基类，`renderables` Map、`getSubscriptions()`、`startFrame()`（自动 updatePose）、`settingsNodes()`/`handleSettingsAction`、`getContextMenuItems`、`getDropEffectForPath`。
- `Renderable.ts`：可渲染对象基类（pose/visibility/settings）。
- `SceneExtensionConfig.ts`：`DEFAULT_SCENE_EXTENSION_CONFIG`，`reserved`(imageMode/measurementTool/publishClickTool) + `extensionsById`（28 扩展）：

| 扩展 | 文件 | 用途 |
|---|---|---|
| Markers | renderables/Markers.ts | foxglove.MarkerArray（converter 产物主入口） |
| PointClouds | renderables/PointClouds.ts | PointCloud2 点云 |
| Images / Cameras | renderables/Images.ts / Cameras.ts | 图像投影/相机 frustum |
| ImageMode | renderables/ImageMode/ImageMode.ts | 2D 图像模式（reserved） |
| FrameAxes / Grids / FoxgloveGrid | renderables/FrameAxes.ts / Grids.ts / FoxgloveGrid.ts | 坐标轴/网格 |
| **EgoVehicles** | renderables/EgoVehicles.ts | 自车牵引车+挂车模型 |
| **TrackHistory** | renderables/TrackHistory.ts | 自车/领航车历史轨迹 |
| **LeadVehicleEmFilter** | renderables/LeadVehicleEmFilter.ts | 领航车 EM 替换（先于 Markers） |
| **AebTargets** | renderables/AebTargets.ts | AEB 虚拟目标 |
| **TrafficLights / TollGates / TrafficControlAnchors** | renderables/TrafficLights.ts / TollGates.ts / TrafficControlAnchors.ts | 红绿灯/收费杆/交通控制锚点 |
| **NNOccupancy** | renderables/NNOccupancy.ts | NN OCC voxel（不经 MarkerArray） |
| **FrontFourDRadar** | renderables/FrontFourDRadar.ts | 前向 4D 雷达 |
| Poses/PoseArrays/Polygons/LaserScans/OccupancyGrids/Urdfs/VelodyneScans/SceneEntities/SceneSettings/PublishSettings | renderables/*.ts | 位姿/多边形/激光/占用栅格/URDF/_velodyne/场景实体/设置/发布 |
| MeasurementTool / PublishClickTool | renderables/MeasurementTool.ts / PublishClickTool.ts | 测距/点击发布（reserved） |

- **多板模式（DeepWay）**：`boardTopics.ts`（Board=main/slave，`isTopicEnabledForBoardMode` 按 `/v2v/` 前缀过滤），AppBar `BoardModeToggle` 切换。
- **信息覆盖层/图例（DeepWay）**：`infoOverlay.ts`/`legacyInfoOverlay.ts`（`/__lichtblick/overlay/*.text` 本地合成）、`Legend.tsx`/`legendTopicMap.ts`、`RendererOverlay.tsx`（pointer-events:none 容器+auto 按钮）。
- **平滑折线**：`packages/threepro/src/SmoothPolyline.ts`（轨迹平滑）。

## 6. 状态管理

**无单一全局 store**，按域分治（docs/arch/packages-state-and-flow.md）：

| 域 | 拥有者 | 机制 |
|---|---|---|
| 消息/播放 | MessagePipeline | zustand store（`createMessagePipelineStore`），`useMessagePipeline(selector)` |
| 当前布局 | CurrentLayoutProvider | React useState + ref + listener 广播（`setLayoutState`），`panelsReducer` 处理面板动作 |
| 布局存储/同步 | LayoutManager | EventEmitter + MutexLocked 串行化 + busyCount |
| 工作区 UI | WorkspaceContextProvider | zustand（侧边栏/对话框/选中面板） |
| 扩展目录 | ExtensionCatalogProvider | zustand（installedPanels/Converters/…） |
| 用户脚本 | UserScriptStateContext | zustand |
| 时间轴交互 | TimelineInteractionStateProvider | Context（hover/previewTime） |
| 告警 | AlertsContextProvider | Context |
| 登录用户 | DeepWayAuthProvider | CurrentUserContext |
| 应用配置 | IAppConfiguration | Web:LocalStorageAppConfiguration / Desktop:桥接原生 |
| 平台窗口/菜单 | suite-desktop 桥接 | INativeWindow/INativeAppMenu Context |

**StudioApp Provider 装配顺序**（`SB/StudioApp.tsx`，顺序敏感）：
`DeepWayAuthProvider`（注入 CurrentUserContext）→ `RemoteLayoutStorageGate`（据 currentUser 注入远端存储）→ `LayoutManagerProvider` → `LayoutStorageContext` → `UserProfileLocalStorageProvider` → `CurrentLayoutProvider` → `AlertsContextProvider` → `StudioLogsSettingsProvider` → `StudioToastProvider` → … → `ExtensionCatalogProvider`(builtinMessageConverters) → `PanelCatalogProvider` → `PlayerManager` → `DndProvider` → `Workspace`。

## 7. DeepWay 定制点汇总（相对上游）

| 定制 | 锚点 | 说明 |
|---|---|---|
| ebag 数据源 | `SB/players/IterablePlayer/Ebag/`、`SB/dataSources/EbagLocalDataSourceFactory.ts` | 私有录包格式，本地+远程+多文件 |
| 自动驾驶 converter | `SB/messageConverters/{obstacle,laneAndPath,pnc,radar,calibration,…}Converters.ts` | 25+ 私有 proto→foxglove |
| 3D 专用图层 | `SB/panels/ThreeDeeRender/renderables/{EgoVehicles,TrackHistory,TrafficLights,TollGates,NNOccupancy,AebTargets,LeadVehicleEmFilter}.ts` | 自车/领航车/红绿灯/收费杆/OCC |
| 百度地图面板 | `SB/panels/BMap/BMapPanel.tsx` | BMapGL WebGL，国内可用，GCJ-02→BD-09 |
| H.265 解码 | `DEN/video/h265/`、`SB/panels/DirectH265Video/`、`SD/main/nativeVideo/` | WebCodecs/Electron mpv/Chrome VA-API |
| 双时间基+过期 | `SB/util/timePolicy.ts`、`SB/players/normalizeMessageTimestamps.ts`、`staleTopics.ts` | business/receive，时钟域判定 |
| 门户登录 | `SB/providers/DeepWayAuthProvider.tsx`、`SB/utils/auth.ts` | dw-open-token/social-login，token 共享 |
| 远端布局 | `SB/api/layouts/DeepWayLayoutStorage.ts`、`SB/services/http/DeepWayHttpService.ts`、`RemoteLayoutStorageGate.tsx` | /admin-api/data/visual/layout/* |
| autodrive 默认布局 | `packages/suite-web/public/autodrive-layouts.json`、`CurrentLayoutProvider.loadBundledDefaultLayout` | 新用户自动应用，版本升级守卫 |
| 多板模式 | `SB/panels/ThreeDeeRender/boardTopics.ts`、`AppBar/BoardModeToggle.tsx` | main/slave（/v2v/） |
| 信息覆盖层/图例 | `infoOverlay.ts`/`legacyInfoOverlay.ts`/`Legend.tsx`/`legendTopicMap.ts` | 本地合成 overlay text |
| AI 控制面 | `packages/lichtblick-ai*`、`SD/main/aiControl.ts`、`SD/renderer/AIControlBridge.tsx` | CLI/MCP/headless，端口 52631 |
| nginx 部署定制 | 根 `nginx.conf` | 门户 CORS map、/help/ 帮助站、SPA fallback |
| Docker 默认布局注入 | 根 `Dockerfile` | entrypoint 替换 index.html 占位符 |
| i18n 中文 | `SB/i18n/zh-CN/` | 每命名空间一文件 |
| 采样守卫 | `SB/players/samplingGuard.ts` | latest-per-render-tick 需显式授权 |

> 上游通用能力（MCAP/rosbridge/ROS1/Ulog/Velodyne/扩展系统/布局迁移/主题）保留。定制以「新增」为主，少量修改（远程工厂加 .ebag、MessagePipeline 加 sensorparams 内建订阅、WebSocket 全局时间边界、CurrentLayoutProvider 加 bundled 默认布局）。