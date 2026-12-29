# 03 — 数据模型（adc-data-management）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以类名/方法名为准。
> 字段清单提取自 DO 源码（`private` 字段），公共审计字段单独说明。

## 1. 总览：27 张表

| 域 | 表 | DO 位置 |
|---|---|---|
| clip（5） | dm_clip、dm_artifact、dm_artifact_lineage、dm_clip_bag_file_ref、dm_clip_frame | `J/dal/dataobject/clip/` |
| 数据集（8） | dm_dataset、dm_dataset_version、dm_dataset_item、dm_dataset_lineage、dm_dataset_import_job、dm_dataset_sync_task、dm_dataset_sync_clip、dm_dataset_version_replica | `J/dal/dataobject/dataset/` |
| 入湖（4） | dm_raw_data、dm_bag_file、dm_slice_data、dm_trigger_data | `J/dal/dataobject/rawdata|slice|trigger/` |
| viz/布局（2） | dm_viz_data、user_layout_config | `J/dal/dataobject/viz|layout/` |
| datajob（5） | data_job、data_job_req、data_raw_index、data_scene_index、edge_agent | `J/service/datajob/entity/` |
| PingCode（1） | rt_task_events | `J/repository/entity/RtTaskEventsDO.java` |
| 外部只读（2） | dwd_pingcode_bos_map_hi、ods_bos_slice_full_di（StarRocks） | `J/dal/dataobject/history/` |

**公共约定**：
- `dm_*` 业务 DO 继承 **TenantBaseDO**（tenant_id + creator/create_time/updater/update_time/deleted），`@TableName(autoResultMap=true)` + `@KeySequence("dm_*_seq")`（PG 序列主键）。
- **无 tenant_id 的 4 张表**（列入 tenant ignore-tables）：dm_artifact_lineage、dm_clip_bag_file_ref、dm_dataset_lineage、dm_dataset_item。其中 **dm_dataset_item 自管审计字段**（creator/createTime/updateTime/deleted 显式声明）。
- datajob 5 表与 rt_task_events **自管 tenantId/审计**（java.util.Date），不走 TenantBaseDO。
- jsonb 字段：`dm_clip_frame.frame_ids`（List<String> + PostgresJsonbStringListTypeHandler）、`dm_clip.label_status`、`dm_clip.metadata`、`dm_artifact.metadata`、`dm_dataset_item.payload`、`dm_dataset_version.statistics/metadata` 等（String 承载，SQL 侧 jsonb 运算）。

## 2. clip 域

### dm_clip（`ClipDO.java`）— clip 主表，本服务写、mining 只读

| 字段 | 类型 | 说明 |
|---|---|---|
| id / clipNo | Long / String | 主键 / 业务键（全局唯一，MQ 重复投递靠 DuplicateKey 幂等） |
| sourceType / sourceRefId | String | 来源（slice/raw/trigger…）与来源业务 ID |
| pingCodeId | String | 关联 PingCode 工作项 |
| cutSourceType / cutSourceId / runId | String/Long | 切分来源与流水线 run |
| vehicleId | String | 车辆 |
| clipPath | String | BOS 根路径（@NormalizeStoragePath） |
| startTime / endTime / startTimeNs / endTimeNs / durationSec | LocalDateTime/Long/Integer | 时间范围（秒+纳秒双精度） |
| processStatus | String | 加工状态机（见 §8） |
| qualityStatus | String | 质检 PASS/WARNING/FAIL |
| lifecycleStatus | String | ACTIVE/ARCHIVED/DEPRECATED |
| standardizationVersion / standardizationFingerprint | String | 标准化版本/指纹（回调回写） |
| metadata | String(jsonb) | 元数据 |
| labelStatus | String(jsonb) | 标注状态：taskType → {status, gtVersion, gtPath…}，`jsonb_set` 原子更新 |

### dm_artifact（`ArtifactDO.java`）— clip 产物

