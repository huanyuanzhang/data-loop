# 03 — 核心数据模型与状态结构（clip-viewer / cloud_viewer）

> 路径约定见 [AGENT.md](AGENT.md)。前端类型与后端契约镜像：索引类型对齐 adc-data-management viz（DatasetIndexBuilder 产物），标签类型对齐 adc-data-mining VO。
> 两条全局数值约定：**纳秒时间戳一律字符串**（超出 JS Number 安全整数）；**标注/打标域帧号 1-based 显示帧号**，索引域 0-based（`frames[f-1].timestamp` 换算）。

## 1. 数据集索引与数据源（`S/types/index.ts`，354 行）

### 1.1 索引结构（POST /clips/index、/label/index 返回）

| 类型 | 关键字段 | 说明 |
|---|---|---|
| `DatasetIndex` | dataset, frameCount, cameras[], lidars[], frames[], clipRoot?, calibWarnings? | 完整索引；clipRoot 仅 label 链路（后端取自 clip_addr）；calibWarnings 仅传 calibOverride 时返回（首条成功提示，其余通道告警） |
| `CameraInfo` | id, name, dir, sensorKey, group('front'\|'left'\|'right'), imageWidth/Height, fx/fy/cx/cy, cameraModel('PINHOLE'\|'EQUIDISTANT'…), distortion[8], rotation{yaw,pitch,roll}, translation{x,y,z} | 相机内参+外参（投影融合依据） |
| `LidarInfo` | id('front_long'\|'left'\|'right'), name, dir, sensorKey, rotation, translation | lidar 外参 |
| `FrameInfo` | index, timestamp(纳秒字符串), images: Record<cameraId,句柄>, pointClouds: Record<lidarId,句柄>, complete, topics?: Record<通道,'parquet路径#frameId'>\|null | **成员句柄 = `tar相对路径#frameId`**；topics 仅 /clips/index 传白名单时返回，与同帧图片/点云天然对齐；通道缺失=该帧该路无对齐数据 |
| `VersionInfo` | name, path, isLatest | clip_standardization 下版本目录（latest.json 指向） |
| `ProfileInfo` / `ProfilesResult` | name, frameCount, mainSensorChannel / profiles[], primary | 对齐 profile（默认选 label_10hz） |
| `TreeNode` | name, path, type('dir'\|'file'), size?, children? | 物理文件树（/clips/tree） |

### 1.2 数据源与入口（判别联合）

```
DataSourceKind = 'clip' | 'label'
ClipDataSource  { kind:'clip', clipRoot, version, profile }     // 本地路径或 bos:/bucket/key
LabelDataSource { kind:'label', rawUrl, frameSid? }              // clip_raw_data.json 预签名 URL
DataSource = ClipDataSource | LabelDataSource                    // 渲染/播放策略复用，仅读取方式不同

EntrySource = LabelDataSource | StandardEntrySource | DatasetEntrySource
StandardEntrySource { kind:'standard', clipRoot, frameSid? }     // ?src=standard&raw=bos:/...
DatasetEntrySource  { kind:'dataset', datasetNo, versionNo, datasetId, usageType?, addedOnly, frameSid? }
```

派生：`deriveSource(entrySource, rootPath, selectedVersion, selectedProfile)`（`S/store/slices/dataSlice.ts` L83）——label 直取；clip 三元组任一缺失返回 null。

### 1.3 队列与外部平台查询

| 类型 | 关键字段 | 来源端点 |
|---|---|---|
| `ClipQueueItem` | clipRoot(归一化 bos:/), displayName, clipNo?, sourceRefId?, vehicleId?, durationSec?, processStatus?, itemId?, clipId?, itemStatus? | 队列驱动 rootPath；dataset 专属 itemId/clipId/itemStatus |
| `ClipBySourceRefInfo` | clipNo, clipPath?, sourceRefId, vehicleId?, durationSec?, processStatus(SEGMENTED/STANDARDIZING/STANDARDIZED/FAILED) | POST /admin-api/data/clip/list-by-source-refs（**前端只保留 STANDARDIZED**） |
| `DatasetClipItem` | itemId(dm_dataset_item 主键,游标), clipId?(dm_clip 主键), itemNo(=clipNo), bosUrl?(空=不可用过滤), pingCode?, itemStatus? | GET /admin-api/data/dataset/clips |
| `DatasetClipPage` | list[], nextCursor(number\|null=取完) | 游标分页（limit 默认 15） |
| `DatasetClipStatus` | 'AVAILABLE'(可送标) \| 'UNAVAILABLE'(不可送标)；DATASET_STATUS_LABEL 文案映射 | |
| `DatasetVersion` | id, datasetId, versionNo(大小写敏感原样透传), status?, description? | GET /admin-api/data/dataset/versions |
| `DataSourceInputType` | 'pingcode' \| 'path' \| 'dataset' | 左栏数据源下拉 |

