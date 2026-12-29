# 03 — 数据模型（lichtblick）

> 路径约定见 [AGENT.md](AGENT.md)。核心类型：消息/Topic/PlayerState/RenderState/订阅/布局/数据源配置；状态结构。

## 1. 基础领域类型（`SU/index.ts`，包 `@lichtblick/suite`）

跨包共享的「公共语言」，被 players/panels/MessagePipeline/扩展共同消费。

### 1.1 Time / MessageEvent

```ts
// SU/index.ts L53
interface Time { sec: number; nsec: number }

// SU/index.ts L174
type MessageEvent<T = unknown> = {
  topic: string;            // "/some/topic"
  schemaName: string;       // schema 标识（converter 按此匹配）
  receiveTime: Time;        // 播放时间轴时间（落盘/到达），≠业务测量时间
  publishTime?: Time;       // 原始发布时间（部分数据源）
  timeInfo?: MessageTimeInfo; // 业务时间元数据（DeepWay 定制，内建源填充）
  message: T;               // 反序列化后的 JS 对象
  sizeInBytes: number;      // 序列化近似大小（统计/缓存淘汰）
  originalMessageEvent?: MessageEvent; // convertTo 转换后保留原始
  topicConfig?: unknown;
}
```

- `MessageTimeInfo`（L87）：`eventTime` + `eventTimeSource`（`EventTimeSource` L60）+ `eventTimeQuality`（`EventTimeQuality` L71）。由 `SB/players/normalizeMessageTimestamps.ts` `computeMessageTimeInfo` 填充。
- `EventTimeSource`/`EventTimeQuality`：业务时间来源与质量（如 receive-time-fallback / zero）。

### 1.2 Topic / Subscription / ParameterValue / VariableValue

```ts
// SU/index.ts L98
type Topic = { name: string; schemaName?: string; aliasedFromName?: string }
// SU/index.ts L120
type Subscription = { topic: string; convertTo?: string; preload?: boolean;
                      sampling?: { mode: "latest-per-render-tick" } }
// L27 ParameterValue（rosparam 等）；L39 VariableValue / L47 VariableStruct（全局变量）
// L159 Metadata（数据源元数据，name/metadata map）
```

> 注意：`SB/players/types.ts` 另有 player 侧 `Topic`（L217，`schemaName: string|undefined`）与 `SubscribePayload`（L302），与 suite 的 `Subscription` 区分：前者是 Player 订阅载荷，后者是面板订阅声明。

### 1.3 RenderState（面板每帧渲染态，`SU/index.ts` L250）

```ts
type RenderState = {
  currentFrame?: MessageEvent[];   // 本帧新消息（自上次渲染）
  allFrames?: MessageEvent[];      // 尽力而为的全量消息
  didSeek?: boolean;               // 数据源 seek 过→面板清陈旧态
  currentTime?: Time; startTime?: Time; endTime?: Time;
  isPlaying?: boolean; previewTime?: number;  // hover 预览时间
  topics?: Topic[]; services?: string[];
  parameters?: Map<string, ParameterValue>;
  variables?: Map<string, VariableValue>;     // 全局变量
  sharedPanelState?: Record<string, unknown>; // 同类型面板共享态
  colorScheme?: "dark" | "light";
  appSettings?: Map<string, AppSettingValue>; // 仅订阅的设置项
}
```

### 1.4 PanelExtensionContext / 扩展契约

- `PanelExtensionContext`（L391）：面板运行时上下文（subscribe/watch/onRender/seekPlayback/pauseFrame/setParameter/publish/callService/subscribeAppSettings/setSharedPanelState/unstable_subscribeMessageRange/layout.addPanel/panelElement…）。
- `ExtensionPanelRegistration`（L576）：`initPanel`。
- `RegisterMessageConverterArgs<Src>`（L620）：`fromSchemaName/toSchemaName/converter(context)`。
- `TopicAliasFunction`（L648）、`ExtensionContext`（L655，registerPanel/registerMessageConverter/registerTopicAliasFunction/registerCameraModel）、`ExtensionModule`（L688，activate）。
- `LayoutActions`（L218）：`addPanel({position:"sibling", type, updateIfExists, getState})`。
- SettingsTree 系列（L741-1117）：面板设置树字段/节点/动作类型。

