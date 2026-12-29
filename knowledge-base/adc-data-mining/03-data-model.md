# 03 — 数据模型（adc-data-mining）

> 路径约定见 [AGENT.md](AGENT.md)。表名以 Mapper XML 为准（个别 DO Javadoc 与 XML 不一致处已标注）。

## 1. 总览

- **PG 主库**：35 个 DO 对应三大域——标签域（6，MP 注解式）、Clip/挖掘域（10+，纯 POJO+XML）、Tagger 域（17，纯 POJO+XML）。
- **SelectDB 数仓**：8 个只读视图（无 DO 表映射，DTO 承载）。
- 库内**无物理外键**，全部逻辑关联；tag 域 DO 继承框架 BaseDO（creator/createTime/updater/updateTime/deleted）+ `@TenantIgnore` + `@KeySequence`（PG 序列主键，IdType.INPUT）。

## 2. 标签域（`J/dal/dataobject/tag/`，6 个）

| DO | 表 | 关键字段与语义 |
|---|---|---|
| **TagTreeVersionDO** | `infra_tag_tree_version` | versionCode/versionName；status（0草稿/1待审核/2已发布/3已驳回/4已废弃）；rejectReason/reviewer/reviewTime；**isActive**（1=当前上线，全局唯一）；**snapshotData**（JSONB：草稿基线或已提交版本完整树快照）；**diffData**（JSONB：草稿净变更/相对上线版本结构化差异）；publishedTime。草稿=基线快照+净变更，提交审核时压缩为不可变完整快照 |
| **TagResultDO** | `infra_tag_result` | **按 create_time 分区、两亿+行**。entityType/entityId（CLIP 时=clip_no）/entityVin；targetId（帧级目标物，可空）；tagCode/tagName/valueType/tagValue/**tagValueNum**（NUMBER 双写数值列）；confidence(0~1)；startTime/endTime（生效区间，毫秒/纳秒混存由 Java 归一）；source/sourceId/sourceExt；resultSource（TagResultSourceEnum）；**taggerKey**（必填：自动链路=tagger_code，人工/数采=resultSource 同值）；tagTreeVersion（打标时版本编码）；status（1=有效） |
| **TagModifyRecordDO** | `infra_tag_modify_record` | clipNo（→result.entity_id）；tagCode/tagName（后端反查回填）；**tagValue**（新值，DELETE 为 NULL）/tagValueNum；**tagValueOld**/tagValueNumOld（旧值=原始行定位键，CREATE 为 NULL，UPDATE/DELETE 必填）；valueType（ENUM/NUMBER/BOOL）；startTime/endTime（统一纳秒）；targetId（无目标只比无目标）；operationType（1新增/2修改/3删除）；recordStatus（1待确认/2已生效/3已撤销/4已废弃）；**identityHash**（业务键 SHA-256 在途幂等）；**sourceSnapshot**（JSONB 确认时抓拍原行数组，updateStrategy=ALWAYS）；operatorId/operatorName/updaterName（登录态解析，前端不可伪造）；confirmTime/remark |
| **TagDefinitionDO** | `infra_tag_definition` | **仅存当前发布版**（草稿在版本快照中）；tagCode/tagName/categoryCode/tagPath；valueType；**valueConfig**（JSONB，ALWAYS 更新）；valueUnit/description（ALWAYS，允许发布增量清空）；status（1启用/2下线） |
| **TagCategoryDO** | `infra_tag_category` | 当前发布目录，审核通过按版本差异增量维护；parentCategoryCode（根目录固定空串常量）；categoryCode/categoryName/level/categoryPath（物化路径）/sortOrder/description/status |
| **TagUsageDO** | `infra_tag_usage` | (tagCode, tagValue) 组合唯一一行，只记「用过没有」不记次数；tagValue 空串=标签级哨兵行；非空行仅 ENUM 写入；firstUsedTime。删除/修改标签前的「已产生结果」守卫 |

## 3. Clip / 挖掘 / 快捷条件域（`J/dal/dataobject/`）

