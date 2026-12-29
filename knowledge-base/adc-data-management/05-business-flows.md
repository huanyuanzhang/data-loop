# 05 — 核心业务流（adc-data-management）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 逐步调用链（方法级）→ 事务边界 → 数据去向。
> 行号为勘探快照，定位以类名/方法名为准。

## 流 1：切分回调 → clip 建档 → 触发标准化

**入口**：MQ tag `clip-segment-callback`（pipeline-platform 切分流水线产出）→ `J/mq/consumer/strategy/ClipSegmentConsumerStrategy.java`。

### 时序图

```mermaid
sequenceDiagram
    participant PP as pipeline-platform
    participant MQ as RocketMQ(入湖topic)
    participant CS as ClipSegmentConsumerStrategy
    participant CL as ClipServiceImpl
    participant AR as ArtifactServiceImpl
    participant PS as PipelineService
    participant PG as PG(dm_clip/dm_artifact)
    PP->>MQ: clip-segment-callback
    MQ->>CS: consume(L128)
    CS->>CS: processClip(L243) 解析回调报文
    CS->>CS: buildClipDO(L547)
    CS->>CL: createClip(L121) insert
    alt DuplicateKeyException(重复投递)
        CS->>CS: updateExistingClip(L308) 局部更新
    end
    CS->>PG: saveClipBagFileRefs(L405) bag区间引用
    CS->>CS: handleArtifactAndStandardize(L361)
    CS->>AR: updateArtifactByIdAndOldChecksum(L50) checksum CAS
    CS->>CL: triggerStandardize(L825) @Retryable(接口L121)
    CL->>PS: start(L28) clipStandardizePipelineId
    CL->>PG: processStatus=STANDARDIZING(L909)
    Note over CL: 失败 recover=triggerStandardizeRecover(L850)
    Note over PG: 兜底 ClipStandardizeRecoveryJob(600s)
```

### 逐步调用链

1. `consume`(L128)：解析消息 → 逐 clip `processClip`(L243)。
2. `buildClipDO`(L547)：组装 clipNo/来源/时间区间/clipPath → `ClipServiceImpl.createClip`(L121)：insert 成功才 `incrDailyNewCount`（Redis 日计数）；**DuplicateKeyException → `updateExistingClip`(L308) 局部更新**（MQ 重复投递幂等）。
3. `saveClipBagFileRefs`(L405)：写 dm_clip_bag_file_ref（clip 在 bag 文件中的纳秒区间）。
4. `handleArtifactAndStandardize`(L361)：`buildArtifactDO`(L617) 登记 raw_segment 产物；已存在同产物时 **checksum CAS**——`ArtifactServiceImpl.updateArtifactByIdAndOldChecksum`(L50) 防并发覆盖。
5. `triggerStandardizePipeline`(L538) → `ClipServiceImpl.triggerStandardize`(L825)：接口 `ClipService`(L121) 声明 `@Retryable`（3 次、2s×2.5 退避），`PipelineService.start`(L28) 调 pipeline-platform（`adc.data.biz.clip-standardize-pipeline-id`）→ 置 STANDARDIZING(L909)。recover=`triggerStandardizeRecover`(L850)。
6. **兜底**：`J/job/ClipStandardizeRecoveryJob.java`（600s，默认开，minAge 30min、batch 100）：锁 `dm:lock:clip:standardize:trigger:{clipNo}` 内复查状态再补触发，失败置 FAILED。另有 `ClipPipelineRecoveryJob`（600s，默认关）覆盖切分阶段。

**事务边界**：createClip 单条 insert 自提交；bag 引用/产物登记各自独立写；无跨步骤大事务——幂等靠唯一键 + checksum CAS + 状态复查。
**数据去向**：PG dm_clip / dm_artifact / dm_clip_bag_file_ref；Redis 日计数 `dm:clip:stat:daily:*`；出站 HTTP pipeline-platform run。

## 流 2：标准化回调 → 产物替换 + 帧索引 + 相机有损

**入口**：MQ tag `clip-standardize-callback`（**生产者=pipeline-platform 外部**，本服务只消费）→ `J/mq/consumer/strategy/ClipStandardizeCallbackConsumerStrategy.java`。

### 时序图