### 1.4 标签树代理类型（/admin-api/data/viz/admin/tag-tree/*）

`TagCategory`（categoryCode/categoryName/level/categoryPath/hasChildren…）、`TagCategoriesResult`（tagTreeVersionCode/Status/editable/total/categories）、`TagInfo`（tagCode/tagName/categoryCode/tagPath/valueType/valueConfig(ENUM 候选)/valueUnit/status…）、`TagsPageResult`。

## 2. 标注域（`S/types/annotation.ts`，252 行）

| 类型 | 关键字段 | 说明 |
|---|---|---|
| `AnnotationKind` | 'miss'(漏检) \| 'fp'(误检) \| 'hd'(修改) | |
| `AnnotationStatus` | 'recording' \| 'ready' \| 'generated' | generated=已提交结果 |
| `AnnotationDraft` | **gid**(全局真值编号 GT-N), id(类型内序号), user, modifiedBy?, updatedAt, kind, status, type(类别名\|null), subType?(编码,1=car), fpId?(感知目标关联), **f0/f1**(起止帧,1-based,f1 null=未指定), single, **x0/y0/z0/x1/y1/z1**(起止坐标,车辆系米), **l/w/h**(尺寸米), hd0?(修正前 heading), hd(当前 heading 度), hdEnd?(止帧朝向) | 草稿/结果统一结构；BOS 主文件即 AnnotationDraft[] JSON |
| `TagRecord` | id, dir, key, val, f0/f1, src(TagSource), status(TagStatus), note? | 标签记录（审核表格） |
| `TagSource` / `TagStatus` | '人工数采'\|'人工补标'\|'规则自动'\|'模型自动' / 'pending'\|'ok'\|'mis'\|'na' | SRC_TICK 颜色 / ST_CN 中文映射在 useAnnotation |
| `ObstacleSnapshot` | id(tracking), x/y/z(底面高度), l/w/h, theta(弧度), type, subType? | 当前帧感知快照（fp 拾取/回显） |
| `PerceptionTrack` | id, f0/f1, x/y, l/w, hd, type | 感知轨迹（perceptionApi 当前返回空，真实数据走 EmObstaclesLayer） |
| `AnnotationApi` | drafts/active/sel/tagRecs/excludedIds/headingFix/obstacleSnapshots… + startMiss/onMissDraw/startFP/onFpPick/startHD/saveDraft/submitDrafts/deleteResult/refreshResults/applyType/setKeyFrame… | useAnnotation 对外唯一契约（QuickAnnotateView 与 WorkbenchPanel 共享桥梁） |

## 3. topic 数据（`S/services/topicData/types.ts`，277 行）

- `TopicInfo`{channel, messageType(ROS 类型,BOS 可 null), rows}；`TopicFrame<T>`{frameId, matchedFrameId(最近邻可不同), messageType, payload:T}。
- **DEFAULT_TOPIC_CHANNELS（5 路）**：`perception/em/obstacles`、`perception/em/predictionleadervehicle`、`perception/em/lanes`、`localization/output`、`hmi/vehicle_config`。播放门控/预取白名单 = 默认 Layer 订阅并集（`collectDefaultTopicChannels()`，TopicLayerRegistry）。
- payload 类型：`EmObstacle`（id, position(Vec3), theta 弧度, length/width/height, type/sub_type 数字编码, velocity, polygon_point[4], measurements[], tracking_times…）、`EmObstaclesPayload`、`EmLanesPayload`/`EmLaneMark`（pts_vehicle_coord 嵌套）、`PredictionLeadVehicle`、`LocalizationOutputPayload`、`VehicleConfigPayload`（整车总长 tractor+hitch+trailer，参考 lichtblick）、`TrailerDetectionPayload`。坐标系：自车系米，REP-103。

## 4. GT 真值（`S/pages/GtAnnotationPage/gt/gtTypes.ts` + `gtPluginRegistry.ts`）