| DO | 实际表（XML 证实） | 关键字段 |
|---|---|---|
| **ClipDO** | `dm_clip` | clipId/clipNo（同一列 clip_no）；sourceType；sourceRefId；cutSourceType（RAW_DATA/SLICE_DATA）/cutSourceId；runId/vehicleId；startTime/endTime(Instant)+Ns 纳秒；durationSec；processStatus/qualityStatus/lifecycleStatus；clipPath；**labelStatus**（JSONB `{"taskType":labelStatus}`，1=标注中 2=已验收）；pingCodeId；嵌套 ClipArtifactItem 联表产物列表。有 deleted 列 |
| **ArtifactDO** | `dm_artifact` | clipId(→dm_clip.id)/artifactType/artifactName（与 labelStatus 的 taskType key 匹配）/storageUri/status。**只读**，写入由数据接入链路负责 |
| **ClipFrameDO** | `dm_clip_frame` | 仅两列：clipNo、frameIds（jsonb 纳秒时间戳数组文本；排序去重/帧号编排在应用侧） |
| **MiningTaskDO** | ⚠️ `mining_task`（Javadoc 误写 dm_mining_task，以 XML 为准） | taskNo（MT+日期+序列）；taskName/remark；conditionSnapshot（JSON：collectTime/metadataFilter/tagFilter，不含 page/sort）；dailyRerun（相对时间任务每日 02:00 续跑）；status（PENDING/RUNNING/SUCCESS/FAILED）；totalHitCount/totalRounds（兼乐观版本号）/latestIncrementCount（冷存防 N+1）/dispatchFailCount/lastError |
| **MiningTaskRoundDO** | `mining_task_round` | taskId/roundNo/status；hitCount（含去重跳过）/incrementCount（INSERT 影响行数）/pageCount/lastCursor（断点+游标未推进检测）/incrementPreview（前 N 条 clipNo JSON）/heartbeatTime（页级心跳，看护依据）/startTime/endTime/errorMsg。**轮次统计权威源**，任务表汇总只是冷存快照 |
| **MiningTaskResultDO** | `mining_task_result` | taskId/roundNo（首次命中轮次）/clipNo（⚠️ 存 clip_no 而非 id）。唯一索引 (task_id, clip_no) 跨轮去重；只存快照，回显须左连接 dm_clip |
| **QuickConditionDO** | `mining_quick_condition` | name/conditionSnapshot（与正式查询同构）/visibility（USER/SHARED）/userId/updaterUserId/**deleted**（软删除） |
| DatasetPreheatStatusDO | 非表：SelectDB `ads_dm_dataset_item` 视图行 | itemNo(=clip_no)/preheatStatus/gtPreheatStatus |
| ClipTagStatusRowDO | 非单表：status×tagger×dm_clip 联查 | 双维度字段原样透出 + join 补 taggerCode/taggerName/sourceType |
| TagStatResponseDO / TimeBucketDO / QualityBucketDO | 非表：统计行/分布桶 | clipId/tagCode/tagName/tagValue；timeLabel/start/end/count；qualityStatus/count |

## 4. Tagger 自动打标域（17 个，表名均经 XML 证实）

| DO | 表 | 核心语义 |
|---|---|---|
| **TaggerDO** | `tagger` | taggerCode（业务唯一码如 weather）/taggerName；status（ONLINE/OFFLINE，初始 OFFLINE）；versionId(→tagger_version.id)/versionNo 冗余；**pipelineId**（宿主流水线，NULL=未绑定不可上线）；owner/description |
| **TaggerVersionDO** | `tagger_version` | taggerId/version（如 v1.4）；status（ACTIVE/DEPRECATED，登记默认 DEPRECATED，**同一 tagger 至多一个 ACTIVE**）；releaseNote/activatedAt/activatedBy |
| **TaggerTagDO** | `tagger_tag` | 一行=一个标签值（tagger_code+tag_code+tag_value）；**taggerCode 关联（线上表无 tagger_id 列）**；tagValue（NUMBER/STRING 为空串哨兵）/tagValueType（ENUM/NUMBER/STRING）/remark（值口径/单位/算法窗口）；**deleted 逻辑删除，保存时复活复用历史行** |
| **TaggerScopeDO** | `tagger_scope` | taggerId/sourceType（常量 ALL 通配）/enabled/effectiveFrom/effectiveTo（NULL=不限，界定管哪段时间产生的 clip） |
| **TaggerTaggingTaskDO** | `tagger_tagging_task` | **一张表两种行型**：REALTIME 攒批实例行 / BACKFILL/RETAG/RETRY 作业行；taskType/triggerMode（EVENT/MANUAL/SCHEDULED）；status（CREATED/READY/RUNNING/PAUSED/COMPLETED/COMPLETED_WITH_ERRORS/CLOSED）；batchSize（REALTIME=攒批阈值 N）/dispatchTimeoutSec；taggerId/targetVersion（作业行声明版本，落库不可改不随 ACTIVE 漂移）；rateLimit/endReason（如 VERSION_SUPERSEDED）/pausedBy/pausedAt/finishedAt |
| **TaggerDispatchBatchDO** | `tagger_dispatch_batch` | sourceTaskId/clipCount/clipNoRef（P0 存 JSON 文本）；status（BUILDING/DISPATCHED/FAILED/SETTLED）；dispatchState（PREPARED/SENDING/ACCEPTED/FAILED/UNKNOWN）/dispatchError；**idempotencyKey**（task_id+触发窗口+序号确定性哈希，防重复 run） |
| **TaggerPipelineRunRefDO** | `tagger_pipeline_run_ref` | batchId（batch:run=1:N）；pipelineId/pipelineRunId；taggerCodes（逗号分隔留证）；declaredVersions（JSON，版本核对防线）；clipCount（预期入账总数，settle 收齐判定）；runStatus（发起成功即 SUCCESS，超时置 TIMEOUT）；settleStatus（PENDING/SETTLED）；callbackReceivedAt |
| **TaggerClipTagStatusDO** | `tagger_clip_tag_status` | UK(clip_no, tagger_id)，**行内正交双维度（方案 D）**：A 组达成态 achievedVersion/achievedAt/achievedHistoryId（单调不减，可由 history 重建）；B 组尝试态 attemptVersion/attemptStatus/attemptErrorCode/attemptRunId/attemptHistoryId/failCount（事件驱动，**不可从 history 重建**）；DISPATCHED=clip 级在途标记 |
| **TaggerClipTagHistoryDO** | `tagger_clip_tag_history` | **append-only 真相源**，一行=一次执行入账；clipNo/taggerId；taggerVersion（声明）/actualCodeVersion（回调实际运行版本，核对对象）；pipelineId/pipelineRunId/taggerCode；triggerType/triggerMode/batchId/sourceTaskId；execStatus/errorCode/errorMessage；dispatchedAt/startedAt/finishedAt/durationMs |
| **TaggerClipTagGapDO** | `tagger_clip_tag_gap` | **派生索引可重建**；UK(clip_no, tagger_id)；无行即无缺口，闭环即删行；gapType（MISSING/STALE/FAILED）；targetVersion（落库只读，版本变化新增一行）；sourceType/clipCreatedAt（冗余免回表）；**taskId 单字段承担归属+认领互斥+失败归集**：NULL=待处理，认领=原子 CAS（UPDATE SET task_id WHERE task_id IS NULL）；lastTaskId（释放时原归属追溯） |
| **TaggerBackfillSegmentDO** | `tagger_backfill_segment` | taskId（作业行）/segmentNo（段间串行续跑）；seqFrom/seqTo（稳定扫描键闭区间，初始游标=seq_from−1）；cursor（每页持久化，只表示位置不当进度）；status（PENDING/RUNNING/DONE/FAILED，FAILED 非终态从 cursor 续跑） |
| **TaggerCallbackRecordDO** | `tagger_callback_record` | **append-only 全量事实**，一行=一次回调到达的 (run, clip, tagger) 结果；不做入账过滤（失败/未登记/手动 run 一律记录，与 history 互补）；pipelineId/pipelineRunId/clipNo/taggerCode（无 results 兜底 '' 哨兵）；taggerId（未登记 NULL）；resultStatus 原样/execStatus 归一（fail-closed，EMPTY_SESSION 视同成功）/errorCode/errorMessage（截断 1024）/actualVersion |
| **TaggerPendingEventDO** | `tagger_pending_event` | 本地未完成消费事件（等 run 关联或 clip 落库，持久化后才 MQ ACK）；eventType/status/topic/tag/consumerGroup/messageId/payload；pipelineId/pipelineRunId/clipNo；retryCount/lastError/firstReceivedAt/nextRetryAt/**leaseUntil**（租约）/completedAt |
| **TaggerCoverageStatDO** | `tagger_coverage_stat` | **T+1 完整快照仅供展示**，不参与在线发起判定；snapshotId（数仓产出）；taggerId/sourceType（NULL=跨来源汇总）；clipTimeFrom/To/targetVersion；**requiredN/achievedC/missingM/staleS**（G=M+S=N−C，不取当前 gap 数）；factWatermark；**completeFlag**（仅消费已完整发布的不可变批次） |
| **TaggerAuditLogDO** | `tagger_audit_log` | operator/action（CREATE/UPDATE/ONLINE/OFFLINE/REGISTER_VERSION/ACTIVATE_VERSION/BINDING_CHANGE/SCOPE_CHANGE）/targetType/targetId/detail（变更前后 JSON） |
| TaggerFailedGapRowDO / TaggerTagCountDO | 非单表视图 / GROUP BY 结果 | gap LEFT JOIN status LEFT JOIN task；taggerCode/tagCnt 防 N+1 |

**逻辑删除小结**：tag 域 6 DO 全 BaseDO.deleted；dm_clip/dm_artifact 有 deleted 列；mining_quick_condition 与 tagger_tag 显式 deleted；tagger 账本/gap/history 无逻辑删除（gap 闭环物理删行、history append-only）。

## 5. Mapper 核心自定义 SQL

### 5.1 PG tag 子包（`J/dal/mapper/tag/` ↔ `R/mapper/pg/`）

- **TagResultMapper**：`deleteByIdentity`（业务身份物理删除，targetId 空白不参与判重）/`deleteByIdentityBatch`/`deleteByEntity`（按实体+来源全删，CLIP 重匹配先删后写）/`deleteByPrimaryKeys`（按快照行 (create_time,id) 精确删，**逐 OR 分支等值约束分区键触发分区裁剪**）/`selectOriginalRowsForConfirm`（确认写回定位原行，区间全等由 Java 归一比较）。
- **TagModifyRecordMapper**：唯一自定义方法 = 咨询锁 `pg_advisory_xact_lock(hashtextextended(#{key},0))`，返回 String（踩坑见 02 文档）。
- **TagSegmentMapper**（标签汇总核心，全部 `@InterceptorIgnore(tenantLine="true")`）：
  - `selectTagSegments`：单 clip 一次扫描产出 FRAME 帧级 U-段 / CLIP 区间 / UNIVERSE 全集三类行，**CTE + gaps-and-islands 窗口算法**；valuelessTagCodes（NUMBER/BOOL/JSON）SQL 侧抹值为 NULL；质量标签 includedTagCodes 下推（UNIVERSE 不过滤）；timeWindows 左闭右开分区窗口加在基表 CTE 层；
  - `selectTagSegmentsByFullGroupKey`（完整分组键含 target_id）/`selectTagSegmentsByClipNos`（批量≤50，按 entity_id 分区不跨 clip 混算）/`selectTagFrames`/`selectTagClipIntervals`/`selectTargetRows(ByTargetId)`/`selectTagResultRowsByClipNos`（≤500 clip × ≤100 组合 OR 并集）。
- **TagDefinitionMapper**：`deleteByCodeListPhysically`（发布时物理删不再属于上线版本的标签）/`selectTagCodesByCategoryPath`（**category_path 前缀匹配展开目录子孙标签**，供 RPC）。TagCategoryMapper 同有物理删。
- **TagUsageMapper**：`upsertBatch`（ON CONFLICT 跳过，id 直接 nextval）/`selectUsedTagCodeList`/`selectUsedTagValueList`（删除守卫）/`selectAllUsage`（启动重建内存名单）。

### 5.2 PG Clip/挖掘

- **ClipMapper**：`selectAndArtifactByClipIds/ByClipNos`（LEFT JOIN dm_artifact 且 deleted=0 AND status='AVAILABLE'）；`selectTimeDistribution`/`selectQualityDistribution`/`selectClipIdsByConditions`（游标分页）/`selectCountByConditions`/`selectClipsByConditions`；共享片段 metadataConditions/clipNoFilterCondition/labelStatusConditions。
- **ClipTagQueryMapper**：G3 打标概览页基础分页（独立于 ClipMapper）。
- **MiningTaskMapper**：状态机 CAS 集——updateToRunning/selectPendingForDispatch/countRunning/clearDispatchFail/compensateDispatchFail/markDispatchFailed/finishSuccess/finishFailed/rerun（SUCCESS/FAILED→PENDING 轮次+1）/selectRelativeForDailyRerun/selectPage。
- **MiningTaskRoundMapper**：insertIgnore/**accumulate（页级原子累加+心跳）**/finishSuccess/finishFailed/selectStaleRounds（心跳超时看护）/markStaleFailed/appendPreview。
- **MiningTaskResultMapper**：**insertIgnoreReturning 用 `<select>` 标签执行 INSERT…ON CONFLICT DO NOTHING RETURNING clip_no**（MyBatis insert 无法承载 RETURNING 结果集）；countByTaskUpToRound（round_no<=N 累计口径）/countByTaskForStrict（收尾校准）。