id、artifactType（clip.raw_segment/clip.mcap/clip.calib/gt）、artifactName、storageUri、storageFormat、sizeBytes、checksum、clipId、ownerType/ownerId、pipelineInstanceId/pipelineInstanceCode、producerVersion、status（AVAILABLE/EXPIRED/CORRUPTED/DEPRECATED）、metadata(jsonb)。
替换语义：`ArtifactServiceImpl.replaceArtifactWithLineage`(L56) 旧 AVAILABLE→EXPIRED + 插新 + 血缘。

### dm_artifact_lineage（`ArtifactLineageDO.java`，无 tenant_id）

id、fromArtifactId、toArtifactId、relationType（DERIVED_FROM/VERSION_OF）、createTime。

### dm_clip_bag_file_ref（`ClipBagFileRefDO.java`，无 tenant_id）

id、clipId、bagFileId、startNs/endNs（clip 在 bag 文件中的纳秒区间）、createTime、seqIndex、fileUri。

### dm_clip_frame（`ClipFrameDO.java`）— 帧索引，一 clip 一行

id、clipNo、standardizationVersion、**frameIds: List<String>（jsonb）**。来源：标准化产物 `aligned/label_10hz/index.json` 流式解析（见 05 流 2）。

## 3. 数据集域

### dm_dataset（`DatasetDO.java`）

id、datasetNo、name、description、datasetType、usageType（REPLAY/SIMULATION…）、sourceType（MANUAL/MINING/GT/ANNOTATION）、sourceRefId（挖掘任务 ID）、taskType（GT 任务类型，全局唯一）、latestVersionId、status（ACTIVE/LOCKED/ARCHIVED）、visibility、tags、metadata。

### dm_dataset_version（`DatasetVersionDO.java`）

id、datasetId、versionNo、status（BUILDING/RELEASED/DEPRECATED）、itemCount、totalSizeBytes、manifestUri、manifestChecksum、freezeTime、releaseTime、description、changeSummary、statistics(jsonb)、pipelineInstanceId、metadata、miningRound（挖掘轮次，CAST INTEGER 单调更新）、useType、preheatStatus。

### dm_dataset_item（`DatasetItemDO.java`，无 tenant_id、自管审计）

id、datasetId、versionId、itemType、itemRefId、itemNo（=clipNo）、status、itemChecksum、payload(jsonb)、storageUri、itemSizeBytes、pt（分区日期 yyyyMMdd，发布时仅填空）、preheatStatus、gtPreheatStatus、creator/createTime/updateTime/deleted。

### dm_dataset_lineage（`DatasetLineageDO.java`，无 tenant_id）

id、fromVersionId、toVersionId、relationType、externalRefType/externalRefId、transformConfig、createTime。

### dm_dataset_import_job（`DatasetImportJobDO.java`）

id、datasetId、versionId、sourceType/sourceRefId、round/fromRound、status（PENDING/QUEUED/RUNNING/SUCCESS/FAILED）、totalCount/processedCount/successCount/failedCount、pageIndex/pageSize、**heartbeatTime**（恢复判定）、errorMessage、publish/publishUseType（导入完成即发布）、startTime/endTime。

### dm_dataset_sync_task（`DatasetSyncTaskDO.java`）

id、taskNo（SYNC-yyyyMMdd-%04d）、replicaId、datasetId、versionId、targetRegion、datasetUri、manifestChecksum、storageConfigSnapshot、pipelineInstanceCode、attempt、status（SCANNING/COPYING/SUCCEEDED/FAILED/CANCELLED）、totalClipCount/skippedCount/pendingCount/succeededCount/failedCount/cancelledCount、errorMessage、startTime/finishTime。

### dm_dataset_sync_clip（`DatasetSyncClipDO.java`）

id、taskId、targetRegion、clipNo、sourceUri、targetUri、status（PENDING/SKIPPED/SUCCEEDED/FAILED/CANCELLED）、attempt、totalBytes、errorMessage。

### dm_dataset_version_replica（`DatasetVersionReplicaDO.java`）