| 类型 | 关键字段 | 说明 |
|---|---|---|
| `GtBox` | xyz_m[3]（中心）, lwh_m[3], ypr_deg[3]（角度制，R=Rz·Ry·Rx） | 自车系 z-up 米 |
| `GtObject3d` / `GtObject2d` | sensor_name, box / part, sensor_name, box(x_min/y_min/x_max/y_max native 像素), occlusion_level?, truncation_level? | 仅校验渲染必需字段 |
| `GtObject` | version, objects_2d[], objects_3d[], tracking_info{id}(跨帧跟踪键；null→合成 `{文件时间戳}_{序号}`), class_name, **raw**(原始透传，属性卡通用键值展示) | sanitizeGtObjects：帧级非法抛错（F4 隔离），对象级缺字段跳过 |
| `GtFramePayload` | 判别联合：{kind:'objects3d',objects} \| {kind:'avm2d',shapes,calib(BevCalib\|null)} \| {kind:'lane2d',lines,groups} | 插件解析产物；EMPTY_* 模块级稳定空引用防订阅死循环 |
| `GtTypePlugin` | kind, align(AlignPolicy), parse, isEmpty, needsPointCloud, selectableIds, ListPanel(lazyPanel), assets?.ensure(avm=npz 标定), cameraOverlays? | resolvePlugin = 专用注册 ?? objects3d 默认（legacy 类型零差） |
| `GtDomain`（GtFrameAligner） | kfIndices(关键帧真实索引升序), tsToIndex/indexToOrdinal 映射 | store.gtDomain 仅存可序列化子集 {kfIndices,type,version}；完整域归 loader |
| `RegionGroup`（regionSlice） | id, visible, … | GT 自车区域，localStorage 全局持久化 |

## 5. 标签工作台类型（services）

| 类型 | 文件 | 关键字段 |
|---|---|---|
| `ClipTagSummaryResponse` / `Group` / `Segment` | `S/services/clipTagSummaryApi.ts` | groups[]{tagCode,tagName,tagValue?,tagPath,categoryNamePath,valueType,resultSource,**level:'CLIP'\|'FRAME'**,targetId?,segments[]{firstFrameNo,lastFrameNo,firstFrameTs,lastFrameTs(纳秒字符串)}}；truncated 截断标记；**summaryGroupKey = tagCode\|level\|targetId\|tagValue\|resultSource**（行内容派生，跨刷新稳定，不依赖行序） |
| `TagModifySubmitItem` / `TagModifyRecord` | `S/services/tagModifyApi.ts` | operationType 1 新增/2 修改/3 删除；recordStatus 1 待确认/2 已生效/3 已撤销/4 已废弃；tagValueOld(op2/3 必传)；startTime/endTime 纳秒字符串；targetId 帧级目标 |
| `TagModifyConfirmBatchResult` | 同上 | successList + failureList{id,tagCode?,tagValue?,reason}（逐条独立事务部分成功语义） |
| `TagDraft` | `S/hooks/useTagDrafts.ts` | draftId, clipNo, tagCode/tagName/tagValue/valueType, startTime/endTime, startFrame/endFrame(1-based 展示), operationType, targetId?, oldValue?, **groupKey?**(反馈草稿按组键+区间精确覆盖), remark?, createdAt |
| `TaggingTask` | `S/hooks/useTaggingTasks.ts` | taskId, **chipKey=`tagCode::tagValue`**, startFrame/endFrame(null=打标中), status running/completed；同键至多一个进行中 |
| `TaggingPlanRow` / `TagPanelButton` / `TagPanelCard` | `S/services/tagPanelApi.ts` | 计划(planStatus 2 进行中/5 已关闭, itemCount…)；明细 planItemId/tagCode/categoryPath[]/tagValue/sortOrder；卡片按 (categoryCode,tagCode) 拆，cardKey=`categoryCode::tagCode` |
| `TagTreeTag` / `TagTreeNode` / `TagMeta` | `S/services/tagTreeApi.ts` | 已发布标签树；flattenTagTree→Map<tagCode,{valueType,values}>（ENUM=valueConfig；BOOL=['true','false']；NUMBER=空→反馈仅可删除）；失败降级 EMPTY_TAG_META |

## 6. 数据通道类型

| 类型 | 文件 | 说明 |
|---|---|---|
| `SignedMemberItem` {tarKey,signedUrl,start,end} / `SignedMembersResp` {expireSeconds,members[]} | `S/services/bosDirect.ts` | sign-members 响应；null 项=寻址失败 |
| `SignedLabelMembersResp` {expireSeconds,signedUrls[]} | `S/services/labelDirect.ts` | label 整对象签名；null=越权/非法 |
| `StsCredentials` {accessKeyId,secretAccessKey,sessionToken,expiration,bucket,endpoint,allowedPrefix} | `S/services/annotationBosApi.ts` | /sts/token 响应（ACL 限定 clip 目录） |
| `ViewerManifest` / `ManifestCameraEntry` / `FrameMap` / `FrameMapEntry` / `VideoGeometry` | `S/services/cameraVideoApi.ts` | schema_version 'clip-viewer-camera/v1' / 'clip-viewer-frame-map/v1'；FrameMapEntry{video_frame_index,anchor_index,anchor_frame_id,pts(微秒),duration,status(available/missing)}；VideoGeometry{source_size,content_size,encoded_size,padding,scale_x/y} |
| `SignedFileResp` {expireSeconds,url} | 同上 | sign-file 响应（对应后端 SignedFileVO） |
| `TopicIndex` {frameIds:bigint[],matchedIds,payloads,weight} | `S/services/topicData/BosTopicReader.ts` | parquet 整文件解析索引（bigint 纳秒） |
| `PointCloudItem` {id,url} | `S/components/MultiPointCloudViewer.tsx` | 多路 PCD 清单（代理 URL 或 objectURL） |
| `ProjectionResult` | `S/utils/projection.ts` | 点云→相机投影结果 |