### 5.3 PG Tagger 系列（15 Mapper，最复杂的是 Gap）

- **TaggerClipTagGapMapper**（XML 372+ 行）：insertIgnore(Returning)/**claim（task_id IS NULL 原子 CAS 认领）**/release/claimById/releaseNonInflightByTask（NOT EXISTS 在途守卫）/batchMarkFailedNonInflightByTask/markFailedByEntity/claimReleasedByLastTask/scanClaimableForJob/selectMax/MinClaimableId（分段边界）/scanFailedForRetry/pageFailedGaps（三表 LEFT JOIN）/claimStrandedById/deleteStrandedById/scanFailedGroups/batchDeleteStrandedFailed/batchReleaseStrandedFailed/selectTimeoutReadyTaskIds。
- **TaggerClipTagStatusMapper**：upsertDispatched（发起写尝试态）/**advanceAchieved（仅 SUCCESS 且版本更高前进）**/selectByClipNoAndTaggerIdForUpdate（行锁）/updateConverged（回调收敛）/selectStatusPage（三表联查）/updateToFailedByRunId（超时兜底）/resetFailCountGuarded。
- **TaggerTaggingTaskMapper**：selectOpenRealtime/**updateStatusCas**/insertJobTask/pause/resume/close/finishWithReason/selectOpenJobs/selectRunningJobs/selectJobPage。
- **TaggerDispatchBatchMapper**：insertIgnore/selectByIdempotencyKey/selectByIdForUpdate/markDispatchSending/markDispatchState/claimRecovery/selectStaleUnregistered（SENDING 悬挂恢复）。
- **TaggerPipelineRunRefMapper**：selectByRun/updateRunStatus/markCallbackReceived/markSettled/selectTimeoutRuns/countInflightByTask。
- **TaggerClipTagHistoryMapper**：countByIdempotency（入账幂等）/selectPageByClip/selectByRunId/selectStatsBySourceTaskId（作业进度聚合）。
- **TaggerVersionMapper**：selectActiveByTaggerId(s)/**deactivateAllByTaggerId + activate（激活互斥）**。
- **TaggerTagMapper**：selectByUk/**reviveById（逻辑删除行复活）**/logicalDeleteById(ByTag)/selectTaggerCodeCountsByTag（标签反查命中几家）/countGroupByTaggerCodes。
- **TaggerCallbackRecordMapper**：insertIgnoreBatch/selectFailedStatsInWindow/countFailedClipsInWindow/selectFailedSamplesInWindow（错误通知聚合）/deleteExpired/selectFailedPage。
- **TaggerPendingEventMapper**：insertIgnore/selectReady/**claim（租约认领）**/markDone/release/quarantine/selectQuarantined/replay。
- **TaggerCoverageStatMapper**：upsert/selectLatestByTaggerId（最新完整快照）/selectBySnapshotId。
- **TaggerBackfillSegmentMapper**：insertIgnore/selectNextRunnable（段间串行）/updateCursor/countUnfinished。
- TaggerMapper/TaggerScopeMapper/TaggerAuditLogMapper：常规 CRUD + 分页。

