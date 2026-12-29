# 08 — 术语表（lichtblick）

> 路径约定见 [AGENT.md](AGENT.md)。每条术语带代码锚点，便于跳转验证。

## A. 核心运行时

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **Player** | 管理播放状态/订阅/时间/消息流的统一接口；所有数据源归一为 Player | `SB/players/types.ts` L46 `interface Player` |
| **PlayerState** | Player 向 UI 广播的状态：presence/progress/capabilities/profile/playerId/activeData | `SB/players/types.ts` L110 |
| **PlayerPresence** | 连接状态枚举：NOT_PRESENT/INITIALIZING/RECONNECTING/BUFFERING/PRESENT/ERROR | `SB/players/types.ts` L89 |
| **PlayerCapabilities** | 能力位：playbackControl/setSpeed/advertise/callServices/getParameters/setParameters/assets/connectionGraph | `SB/players/constants.ts` `PLAYER_CAPABILITIES` |
| **activeData** | PlayerState 中实际渲染数据：messages/currentTime/startTime/endTime/isPlaying/speed/lastSeekTime/topics/topicStats/datatypes/parameters | `SB/players/types.ts` L148 |
| **MessagePipeline** | Player 与面板间的 zustand 消息管线：订阅合并、消息分桶、背压 | `SB/components/MessagePipeline/{index.tsx,store.ts}` |
| **背压 (backpressure)** | listener 返回 Promise，UI renderDone 才 resolve，Player 据此节流；三级：listener Promise / renderDone+pauseFrameForPromises / 面板 pauseFrame+done | `SB/components/MessagePipeline/index.tsx` L255 createPlayerListener；`store.ts` L246 pauseFrame |
| **renderDone** | React useLayoutEffect 通知管线本帧渲染完成 | `SB/components/MessagePipeline/index.tsx` L153/L299 |
| **messageEventsBySubscriberId** | 按订阅者 id 分桶的消息 Map，面板据此渲染 | `SB/components/MessagePipeline/store.ts` L352 updatePlayerStateAction |
| **subscriberIdsByTopic** | topic→订阅者 id 列表索引 | `store.ts` L272 |
| **lastMessageEventByTopic** | 每 topic 最后一条消息，新订阅者补发 | `store.ts` L301/L373 |
| **mergeSubscriptions** | 合并同 topic 订阅（fields/preloadType/sampling） | `SB/components/MessagePipeline/subscriptions.ts` |
| **samplingGuard** | latest-per-render-tick 采样仅 samplingAuthorized===true 保留 | `SB/players/samplingGuard.ts` L19 |
| **IDataSourceFactory** | 数据源工厂：id/type(connection/file/sample)/initialize→Player | `SB/context/PlayerSelectionContext.ts` |
| **PlayerManager** | 数据源选择 + 三层 Player 包装（base→TopicAliasing→UserScript） | `SB/components/PlayerManager.tsx` L90 |
| **TopicAliasingPlayer** | topic 别名包装（aliasedFromName），如 /sensorparams→camera_info | `SB/players/TopicAliasingPlayer/TopicAliasingPlayer.ts` L38 |
| **UserScriptPlayer** | 用户 TS 脚本包装（Worker 编译运行，NodePlayground 编辑） | `SB/players/UserScriptPlayer/index.ts` |
| **IIterableSource** | 可迭代源接口：initialize/messageIterator/getBackfillMessages/IMessageCursor | `SB/players/IterablePlayer/IIterableSource.ts` L168 |
| **IterablePlayer** | 文件回放状态机（preinit/initialize/start-play/idle/seek-backfill/play/close） | `SB/players/IterablePlayer/IterablePlayer.ts` L502 #runState |
| **BlockLoader** | 后台全历史块预加载（2GiB/100 块/0.1s 最小块） | `SB/players/IterablePlayer/BlockLoader.ts`；IterablePlayer.ts L68/81/75 |
| **BlockCache / MessageBlock** | 预加载消息块缓存结构 | `SB/players/types.ts` L277/L265 |
| **getBackfillMessages** | seek 后反向取每 topic 最新一条 | `IIterableSource.ts` L111；IterablePlayer.ts L874 #stateSeekBackfill |
| **Filelike** | 文件读取抽象 read(offset,length)+size()，统一本地/远程 | `SB/players/IterablePlayer/Ebag/EbagReader.ts`；`SB/util/CachedFilelike.ts` |
| **Comlink** | 主线程↔Worker RPC（解码/解码器隔离） | `SB/players/IterablePlayer/WorkerSerializedIterableSource.ts`；`packages/comlink-transfer-handlers` |