id、versionId、datasetId、targetRegion、manifestChecksum、storageConfigSnapshot、status（AVAILABLE/NOT_AVAILABLE）、lastSuccessTaskId、lastSyncTime。

## 4. 入湖域

### dm_raw_data（`RawDataDO.java`）

id、rawDataNo、recordingName、device、collectRecordId、collectDate、startTime/endTime、durationSec、fileCount、totalSize、storagePath、metadataPath、uploadStatus、uploadStartTime/uploadEndTime、metadataJson、startTimestampNs/endTimestampNs、status（uploaded/clip_triggered/clip_completed/clip_failed）、errorMessage、dataSource（collect/test）、vehicleId、dataType、pairedRawDataIds、pairComplete（master/slave 配对）。

### dm_bag_file（`BagFileDO.java`）

id、rawDataId、seqIndex、fileName、fileUri、startTime/endTime、sizeBytes、checksum、uploadStatus。

### dm_slice_data（`SliceDataDO.java`）

id、sliceDataNo、rawDataId、collectTaskId/collectRecordId、fileName/fileType/dataType、size、filePath、vehicleId、collectDate、moduleName/agentName、startTime/endTime/durationSec、sliceJobId/sliceTotalTime、unzipSize、metadataJson/sliceJobJson、status（new/created/clip_triggered/clip_completed/clip_failed）、errorMessage、qcStatus/qcReportPath、pingCodeId/pingCodeNo/pingCodeTitle/pingCodeIssueTime、unzipPath。

### dm_trigger_data（`TriggerDataDO.java`）

id、triggerDataNo、eventId、triggerId/triggerName、taskId、vehicleId/vin、filePath/fileName/fileType/dataType、ossPath、fileSize、triggerTime、pingCodeId/pingCodeNo。
注意：`TriggerDataMapper` L38/L44 `IgnoreDelete` **复活式 upsert**（逻辑删记录可被重新激活）。

## 5. viz / 布局

### dm_viz_data（`VizDataDO.java`）

id、vizNo、type、sourceType/sourceId、vizFormat、vizDataPath、vizDataVersion、fileSize、convertTool/convertConfig、convertStatus（pending/processing/completed/unknow/failed）、convertStartTime/convertEndTime、pipelineInstanceId/pipelineTaskId/pipelineInstanceCode。

### user_layout_config（`UserLayoutConfigDO.java`）

id、bagName、configName、configType、configJson（cloud_viewer 用户布局持久化）。

## 6. datajob 域（`J/service/datajob/entity/`，自管 tenantId/审计，Date 类型）

- **data_job_req**（`DataJobReqDO`）：reqJobId（业务键，FOR UPDATE 查重）、reqJobOrigin、jobName、reqJobTime、sceneType/jobType、param、rawDataDay/rawDataCarId/rawDataCarType/rawDataPattern、status（BizConstant.Req：INIT0/WAIT1/PROGRESS2/FAIL3/FINISH4/PART_SUCCESS5/CANCEL90/UNKNOWN99）、causeCode/causeMsg、jobVersion/jobCount、noticeStatus、lastDispatchTime。
- **data_job**（`DataJobDO`）：reqJobRowId/reqJobId、jobName、sceneType/jobType、param、rawData* 四元组、locationType/locationAgent/location（Cloud/Edge）、dataStartTime/dataEndTime/rawStartTime/rawEndTime、status（Job：WAIT0/PROGRESS1/SUCCESS2/FAIL3/CANCEL90/UNKNOWN99）、causeCode/causeMsg、sceneDataStatus/sceneLocation/sceneParam/sceneResult、jobStartTime/jobEndTime。
- **data_raw_index**（`DataRawIndexDO`）：carId/carIdType、dataDay、locationType/locationAgent/diskMountPath/dataPath/location、dataTime/dataEndTime、dataSize/dataType/dataName/dataExt/dataSoftVersion/dataExtAttr、status、lastSyncTime（边缘原始数据索引，分发依据）。
- **data_scene_index**（`DataSceneIndexDO`）：carId/dataDay、rawStartTime/rawEndTime、location*、sceneReqId/sceneName、dataStartTime/dataEndTime、dataName/dataExt/dataSize/dataType、status（Scene：INIT0/SLICE10/SLICEDD15/Uploading20/Part_Upload30/SUCCESS40/FAIL50）、dataOssUrl/dataOssKey、reqJobRowId/reqJobId/jobId/jobType/sceneType。
- **edge_agent**（`EdgeAgentDO`）：agentId/agentName、status、lastActiveTime、**connNode/sessionId**（WS 会话所在节点）。