### 5.4 SelectDB（`J/dal/mapper/selectdb/` ↔ `R/mapper/selectdb/`，全部只读）

| Mapper | 数仓对象 | 核心方法 |
|---|---|---|
| **TagStatMapper** | `${dbs.dws}.v_tag_code_stat_clip_di` | selectTagsByClipNos（分布链路 tagDetails，与汇总链路独立不可合并）；selectTagGroupsByClipNo(s)（**汇总接口「展示哪些行+行序」唯一权威**）；tagSearchStats（三种 group_by 聚合）；tagSearchStatsWarehouse（dist-tag 快路径单表直查，冗余 entity_vin/clip_start_date，SQL 端 LIMIT+排除标签内过滤） |
| **TagSearchMapper** | `v_tag_result_frame`（FRAME）/`v_tag_result_retrieval`（COMBINE） | tagSearchClipUnified/CountUnified（tagWhereClause 为 Java 渲染的完整 SELECT 或谓词片段）；tagSearchClipCombine/CountCombine；tagFrameRangeCombine（按 clip_id+target_id 输出 MIN/MAX(frame_ts) 宽行）；数据集过滤子查询 ads_dm_dataset_item |
| **ClipSelectdbMapper** | `${dbs.ads}.ads_dm_clip_artifact`、`ads_dm_dataset_item` | selectTimeDistribution（TO_CHAR 按 interval 分组）/selectQualityDistribution/selectClipIdsByConditions（游标）/selectCountByConditions/selectPreheatStatusByItemNos（预热状态回填）/selectByClipNos |
| **ClipTagDateMapper** | `${dbs.dwd}.v_dwd_clip_tag_date` | selectTagDateByClipNo(s)：tag_date 逗号分隔日期串，**Java 侧收敛为 create_time 月份分区窗口**（SQL 绝不做日期运算） |
| **TagProgressMapper** | `${dbs.ads}.ads_tag_progress_da` | selectLatestTagProgress（`WHERE dt=(SELECT MAX(dt))` 最新分区打标进度） |
| **TagScopeMapper** | `${dbs.ads}.v_tag_code_entity_type` | selectAllScopes（标签实体范围标志位，TagScopeRegistry TTL 缓存，clip(ego)>target>frame 优先判定） |