## B. 消息与 schema

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **MessageEvent** | 统一消息事件：topic/schemaName/receiveTime/publishTime/timeInfo/message/sizeInBytes/originalMessageEvent | `SU/index.ts` L174 |
| **Topic** | 话题：name/schemaName/aliasedFromName | `SU/index.ts` L98；`SB/players/types.ts` L217 |
| **schemaName** | schema 标识，**converter 按此匹配（非 topic）** | `SU/index.ts` L180；`SB/messageConverters/builtinConverters.ts` |
| **datatype / RosDatatypes** | ROS 数据类型名→MessageDefinition Map | `SB/types/RosDatatypes.ts`；`SB/players/types.ts` L200 |
| **MessageDefinition** | ROS msg 定义结构 | `@lichtblick/message-definition` |
| **receiveTime** | 播放时间轴时间（落盘/到达），≠业务测量时间 | `SU/index.ts` L187 |
| **publishTime** | 原始发布时间（部分源） | `SU/index.ts` L194 |
| **timeInfo / MessageTimeInfo** | 业务时间元数据：eventTime/eventTimeSource/eventTimeQuality | `SU/index.ts` L87/L199 |
| **business time / receive time** | 双时间基：业务测量时间 / 落盘到达时间 | `SB/util/timePolicy.ts` L5 MessageTimeBasis |
| **MessageTimeBasis** | "business"\|"receive"，用户全局选择，变化重建 Player | `SB/util/timePolicy.ts`；`SB/components/PlayerManager.tsx` L165 |
| **normalizeMessageTimestamps** | DeepWay common_header.timestamp_sec 归一为 header.stamp+timeInfo | `SB/players/normalizeMessageTimestamps.ts` L157/L267 |
| **timePolicy** | 时间策略：TopicTimeClass/stale 超时/时钟域可比性 | `SB/util/timePolicy.ts` L11 |
| **TopicTimeClass** | realtime/low-rate/event/static | `timePolicy.ts` L6 |
| **stale topic** | 业务时间滞后播放时间轴超阈值→3D 隐藏 | `SB/panels/ThreeDeeRender/staleTopics.ts` L13 isStaleTopicMessage |
| **canonical clock** | WebSocket 全局时钟，仅主定位推进（/v2v 排除） | `SB/players/FoxgloveWebSocketPlayer/{index.ts,clock.ts}` |
| **messageConverter** | schemaName→schemaName 转换器（私有 proto→foxglove 标准） | `SU/index.ts` L620 RegisterMessageConverterArgs；`SB/messageConverters/builtinConverters.ts` L40 |
| **convertTo** | 订阅时强制转换目标 schema | `SU/index.ts` L120 Subscription；`SB/components/PanelExtensionAdapter/renderState.ts` |
| **originalMessageEvent** | 转换后保留的原始消息 | `SU/index.ts` L213 |
| **parseChannel** | MCAP channel→reader（ros1msg/ros2msg/ros2idl/json/flatbuffer/protobuf/cdr/omgidl） | `MCAP/parseChannel.ts` L87 |
| **FileDescriptorSet (FDS)** | protobuf 自包含描述集，proto→protoc→.bin→protobuf.load | `scripts/generate-fds.sh`；`MCAP/parseProtobufSchema.ts` |
| **msg_def** | ebag Connection 中自定义 protobuf wire format schema | `SB/players/IterablePlayer/Ebag/msgDefParser.ts` |
| **foxglove schemas** | @foxglove/schemas 标准消息（MarkerArray/PointCloud2/FrameTransforms/LocationFix/PoseInFrame/CameraInfo/CompressedVideo…） | `packages/suite-base/package.json` @foxglove/schemas 1.9.0 |