```mermaid
sequenceDiagram
    participant MQ as RocketMQ
    participant CB as ClipStandardizeCallbackConsumerStrategy
    participant AR as ArtifactServiceImpl
    participant FR as ClipFrameServiceImpl
    participant CL as ClipServiceImpl
    participant BOS as BOS
    participant PG as PG
    MQ->>CB: consume(L75)
    alt 离线clip(未建档)
        CB->>CB: registerOfflineClip(L302)/registerOfflineRawSegment(L407)
    end
    CB->>CB: processArtifact(L219)
    CB->>CB: Redisson锁 dm:lock:clip:standardize:artifact:{clipId}:{type}:{name} (5/30s)
    CB->>AR: replaceArtifactWithLineage(L56) @Transactional
    AR->>PG: 旧AVAILABLE→EXPIRED + 插新 + DERIVED_FROM/VERSION_OF血缘
    CB->>PG: clip=STANDARDIZED + version/fingerprint
    CB->>CL: triggerCameraLossyPipeline(L207→L857) @Retryable(旁路)
    CB->>FR: saveClipFrames(L195→L61) 旁路
    FR->>BOS: getBytesIfPresent(index.json)
    FR->>FR: parseFrameIds(L146) 流式JsonParser
    FR->>PG: dm_clip_frame saveOrUpdate(L196) 一clip一行覆盖
```

### 逐步调用链

1. `consume`(L75)：`isOffline`(L285) 判断离线 clip → `registerOfflineClip`(L302) / `registerOfflineRawSegment`(L407) 补建档。
2. `processArtifact`(L219)：Redisson 锁 `dm:lock:clip:standardize:artifact:{clipId}:{type}:{name}` tryLock(5s,30s)，**锁内事务**：
   - `ArtifactServiceImpl.replaceArtifactWithLineage`(L56，@Transactional)：旧 AVAILABLE→EXPIRED + 插新产物 + 血缘（DERIVED_FROM/VERSION_OF）；**版本/路径未变则跳过**（幂等）。
   - clip 置 STANDARDIZED + standardizationVersion/Fingerprint。
3. `triggerCameraLossyPipeline`(L207) → `ClipServiceImpl`(L857) @Retryable 触发相机有损压缩流水线（`clip-camera-lossy-pipeline-id`）；**失败不兜底、响应超时不重试**（旁路增强）。
4. `saveClipFrames`(L195) → `J/service/clip/ClipFrameServiceImpl.java` `saveClipFrames`(L61)：
   - indexUri = `{clip_path}/clip_standardization/{version}/aligned/label_10hz/index.json` → `BosUtil.getBytesIfPresent`(L730)；
   - `parseFrameIds`(L146)：**流式 JsonParser** 只取 frames[].frame_id，channels 整块 skipChildren（大文件不整体反序列化）；
   - `saveOrUpdate`(L196)：一 clip 一行覆盖，DuplicateKey 转覆盖更新，审计=system。
5. **历史刷数**：`backfillClipFrames`(L81)（latest.json 取 version，回退 dm_clip.standardization_version；结果枚举 SAVED/SAVED_BY_FALLBACK/CLIP_PATH_MISSING/VERSION_MISSING/INDEX_MISSING/FRAME_EMPTY）；`J/service/clip/ClipFrameBackfillServiceImpl.java` `startBackfill`(L75)：跨租户 countStandardized → isLocked 预检 → clipFrameBackfillExecutor 提交 `runBackfill`(L115) tryLock() 看门狗 → `doBackfill`(L135) 游标 200/批 + workerPool 4 并发 queue200 CallerRuns 背压 → handleOneClip **读忽略租户、写按 clip 租户**。入口 `POST /admin-api/data/clip-frame/backfill`。

**事务边界**：产物替换+血缘+clip 置态在锁内单事务；帧索引/有损触发为旁路（各自独立写，失败不影响主状态）。
**数据去向**：PG dm_artifact / dm_artifact_lineage / dm_clip / dm_clip_frame；BOS 读 index.json；出站 pipeline-platform（有损）。

## 流 3：标注回传 → labelStatus 原子更新 → GT 登记/拷贝

**入口**：`POST /admin-api/data/clip/annotation/callback`（@PermitAll，tenant ignore-urls，租户由 clipNo 解析）→ `J/service/clip/ClipServiceImpl.java` `annotationCallback`(L529)。

### 时序图