## 6. Repository 层关键模式（`J/repository/`）

- **TagResultRepository**：**keyset 游标翻页**——行值比较 `(create_time,id) < / > (游标)` 直接 seek 索引尾部，O(pageSize) 任意深度；不查 COUNT，`LIMIT pageSize+1` 探测 hasNext；PREV 正序取回 Java 反转；绕开 MP 分页拦截器。分批写/删统一 RESULT_BATCH_SIZE=500。selectListByEntity 必须带 create_time 有限范围。
- **TagModifyRecordRepository**：selectByIdForUpdate（**锁顺序「咨询锁优先于记录行锁」**）；selectInflightByTargetKey（**必须 operation_type=1，CREATE 与 UPDATE/DELETE 裁决互不互通**）；selectInflightModifyDeleteBySupersedeKey（operation_type IN(2,3)+区间全等+旧值，「最新优先」跨操作互废）；lockTargetKey。
- **TagTreeVersionRepository**：**元数据/大字段分离读取**（分页明确排除 snapshotData/diffData）；selectLatestByStatusesForUpdate（LIMIT 1 FOR UPDATE）；lockVersionState（全局状态锁）；countByStatus（全局待审核写锁）；**deactivateOtherVersions**（发布时原子下线其他 is_active=1）。
- selectdb 子包 5 个 Repository 与数仓 Mapper 一一对应；查询对象集中在 `J/repository/query/tag/`。