## C. 面板与扩展

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **Panel** | 可视化面板（31 内建+扩展），统一 PanelExtensionAdapter 托管 | `SB/panels/index.ts` getBuiltin；`SB/components/Panel.tsx` |
| **PanelInfo** | 面板注册项：title/type/description/thumbnail/module/hasCustomToolbar/hideOnHttps/desktopOnly | `SB/context/PanelCatalogContext.ts` |
| **PanelExtensionContext** | 面板运行时上下文：subscribe/watch/onRender/seekPlayback/pauseFrame/publish/callService… | `SU/index.ts` L391 |
| **PanelExtensionAdapter** | 内建/扩展面板统一适配器，构造 context+buildRenderState+背压 | `SB/components/PanelExtensionAdapter/PanelExtensionAdapter.tsx` L120 |
| **initPanel** | 面板初始化入口（context→挂载 React/渲染器） | `SU/index.ts` L576 ExtensionPanelRegistration |
| **watch** | 声明关注的 RenderState 字段 | `SU/index.ts` PanelExtensionContext.watch |
| **onRender** | 每帧渲染回调 (renderState, done) | `SU/index.ts`；`SB/panels/ThreeDeeRender/ThreeDeeRender.tsx` L704 |
| **RenderState** | 每帧渲染态：currentFrame/allFrames/didSeek/currentTime/topics/variables/parameters/sharedPanelState/colorScheme/appSettings | `SU/index.ts` L250 |
| **currentFrame / allFrames** | 本帧新消息 / 尽力全量消息 | `SU/index.ts` L254/L266 |
| **didSeek** | 数据源 seek 过→面板清陈旧态 | `SU/index.ts` L261 |
| **buildRenderState** | 按输入计算最新渲染态（reducer 式） | `SB/components/PanelExtensionAdapter/renderState.ts` initRenderStateBuilder |
| **PanelAPI** | 面板消费 Hook：useMessagesByTopic/useMessageReducer/useBlocksSubscriptions/useDataSourceInfo/useConfigById | `SB/PanelAPI/` |
| **subscribeMessageRange** | 历史区间订阅（TF 预加载） | `SB/components/PanelExtensionAdapter/useSubscribeMessageRange.ts`；SU L339 |
| **sharedPanelState** | 同类型面板共享瞬态 | `SU/index.ts` L279；`SB/components/PanelExtensionAdapter/useSharedPanelState.ts` |
| **GlobalVariables / variables** | 布局级全局变量，面板/脚本可读 | `SB/hooks/useGlobalVariables.ts`；SU L286 |
| **Extension / ExtensionContext** | 扩展（.foxe），activate 注册贡献点 | `SU/index.ts` L655/L688 |
| **贡献点** | registerPanel/registerMessageConverter/registerTopicAliasFunction/registerCameraModel | `SU/index.ts` ExtensionContext |
| **ExtensionCatalog** | 已安装扩展目录（installedPanels/Converters/AliasFunctions/CameraModels） | `SB/context/ExtensionCatalogContext.ts`；`SB/providers/ExtensionCatalogProvider/` |
| **IExtensionLoader** | 扩展加载器：IdbExtensionLoader(org/local)/RemoteExtensionLoader | `SB/services/extension/IExtensionLoader.ts` |
| **foxgloveConfigVersion** | 面板配置版本号，防旧实现读新配置 | `SB/components/PanelExtensionAdapter/PanelExtensionAdapter.tsx` L79 VERSION_CONFIG_KEY |
| **SettingsTree** | 面板设置树（字段/节点/动作） | `SU/index.ts` L741-1117；`SB/panels/ThreeDeeRender/SettingsManager.ts` |
| **NodePlayground** | 用户脚本面板（Monaco TS 编辑） | `SB/panels/UserScriptEditor/` |
| **createSyncRoot** | 面板 React 同步根挂载 | `SB/panels/createSyncRoot.tsx` |