```mermaid
sequenceDiagram
    participant AN as 标注平台
    participant CL as ClipServiceImpl
    participant PG as PG(dm_clip/dm_artifact)
    participant MQ as RocketMQ
    participant GT as ClipGtCopyConsumerStrategy
    participant BOS as BOS
    AN->>CL: annotationCallback(L529) 批量
    loop 每条(try-catch隔离)
        CL->>CL: 校验taskType/status(1/2)
        alt accepted
            CL->>CL: 需gtVersion+gtPath → 跨租户probe
            CL->>PG: updateLabelStatusByClipNo jsonb_set原子
            CL->>MQ: sendClipGtCopy(skipCopy=true)
        else 其他状态
            CL->>PG: labelStatus合并更新
        end
    end
    MQ->>GT: clip-gt-artifact consume(L34)
    GT->>GT: registerGtArtifacts(L589) 锁label-callback:{clipNo}:{taskType}
    GT->>PG: upsertGtArtifact(L789) 同版本同路径仅更新size
    opt skipCopy=false
        GT->>BOS: copyGtArtifacts(L575) BOS拷贝
    end
```

### 逐步调用链

1. `annotationCallback`(L529)：**逐条 try-catch**（单条失败不影响整批）；校验 taskType 与 status（1/2）；accepted 必须携带 gtVersion+gtPath → 跨租户 probe clip 存在性。
2. `ClipMapper.updateLabelStatusByClipNo`(L395)：**jsonb_set 原子合并**单 taskType 键（并发回传不互相覆盖）。
3. accepted → `DataLakeEventProducer.sendClipGtCopy`(L85)（tag `clip-gt-artifact`，skipCopy=true 表示 GT 已在目标位置无需拷贝）。
4. `J/mq/consumer/strategy/ClipGtCopyConsumerStrategy.java` `consume`(L34) → `registerGtArtifacts`(L589)：锁 `dm:lock:clip:label-callback:{clipNo}:{taskType}` → `upsertGtArtifact`(L789)：同版本同路径仅更新 size（幂等）；需要拷贝时 `copyGtArtifacts`(L575) BOS copyObject。
5. **撤销**：`revokeGtArtifact`(L298)：taskType 白名单（`adc.data.biz.gt-revoke-task-type-whitelist`）→ GT 产物置 DEPRECATED + labelStatus 删键（ClipMapper L412/L427）。
6. **导出回写**：`updateGtExportInfo`(L603) 批 100（VALUES 行数上限防单 SQL 过大）。
7. GT 数据集侧：`POST /admin-api/data/dataset/gt/items/batchAdd`（DatasetController）按 taskType 查找/自动创建 GT 数据集（全局唯一锁 `dm:lock:dataset:create:gt-task:{taskType}`），条目 storage_uri=exportPath。

**事务边界**：labelStatus 单 SQL 原子更新（无显式事务）；GT 产物 upsert 在 Redisson 锁内；回传批量逐条隔离=部分成功语义。
**数据去向**：PG dm_clip.label_status / dm_artifact(gt)；MQ clip-gt-artifact；BOS GT 拷贝；GT 数据集条目。

## 流 4：数据集创建 → 挖掘导入 → 版本发布（Parquet 资产）→ 仿真预热

**入口**：`POST /admin-api/data/dataset/create` → `J/service/dataset/DatasetServiceImpl.java`。

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant DS as DatasetServiceImpl
    participant MI as MiningPlatformFeignClient
    participant IM as DatasetImportServiceImpl
    participant VS as DatasetVersionServiceImpl
    participant AW as BosDatasetAssetWriter
    participant PH as DatasetPreheatServiceImpl
    participant PG as PG
    participant BOS as BOS(资产桶)
    participant SIM as logsim-platform
    FE->>DS: createDataset(L217)
    DS->>DS: MINING锁 create:source:{source}:{sourceRefId} tryLock0
    DS->>DS: createDatasetWithRetry(L308) 撞号sleep1s×5
    DS->>DS: self.createDatasetInTransaction(L347) @Transactional
    DS->>MI: MINING校验轮次SUCCESS
    DS->>PG: insert dataset + createVersion
    alt MANUAL
        DS->>PG: 直接加条目
    else MINING
        DS->>PG: createJob(PENDING)
        DS->>IM: afterCommit(L442) submitAsync
    end
    IM->>IM: execute(L149) casStart(L606)
    loop 分页锁定roundNo
        IM->>MI: pageMiningTaskClips
        IM->>IM: self.processPageInTransaction(L612) 条目+进度同事务
    end
    IM->>PG: 末页SUCCESS
    IM->>VS: publishAfterImportIfNeeded(L192)
    IM->>IM: triggerNextQueuedJob(L214) QUEUED CAS晋升
    FE->>VS: releaseVersion(L251) 无@Transactional
    VS->>VS: 锁dataset:version:{datasetId}(5s,lease-1) → items锁
    VS->>AW: write(L150) 事务外
    AW->>PG: 批5000 selectPageByVersionId
    AW->>AW: AvroParquetWriter SNAPPY 本地临时文件
    AW->>BOS: 三对象并行上传(items>64MB分片×4)
    VS->>VS: self.finalizeReleaseInTx(L357) @Transactional
    VS->>PG: casFreeze + manifest/checksum/statistics + pt填空
    opt SIMULATION
        VS->>PH: triggerPreheatAsync(L54) 旁路
        PH->>SIM: preheatDataset
    end