### BIMG 二进制协议（`S/services/api.ts` parseBimgFrames L70）

```
[4B magic "BIMG"(0x42494d47)][4B frame_count]
[4B length_0]…[4B length_n-1]          ← 长度表
[bytes_0][bytes_1]…                     ← 各帧字节（失败帧 length=0）
```
解析为零拷贝 Uint8Array 视图；失败帧 → null（追帧循环标记 failedFrames 跳过）。

## 7. store 状态结构（8 slice + engines，`S/store/slices/`）

| slice | 状态字段 | 关键 action/约定 |
|---|---|---|
| **data** | entrySource, rootPath, versions[], profiles[], selectedVersion, selectedProfile, scanning, treeRoots[], datasetIndex, loading, customCalib{fileName,data}, **source**(派生存 state) | setRootPath/setSelectedVersion/setSelectedProfile 内同步 deriveSource；resetData 换 clip 重置（保留 entrySource）；customCalib 仅当前 clip 内存态 |
| **frameClock** | currentFrameIndex(0-based), isPlaying, isWaiting, speed | play/pause/toggle/seek 委托 engines.playback；selectTotalFrames 派生不落 state |
| **camera** | selectedCameraId, quickCameraIds(默认前视 2 路), currentFrames Map<camId,ImageBitmap>, projections Map, cameraVideo | addQuickCamera 按 STRIP_CAMERA_IDS 规范序重排；默认 2 路不可删；桥接写入（hook 零改动） |
| **pointCloud** | selectedLidarIds ReadonlySet, colorMode(默认 HEIGHT), totalPoints, lidarUrls[] | toggleLidar；冻结 ref 留引擎不入 store |
| **annotation** | annotationEnabled, annotationLines[][], perceptionTracks[] + useAnnotation 17 共享态：drafts, active, sel Set<gid>, correcting, snap, excludedIds Set, headingFix Record, missArm/fpArm/hdArm, activeKf, missDrawing/fpDrawing, playbackLocked, saveWhy, resultsLoading, submitting… | setter「值或函数式更新」镜像 useState；纯内部 ref（gtSeqRef 等）留 hook |
| **gt** | selectedId, gtDomain{kfIndices,type,version}, gtPayload(判别联合), gtTypes[], gtVersions[], gtStatus, showBoxes/showLabels/showAll2d/showGt2d, imageOnly, gtLayoutDragging, gtFrameLoad{frameIndex,phase,pcd,gt} | 命名避让 data.versions；空态用模块级稳定引用 |
| **ui** | viewMode(默认'quick'), focusMode, forceRightCollapsed, projectionEnabled, selectedFile, treeNonce, treeRefreshing, header{clipNo,clipRoot,pingCode} | refreshTree=treeNonce+1；toggleFocus/toggleProjection |
| **region** | regions RegionGroup[], showRegions | 创建时 loadRegions；每 action commit=set+saveRegions write-through（失败 toast 一次） |
| **engines**（非响应式） | framePlayer, annotation, playback, gtPlayback{togglePlay,seekOrdinal} | registerEngines Object.assign 原地更新不调 set |

## 8. 持久化分布

| 数据 | 介质 | 键/路径 |
|---|---|---|
| 标注草稿+结果（本地/label 源） | localStorage | `clip-viewer:annotations[:clipRoot:version \| :label]`（annotationApi） |
| 标注结果（bos clip 源） | BOS 对象 | `{clipRoot}/gt/fz_quick_label/fz_annotations.json`（唯一事实源）+ `v1/{帧时间戳}.json` 归档（派生可重建） |
| GT 自车区域配置 | localStorage | gtRegionStorage STORAGE_KEY（全局无 clip 后缀，version:1） |
| 打标草稿/任务 | **仅前端内存** | 「保存草稿」才入库（mining）；切 clip 确认丢弃 |
| 面板宽度/视图模式 | 内存态 | 不持久化（无后端布局接口消费） |
| 签名/STS/manifest/索引缓存 | 内存 Map | 见 06 文档缓存层级表 |