## D. 3D 渲染

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **ThreeDeeRender** | 3D 面板（type "3D"），React 组件+Renderer | `SB/panels/ThreeDeeRender/{index.tsx,ThreeDeeRender.tsx}` |
| **Renderer** | three.js 渲染器：gl/sceneExtensions/transformTree/订阅队列/相机/设置 | `SB/panels/ThreeDeeRender/Renderer.ts` L181-258 |
| **IRenderer** | Renderer 接口 | `SB/panels/ThreeDeeRender/IRenderer.ts` |
| **SceneExtension** | 场景扩展基类：renderables/getSubscriptions/startFrame/settingsNodes | `SB/panels/ThreeDeeRender/SceneExtension.ts` L54 |
| **SceneExtensionConfig** | 扩展清单（28+3 reserved） | `SB/panels/ThreeDeeRender/SceneExtensionConfig.ts` DEFAULT_SCENE_EXTENSION_CONFIG |
| **Renderable** | 可渲染对象基类（pose/visibility/settings） | `SB/panels/ThreeDeeRender/Renderable.ts` |
| **startFrame / endFrame** | 帧开始/结束事件，扩展 startFrame 内 updatePose 对齐 TF | `Renderer.ts` L1408/L1433；`SceneExtension.ts` L205 |
| **#frameHandler** | 帧处理：订阅队列→startFrame→gl.render→endFrame | `Renderer.ts` L1399 |
| **addMessageEventBatch** | 消息批入队（抽 frame_id+按 topic/schema 分组） | `Renderer.ts` L1145 |
| **queueByKey / #handleSubscriptionQueues** | 按 topic/schema 入队 / 逐订阅 handler 处理 | `Renderer.ts` L1171/L1439 |
| **topicSubscriptions / schemaSubscriptions** | 按 topic / schema 的订阅队列 Map | `Renderer.ts` L203/L205 |
| **transformTree / TF** | 坐标变换树（REP-103），frame 间位姿 | `Renderer.ts` L248 TransformTree+ObjectPool |
| **frame / frame_id** | 坐标系标识（vehicle/map/传感器…） | `Renderer.ts` L1237 addCoordinateFrame；`SB/panels/ThreeDeeRender/renderables/transforms.ts` |
| **fixedFrameId / followFrameId / renderFrameId** | 固定系/跟随系/渲染系 | `Renderer.ts` L252/L253/L1414 |
| **FALLBACK_FRAME_ID** | 无 TF 时回退坐标系 | `Renderer.ts` L1417 CoordinateFrame |
| **normalizeFrameId** | ROS 模式去前导斜杠（tf2 兼容） | `Renderer.ts` L1230 |
| **Markers** | foxglove.MarkerArray 渲染扩展（converter 产物主入口） | `SB/panels/ThreeDeeRender/renderables/Markers.ts` |
| **PointClouds** | PointCloud2 点云渲染 | `renderables/PointClouds.ts` |
| **EgoVehicles** | 自车牵引车+挂车模型（DeepWay） | `renderables/EgoVehicles.ts` |
| **TrackHistory** | 自车/领航车历史轨迹（DeepWay） | `renderables/TrackHistory.ts` |
| **LeadVehicleEmFilter** | 领航车 EM 替换（先于 Markers，DeepWay） | `renderables/LeadVehicleEmFilter.ts` |
| **TrafficLights / TollGates** | 红绿灯/收费杆状态（DeepWay） | `renderables/TrafficLights.ts`/`TollGates.ts`/`TrafficControlAnchors.ts` |
| **NNOccupancy** | NN OCC voxel（不经 MarkerArray，DeepWay） | `renderables/NNOccupancy.ts` |
| **AebTargets** | AEB 虚拟目标（DeepWay） | `renderables/AebTargets.ts` |
| **ImageMode** | 2D 图像模式（reserved） | `renderables/ImageMode/ImageMode.ts` |
| **boardMode / main / slave** | 多板模式（/v2v/ 前缀过滤，DeepWay） | `SB/panels/ThreeDeeRender/boardTopics.ts` L10-13 |
| **infoOverlay / legacyInfoOverlay** | 3D 信息覆盖层（/__lichtblick/overlay/*.text 本地合成，DeepWay） | `SB/panels/ThreeDeeRender/{infoOverlay,legacyInfoOverlay}.ts` |
| **Legend / legendTopicMap** | 图例（暗色玻璃浮卡，DeepWay） | `SB/panels/ThreeDeeRender/{Legend.tsx,legendTopicMap.ts}` |
| **RendererOverlay** | 渲染覆盖层容器（pointer-events:none+按钮 auto） | `SB/panels/ThreeDeeRender/RendererOverlay.tsx` |
| **SmoothPolyline** | 平滑折线（轨迹） | `packages/threepro/src/SmoothPolyline.ts` |
| **objectTaxonomy** | EM 障碍物分类 taxonomy | `SB/messageConverters/objectTaxonomy.ts` |
| **TRAJ_COLOR_BAR** | 速度渐变色带（995 色，SPEED_COLOR_MAX=28） | `SB/messageConverters/markerHelpers.ts` |
| **HUD** | 平视显示项 | `SB/panels/ThreeDeeRender/{HUD.tsx,HUDItemManager.ts}` |
| **Picker** | 3D 拾取 | `SB/panels/ThreeDeeRender/Picker.ts` |
| **ModelCache / SharedGeometry / labelPool / markerPool** | 模型缓存/共享几何/标签池/标记池 | `Renderer.ts` L237/L256-258 |

## E. 数据源与格式

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **ebag** | DeepWay 私有录包格式（类 ROSBag V2.1，op 0x02-0x07） | `SB/players/IterablePlayer/Ebag/EbagReader.ts`；docs/features/ebag-local/impl-format.md |
| **eager / lazy** | ebag 索引加载模式：本地全量 / 远程首帧按需+后台批量 | `EbagReader.ts` L26 EbagReaderMode |
| **MCAP** | 机器人录包格式（@mcap/core），索引/无索引双路径 | `SB/players/IterablePlayer/Mcap/`；`MCAP/` |
| **bag / db3 / ulg** | ROS1 bag / ROS2 SQLite db3 / PX4 Ulog | `SB/players/IterablePlayer/{BagIterableSource,rosdb3,ulog}` |
| **Foxglove WebSocket** | 实时协议 foxglove.sdk.v1（兼容 foxglove.websocket.v1） | `WS/FoxgloveClient.ts` L61；`SB/players/FoxgloveWebSocketPlayer/` |
| **rosbridge** | rosbridge_suite WebSocket（roslibjs） | `SB/players/RosbridgePlayer.ts` |
| **Velodyne** | Velodyne LiDAR UDP→/velodyne_points | `SB/players/VelodynePlayer.ts` |
| **RemoteDataSourceFactory** | 远程文件（.bag/.mcap/.ebag/.db3，HTTP Range，多 URL） | `SB/dataSources/RemoteDataSourceFactory.tsx` L75 |
| **MultiIterableSource** | 多文件时间归并/topic 合并/最新回填 | `SB/players/IterablePlayer/shared/` |
| **BrowserHttpReader / CachedFilelike** | 远程 HTTP Range 读取 / 200MiB LRU 字节缓存 | `SB/util/{BrowserHttpReader,CachedFilelike}.ts` |
| **sensorparams** | 传感器标定 topic（TransForms），内建自动订阅 | `SB/util/sensorParams.ts` L13/L135 |
| **camera_info alias** | /sensorparams→各相机 camera_info 别名 | `SB/players/TopicAliasingPlayer/builtinTopicAliasFunctions.ts` |
| **nuScenes** | 示例数据集 | `SB/dataSources/SampleNuscenesDataSourceFactory.ts` |

## F. 布局与状态

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **Layout** | 布局领域对象：id/name/permission/baseline/working/syncInfo | `SB/services/ILayoutStorage.ts` L42 |
| **LayoutData** | 布局数据：configById/layout(mosaic 树)/globalVariables/playbackConfig/userNodes/version | `SB/context/CurrentLayoutContext/actions.ts` L32 |
| **baseline / working** | 类 Git 双层：最后保存版 / 编辑中副本 | `ILayoutStorage.ts` L55/L60 |
| **syncInfo / LayoutSyncStatus** | 同步状态：new/updated/tracked/locally-deleted/remotely-deleted | `ILayoutStorage.ts` L22/L36 |
| **LayoutManager** | 布局协调器：本地+远端 CRUD/同步/事件 | `SB/services/LayoutManager/LayoutManager.ts` L47 |
| **NamespacedLayoutStorage** | namespace 隔离（统一 "local"）+迁移 | `SB/services/LayoutManager/NamespacedLayoutStorage.ts` |
| **WriteThroughLayoutCache** | 内存缓存+写穿透 | `SB/services/LayoutManager/WriteThroughLayoutCache.ts` |
| **IdbLayoutStorage** | IndexedDB 持久化（"layouts" store，key=[namespace,id]） | `SB/IdbLayoutStorage.ts` L37 |
| **DeepWayLayoutStorage** | 远端布局 REST（/admin-api/data/visual/layout/*） | `SB/api/layouts/DeepWayLayoutStorage.ts` L78 |
| **RemoteLayoutStorageGate** | 据 currentUser 条件注入远端存储 | `SB/components/RemoteLayoutStorageGate.tsx` L19 |
| **CurrentLayoutProvider** | 当前布局状态入口：恢复/编辑/版本守卫/持久化 | `SB/providers/CurrentLayoutProvider/index.tsx` L89 |
| **panelsReducer** | 面板动作归约（CHANGE_PANEL_LAYOUT/SAVE_PANEL_CONFIGS/SPLIT_PANEL…） | `SB/providers/CurrentLayoutProvider/reducers.ts` L763 |
| **autodrive-layouts.json** | DeepWay 默认布局（web public/desktop CopyPlugin） | `packages/suite-web/public/autodrive-layouts.json` |
| **MAX_SUPPORTED_LAYOUT_VERSION** | 布局版本上限，超限触发升级/保留告警 | `SB/providers/CurrentLayoutProvider/constants.ts` |
| **MosaicNode** | react-mosaic 面板树（split/tab/leaf=panelId） | `SB/context/CurrentLayoutContext/actions.ts` L35 |
| **Workspace** | 工作区编排中心：面板/侧边栏/对话框/拖拽/播放控制 | `SB/Workspace.tsx` |
| **WorkspaceContextStore** | 工作区 UI 状态（zustand） | `SB/providers/WorkspaceContextProvider.tsx` |
| **AppSetting** | 用户设置枚举（MESSAGE_RATE/MESSAGE_TIME_BASIS/TIMEZONE/COLOR_SCHEME/LANGUAGE…） | `SB/AppSetting.ts` |
| **IAppConfiguration** | 应用配置抽象（Web:LocalStorage/Desktop:桥接） | `SB/context/AppConfigurationContext.ts`；`SW/services/LocalStorageAppConfiguration.ts` |
| **APP_CONFIG** | 构建期注入配置（apiUrl/dataVisualApiUrl/userApiUrl/openLoginDomain/appCode/poolCode/version） | `SB/constants/config.ts` |

## G. 登录与集成

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **DeepWayAuthProvider** | 门户登录 Provider（dw-open-token/accessToken→social-login/get-permission-info） | `SB/providers/DeepWayAuthProvider.tsx` L141 |
| **dw-open-token** | 统一登录回调令牌→换门户令牌 | `DeepWayAuthProvider.tsx` L160 |
| **ACCESS_TOKEN / REFRESH_TOKEN** | localStorage token key（与 adc-portal-admin 一致）+父域 cookie 回退 | `SB/utils/auth.ts` |
| **DeepWayHttpService** | 布局 HTTP 客户端（Bearer，401 跳登录，code 0/200） | `SB/services/http/DeepWayHttpService.ts` L11 |
| **CurrentUserContext** | 当前用户（id/avatarImageUrl/orgDisplayName）/signIn/signOut | `SB/context/CurrentUserContext.ts` |
| **OPEN_LOGIN_DOMAIN** | 门户登录域（adc-portal-test/adc-portal） | `.env.*`；`SB/constants/config.ts` |
| **DATA_VISUAL_API_URL** | 数据可视化 API 网关（adc-gw→adc-data-management） | `.env.*`；`DeepWayHttpService.ts` L15 |
| **微前端 CORS** | nginx 允许门户域跨域加载 js/mjs（CORP cross-origin） | 根 `nginx.conf` map+location |

## H. AI 控制

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **AI Control** | AI 控制面（语义排障/自动布局/自动订阅） | docs/features/ai-control/README.md |
| **capability** | AI 能力单元（TOPIC_LIST/TOPIC_SCHEMA/LAYOUT_*/PANEL_*/PLAYBACK_*…） | `packages/lichtblick-ai-contracts/src/capabilityIds.ts` |
| **CapabilityTransport** | 传输中立能力边界（call(capability,input)） | `packages/lichtblick-headless-sdk/src/client.ts` L31 |
| **headless SDK** | 无头客户端 createLichtblickClient（AppApi/DataSourceApi/PlaybackApi/TopicApi） | `packages/lichtblick-headless-sdk/src/{client,api,reading}.ts` |
| **CLI / MCP** | AI 入口（cli.ts 命令行 / mcp.ts stdio MCP） | `packages/lichtblick-ai/src/{cli,mcp}.ts` |
| **AI_CONTROL_PORT** | 桌面 AI HTTP 服务端口 52631 | `SD/main/aiControl.ts` L27 |
| **x-lichtblick-ai-token** | AI 服务鉴权头 | `SD/main/aiControl.ts` L30 |
| **AIControlBridge** | renderer↔main AI 桥 | `SD/renderer/AIControlBridge.tsx` |