## 7. PingCode 与外部只读

- **rt_task_events**（`J/repository/entity/RtTaskEventsDO.java`）：eventTitle/eventTime、status、issueKey/pingcodeBugId/projectId、dataAddress/dataStatus、vin、dataJobSyncStatus/dataJobErrorMessage、source、bugLevel。PingCode webhook 落库 → 自动切片任务源。
- **dwd_pingcode_bos_map_hi**（`DwdPingcodeBosMapHiDO`）：updatedAt、workItemId、pingcodeId/pingcodeTitle、vehicleIdStandard、wentifashengTs、fileName/filePath、strStartTime/strEndTime、vin。
- **ods_bos_slice_full_di**（`OdsBosSliceFullDiDO`）：dt、dataId、bosUploadTime、dataType、fileName/filePath/fileFormat/fileSize、etag、vin/sensorSn、status、createTime。

## 8. 枚举状态机（`J/enums/`）

| 枚举 | 状态流转 |
|---|---|
| ClipProcessStatusEnum | SEGMENTED → STANDARDIZING → STANDARDIZED / STANDARDIZE_FAILED / FAILED |
| ClipLifecycleStatusEnum | ACTIVE / ARCHIVED / DEPRECATED |
| ClipQualityStatusEnum | PASS / WARNING / FAIL |
| ArtifactStatusEnum | AVAILABLE → EXPIRED（替换）/ CORRUPTED / DEPRECATED（GT 撤销） |
| ClipArtifactTypeEnum | clip.raw_segment / clip.mcap / clip.calib / gt |
| DatasetStatusEnum | ACTIVE → LOCKED（freeze）→ ARCHIVED（archive） |
| DatasetVersionStatusEnum | BUILDING → RELEASED（casFreeze）→ DEPRECATED |
| ImportJobStatusEnum | PENDING → QUEUED → RUNNING → SUCCESS / FAILED（心跳超时重置 PENDING） |
| SyncTaskStatusEnum | SCANNING → COPYING → SUCCEEDED / FAILED / CANCELLED |
| SyncClipStatusEnum | PENDING → SKIPPED / SUCCEEDED / FAILED / CANCELLED |
| ReplicaStatusEnum | NOT_AVAILABLE → AVAILABLE（convergeTask 成功后） |
| PreheatStatusEnum | NOT_PREHEATED / NOT_REQUIRED → PENDING → RUNNING → SUCCEEDED / PARTIAL / FAILED / CANCELLED（FAILED/CANCELLED 可重触发） |
| RawData status | uploaded → clip_triggered → clip_completed / clip_failed |
| SliceData status | new → created → clip_triggered → clip_completed / clip_failed |
| VizConvertStatus | pending → processing → completed / unknow / failed |
| PipelineInstance | pending / running / succeeded / failed / canceled |
| datajob BizConstant | `J/service/datajob/constant/BizConstant.java`：Req/Job/Scene/Location 四组（见 §6） |

错误码：`A/enums/ErrorCodeConstants.java` 段 `1_001_000/001/002/003/005`（server 无独立 ErrorCodeConstants，业务枚举按域在 `J/enums/` 子包：clip/dataset/pipeline/rawdata/slice/viz/layout/dict）。

## 9. Mapper 核心 SQL（`J/dal/mysql/`）

