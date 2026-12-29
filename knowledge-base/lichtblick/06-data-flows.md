# 06 — 数据流入与管道（lichtblick）

> 路径约定见 [AGENT.md](AGENT.md)。数据流入通道（文件/WebSocket/ROS）、消息管道、缓存/预加载、时间处理。

## 1. 数据流入总览

```mermaid
flowchart TB
    subgraph 流入通道
        F1[本地文件<br/>bag/db3/mcap/ebag/ulg]
        F2[远程文件 HTTP Range<br/>RemoteDataSourceFactory]
        WS[Foxglove WebSocket<br/>foxglove.sdk.v1]
        RB[rosbridge<br/>roslibjs]
        R1[ROS1 TCP<br/>仅桌面]
        VL[Velodyne UDP]
        SMP[示例 nuScenes]
    end
    F1 --> IP[IterablePlayer]
    F2 --> IP
    SMP --> IP
    WS --> FWP[FoxgloveWebSocketPlayer]
    RB --> RBP[RosbridgePlayer]
    R1 --> R1P[Ros1Player]
    VL --> VLP[VelodynePlayer]
    IP --> TAP[TopicAliasingPlayer]
    FWP --> TAP
    RBP --> TAP
    R1P --> TAP
    VLP --> TAP
    TAP --> USP[UserScriptPlayer]
    USP --> MP[MessagePipeline zustand]
    MP --> PA[PanelExtensionAdapter]
    PA --> PANELS[面板/3D]
```

## 2. 文件流入（IterablePlayer 源链）

### 2.1 源分层（`SB/players/IterablePlayer/`）

```
IIterableSource（具体格式：Bag/rosdb3/Mcap/Ebag/ulog）
  → WorkerSerializedIterableSource（Comlink Worker 代理，WorkerSerializedIterableSourceWorker.ts）
  → DeserializedSourceWrapper / DeserializingIterableSource（反序列化+时间归一）
  → BufferedIterableSource（缓冲）
  → CachingIterableSource（缓存）
  → IterablePlayer（状态机）
```

- **Worker 隔离**：解码/解压在 Web Worker（Comlink RPC），`IMessageCursor` 批量读（IIterableSource.ts L130，4x 提速）；`ComlinkTransferIteratorCursor.ts` 跨线程游标；`comlink-transfer-handlers` 传 AbortSignal。
- **反序列化**：`DeserializingIterableSource.ts` 按 datatypes 建 reader（`MCAP/parseChannel.ts`：ros1msg/ros2msg/ros2idl/json/flatbuffer/protobuf/cdr/omgidl）→`normalizeMessageTimestamps`。
- **多文件**：`MultiIterableSource`（shared/）时间归并/topic 合并/最新回填；`mergeMultipleFileName.ts` 显示名。

### 2.2 各格式源

| 格式 | 目录/文件 | 关键点 |
|---|---|---|
| ROS1 bag | `BagIterableSource.ts` + `BagIterableSourceWorker.worker.ts` | @lichtblick/bag 解析 |
| ROS2 db3 | `rosdb3/` | SQLite，custom-db3-msgs 容错（deprecated） |
| MCAP | `Mcap/McapIterableSource.ts`（Indexed/Unindexed）+ `McapIterableSourceWorker.worker.ts` + `BlobReadable.ts`/`RemoteFileReadable.ts` | @mcap/core 2.2.0，索引/无索引双路径 |
| **ebag** | `Ebag/EbagReader.ts` + `EbagIterableSource.ts` + `EbagIterableSourceWorker.worker.ts` + `msgDefParser.ts` | 私有格式，Filelike，eager/lazy，bz2/zstd（见 05 流 4） |
| Ulog | `ulog/` | PX4 |

### 2.3 远程文件读取（`SB/util/`）

- `BrowserHttpReader.ts`：HTTP Range 请求；206+Content-Range/Content-Length 校验；CORS 未暴露 Accept-Ranges 时 `bytes=0-0` 探测；Range 被忽略返回 200 则拒绝。
- `readHttpRanges.ts`：多范围（multipart/byteranges）批量，不支持回退单范围（≤4 路）。
- `FetchReader.ts`：fetch 封装；`CachedFilelike.ts`：200MiB LRU 字节缓存（多文件均分），精确读取复制缓存有效部分仅下载缺口，重叠进行中请求共享字节。
- 远程 ebag 关闭通用 50MiB 预读；首帧小块（≤128KiB）整读合并（≤16 块/1MiB），大块索引优先；首帧后 8MiB 连续范围预算（≤256 块）。