## I. H.265 视频

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| **H.265 / HEVC** | 车载相机视频编码 | docs/features/h265/README.md |
| **WebCodecs** | 浏览器硬件解码 API（H265.ts/SPS.ts/Fmp4Muxer.ts） | `DEN/video/h265/` |
| **DirectH265Video** | H.265 直通面板（WebCodecsTrackDecoder/NativeH265SurfaceController） | `SB/panels/DirectH265Video/` |
| **NativeVideoSurfaceManager** | Electron 原生视频窗口（mpv） | `SD/main/nativeVideo/NativeVideoSurfaceManager.ts` |
| **ElectronH265Decoder** | 3D Images 内 Electron H265 解码 | `SB/panels/ThreeDeeRender/renderables/Images/ElectronH265Decoder.ts` |
| **VA-API runtime** | Chrome Linux 硬件解码运行时（libva+Intel media-driver） | `runtime/README.md`；`scripts/install-chrome-h265.sh` |
| **CompressedVideo** | foxglove 视频消息 schema（h264/h265） | `@foxglove/schemas` |

## J. 开发流程黑话（AGENTS.md / docs）

| 术语 | 含义 | 锚点 |
|---|---|---|
| **$topic-visualization** | 单 topic converter/renderable 修改 skill | AGENTS.md；`.agents/skills/topic-visualization/SKILL.md` |
| **$extension-visualization** | 跨 topic 关联/SceneExtension/synthetic topic skill | AGENTS.md；`.agents/skills/extension-visualization/SKILL.md` |
| **feature 文档** | docs/features/<name>/{README,design,impl}.md（status/owner/source_paths frontmatter） | docs/INDEX.md |
| **四处同步** | 开发指导→代码→用户说明→版本发布 | AGENTS.md |
| **source_paths** | feature README frontmatter 源码路径列表 | docs/INDEX.md |
| **Worktree 隔离** | 改动只在 Worktree 内，禁跨目录提交/push，端口隔离 | AGENTS.md |
| **CDP 验证** | chrome-devtools MCP 浏览器验证（仅用户明确要求） | AGENTS.md |
| **openspec** | spec 工作流 | `openspec/`；docs/features/openspec-workflow |