| Mapper | 方法（行号） | 语义 |
|---|---|---|
| clip/ClipMapper | updateLabelStatusByClipNo(L395) | `jsonb_set` 原子合并 labelStatus 单键 |
| | L412/L427 | label_status 删键（jsonb - taskType） |
| | L381 | join dm_artifact raw_segment AVAILABLE 查询 |
| clip/ArtifactMapper | sumFrameCountByVersionId(L27) | `SUM((metadata->>'frame_count')::bigint)` 版本总帧数 |
| dataset/DatasetItemMapper | L169 | without-record 游标：`regexp_replace(bos://→bos:/)` + clip_path 兜底匹配 |
| | insertIgnore(L235) | ON CONFLICT DO NOTHING 幂等插入 |
| | updatePtByVersionId(L247) | 发布时仅填空 pt=yyyyMMdd |
| | copyItemsByVersionId(L284) | INSERT…SELECT 版本复制 |
| | L301 | payload `jsonb_set` |
| | L319 / L341 | preheat 仅 NULL 初始化 / gt_preheat 批量 |
| dataset/DatasetVersionMapper | recalcItemStats(L147) / incrementItemStats(L158) | 条目统计重算/增量 |
| | updateMiningRound(L197) | CAST INTEGER 单调递增守卫 |
| | casFreeze | BUILDING→RELEASED CAS |
| dataset/DatasetImportJobMapper | casPendingToRunning(L50) / casQueuedToPending(L59) | 状态晋升 CAS |
| | resetStaleRunning(L108) | 心跳超时重置 |
| | updateProgress(L120) / casMarkFailed(L138) | 进度同事务更新 / start_time 守卫失败 |
| dataset/DatasetSyncTaskMapper | selectMaxTaskNoSeq(L56) | SPLIT_PART 取当日最大序号（Redis 丢失回源） |
| | resetForRetry(L64) / updateStatusGuarded(L84) | attempt+1 重置 / 状态守卫更新 |
| | markCopying(L110) / lockByIdForUpdate(L118) / refreshCounts(L126) | SCANNING→COPYING / FOR UPDATE / 计数刷新 |
| dataset/DatasetSyncClipMapper | updateTerminalStatusBatch(L94) | attempt+PENDING 守卫批量终态 |
| | deleteUnresolved(L125) | 物理删未决行 |
| | resetAllForForceRetry(L132) / cancelPending(L140) / failAllPendingGuarded(L148) | 强制重试/取消/整单失败 |
| | aggregateCounts(L157) | COUNT FILTER 聚合 |
| dataset/DatasetVersionReplicaMapper | updateAvailable(L29) / resetToNotAvailable(L38) | 副本可用态 |
| trigger/TriggerDataMapper | L38/L44 | IgnoreDelete 复活 upsert |

## 10. ER 关系（核心）

```mermaid
erDiagram
    dm_raw_data ||--o{ dm_bag_file : "rawDataId"
    dm_raw_data ||--o{ dm_slice_data : "rawDataId"
    dm_clip ||--o{ dm_artifact : "clipId"
    dm_clip ||--o{ dm_clip_bag_file_ref : "clipId"
    dm_bag_file ||--o{ dm_clip_bag_file_ref : "bagFileId"
    dm_clip ||--o| dm_clip_frame : "clipNo"
    dm_artifact ||--o{ dm_artifact_lineage : "from/to"
    dm_dataset ||--o{ dm_dataset_version : "datasetId"
    dm_dataset_version ||--o{ dm_dataset_item : "versionId"
    dm_dataset_item }o--|| dm_clip : "itemNo=clipNo"
    dm_dataset_version ||--o{ dm_dataset_import_job : "versionId"
    dm_dataset_version ||--o{ dm_dataset_version_replica : "versionId+targetRegion"
    dm_dataset_version ||--o{ dm_dataset_sync_task : "versionId"
    dm_dataset_sync_task ||--o{ dm_dataset_sync_clip : "taskId"
    dm_dataset_version ||--o{ dm_dataset_lineage : "from/to"
    dm_slice_data ||--o{ dm_viz_data : "sourceId"
    dm_dataset ||--o| dm_dataset : "latestVersionId"
```