## 7. 核心枚举与状态机（`J/enums/`）

### 7.1 标签域（`J/enums/tag/`）

- TagTreeVersionStatusEnum：DRAFT(0)/PENDING_REVIEW(1)/PUBLISHED(2)/REJECTED(3)/DEPRECATED(4)
- TagModifyOperationTypeEnum：CREATE(1)/UPDATE(2)/DELETE(3)
- TagModifyRecordStatusEnum：SUBMITTED(1)/CONFIRMED(2)/CANCELLED(3)/**SUPERSEDED(4)**
- TagValueTypeEnum：BOOL/ENUM/NUMBER/STRING/JSON；TagResultStatusEnum：VALID(1)
- **TagResultSourceEnum**（在 api 模块 `A/enums/TagResultSourceEnum.java`，供 RPC 共用）：MANUAL/RULE/AI/IMPORT/MINING/**DC_MANUAL**（数采自动打标独占，重匹配先删后写只删此来源）/DC_HISTORY_MANUAL/TOPIC/AUTOLABEL

### 7.2 错误码

- **ErrorCodeConstants**（`J/enums/ErrorCodeConstants.java`，30xxx）：挖掘任务 30001~30007；Clip 查询 30008~30012（30011 空洞保留）；快捷条件 30013~30014；标签管理 30100~30134（30118 废弃保留不复用）；标签修改 30135~30144（30138 退役保留）；**存量对外码两条 404**（CLIP_NOT_FOUND、SHARE_CONDITION_NOT_FOUND，前端已按 404 分支处理）。
- **TaggerErrorCodes**（`J/controller/vo/tagger/TaggerErrorCodes.java`，31xxx）：31001 TAGGER_NOT_FOUND ~ 31017 FAILED_GAP_VERSION_INVALID。
- **QueryEngineErrorCodeEnum**：10003~10007 数据源超时/不可用/熔断/缺 dt；20004~20008 条件形态拒绝（OR 组内否定/帧驱动/区间非法/跨行域 OR/来源非法）。

### 7.3 Tagger 状态机族

- TaggerStatusEnum：ONLINE/OFFLINE；TaggerVersionStatusEnum：ACTIVE/DEPRECATED
- TaggerTaskTypeEnum：REALTIME/BACKFILL/RETAG/RETRY；TriggerMode：EVENT/MANUAL/SCHEDULED
- TaggerTaskStatusEnum：CREATED/READY/RUNNING/PAUSED/COMPLETED/COMPLETED_WITH_ERRORS/CLOSED；EndReason：VERSION_SUPERSEDED/MANUAL_CLOSED
- DispatchBatchStatus：BUILDING/DISPATCHED/FAILED/SETTLED；DispatchState：PREPARED/SENDING/ACCEPTED/PARTIAL/RECOVERING/FAILED/UNKNOWN
- RunStatus：DISPATCHED/SUCCESS/FAILED/TIMEOUT/CANCELLED；SettleStatus：PENDING/SETTLED
- ExecStatus：PENDING/DISPATCHED/RUNNING/SUCCESS/FAILED/TIMEOUT/CANCELLED/SKIPPED
- GapType：MISSING/STALE/FAILED；SegmentStatus：PENDING/RUNNING/DONE/FAILED
- **TaggerErrorCodeEnum**（`J/enums/TaggerErrorCodeEnum.java` L12-70）：VERSION_MISMATCH/CLIP_UNSUITABLE/ALREADY_TAGGED/EMPTY_SESSION/LOW_CONFIDENCE/CLIP_NOT_FOUND/TASK_KEY_INVALID/OTHER；每项带 autoRetryable 标志 + GapAction（DELETE_IF_VERSION_MATCHED=版本达标视同覆盖删行 / KEEP_AS_FAILED=保留缺口记 FAILED）；parse() 宽松解析未识别归 OTHER。

### 7.4 Clip/查询域

ClipSourceTypeEnum（COLLECTION/TRIGGER/PINGCODE/MANUAL/DC_MANUAL/MINING/OFFLINE_ANNOTATION）；ProcessStatusEnum（SEGMENTED/STANDARDIZING/STANDARDIZED/STANDARDIZE_FAILED/FAILED）；QualityStatusEnum（PASS/WARNING/FAIL/UNKNOWN）；LifecycleStatusEnum（ACTIVE/ARCHIVED/DEPRECATED）；ConditionOperatorEnum（EQ/IN/NOT_IN/IN_ALL/NOT_IN_ALL/GT/LT/GTE/LTE/LIKE/BETWEEN/EXISTS/CONTAINS）；ConditionLogicEnum（AND/OR）；DataSourceTypeEnum（METADATA/TAGGING）；TagTableModeEnum（FRAME/COMBINE）；DistributionTypeEnum（TAG/TIME/QUALITY）；ArtifactTypeEnum（raw.bag/clip.mcap/gt.3d_box 等 17 种）；ArtifactStatusEnum（AVAILABLE/EXPIRED/CORRUPTED/DEPRECATED）；SocialTypeEnum（DINGTALK=20）。

## 8. ER 关系（逻辑外键）

### 8.1 标签树主线

```mermaid
erDiagram
    infra_tag_tree_version ||--o{ infra_tag_category : "发布diff增量维护"
    infra_tag_category ||--o{ infra_tag_category : "parentCategoryCode自引用"
    infra_tag_category ||--o{ infra_tag_definition : "categoryCode"
    infra_tag_definition ||--o{ infra_tag_result : "tagCode"
    infra_tag_tree_version ||--o{ infra_tag_result : "tagTreeVersion=versionCode"
    infra_tag_definition ||--o{ infra_tag_usage : "tagCode+tagValue使用登记"
    infra_tag_result ||--o{ infra_tag_modify_record : "clipNo=entity_id,确认写回"
    dm_clip ||--o{ infra_tag_result : "entity_id=clip_no(CLIP)"
```

### 8.2 Clip / 挖掘主线

`dm_clip(clip_no)` 1—N `dm_artifact(clip_id→dm_clip.id)`；1—N `dm_clip_frame(clip_no)`；`mining_task` 1—N `mining_task_round(task_id,round_no)`；`mining_task` 1—N `mining_task_result(task_id,clip_no 唯一)`，result.clip_no→dm_clip.clip_no（左连接回显）。

### 8.3 Tagger 主线

```mermaid
erDiagram
    tagger ||--o{ tagger_version : "tagger_id; version_id指向ACTIVE"
    tagger ||--o{ tagger_scope : "tagger_id"
    tagger ||--o{ tagger_tag : "tagger_code关联"
    tagger_tagging_task ||--o{ tagger_dispatch_batch : "source_task_id; idempotencyKey唯一"
    tagger_dispatch_batch ||--o{ tagger_pipeline_run_ref : "batch_id (1:N)"
    tagger_pipeline_run_ref ||--o{ tagger_clip_tag_history : "pipeline_run_id/batch_id"
    tagger_clip_tag_history ||--o| tagger_clip_tag_status : "achieved/attempt_history_id"
    tagger_tagging_task ||--o{ tagger_clip_tag_gap : "task_id认领CAS; last_task_id追溯"
    tagger_tagging_task ||--o{ tagger_backfill_segment : "task_id 段间串行"
```

独立表：tagger_callback_record（与 history 互补全量事实）、tagger_coverage_stat、tagger_audit_log、tagger_pending_event。
证据：`R/mapper/pg/TaggerClipTagStatusMapper.xml` L131-133（三表 JOIN）、`TaggerClipTagGapMapper.xml` L288-292。

### 8.4 SelectDB 视图清单（clip_id 列装 clip_no，与 PG 同值无需转换）

dws.v_tag_code_stat_clip_di、dws.v_tag_result_frame、dws.v_tag_result_retrieval、dwd.v_dwd_clip_tag_date、ads.ads_dm_clip_artifact、ads.ads_dm_dataset_item、ads.ads_tag_progress_da、ads.v_tag_code_entity_type。

**DDL 参考**：`R/sql/tagger-p0-schema.sql`、`tagger-p1p2-schema.sql`、`tagger-tag-relation-schema.sql`、`tagger-callback-record-schema.sql`、`mining-quick-condition-schema.sql`、`tagger-p0-reliability-migration.sql`、`tagger-gap-retry-unification-migration.sql`。