## 2. Player 侧类型（`SB/players/types.ts`）

### 2.1 PlayerState / PlayerStateActiveData

```ts
// L110
type PlayerState = {
  presence: PlayerPresence;  // NOT_PRESENT/INITIALIZING/RECONNECTING/BUFFERING/PRESENT/ERROR (L89)
  progress: Progress;        // fullyLoadedFractionRanges/messageCache(BlockCache)/memoryInfo (L283)
  capabilities: PlayerCapabilities[];  // PLAYER_CAPABILITIES (players/constants.ts)
  profile: string | undefined;         // ros1/ros2/ulog…
  playerId: string; name?: string; alerts?: PlayerAlert[];
  activeData?: PlayerStateActiveData;
  urlState?: PlayerURLState;           // sourceId+parameters（序列化进 URL）
}
// L148
type PlayerStateActiveData = {
  messages: readonly MessageEvent[];   // 按 receiveTime 排序，紧接上一批
  totalBytesReceived: number;
  currentTime/startTime/endTime: Time;
  isPlaying: boolean; speed: number;
  lastSeekTime: number;                // seek/不连续→PanelAPI 清数据
  topics: Topic[]; topicStats: Map<string, TopicStats>;
  datatypes: RosDatatypes;             // 完整 ROS 数据类型表
  publishedTopics?/subscribedTopics?: Map<string, Set<string>>;
  services?: Map<string, Set<string>>;
  parameters?: Map<string, ParameterValue>;
}
```

### 2.2 订阅 / 发布 / 缓存

```ts
// L302
type SubscribePayload = { topic: string; fields?: string[];
  preloadType?: "full" | "partial";
  samplingRequest?: { mode: "latest-per-render-tick" } }
// L339 内部变体：InternalSubscribePayload = SubscribePayload & { samplingAuthorized?: true }
// L344 AdvertiseOptions { topic, schemaName, options? }
// L356 PublishPayload { topic, msg }
// L265 MessageBlock { messagesByTopic, needTopics?, sizeInBytes }
// L277 BlockCache { blocks: (MessageBlock|undefined)[], startTime }
// L230 TopicStats { numMessages, firstMessageTime?, lastMessageTime? }
```

**采样守卫**：`samplingRequest` 仅是请求；`MessagePipeline` 合并时除非 `samplingAuthorized===true` 否则剥离（`SB/players/samplingGuard.ts`）。

### 2.3 IIterableSource（`SB/players/IterablePlayer/IIterableSource.ts`）

```ts
// L26 Initialization { start, end, topics, profile?, topicStats?, datatypes,
//                      publishersByTopic?, alerts?, name?, metadata? }
// L168 IIterableSource<MessageType> {
//   initialize(): Promise<Initialization>
//   messageIterator(args: MessageIteratorArgs): AsyncIterableIterator<IteratorResult>
//   getBackfillMessages(args: GetBackfillMessagesArgs): Promise<MessageEvent[]>
//   getConnectionCursor?/getMessageCursor?(IMessageCursor 批量读，4x 提速)
// }
// L240 ISerializedIterableSource = IIterableSource<Uint8Array> & { sourceType:"serialized" }
// L245 IDeserializedIterableSource = IIterableSource & { sourceType:"deserialized" }
```

## 3. 消息 schema 与解码

### 3.1 RosDatatypes / MessageDefinition

- `SB/types/RosDatatypes.ts`：`Map<string, MessageDefinition>`（datatype 名→定义）。
- `@lichtblick/message-definition`：ROS msg 定义结构。
- `MCAP/parseChannel.ts`（L87）：按 `messageEncoding`+`schema.encoding` 建 reader——支持 `ros1msg/ros2msg/ros2idl`（IDL）、`json`(jsonschema)、`flatbuffer`、`protobuf`、`cdr`、`omgidl`。
- `MCAP/parseProtobufSchema.ts`：protobuf FileDescriptorSet→MessageDefinition；`protobufDefinitionsToDatatypes.ts` 转 RosDatatypes。
- `MCAP/parseJsonSchema.ts`/`parseFlatbufferSchema.ts`：JSON/Flatbuffer schema。

### 3.2 ebag 格式（DeepWay 私有，`SB/players/IterablePlayer/Ebag/EbagReader.ts`）