## 3. WebSocket / ROS 流入

### 3.1 Foxglove WebSocket（`SB/players/FoxgloveWebSocketPlayer/`）

- `worker.ts`：Worker 内 WebSocket 收发，ArrayBuffer transfer 主线程；`WorkerSocketAdapter.ts` 主线程代理。
- `FoxgloveClient`（`WS/FoxgloveClient.ts`）：子协议 foxglove.sdk.v1；控制面 JSON，数据面二进制小端。
- 解码：`JsonMessageWriter.ts`（JSON）、protobuf/ROS1/CDR reader；`helpers.ts`/`clock.ts`。
- 重连 3s，连接超时 10s；serverInfo.capabilities 动态启用 advertise/services/parameters/assets/connectionGraph。
- **全局时间**：仅主定位推进 canonical clock，`/v2v/localization/output` 排除（DeepWay）。

### 3.2 rosbridge / ROS1 / Velodyne

- `RosbridgePlayer.ts`：roslibjs，Topic subscribe/advertise，service call；capabilities advertise+callServices。
- `Ros1Player.ts`：@lichtblick/ros1 RosNode+TcpSocket，@lichtblick/electron-socket（**仅桌面**，原生 socket）；parsedMessageCache 满告警。
- `VelodynePlayer.ts`：@lichtblick/velodyne-cloud，UDP 包→`/velodyne_points`（velodyne_msgs/VelodyneScan）。

## 4. 消息管道（MessagePipeline）

### 4.1 订阅合并与下发

```
面板 context.subscribe → store.setSubscriptions(id,payloads)
  → updateSubscriberAction（重建 subscriberIdsByTopic，新 topic 补发 lastMessageEventByTopic）
  → public.subscriptions = mergeSubscriptions(所有订阅者)
  → MessagePipelineProvider: + getSensorParamsSubscriptions(sortedTopics)（内建 /sensorparams）
  → mergeSubscriptions → 0ms debounce → player.setSubscriptions
```

- `subscriptions.ts` `mergeSubscriptions`：同 topic 合并 fields/preloadType/sampling。
- `samplingGuard.ts`：`latest-per-render-tick` 采样仅 `samplingAuthorized===true` 保留（可信内部链路），否则剥离。
- 内建订阅：`SB/util/sensorParams.ts` `getSensorParamsSubscriptions`(L135) 自动订阅 `/sensorparams`（标定），保证 3D 相机模型/外参可用。

### 4.2 消息分桶与背压

- `store.ts` `updatePlayerStateAction`(L352)：`activeData.messages` 按 `subscriberIdsByTopic` 分桶→`messageEventsBySubscriberId`（每订阅者独立数组，引用变化触发面板渲染）；`lastMessageEventByTopic` 供新订阅者补发。
- 背压三级：① Player listener 返回 Promise；② `renderDone`（React useLayoutEffect）+ `pauseFrameForPromises`；③ 面板 `pauseFrame(panelId)`/`done()`。`MESSAGE_RATE` 限 fps（默认 60，msPerFrame=1000/rate）。
- `MessageOrderTracker.ts`/`EventTimeStatsTracker.ts`：乱序/失同步检测→alerts；eventTime 统计。
- `selectors.ts`：`getTopicToSchemaNameMap` 等派生。
- player 切换重建 store（index.tsx L114），`reset()` 清订阅/消息；`playerId` 变化触发 reset（L328）。

### 4.3 面板消费

- `PanelExtensionAdapter` `buildRenderState`（renderState.ts）：按 `watchedFields` 计算 RenderState；`convertMessage` 应用 converter；`currentFrame`（本帧新消息）/`allFrames`（尽力全量）。
- `PanelAPI/useMessagesByTopic`：按 topic 累积消息（preload 块）；`useMessageReducer`：reducer 式；`useBlocksSubscriptions`：块订阅。
- `useSubscribeMessageRange`（PanelExtensionAdapter/）：历史区间订阅（`unstable_subscribeMessageRange`），TF 预加载。

## 5. 缓存 / 预加载

### 5.1 BlockLoader（`SB/players/IterablePlayer/BlockLoader.ts`）

