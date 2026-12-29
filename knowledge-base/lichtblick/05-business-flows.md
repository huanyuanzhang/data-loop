# 05 — 核心业务流（lichtblick）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 函数级调用链 → mermaid 时序图 → 数据去向。
> 行号为勘探快照，定位以类名/函数名为准。

## 流 1：数据源连接 → 消息订阅 → 面板渲染（文件回放主链路）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户/URL
    participant PM as PlayerManager
    participant F as IDataSourceFactory
    participant IP as IterablePlayer
    participant W as Worker(IIterableSource)
    participant MP as MessagePipeline(store)
    participant A as PanelExtensionAdapter
    participant P as 面板(Plot/3D/RawMessages)
    U->>PM: selectSource(sourceId,{type:"file",files})
    PM->>F: initialize({file,metricsCollector,messageTimeBasis})
    F-->>PM: basePlayer(IterablePlayer)
    PM->>PM: TopicAliasingPlayer→UserScriptPlayer 包装
    PM->>MP: MessagePipelineProvider player={userScriptPlayer}
    MP->>IP: setListener(listener)
    IP->>W: bufferedSource.initialize()
    W-->>IP: Initialization{start,end,topics,datatypes}
    IP->>IP: #stateInitialize→BlockLoader(2GiB)→delay100ms→start-play
    P->>A: context.subscribe([{topic,convertTo}])
    A->>MP: setSubscriptions(id,payloads)
    MP->>MP: mergeSubscriptions+getSensorParamsSubscriptions
    MP->>IP: setSubscriptions(merged) [0ms debounce]
    loop 每帧 #tick
        IP->>W: messageIterator 读≤300ms×speed
        W-->>IP: MessageEvent[]
        IP->>MP: listener(PlayerState) [#emitStateImpl]
        MP->>MP: updatePlayerStateAction 按 subscriberIdsByTopic 分桶
        MP->>A: useStore→useLayoutEffect
        A->>A: buildRenderState+convertMessage
        A->>P: renderFn(renderState,done)
        P-->>A: done()→resumeFrame
        A-->>MP: renderDone()
        MP-->>IP: resolve Promise(背压)
    end
```

### 函数级调用链

1. **选择数据源**：`SB/components/PlayerManager.tsx` `selectSource`(L204) → 按 `id/legacyIds` 找工厂 → `initializeSource`(L169) → `factory.initialize({...args, metricsCollector, messageTimeBasis})` → `setBasePlayer`。file 类型处理 `files`（多文件 `supportsMultiFile`）或 `handles`（FileSystemAccess 权限请求 L283-295）。
2. **三层包装**：`topicAliasPlayer = new TopicAliasingPlayer(basePlayer)`(L113) → `setAliasFunctions(builtin+扩展)`(L124) → `player = new UserScriptPlayer(topicAliasPlayer,…)`(L144) → `setUserScripts(layout.userNodes)`(L159) → `<MessagePipelineProvider player={player}>`(L361)。
3. **管线建 store**：`SB/components/MessagePipeline/index.tsx` `MessagePipelineProvider`(L109) → `createMessagePipelineStore`(L114, store.ts L102) → `player.setListener(listener)`(L205, createPlayerListener L255)。
4. **Player 初始化**：`SB/players/IterablePlayer/IterablePlayer.ts` constructor(L213)→`#runState`(L502)→`#stateInitialize`(L573)：`bufferedSource.initialize()`→start/end/topics/datatypes→`DeserializingIterableSource`(L660)→`BlockLoader`(L684, cacheSizeBytes=2GiB L68, MAX_BLOCKS=100 L81)→`freezeMetadata`(L603)→presence=PRESENT→`delay(START_DELAY_MS=100)`(L720)→`blockLoader.setTopics`→`#setState("start-play")`。
5. **面板订阅**：面板 `context.subscribe(subscriptions)` → PanelExtensionAdapter `setSubscriptions` → store `public.setSubscriptions(id,payloads)`(store.ts L161)→`dispatch update-subscriber`→`updateSubscriberAction`(L257) 重建 `subscriberIdsByTopic`+新 topic 补发 `lastMessageEventByTopic`。
6. **订阅合并下发**：`MessagePipelineProvider` `playerSubscriptions = mergeSubscriptions([...subscriptions, ...getSensorParamsSubscriptions(sortedTopics)])`(L124, `SB/util/sensorParams.ts` L135 **内建自动订阅 /sensorparams**) → `debouncedPlayerSetSubscriptions`(L130, 0ms debounce) → `player.setSubscriptions`(IterablePlayer L385)。
7. **播放 tick**：`#statePlay`(L1201)→`#tick`(L1009)：`rangeMillis=min(durationMillis×speed,300)`(L1029, 0.9/0.1 平滑)→`targetTime=currentTime+rangeMillis`→迭代器读消息→`#queueEmitState`→`#emitStateImpl`(L941) 组装 PlayerState 调 listener。
8. **消息分桶**：listener(store.ts)→`dispatch update-player-state`→`updatePlayerStateAction`(L352)：遍历 `activeData.messages`，按 `subscriberIdsByTopic.get(topic)` 推入 `messagesBySubscriberId`，维护 `lastMessageEventByTopic`；按 capabilities 绑定 startPlayback/seekPlayback 等(L416-434)。
9. **面板渲染**：`SB/components/PanelExtensionAdapter/PanelExtensionAdapter.tsx` `useLayoutEffect`(L245)→`buildRenderState`(L257, renderState.ts `initRenderStateBuilder`)→`convertMessage`(messageProcessing.ts)→`pauseFrame(panelId)`(L288)→`renderFn(renderState,done)`(L295)→面板 `done()`→`resumeFrame`(L302)。
10. **背压闭环**：React `useLayoutEffect` `renderDone?.()`(index.tsx L153)→listener `renderDone`(L299)→`setTimeout(剩余帧时间)`→`pauseFrameForPromises`(L318)→`resolveFn()`(L324)→Player listener Promise resolve→下一帧。`MESSAGE_RATE`(L149) 限制 fps。

**数据去向**：文件→Worker 解码→MessageEvent→zustand store→面板。**背压核心**：listener Promise + renderDone + pauseFrame 三级，Player 不会压垮 UI。

## 流 2：3D 场景渲染流（消息 → converter → Renderer → SceneExtension）

### 时序图

```mermaid
sequenceDiagram
    participant MP as MessagePipeline
    participant TDR as ThreeDeeRender.tsx
    participant RS as renderState(convertMessage)
    participant R as Renderer.ts
    participant SE as SceneExtension(Markers/PointClouds…)
    participant GL as three.WebGLRenderer
    MP->>RS: currentFrame(私有 proto MessageEvent)
    RS->>RS: convertMessage 按 schemaName 匹配 converter
    Note over RS: EmObstacles→MarkerArray<br/>TransForms→FrameTransforms
    RS->>TDR: renderState.currentFrame(已转换)
    TDR->>TDR: onRender(L704) setCurrentFrameMessages
    TDR->>R: addMessageEventBatch(L1145)
    R->>R: addMessageEvent 抽 frame_id→addCoordinateFrame
    R->>R: queueByKey 按 topic/schema 入订阅队列
    R->>R: animationFrame(rAF L1352)→#frameHandler(L1399)
    R->>R: #handleSubscriptionQueues(L1439) 调 handler
    R->>SE: startFrame(currentTime,renderFrameId,fixedFrameId)
    SE->>SE: updatePose 用 transformTree 对齐 TF
    SE->>GL: 更新 Renderable 几何/材质
    R->>GL: gl.render(scene,camera)
    R->>R: emit endFrame
```

### 函数级调用链

1. **订阅构建**：`SB/panels/ThreeDeeRender/ThreeDeeRender.tsx` `useEffect`(L750)：遍历 topics×`renderer.getSubscriptions()`，按 `config.topics[topic].visible`/`imageMode.annotations`/`shouldSubscribe`/`isTopicEnabledForBoardMode`(boardTopics.ts) 决定订阅；非 preload/requiresAllMessages 的订阅带 `sampling:{mode:"latest-per-render-tick"}`(L777)；`context.subscribe`(L659 附近 `unstable_subscribeMessageRange` 用于 TF 预加载)。
2. **onRender 接收**：`context.onRender`(L704)：`setCurrentTime`/`setDidSeek`(renderState.didSeek)/`setTopics`/`setCurrentFrameMessages(renderState.currentFrame)`(L734)/`setParameters`/`setSharedPanelState`；`context.watch("currentFrame"/"allFrames"/"currentTime"/"didSeek"/…)`(L738-746)。
3. **消息转换**：`SB/components/PanelExtensionAdapter/renderState.ts` `convertMessage`（`messageProcessing.ts`）按 `schemaName` 匹配 `installedMessageConverters`（含 `builtinConverters.ts` 注册的 25+），`EmObstacles→foxglove.MarkerArray`、`TransForms→FrameTransforms/CameraInfo`、`DeepwayRadarObsArray→PointCloud2` 等；转换后 `originalMessageEvent` 保留原始。
4. **入队**：`SB/panels/ThreeDeeRender/Renderer.ts` `addMessageEventBatch`(L1145)：`#isSuppressedStaleMessage` 过滤过期（staleTopics.ts）→逐条 `addMessageEvent`(L1175) 抽 `header.frame_id`/`markers[].header.frame_id`/`entities[].frame_id`→`addCoordinateFrame`(L1237)→`transformTree.getOrCreateFrame`→按 topic/schema 分组→`queueByKey`(L1171) 入 `topicSubscriptions`/`schemaSubscriptions` 队列。
5. **帧循环**：`animationFrame`(L1352, rAF)→3D 模式 `MIN_3D_FRAME_INTERVAL_MS` 节流→`#frameHandler`(L1399)：`#handleSubscriptionQueues`(L1439) 逐订阅 `filterQueue`+`handler(messageEvent)` 更新 Renderable→`#updateFrameErrors`/`#updateFixedFrameId`/`#updateResolution`→`gl.clear`→`emit("startFrame")`。
6. **场景扩展对齐**：逐 `sceneExtensions.values()` 调 `startFrame(currentTime,renderFrameId,fixedFrameId)`(L1421, `SceneExtension.ts` L205)：内部 `updatePose` 用 `transformTree` 把 Renderable 从自身 frame 变换到 renderFrame（followFrameId 或 FALLBACK_FRAME_ID）。
7. **渲染**：`gl.render(#scene,camera)`(L1424)；选中物 `#selectionBackdropScene` 二次渲染+LAYER_SELECTED(L1426-1431)→`emit("endFrame")`(L1433)→`gl.info.reset`。
8. **seek 重建**：`handleSeek`(L575)/`handleAllFramesMessages`(L692)：didSeek 时清状态，用 allFrames 重放重建（TF 预加载 `enablePreloading`/`maxPreloadMessages`）。

**数据去向**：私有 proto→converter→foxglove 标准→Renderer 订阅队列→SceneExtension Renderable→three.js 场景。**扩展清单**：`SceneExtensionConfig.ts`（28 扩展+3 reserved）。

## 流 3：布局保存/恢复 + 登录启用远端同步

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant DWA as DeepWayAuthProvider
    participant GATE as RemoteLayoutStorageGate
    participant LM as LayoutManager
    participant LOCAL as IdbLayoutStorage(IndexedDB)
    participant DW as DeepWayLayoutStorage
    participant HTTP as DeepWayHttpService
    participant CLP as CurrentLayoutProvider
    U->>DWA: 回调 ?dw-open-token / accessToken
    DWA->>HTTP: social-login / get-permission-info
    DWA->>GATE: CurrentUserContext.currentUser
    GATE->>DW: new DeepWayLayoutStorage(currentUser.id)
    GATE->>LM: 注入 remote
    CLP->>LM: getLayout(id)
    LM->>LOCAL: local.get(id)
    alt 本地命中
        LOCAL-->>CLP: Layout(baseline+working)
    else 未命中且在线
        LM->>DW: getLayout(id)
        DW->>HTTP: POST /layout/list
        HTTP-->>LM: RemoteLayout→写回本地缓存
    end
    U->>CLP: 编辑面板 savePanelConfigs/changePanelLayout
    CLP->>CLP: panelsReducer→setLayoutState(working)
    U->>CLP: 显式保存
    CLP->>LM: updateLayout(id,data)
    LM->>LOCAL: put(baseline=data,working=undefined)
    LM->>DW: updateLayout→POST /layout/update
    LM->>LM: syncWithRemote(computeLayoutSyncOperations)
```

### 函数级调用链

1. **登录**：`SB/providers/DeepWayAuthProvider.tsx` `DeepWayAuthProvider`(L141)：URL `dw-open-token`(L160)→`POST {DATA_VISUAL_API_URL}/admin-api/system/auth/social-login`(L38, state:"open-login")换门户令牌→`setToken`(localStorage)→`cleanUrlParams`；或 `accessToken` 直接回跳。token 变化→`GET …/admin-api/system/auth/get-permission-info`→`User{id,avatarImageUrl,orgDisplayName}`→`CurrentUserContext.Provider`。无 token→currentUser=undefined（**不强制登录，纯本地模式**）。
2. **远端注入**：`SB/components/RemoteLayoutStorageGate.tsx` `RemoteLayoutStorageGate`(L19)：`currentUser?.id && APP_CONFIG.dataVisualApiUrl`→`new DeepWayLayoutStorage(currentUser.id)`(L30)→注入 LayoutManager remote。**Provider 顺序**：DeepWayAuthProvider（外）→RemoteLayoutStorageGate→LayoutManagerProvider（`StudioApp.tsx` L102-107）。
3. **恢复布局**：`SB/providers/CurrentLayoutProvider/index.tsx` `useAsync`(L452) 初始化→`LayoutManager.getLayout(id)`(LayoutManager.ts L126)：`local.runExclusive(local.get(id))`→命中且非 deleted 返回；未命中且 `isOnline`→`remote.getLayout(id)`→写回本地缓存（二次确认本地更新 L151）。无保存布局→`loadBundledDefaultLayout`(L68)：`fetch("./autodrive-layouts.json")`→fallback `defaultLayout.ts`，`removePanelTypesFromLayout(hiddenPanelTypes)` 裁剪。
4. **版本守卫**：`setLayoutState`(L138)：`layoutVersion>MAX_SUPPORTED_LAYOUT_VERSION && >acceptedLayoutVersionRef`→`IncompatibleLayoutVersionAlert`（升级/保留），拒绝半加载。
5. **编辑**：面板 `saveConfig`→`actions.savePanelConfigs`(L569)/`changePanelLayout`(L583)/`splitPanel`/`closePanel`/`addPanel`/`moveTab`→`panelsReducer`(reducers.ts L763)→`setLayoutState`（更新 working）→listener 广播（MessagePipeline 读 globalVariables）。
6. **保存**：`LayoutManager.updateLayout`(L234, @emitBusyStatus)：`migratePanelsState`→local.put（baseline=data, working=undefined, syncInfo.status=updated）→在线时 `remote.updateLayout`。`saveNewLayout`(L171) 新建；`overwriteLayout`(L359)/`revertLayout`(L411, working→baseline 回滚)/`makePersonalCopy`(L427)。
7. **远端 API**：`SB/api/layouts/DeepWayLayoutStorage.ts` `getLayouts`(L89, POST /list 分页)/`saveNewLayout`(L107, POST /save→serverId)/`updateLayout`(L134, POST /update)/`deleteLayout`(L169, POST /delete)→`DeepWayHttpService.post`(L64)→`request`(L29, Bearer token, 401 跳登录, code 0/200 校验)。
8. **同步**：`LayoutManager.syncWithRemote`(L455)：`computeLayoutSyncOperations`(utils/) 本地-远端差异→逐操作 put/delete/update；`currentSync` 保证单流程；`MutexLocked` 串行化本地访问。

**数据去向**：IndexedDB（namespace "local"）+ 远端 `/admin-api/data/visual/layout/*`。**类 Git 模型**：baseline（最后保存）/working（编辑中）；syncInfo.status 状态机 new/updated/tracked/locally-deleted/remotely-deleted。

## 流 4：ebag 远程流式播放流（DeepWay 定制格式）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户(URL)
    participant RF as RemoteDataSourceFactory
    participant IP as IterablePlayer
    participant EIS as EbagIterableSource(Worker)
    participant ER as EbagReader
    participant HR as BrowserHttpReader+CachedFilelike
    participant SRV as 远程文件服务(HTTP Range)
    U->>RF: selectSource("remote-file",{url:"…part1.ebag,part2.ebag"})
    RF->>IP: initialize({urls})→MultiIterableSource
    IP->>EIS: initialize()
    EIS->>ER: open(Filelike, mode=lazy)
    ER->>HR: read(0,4KB) 版本行+File Header
    HR->>SRV: Range bytes=0-4095
    ER->>HR: read(index_pos,…) Connection+ChunkInfo
    ER-->>EIS: Initialization{start,end,topics,datatypes}
    Note over EIS: 首帧按需索引(lazy)
    EIS->>ER: messageIterator(start,end,topics)
    ER->>HR: 小块整读(≤128KiB)/大块索引优先
    HR->>SRV: Range 请求(206校验)
    ER->>ER: Zstd/BZ2 解压 chunk→提取消息
    EIS-->>IP: MessageEvent[]
    IP->>IP: normalizeMessageTimestamps(business)
    Note over EIS: 首帧后后台4路批量建完整索引
    IP->>IP: BlockLoader 预加载(首帧/回填完成后)
```

### 函数级调用链

1. **工厂**：`SB/dataSources/RemoteDataSourceFactory.tsx` `initialize`(L113)：`url.split(",")`→按扩展名（.ebag L39）选 Worker→单 URL `{url}`/多 URL `{urls}`→`IterablePlayer`（多文件 `MultiIterableSource` 时间归并）。
2. **源初始化**：`SB/players/IterablePlayer/Ebag/EbagIterableSource.ts` `initialize()`→`EbagReader`(EbagReader.ts L119) open：Filelike（远程 `CachedFilelike`+`BrowserHttpReader`，`SB/util/`）→读 4KB 版本行+File Header（index_pos/conn_count/chunk_count）→从 index_pos 按声明数量分窗读 Connection+ChunkInfo→**远程 lazy 模式**（首帧按需索引，随后后台批量）。
3. **msg_def 解析**：`msgDefParser.ts`→protobuf FileDescriptorSet（protobufjs/ext/descriptor）→解码器；缺失 md5sum 仅告警，缺失 message_definition 复用同类型有效 schema 或跳过告警。
4. **迭代**：`messageIterator(args)`→ChunkInfo 粗筛（时间+topic）→已加载 IndexData 精筛→小块（≤128KiB）整读合并（≤16 块/1MiB），大块先索引后正文→`@lichtblick/wasm-zstd`/`wasm-bz2` 整块解压→按 Index Record offset（解压后缓冲区）提取消息→按时间 yield。
5. **时间归一**：`DeserializingIterableSource`→`normalizeMessageTimestampsInPlace`(`SB/players/normalizeMessageTimestamps.ts` L267)：business 模式用 Index Record sec/nsec 作有效时间（仿真可能保留旧 common_header.timestamp_sec）；`computeMessageTimeInfo`(L157) 填 timeInfo。
6. **seek 回填**：`getBackfillMessages`→索引优先（ChunkInfo 过滤连接/块→并发读块后 IndexData，无命中块不下载正文，≤8 块/批）→每 topic 最新一条。
7. **后台索引**：首帧窗口输出/初始回填返回后，≤4 路批量加载块头+IndexData（≤64 范围/8MiB，multipart/byteranges 支持则合并，否则回退单范围）；索引按块原子提交，独立于正文缓存。
8. **缓存**：CachedFilelike 200MiB LRU（多文件均分）；chunk LRU eager 3/lazy 50；远程 ebag 关闭通用 50MiB 预读，精确读取仍入 LRU。
9. **首帧门槛**：远程 ebag 100ms/10s；暂停时 producer 继续预读；首帧/初始 seek 回填完成后启动 BlockLoader。

**数据去向**：远程 HTTP Range→Filelike LRU→EbagReader 解压→MessageEvent→IterablePlayer→MessagePipeline。**验证脚本**：`scripts/check-ebag-remote.mjs`（不启动 jest/浏览器）。详见 docs/features/ebag-local/{README,impl-format,impl-remote,impl-buffering,impl-index-preload}.md。

## 流 5：Foxglove WebSocket 实时连接流

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户(ws://url)
    participant F as FoxgloveWebSocketDataSourceFactory
    participant P as FoxgloveWebSocketPlayer
    participant WA as WorkerSocketAdapter(worker.ts)
    participant C as FoxgloveClient(ws-protocol)
    participant SRV as WS 服务端
    participant MP as MessagePipeline
    U->>F: selectSource("foxglove-websocket",{url})
    F->>P: new FoxgloveWebSocketPlayer({url})
    P->>C: #open() new FoxgloveClient(WorkerSocketAdapter)
    C->>WA: open(wsUrl,[foxglove.sdk.v1,foxglove.websocket.v1])
    WA->>SRV: WebSocket 连接
    SRV-->>C: serverInfo{capabilities,sessionId,supportedEncodings}
    C->>P: serverInfo 事件→profile/capabilities
    SRV-->>C: advertise(channels)
    C->>P: topics/datatypes
    P->>MP: #emitState(PlayerState)
    MP->>P: setSubscriptions(merged)
    P->>C: subscribe(channelIds)
    loop 实时数据
        SRV-->>WA: messageData(二进制)
        WA-->>C: transfer ArrayBuffer
        C->>P: messageData→deserialize
        P->>P: 主定位推进 canonical clock(/v2v 排除)
        P->>MP: #emitState(messages,currentTime)
    end
    SRV-->>C: close
    C->>P: presence=RECONNECTING→3s 后 #open
```

### 函数级调用链

1. **连接**：`SB/players/FoxgloveWebSocketPlayer/index.ts` constructor(L222)→`#open`(L246)：10s 连接超时(L258)→`subprotocols=[foxglove.sdk.v1, foxglove.websocket.v1]`(L262)→`new FoxgloveClient({ws: WorkerSocketAdapter|WebSocket})`(L264)。`WorkerSocketAdapter`（WorkerSocketAdapter.ts）→`worker.ts` 在 Worker 内 `new WebSocket`，ArrayBuffer `postMessage` transfer。
2. **open**：`client.on("open")`(L271)：presence=PRESENT→`#resetSessionState`→清 channels/services/subscriptions→重订阅 unresolved。
3. **serverInfo**(L353)：sessionId 变化重置；`serverCapabilities`/`supportedEncodings`；`ROS_DISTRO`→profile(ros1/ros2)+CommonRosTypes；按 capabilities 启用 advertise(L400)/services(L404)/parameters(L425, 周期 getParameters)/connectionGraph(L439)/assets(L443)。
4. **advertise**：channels→`#channelsById/#channelsByTopic`→topics/datatypes（`#updateDataTypes`）。
5. **订阅**：`setSubscriptions`(L1114)：解析 topic→channelId→`client.subscribe`；`#resolvedSubscriptionsById/ByTopic`。
6. **数据**：`client.on("messageData")`→二进制解码（JSON/Protobuf/ROS1/CDR，`WS/parse.ts`）→MessageEvent→`normalizeMessageTimestamps`→`#emitState`。
7. **全局时间**：`client.on("time")`/主定位消息推进 canonical clock；**`/v2v/localization/output` 作普通消息分发但不改全局时间轴**（DeepWay 定制，避免他车业务时间落后触发全局 seek）。
8. **发布/服务**：`publish`(L1244)/`callService`(L1272)/`setParameter`(L1220)/`fetchAsset`(L1324)/`sendSocketMessage`(L1316)。
9. **重连**：`client.on("close")`(L326)：presence=RECONNECTING→保留 start/end/datatypes→`setTimeout(#open,3000)`(L350)。

**数据去向**：WS 二进制→Worker→FoxgloveClient 解码→MessageEvent→MessagePipeline→面板。详见 docs/features/data-socket/README.md。

## 流 6：Topic 映射 / 消息转换定制流（converter + alias + 内建订阅）

### 时序图

```mermaid
sequenceDiagram
    participant SA as StudioApp
    participant ECP as ExtensionCatalogProvider
    participant BC as builtinConverters
    participant PM as PlayerManager
    participant TAP as TopicAliasingPlayer
    participant MP as MessagePipeline
    participant SP as sensorParams
    participant RS as renderState
    participant CV as converter(EmObstacles→MarkerArray)
    SA->>ECP: mockMessageConverters=builtinMessageConverters
    ECP->>ECP: installedMessageConverters+=25+转换器
    PM->>TAP: setAliasFunctions(builtin+扩展)
    Note over TAP: sensorParamsCameraInfoAliasFunction<br/>/sensorparams→各相机 camera_info alias
    MP->>SP: getSensorParamsSubscriptions(sortedTopics)
    SP-->>MP: 内建订阅 /sensorparams
    MP->>MP: mergeSubscriptions(面板订阅+内建)
    MP->>TAP: setSubscriptions→派生 aliased topic
    RS->>ECP: installedMessageConverters
    RS->>CV: convertMessage(schemaName=EmObstacles)
    CV-->>RS: foxglove.MarkerArray(originalMessageEvent 保留)
    RS->>RS: 3D Markers 扩展渲染
```

### 函数级调用链

1. **converter 注册**：`SB/messageConverters/builtinConverters.ts` `builtinMessageConverters`(L40) 数组（tfConverter/calibrationConverter/sensorParamsCameraInfoConverter/pointCloudSourceTypeConverter/radarPointCloudConverter/nnObjectsConverter/emObstaclesConverter/occObstaclesConverter/occPolygonsConverter/predictionObstaclesConverter/sensorFrameMessageConverter/pscStateOutputConverter/predictionLeadVehiclesConverter/trailerDetectionConverter/planningConverter/nnTrajectoryConverter/nnLaneLinesConverter/emLanesConverter/localizationPoseConverter/localizeOutputLocationConverter/globalLocalizeResultLocationConverter/sensorGpsLocationConverter/pncRefLinesConverter/pncSafetyConverter/routingConverter/pncPlanningDebugPlotsConverter/pncControlDebugPlotsConverter）。`StudioApp.tsx` L73 注入 ExtensionCatalogProvider→`installedMessageConverters`。
2. **匹配规则**：`RegisterMessageConverterArgs`（SU L620）`fromSchemaName/toSchemaName/converter`。**按 schemaName 匹配，非 topic**；topic 由录包+layout 决定。`renderState.ts` 构建 schema→converter 索引（L201-215），`convertMessage`(L252/271/289/347/420) 应用；`forceConversion`（watch convertTo）强制。
3. **topic 别名**：`SB/players/TopicAliasingPlayer/TopicAliasingPlayer.ts` `setAliasFunctions`(L90)；`builtinTopicAliasFunctions.ts` `sensorParamsCameraInfoAliasFunction`：`/sensorparams`（TransForms）→各图像 topic 的 `camera_info` alias（`aliasedFromName` 标记）。`SB/util/sensorParams.ts` `getSensorParamsSubscriptions`(L135) 自动把 `/sensorparams` 加入内建订阅（SENSOR_PARAMS_TOPIC_PATTERN L13），`imageTopicToCameraInfoTopic`(L105) 派生 alias。
4. **转换示例**（`obstacleConverters.ts`）：`emObstaclesConverter`：EmObstacles→MarkerArray（包围盒/边框/朝向/速度/加速度/轨迹/测量点/标签，按 ns 显隐）；`predictionLeadVehiclesConverter`→金色包围盒+预测轨迹（`buildLeadDisplayGeometry`，clip-viewer 移植源）；`trailerDetectionConverter`→牵引车/挂车轮廓+铰接角。
5. **车道/路径**（`laneAndPathConverters.ts`）：`emLanesConverter`→车道标线/中心线/边界/Stop line；`planningConverter`→path/trajectory/速度渐变/决策 fence；`localizeOutputLocationConverter`→foxglove.LocationFix（Map/BMap，GCJ-02→BD-09）。
6. **PNC**（`pncConverters.ts`）：`pncRefLinesConverter`→参考线/变道球箭头；`pncSafetyConverter`→风险等级/制动/错误码文字；`routingConverter`→L/R/S 转向文字；`pncPlanningDebugPlotsConverter`→lichtblick.PlanningDebugPlots（Plot/DynamicCharts）。
7. **标定/点云**：`calibrationConverter`（透传真实外参）、`sensorParamsCameraInfoConverter`（相机模型）、`pointCloudSourceTypeConverter`（按 header.source_type 写死 frame_id，vehicle_coord→vehicle）、`radarConverter`（雷达目标点，intensity/速度/概率着色）。
8. **辅助**：`objectTaxonomy.ts`（EM 分类）、`colors.ts`（EM_TYPE_COLORS）、`markerHelpers.ts`（TRAJ_COLOR_BAR 速度色带 995 色，SPEED_COLOR_MAX=28）、`coordinateFrames.ts`、`obstacleDecisionCache.ts`。

**数据去向**：私有 proto MessageEvent→converter→foxglove 标准 MessageEvent（originalMessageEvent 保留）→面板/3D。**完整 topic↔converter↔展示映射表见根目录 `convert-topic-3d-mapping.md`**；新增单 topic 转换走 `$topic-visualization` skill，跨 topic 关联/synthetic topic 走 `$extension-visualization`（AGENTS.md 路由规则）。