类 ROSBag V2.1 二进制（详见 docs/features/ebag-local/impl-format.md）：

```
版本行 "#ROSBAG V2.1\n" → File Header(op=0x03, index_pos/conn_count/chunk_count, 补齐4KB)
→ Chunk×M [Chunk Header(0x05, compression=none/bz2/zstd, size) + 压缩正文 + Index Records(0x04, sec/nsec/offset)]
→ Connection Records(0x07, topic/conn/type/message_definition/md5sum?)
→ Chunk Info Records(0x06, chunk_pos/start_time/end_time/count)
→ [历史追加扩展：忽略]
```

- Record 通用：`[header_len u32][header key=value][data_len u32][data]`。
- 时间：ChunkInfo packed uint64（nsec<<32|sec）；Index Records 两个 u32（sec/nsec）+ offset（**解压后缓冲区偏移**）。
- `message_definition`：自定义 protobuf wire format，`msgDefParser.ts` → FileDescriptorSet（protobufjs/ext/descriptor）。
- `EbagTime`/`EbagConnection`/`EbagChunkInfo`/`EbagIndexEntry`（EbagReader.ts L28-49）；`EbagReaderMode = "eager"|"lazy"`。
- Filelike 抽象：`read(offset,length)+size()`，本地 BlobReader / 远程 BrowserHttpReader+CachedFilelike。

### 3.3 proto 定义管理

- `scripts/generate-fds.sh`：`proto/*.proto`（281 自定义+12 stub）→ protoc v27.3 `--descriptor_set_out --include_imports` → `proto-desc/file_descriptor_set.bin`（自包含）→ `protobuf.load()` → `root.lookupType(datatype)` 解码。
- 别名（tf_msgs→tf2_msgs 等）在 JS 层处理。详见 docs/features/proto-update/README.md。
- **注意**：`proto/`、`proto-desc/` 目录在当前仓库快照中未检出（可能 gitignore/外部生成），仅 `docs/features/cece/VehicleDiagnosticSummary.proto` 在仓内；引用以脚本与文档为准。

## 4. 布局数据模型

### 4.1 LayoutData（面板树+配置，`SB/context/CurrentLayoutContext/actions.ts` L32）

```ts
type LayoutData = {
  configById: SavedProps;        // panelId → PanelConfig（含 foxgloveConfigVersion）
  layout?: MosaicNode<string>;   // react-mosaic 面板树（split/tab/leaf=panelId）
  globalVariables: GlobalVariables;
  playbackConfig: PlaybackConfig;
  userNodes: UserScripts;        // 用户脚本
  savedProps?: SavedProps;       // @deprecated → configById
  version?: number;              // 布局版本（兼容性守卫）
}
```

- 面板动作（reducers.ts L763+）：`CHANGE_PANEL_LAYOUT/SAVE_PANEL_CONFIGS/SAVE_FULL_PANEL_CONFIG/CREATE_TAB_PANEL/OVERWRITE_GLOBAL_DATA/SET_GLOBAL_DATA/SET_USER_NODES/SET_PLAYBACK_CONFIG/CLOSE_PANEL/SPLIT_PANEL/SWAP_PANEL/MOVE_TAB/ADD_PANEL/DROP_PANEL/START_DRAG/END_DRAG`。
- `PanelConfig` 含 `foxgloveConfigVersion`（`VERSION_CONFIG_KEY`，PanelExtensionAdapter.tsx L79）防旧实现读新配置。

### 4.2 Layout（存储领域对象，`SB/services/ILayoutStorage.ts` L42）

```ts
type Layout = {
  id: LayoutID; externalId?: string;  // externalId 仅远端
  name: string; from?: string;
  permission: LayoutPermission;       // personal/org/bag…
  baseline: LayoutBaseline;           // { data: LayoutData, savedAt } 最后显式保存版
  working: LayoutBaseline | undefined;// 编辑中副本（类 Git）
  syncInfo: LayoutSyncInfo | undefined; // { status, lastRemoteSavedAt }
  bagName?: string;                   // BAG 权限关联
  data?/state?: LayoutData;           // @deprecated 旧字段，迁移到 working/baseline
}
type LayoutSyncStatus = "new"|"updated"|"tracked"|"locally-deleted"|"remotely-deleted"
```