- 后台为 `preloadType:"full"` 订阅预加载全历史消息块。
- 参数（IterablePlayer.ts）：`DEFAULT_CACHE_SIZE_BYTES=2GiB`(L68)、`MAX_BLOCKS=100`(L81)、`MIN_MEM_CACHE_BLOCK_SIZE_NS=0.1e9`(L75)。
- `#startBlockLoading`(L1296)：progress 回调→`Progress.messageCache(BlockCache)`/`fullyLoadedFractionRanges`/`memoryInfo`。
- **启动时机**：首帧前台播放读取交付第一窗口后才启动后台预加载（L722-727 注释：共享 serialized worker/解压器，同时启动会让缓存进度抢首帧）；`documentHidden` 时 `pauseLoading`。
- `messageMemoryEstimation.ts`：内存估算；`samplingGuard` 配合采样。

### 5.2 ebag 缓存

- Chunk LRU：eager 3 / lazy 50 个解压 chunk；详细索引独立保留。
- CachedFilelike 200MiB 字节 LRU；索引按块原子提交独立于正文缓存；缓存淘汰后重读不追加索引。

### 5.3 3D TF 预加载

- `ThreeDeeRender.tsx` `config.scene.transforms.enablePreloading`/`maxPreloadMessages`→`unstable_subscribeMessageRange` 预加载 TF 历史（`transformTopicsToPreload`），seek 时重建变换树。
- `Renderer.handleAllFramesMessages`(L692)：allFrames 重放。

### 5.4 其他缓存

- `ModelCache.ts`（3D 模型）、`SharedGeometry.ts`、`labelPool`/`markerPool`（对象池）、`ObjectPool`(Transform)（Renderer.ts L245）。
- `WriteThroughLayoutCache`（布局内存缓存+写穿透 IndexedDB）。
- `useIndexedDbRecents`（最近数据源 IndexedDB）。
- `MemoizedLibGenerator`（UserScriptPlayer 类型库缓存）。

## 6. 时间处理（DeepWay 双时间基）

```mermaid
flowchart LR
    RAW[原始消息<br/>common_header.timestamp_sec] --> NM[normalizeMessageTimestampsInPlace]
    NM -->|business 模式| BT[header.stamp=业务时间<br/>timeInfo.eventTime]
    NM -->|receive 模式| RT[header.stamp=receiveTime<br/>timeInfo.source=receive-time-fallback]
    BT --> TL[播放时间轴 receiveTime]
    RT --> TL
    TL --> ST[staleTopics.isStaleTopicMessage<br/>currentTime-receiveTime>timeout→隐藏]
    BT --> TP[timePolicy 时钟域判定<br/>server vs device 不可直接比较]
```

- `SB/players/normalizeMessageTimestamps.ts`：`computeMessageTimeInfo`(L157)、`normalizeMessageTimestampsInPlace`(L267)；business 模式保留原 common_header 供诊断，归一 header.stamp；无业务时间戳的消息仍得 timeInfo（quality=zero）。
- `SB/util/timePolicy.ts`：`MessageTimeBasis`(business/receive)、`TopicTimeClass`(realtime/low-rate/event/static)、`getTopicStaleTimeout`/`isTopicPersistent`/`areTimeDomainsComparable`/`getTopicTimeOverride`。
- `SB/players/normalizeMessageFrameIds.ts`：frame_id 归一（REP-103，去前导斜杠）。
- `AppSetting.MESSAGE_TIME_BASIS`：用户全局选择落盘/到达时间，变化时 PlayerManager 重建 basePlayer。
- WebSocket canonical clock：仅主定位推进；`clock.ts`。
- 详见 docs/features/timeline/（in-progress）。

## 7. 数据去向汇总

| 来源 | 管道 | 去向 |
|---|---|---|
| 文件/远程 | IterablePlayer→Worker 解码→DeserializingIterableSource | MessagePipeline→面板/3D |
| WebSocket | FoxgloveWebSocketPlayer→Worker→FoxgloveClient 解码 | MessagePipeline→面板/3D |
| rosbridge/ROS1/Velodyne | 各 Player | MessagePipeline→面板/3D |
| /sensorparams | 内建订阅→calibrationConverter/sensorParamsCameraInfoConverter | 3D FrameTransforms/CameraInfo |
| 私有感知/PNC proto | builtinConverters→foxglove 标准 | 3D Markers/PointClouds、Plot、Map/BMap |
| 用户脚本 | UserScriptPlayer（Worker 编译运行） | 改写/派生消息→MessagePipeline |
| 布局编辑 | CurrentLayoutProvider→LayoutManager | IndexedDB + 远端 /admin-api/data/visual/layout |
| 登录 token | DeepWayAuthProvider | localStorage + 父域 cookie |