```

### 4.1 创建（DatasetServiceImpl）

1. `createDataset`(L217)：MINING 来源先取锁 `dm:lock:dataset:create:source:{source}:{sourceRefId}` tryLock(0)（并发创建快速失败）。
2. `createDatasetWithRetry`(L308)：datasetNo 撞号 sleep 1s 重试 ×5。
3. `self.createDatasetInTransaction`(L347，@Transactional)：查重 → GT 跨租户唯一锁 `gt-task:{taskType}` → MINING 经 `MiningPlatformFeignClient` 校验轮次 SUCCESS → insert dm_dataset → createVersion → MANUAL 直接加条目 / MINING createJob(PENDING) + **afterCommit**(L442) `submitAsync` 提交导入。
4. 版本创建 `doCreateVersion`：锁 + afterCompletion 延迟释放（防裸 DuplicateKey）；BUILDING 互斥 reuseBuilding；`copyItemsByVersionId`(L284) + `recalcItemStats`(L147)。

### 4.2 挖掘导入（`J/service/dataset/DatasetImportServiceImpl.java`）

1. `execute`(L149)：`casStart`(L606) PENDING→RUNNING（casPendingToRunning L50）。
2. `doExecute`(L233)：循环 `pageMiningTaskClips`（Feign adc-data-mining，**锁定 roundNo** 防轮次漂移）→ `self.processPageInTransaction`(L612，@Transactional)：条目 insertIgnore + 进度更新**同事务**。
3. 末页置 SUCCESS → `publishAfterImportIfNeeded`(L192)（job.publish=true 自动发布）→ `triggerNextQueuedJob`(L214)：QUEUED→PENDING CAS 晋升（同数据集串行导入）。
4. **恢复**：`scanAndRecover`(L283)（`DatasetImportRecoveryJob` 60s）：心跳 600s 超时 resetStaleRunning → QUEUED 晋升 → PENDING 提交。
5. 轮次同步：`syncMiningVersion`(L347) / `prepareSyncJobInTx`(L475) / `getLatestRoundIfNewer`(L527)（入口 POST /dataset/sync、GET /mining-latest-round）。

### 4.3 发布（`J/service/dataset/DatasetVersionServiceImpl.java`）

1. `releaseVersion`(L251，**方法无 @Transactional**)：BUILDING 校验 → 锁 `dm:lock:dataset:version:{datasetId}` tryLock(5s, lease=-1 看门狗) → 锁内复查 → MINING `buildImportBlockReason`(L413) 阻活跃导入 → 再取 items 锁 `dm:lock:dataset:items:{versionId}`（**锁序 dataset→items**）→ 复查 + itemCount>0 → releaseTime=now。
2. `J/service/dataset/support/BosDatasetAssetWriter.java` `write`(L150，事务外)：批 5000 `selectPageByVersionId` → **AvroParquetWriter + SNAPPY 写本地临时文件**（TempFileOutputFile，内存与版本大小无关）→ storage_uri 空回填 clip_path + normalizePrefix → `sumFrameCountByVersionId`(L27) → sha256 → **三对象并行上传**（datasetAssetUploadExecutor）：items.parquet（>64MB 分片 parallelism=4）/ statistics.json / manifest.json（schema_version=dataset-manifest/v1）。`@PostConstruct warmUpSnappyCodec`(L123) 预热 SnappyCodec+CodecPool。路径：`DatasetAssetPathResolver` → `datasets/{datasetNo}/{versionNo}/manifest.json|items.parquet|statistics.json`，桶=`adc.data.biz.dataset-asset-bucket`（默认 adc-data-asset-test）。
3. `self.finalizeReleaseInTx`(L357，@Transactional)：**casFreeze** BUILDING→RELEASED + manifestUri/checksum/statistics/release_time → `updatePtByVersionId`(L247) 仅填空 yyyyMMdd → REPLAY+SIMULATION 条目预热置 NOT_REQUIRED → latestVersionId 防御重写 → evictDetailStatisticsCache。
4. SIMULATION + useType=SIMULATION → `triggerPreheatAsync` 旁路 try-catch（失败不影响发布）。
5. 弃用 `deprecateVersion`(L438)：同锁序 dataset→items；`BosDatasetAssetWriter.updateManifestStatus`(L255) 同步废弃标记（NoSuchKey 跳过）。

### 4.4 预热（`J/service/dataset/DatasetPreheatServiceImpl.java`）

1. `triggerPreheatAsync`(L54)：先置 PENDING → simPreheatExecutor 异步 `doTriggerPreheat`(L93) → `SimPreheatFeignClient.preheatDataset`（logsim-platform）→ 回写 status + 条目 preheatStatus PENDING 初始化；失败置 FAILED。
2. `triggerPreheatByVersionId`(L72)：仅 FAILED/CANCELLED 可重触发（入口 POST /version/trigger-preheat）。
3. `DatasetPreheatStatusSyncJob`（10s）：拉远端状态回写版本/条目。

**事务边界**：创建单事务+afterCommit 异步；导入每页独立事务（条目+进度原子）；发布=锁内事务外写资产 + 最终 CAS 单事务（资产写失败不落 RELEASED）。
**数据去向**：PG dm_dataset/dm_dataset_version/dm_dataset_item/dm_dataset_import_job；BOS 资产桶三对象；Feign mining（拉 clip）/logsim（预热）；Redis 详情统计缓存 `dm:dataset:detail-statistics:*`。

## 流 5：viz 可视化（索引 + 预签名直连 BOS）

**入口**：`J/controller/admin/viz/VizClipController.java`（/admin-api/data/viz/clips，@PermitAll）→ `J/service/viz/VizClipService.java`。

### 时序图

```mermaid
sequenceDiagram
    participant CV as cloud_viewer前端
    participant VC as VizClipController
    participant VS as VizClipService
    participant CF as ClipSourceFactory
    participant BS as BosClipSource
    participant BU as BosUtil
    participant BOS as BOS
    CV->>VC: POST /index
    VC->>VS: getIndex(L89)
    VS->>CF: create(L33) isBosPath(L24)
    CF->>BS: BosClipSource
    BS->>BU: 读 viewer_manifest.json / index.parquet
    BS->>BS: readIndex(L120)/resolveMemberLocations(L228)
    VS-->>CV: DatasetIndex(标定+对齐帧+member句柄)
    CV->>VC: POST /sign-members
    VC->>VS: getSignedMembers(L157)
    VS->>VS: 按tarKey去重
    VS->>BU: generatePresignedDownloadUrl(L106)
    BU-->>VS: 签名URL(默认60min)
    VS-->>CV: SignedFileVO(url+字节区间)
    CV->>BOS: 直连GET(Range字节区间)
    CV->>VC: POST /sign-file (视频)
    VC->>VS: getSignedFile(L234) viewer/前缀+防穿越(..,\,//)
```

### 逐步调用链

1. `VizClipService`：listVersions(L62) / listProfiles(L75) / getIndex(L89) / getMember(L109) / getMembers(L124) / **getSignedMembers(L157)**（按 tarKey 去重签名 + 字节区间）/ **getSignedTopics(L196)**（整 parquet 签名）/ **getSignedFile(L234)**（viewer/ 前缀 + 防穿越 `..`、`\`、`//`）/ listTopics(L257) / getTopicFrame(L269) / getTopicFrames(L285)。
2. `J/service/viz/source/ClipSourceFactory.java` `create`(L33)：`isBosPath`(L24) 路由 → `BosClipSource`（L81/L110/readIndex L120/L135/L152/resolveMemberLocations L228/resolveTopicLocations L275/L303/L332）或 `LocalClipSource`（本地调试），均在 `J/service/viz/source/`。
3. **ViewerLayout 目录约定**（`J/service/viz/ViewerLayout.java`）：DIR=`viewer/`、MANIFEST=`viewer_manifest.json`、DATA_TAR=`data.tar`、INDEX_PARQUET=`index.parquet`、PAYLOAD_TAR=`payload.tar`、PAYLOAD_ZST_TAR=`payload.zst.tar`；相机=`viewer/camera/<name>/data.tar`；indexOfTar 统一推导。
4. 签名：`BosUtil.generatePresignedDownloadUrl`(L106)，有效期 `adc.bos.download-expiration-minutes`（默认 60，getDefaultExpireSeconds L95）→ `SignedFileVO(expireSeconds,url)`。**后端不经手字节流**（签名链路），浏览器直连 BOS。
5. 字节链路（小图/单帧）：tech/ 组件 `BimgPacker`（批量打包）、`WebPCompressor`（scrimage 压缩）、`TopicFrameCache`（Caffeine）、`TopicParquetReader`、`TarIndexParquetReader`、`SegmentedFetcher`；vizSegmentExecutor 16 / vizImageExecutor 8 并行。
6. 文件树/下载：VizFileTreeController → BOS 列举（listDirectoryFilesBySuffix L407 等）/ 流式 zip；STS：VizStsController → BOS 临时上传凭证。
7. RT 治理：`.trae/documents/viz-index-rt-optimization.md` 为**未实现的设计计划**（缓存/单飞/限流/compact 预生成）。

**事务边界**：纯读 + 签名，无写事务（layout 保存除外）。
**数据去向**：BOS 读（manifest/index.parquet/tar）；响应=索引 JSON / 字节流 / 签名 URL；user_layout_config 写（布局保存）。

## 流 6：数据集跨云同步（BOS → OSS/S3）

**入口**：`POST /admin-api/data/dataset-sync/sync/task`（super_admin）→ `J/service/dataset/sync/DatasetSyncServiceImpl.java`；进度回调 MQ tag `dataset-sync`。

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant SS as DatasetSyncServiceImpl
    participant PG as PG
    participant PP as pipeline-platform
    participant W as 流水线Worker
    participant MQ as RocketMQ
    participant TGT as 目标云(OSS/S3)
    FE->>SS: createTask(L127)
    SS->>SS: 校验targetConfig/版本RELEASED/manifest就绪
    SS->>SS: 锁 sync:task:{tenantId}:{versionId}:{targetRegion}(10s,lease-1)
    alt 活动任务存在
        SS-->>FE: 幂等返原任务
    else _SYNC_SUCCESS有效
        SS-->>FE: fastPath SYNC_REPLICA_AVAILABLE
    end
    SS->>PG: transactionTemplate(getOrCreateReplica+task insert)
    SS->>PP: submitPipeline(datasetSyncPipelineId)
    SS->>SS: 锁外submitDetailInsertAsync(明细异步插入)
    W->>SS: POST /internal/clips/without-record(游标≤5000)
    W->>TGT: 拷贝clip数据
    W->>MQ: dataset-sync 批次终态
    MQ->>SS: consumeBatchTerminal(L524)
    SS->>SS: attempt+targetRegion归属校验/终态丢弃
    SS->>PG: persistTerminalRows(L618) 幂等批量终态
    SS->>PG: refreshCounts(lockByIdForUpdate锁事务)
    alt pending=0且明细插入完成
        SS->>SS: finishTaskByCounts(L737)
        alt failed=0
            SS->>TGT: putString _SYNC_SUCCESS
            SS->>PG: updateStatusGuarded SUCCEEDED→replica AVAILABLE
        else failed>0
            SS->>PG: FAILED
        end
    end
```

### 逐步调用链

1. `createTask`(L127)：targetConfig 校验（scheme+bucketMapping+pipelineId，`adc.data.biz.dataset-sync-targets`）→ 版本 RELEASED + manifest 就绪 → 锁 `dm:lock:dataset:sync:task:{tenantId}:{versionId}:{targetRegion}` tryLock(10s, lease=-1) → 幂等 selectActiveByUniqueKey 返原任务 → **fastPathMarkerValid**（目标 `_SYNC_SUCCESS` 有效 → 直接 SYNC_REPLICA_AVAILABLE）→ 终态任务存在引导重试 → selectActiveByTarget 目标忙不排队 → transactionTemplate（getOrCreateReplica + task insert，totalClipCount=itemCount 预填）→ submitPipeline → **锁外** submitDetailInsertAsync（datasetSyncDetailExecutor，内部重取同锁）。
2. **without-record 判定**（L~460-521，`POST /internal/clips/without-record`）：流水线节点一内网直调，跨任务复用成功记录；clips 单批 ≤5000、明细批 2000；游标 SQL `DatasetItemMapper`(L169) regexp_replace bos://→bos:/ + clip_path 兜底。
3. `retryTask`(L227)：force 先删目标 `_SYNC_SUCCESS`（失败中止）→ resetForRetry attempt+1 → deleteUnresolved 物理删 → force 全量 reset + replica 置 NOT_AVAILABLE / 增量 reset → refreshCounts → submitPipeline。`cancelTask`(L317)：PENDING→CANCELLED。
4. `consumeBatchTerminal`(L524)（`DatasetSyncProgressConsumerStrategy.consume` L36 转发）：inputs.task_id/attempt 必需 → 租户缺失按 dataset_no 反查补齐（TenantUtils.executeIgnore）→ **归属校验 attempt+targetRegion 拦旧消息** → 终态任务丢弃 → FAILED 无 clip_no → `failWholeTask`(L681)；有 clip_no → SCANNING markCopying + `persistTerminalRows`(L618)：enrichTargetUri(L646，仅 SUCCEEDED/SKIPPED 算 target_uri) → updateTerminalStatusBatch(L94，attempt+PENDING 守卫幂等) → backfillMissingDetails 兜底 → 二次 update → **refreshCounts（lockByIdForUpdate 锁事务，本链路唯一必须事务）** → pending=0 + detailInsertionComplete → `finishTaskByCounts`(L737)：failed>0→FAILED；否则 `convergeTask`(L761)：目标桶 putString `_SYNC_SUCCESS` → transactionTemplate updateStatusGuarded SUCCEEDED + updated>0 才 replicaMapper.updateAvailable。
5. `convergeTaskIfComplete`(L703)：兜底收敛（标记失败保持同步中待重试）。`generateTaskNo`(L808)：SYNC-yyyyMMdd-%04d，Redis RAtomicLong expire 2 天，key 丢失 DB max（SPLIT_PART）初始化。
6. **SyncSuccessMarker**（`J/service/dataset/sync/support/SyncSuccessMarker.java`）：schema=dataset-sync/v1，文件 `_SYNC_SUCCESS` 在版本目录下一级；buildMarker(datasetNo/versionNo/targetRegion/taskNo/manifestChecksum/clipCount/completed_at)；isValid 逐字段 + clip_count==itemCount。
7. 恢复：`DatasetSyncRecoveryJob`（600s，默认关，stale 720min、batch 50）。

**事务边界**：任务创建/收敛=TransactionTemplate 短事务；明细终态批量幂等 UPDATE 自提交；**计数刷新必须 FOR UPDATE 锁事务**；BOS/目标云 IO 全部事务外。
**数据去向**：PG dm_dataset_sync_task/dm_dataset_sync_clip/dm_dataset_version_replica；目标云 clip 数据 + `_SYNC_SUCCESS`；MQ dataset-sync（入站）；Feign pipeline-platform（发起）。

## 附：其他链路速查（详见 06-data-flows.md）

| 链路 | 入口 → 去向 |
|---|---|
| 入湖 raw | BOS webhook → raw-data-create → RawDataIngestService.ingest(L91)：yaml/ebag 解析、master/slave 配对（Redis）→ RawDataClipJob 定时配对切 clip |
| 入湖 slice | slice-data-create → SliceDataServiceImpl 登记 → slice-data-unzip 解压 → mcap-convert-pipeline-create → McapConvert 建 dm_viz_data + Foxglove 链接回贴 PingCode |
| 入湖 trigger | trigger-upload-completed → dm_trigger_data + Redis uploaded_ebag 集合 → trigger_ebag_merge → TriggerDataMergeBag（ebagMergePipelineId） |
| datajob | PingCode webhook → rt_task_events → DataJobService.createJob(L47) → DispatchManager 按 data_raw_index 分发 → WS 下发边缘 agent → job-status-follow 延迟 MQ 跟进 |