- `ILayoutStorage`（L70）：list/get/put/delete(namespace,…) + migrateUnnamespacedLayouts + importLayouts。
- `IRemoteLayoutStorage`（`SB/services/IRemoteLayoutStorage.ts`）：getLayouts/getLayout/saveNewLayout/updateLayout/deleteLayout。
- `layoutAppearsDeleted`/`layoutIsShared`/`layoutPermissionIsShared`（ILayoutStorage.ts）辅助判定。

### 4.3 布局存储链

```
LayoutManager (SB/services/LayoutManager/LayoutManager.ts)
├─ local: MutexLocked<NamespacedLayoutStorage(namespace="local")>
│    └─ WriteThroughLayoutCache（内存缓存+写穿透）
│         └─ IdbLayoutStorage（SB/IdbLayoutStorage.ts，IndexedDB "layouts" store，key=[namespace,id]）
└─ remote: DeepWayLayoutStorage（SB/api/layouts/DeepWayLayoutStorage.ts，登录后注入）
     └─ DeepWayHttpService → POST {DATA_VISUAL_API_URL}/admin-api/data/visual/layout/{list,save,update,delete}
```

- 同步：`syncWithRemote`（L455）+ `computeLayoutSyncOperations`（utils/）差异计算；`@emitBusyStatus` 装饰器广播 busy。
- 默认布局：`packages/suite-web/public/autodrive-layouts.json`（web 静态 serve / desktop CopyPlugin），`CurrentLayoutProvider.loadBundledDefaultLayout`（L68）fetch→fallback `defaultLayout.ts`；`MAX_SUPPORTED_LAYOUT_VERSION`（constants.ts）版本守卫。

## 5. 数据源配置与 URL 状态

- `IDataSourceFactory`（`SB/context/PlayerSelectionContext.ts`）：`id/legacyIds/type/displayName/description/initialize(args)`；`DataSourceArgs = {type:"connection",params} | {type:"file",files|handles}`；`DataSourceFactoryInitializeArgs`（params/file/files/metricsCollector/messageTimeBasis）。
- `PlayerURLState`（players/types.ts L105）：`{sourceId, parameters?}` 序列化进 URL；`SB/util/appURLState.ts` `parseAppURLState`/`windowAppURLState` 解析深链/URL 播放（docs/features/url-playback）。
- `APP_CONFIG`（`SB/constants/config.ts`）：apiUrl/dataVisualApiUrl/userApiUrl/openLoginDomain/appCode/poolCode/version/devWorkspace（DefinePlugin 注入，见 07 文档）。
- `AppSetting`（`SB/AppSetting.ts`）：MESSAGE_RATE/MESSAGE_TIME_BASIS/TIMEZONE/SHOW_DEBUG_PANELS/COLOR_SCHEME/LANGUAGE 等用户设置枚举。

## 6. 状态结构速查

| store/Context | 关键状态 | 锚点 |
|---|---|---|
| MessagePipelineInternalState | player/subscriptionsById/subscriberIdsByTopic/lastMessageEventByTopic/public{playerState,messageEventsBySubscriberId,sortedTopics,datatypes,subscriptions,startPlayback…} | `SB/components/MessagePipeline/store.ts` L49 |
| LayoutState | layoutResetCounter/selectedLayout{id,data,permission…} | `SB/context/CurrentLayoutContext/index.ts` |
| WorkspaceContextStore | 侧边栏/对话框/选中面板/事件列表 | `SB/providers/WorkspaceContextProvider.tsx` |
| ExtensionCatalog | installedExtensions/installedPanels/installedMessageConverters/installedTopicAliasFunctions/installedCameraModels | `SB/context/ExtensionCatalogContext.ts` |
| UserScriptStore | userScripts/diagnostics/logs/rosLib/typesLib | `SB/context/UserScriptStateContext.tsx` |
| CurrentUserContext | currentUser{id,avatarImageUrl,orgDisplayName}/signIn/signOut | `SB/providers/DeepWayAuthProvider.tsx` |
| Renderer（3D 实例态） | sceneExtensions/transformTree/topicSubscriptions/schemaSubscriptions/currentTime/fixedFrameId/followFrameId/cameraInfoByFrameId/config/settings | `SB/panels/ThreeDeeRender/Renderer.ts` L181-258 |