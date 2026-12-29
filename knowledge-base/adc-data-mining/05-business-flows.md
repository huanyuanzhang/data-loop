# 05 — 核心业务流（adc-data-mining）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口 → 逐步调用链（方法级）→ 事务边界 → 数据去向。
> 行号为勘探快照，定位以类名/方法名为准。

## 流 1：标签树版本管理（草稿→审核→发布→回滚）

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant VC as TagVersionController
    participant VS as TagVersionServiceImpl
    participant DM as TagDraftManager
    participant UG as TagUsageGuard
    participant VR as TagTreeVersionRepository
    participant PG as PG(infra_tag_*)
    FE->>VC: POST /tag-version/submit-review
    VC->>VS: submitReview(versionCode)
    VS->>VR: lockVersionState() 全局状态锁
    VS->>VS: validateTagTree(snapshot)
    VS->>UG: validatePublishedTagTreeChanges(activeTree, snapshot)
    VS->>DM: compactDraft (基线+净变更→不可变完整快照)
    VS->>PG: status=PENDING_REVIEW
    FE->>VC: POST /tag-version/review (通过)
    VC->>VS: reviewVersion (synchronized+事务)
    VS->>VR: lockVersionState()
    VS->>DM: parseSnapshot
    VS->>VS: requireExecutablePublishedDiff
    VS->>PG: publishCurrentTagTree(diff) 增量落库
    VS->>PG: status=PUBLISHED, isActive=1, publishedTime
    VS->>VR: deactivateOtherVersions (原子下线其他active)
```

### 逐步调用链（`J/service/impl/TagVersionServiceImpl.java`，全部 @Transactional + 先取全局状态锁）

1. **submitReview**(L89)：lockVersionState → validateTagTree(snapshot) → `TagUsageGuard.validatePublishedTagTreeChanges`（在用标签不可破坏性变更守卫）→ `TagDraftManager.compactDraft` → 置 PENDING_REVIEW → update。
2. **reviewVersion**(L116，额外 synchronized 防 JVM 内并发)：lockVersionState → 校验状态须 PENDING_REVIEW+INACTIVE → 驳回需 rejectReason：
   - 驳回：置 REJECTED+INACTIVE；
   - 通过：parseSnapshot → validatePublishedTagTreeChanges → requireExecutablePublishedDiff → **publishCurrentTagTree(diff)**：deleteRemovedTagDefinitions/Categories（物理删）→ insertAddedTagCategories → updateModifiedTagCategories → insertAddedTagDefinitions → updateModifiedTagDefinitions → 置 PUBLISHED+ACTIVE+publishedTime。
3. **abandonVersion**(L140)：ensureNoPendingReview（存在待审核版本时禁废草稿）→ DRAFT→DEPRECATED+INACTIVE。
4. **rollback**(L159)：以历史快照 deepCopy 新建 DRAFT 版本（新版本编码），**不直接改当前上线版本**。

### 支撑组件

| 组件 | 职责 |
|---|---|
| `J/service/support/TagDraftManager.java` | 草稿/已发布树唯一编辑入口：getOrCreateEditableDraft(L51,synchronized)、saveDraft(L69)、compactDraft(L85)、getActiveTree(L124)、getPublishedTree(L139)、parseSnapshot(L180) |
| `J/service/support/TagUsageGuard.java` | 发布前「在用标签不可破坏性变更」守卫（L48/58/110/125） |
| `J/service/support/TagTreeSnapshotCache.java` | 本地 ConcurrentMap + Redis 两级快照缓存（key `mining:tag-tree:snapshot:%s`，TTL 2h） |
| `J/service/support/TagUsageRegistryWorker.java` | submitAfterCommit(L47)：事务提交后异步登记标签使用关系（满则丢弃靠对账补） |
| `J/service/impl/TagTreeServiceImpl.java` | getPublishedTagTree(L78) 走缓存+filterEnabled；listDescendantTagCodes(L241) 供 RPC |

**事务边界**：版本流转单事务+全局状态锁串行化；发布 diff 与版本置态同事务。
**数据去向**：PG infra_tag_tree_version / infra_tag_category / infra_tag_definition / infra_tag_usage。
**草稿编辑入口**：TagCategoryServiceImpl.saveCategory(L61)/changeStatus(L158)/deleteCategory(L176)、TagDefinitionServiceImpl.saveDefinition(L61)/deleteDefinition(L147)，均 @Transactional 作用于草稿。

## 流 2：Clip 条件检索引擎（双源并行 + 严格一致性）

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant CQ as ClipQueryServiceImpl
    participant QE as QueryEngineImpl
    participant AD as Adapter(Metadata/Tagging)
    participant EX as QueryExecutor(线程池50)
    participant SD as SelectDB
    participant MG as ResultMerger
    participant FT as ClipDetailFetcher
    FE->>CQ: POST /clips/query
    CQ->>QE: execute(req)
    QE->>QE: validateConditionValues + precheckTagQuery(缺dt→10007)
    QE->>QE: TagFilterFolder.validateProtocol + normalizeTagFilter
    QE->>QE: planBuilder.build (结构即路由)
    par metadata 源
        QE->>EX: executeGuarded("metadata")
        EX->>SD: ads_dm_clip_artifact 条件扫描
    and tagging 源
        QE->>EX: executeGuarded("tagging")
        EX->>SD: v_tag_result_frame/retrieval (Java渲染WHERE/HAVING)
    end
    EX-->>QE: 各源 clipId 集 (熔断/超时隔离)
    QE->>MG: 交集+排序+分页 (任一源失败→空集/报错)
    QE->>FT: fetchByClipNo 组装详情
    FT->>SD: 元数据+预热状态+标签统计
    FT-->>FE: ClipQueryRespVO
```

### 逐步调用链

1. `ClipQueryServiceImpl.query`(L34) → `QueryEngineImpl.execute`(L91)（`J/service/support/impl/QueryEngineImpl.java`）。
2. validateConditionValues(L769) → precheckTagQuery(L788)（缺 collectTime/dt → 10007）→ tagFilterFolder.validateProtocol → normalizeTagFilter(L154) → planBuilder.build。
3. 三路路由：executeTogetherMerge(L400) / executeMetadataOnly(L600) / executeTagOnly(L677)。
4. `QueryPlanBuilder`：metadataFilter→MetadataSourceAdapter，tagFilter→TaggingSourceAdapter（**结构即路由**）。
5. `QueryExecutor`：CompletableFuture 并行 + 自研 CircuitBreaker 源级熔断 + executeGuarded 埋点。
6. `ResultMerger`：多源 clipId 交集+排序+分页；**严格一致性（任一源超时/出错→空集或报错，不查库降级）**。
7. `ClipDetailFetcher.fetchByClipNo`(L137)→assembleByClipNo(L161)：PG clip 基础 + SelectDB metadata + tagStatRepository 标签；fillPreheatStatus(L235)/fillPingCodeUrl(L349)/fillGtPath(L365)。
8. 其他入口：count(L165)、intersectClipIds(L198)、intersectClipNoList(L204)、doIntersect(L250)。

### 标签条件编译链（`J/service/adapter/`）

TaggingSourceAdapter → **TagFormRouter**（normalizeFrameGrouping / splitByRowDomain / route / validateCrossDomainOr）→ **TagFilterFolder**（validateProtocol / fold 左结合，`(A OR B) AND C`）→ **TaggingQueryBuilder.buildUnifiedWhereClause**（身份锚跨行 HAVING SUM>0；WHERE OR 仅预过滤）→ SelectDB `v_tag_result_frame`（FRAME 模式）/ `v_tag_result_retrieval`（COMBINE 模式，配置 `dataclip.query.sources.tagging.table-mode`）。CombineTagQueryBuilder 备选。MetadataSourceAdapter→MetadataQueryBuilder→ads_dm_clip_artifact。

关键配置（`R/application.yml` L176-185）：identity-tag-codes（5 个 tag_participant_type_* 身份标签）、cross-domain-or-enabled（跨行域 OR 灰度，默认 false→20007）、target-id-predicate-enabled。dt 未就绪以 `1==1` 占位。

**事务边界**：纯读，无写事务。**数据去向**：SelectDB 扫描 → 内存交集 → PG/SelectDB 详情拼装。

## 流 3：Clip 标签汇总（三源拼装 + 分区裁剪）

### 时序图

```mermaid
sequenceDiagram
    participant FE as 前端
    participant CS as ClipTagSummaryServiceImpl
    participant WR as TagCreateTimeWindowResolver
    participant EX as QueryExecutor
    participant SD as SelectDB
    participant PG as PG infra_tag_result(分区)
    FE->>CS: GET /clips/tagSummary/byNo?clipNo
    CS->>WR: resolve(clipNo)
    WR->>EX: executeGuarded
    EX->>SD: v_dwd_clip_tag_date → tag_date日期串
    WR->>WR: collectTagDateMonths + mergeMonthsToWindows
    WR-->>CS: CreateTimeWindow[] (月份分区窗口)
    CS->>EX: executeGuarded("clip-tag-summary")
    EX->>SD: v_tag_code_stat_clip_di → 分组清单(展示哪些行+行序)
    CS->>CS: resolveValuelessTagCodes (NUMBER/BOOL/JSON抹值)
    CS->>EX: executeGuarded
    EX->>PG: selectTagSegments (CTE+gaps-and-islands, 带分区窗口)
    CS->>CS: ensureSourceSuccess (任一源失败即抛错,不降级)
    CS->>CS: buildResponse: 帧对齐/段合并/空洞拆分/哨兵校验
    CS-->>FE: ClipTagSummaryRespVO
```

### 逐步调用链（`J/service/impl/ClipTagSummaryServiceImpl.java`，1952 行）

`getTagSummary`(L152)：
1. loadTimeWindows(L218) → `TagCreateTimeWindowResolver.resolve`(L48)：SelectDB `v_dwd_clip_tag_date` 每 clip 一行 tag_date 逗号分隔日期串 → collectTagDateMonths(L50) → mergeMonthsToWindows(L71)（连续月份合并为 CreateTimeWindow）。**SQL 绝不做日期运算，Java 侧收敛**——分区表性能核心约定。
2. queryExecutor.executeGuarded("clip-tag-summary", tagStatRepository.selectTagGroupsByClipNo)：SelectDB 取分组清单（**展示哪些行+行序的唯一权威**）。
3. resolveValuelessTagCodes(L1733)。
4. queryExecutor.executeGuarded(tagSegmentRepository.selectTagSegments)：PG `infra_tag_result` 取明细段（`R/mapper/pg/TagSegmentMapper.xml` L22，CTE+gaps-and-islands 一次扫描产出 FRAME/CLIP/UNIVERSE 三类行）。
5. ensureSourceSuccess(L1794)：任一源失败即抛错，**不做查库降级**。
6. buildResponse(L792)：parseAlignedFrames(L1690) 帧对齐（dm_clip_frame jsonb）→ mergeSegments(L1389)/mergeSegmentsCrossLevel(L1413) → splitAtHoles(L1529) → checkSentinel(L1512)。截断：每分组 300 段、单 clip 5000 段。

其他入口：getTagSummaryByFullGroupKey(L186，分组直接来自 PG)、getQualityTagSummary(L232)、getTagSummaryBatch(L273)、getTagFrames(L410)、getTargetList(L456)、getTargetFrames(L481)、getTagResultsByClipNosAndTagCode(L506)。目标物链路含 dropDriftedFrameRows(L1082)/dedupTargetTags(L1101)/resolveTargetName(L1138)。

## 流 4：标签修改提交-确认（两段式 + 并发裁决）

### 时序图（批量确认）

```mermaid
sequenceDiagram
    participant FE as 前端
    participant MC as TagModifyRecordController
    participant MS as TagModifyRecordServiceImpl
    participant TT as TransactionTemplate
    participant PG as PG
    FE->>MC: POST /tag-modify/confirm/batch {ids}
    MC->>MS: confirmBatch(ids) [方法无@Transactional]
    MS->>MS: ids去重升序
    loop 每条 id
        MS->>TT: execute(status -> confirmRecord(id)) 独立事务
        TT->>PG: lockTargetKey (advisory lock)
        TT->>PG: selectByIdForUpdate (行锁重读, 复查SUBMITTED)
        TT->>PG: selectOriginalRowsForConfirm (时间窗内定位原行)
        TT->>PG: deleteByPrimaryKeys (带分区键物理删旧)
        TT->>PG: insertBatch (纯插入新行, B方案)
        TT->>PG: recordStatus=CONFIRMED + sourceSnapshot
        alt ServiceException
            MS->>MS: 组装FailureVO(id/tagCode/tagValue/reason)
        end
    end
    MS-->>FE: successList + failureList (部分成功语义)
```

### 提交 submitBatch（`J/service/impl/TagModifyRecordServiceImpl.java` L130，@Transactional 单事务整批回滚）

1. MAX_BATCH_SIZE 校验 + getLoginUserId（操作人服务端解析）；批量加载标签定义+目录。
2. 逐条 validateAndNormalize(L150)：区间纳秒归一、起≤止。
3. **批内裁决**：resolveCreatesInBatch（CREATE 同值并集/异值后者覆盖）+ resolveModifyDeletesInBatch（UPDATE/DELETE 废弃键全等只留最后一条）(L162-163)。
4. checkExistingTagResult(L167)：结果表查重。
5. **咨询锁串行化**：buildTargetKey 去重升序 → 逐键 lockTargetKey(L178)（跨事务加锁顺序一致防死锁）→ dispatchCreateRecord/dispatchModifyDeleteRecord 在途「最新优先」裁决（CREATE 与 UPDATE/DELETE 互不互通）。
6. checkIdentityHashDuplicate(L191) → **先废弃后插入**(L193-203)：updateById 置状态 4 移出唯一索引谓词 → insertBatch（**顺序不可反，否则撞唯一约束**）。

### 单条确认 confirmRecord（L236，@Transactional）

解析确认人 → selectById 预读校验 SUBMITTED → lockTargetKey(L254)（**咨询锁先于行锁**）→ selectByIdForUpdate(L258) 行锁重读复查（并发重复确认幂等拒绝 30143）→ tagCreateTimeWindowResolver.resolve(L269) + locateOriginalRows(L272)（CREATE 查新值同键同区间已存在→冲突；UPDATE/DELETE 按旧值定位 0 行→冲突）→ sourceSnapshot JSON 抓拍 → **物理删旧** deleteByPrimaryKeys(L282，带分区键) → **纯插入新行** buildConfirmResultRow + insertBatch(L285-286，B 方案不走 createResults) → 置 CONFIRMED+confirmTime/updater/sourceSnapshot → updateById(L298)。

### 批量确认 confirmBatch（L306，**方法本身无 @Transactional**）

ids 去重升序(L308) → new TransactionTemplate(L309) → 逐条 execute(status -> confirmRecord(id))(L315)（**每条独立事务，一条失败不阻塞其余**；自调用绕过代理无妨）→ catch ServiceException 组装 TagModifyConfirmFailureVO(L319-324) → successList/failureList(L329-331)。

### 标签结果写入 createResults（`J/service/impl/TagResultServiceImpl.java` L95）

过滤 isSkippedClipAutolabel(L124)（AUTOLABEL+CLIP+targetId==null 丢弃）→ createResultsInternal(L173) → prepareTagResults(L204，≥阈值时 CompletableFuture 分块并行准备) → distinctTagResults → persistTagResults（PERSISTENCE_THREADS=2 分组并行）→ TagResultPersistenceWorker.persist(L24) + TagUsageRegistryWorker.submitAfterCommit。

**数据去向**：PG infra_tag_modify_record、infra_tag_result、infra_tag_usage。

## 流 5：挖掘任务（MQ 链式分页执行）

### 时序图

```mermaid
sequenceDiagram
    participant JOB as MiningTaskDispatchJob(@Scheduled 10s)
    participant DS as MiningTaskDispatchService
    participant PR as MiningTaskProducer
    participant MQ as RocketMQ
    participant CO as MiningTaskConsumer(4线程)
    participant EX as MiningTaskExecutor
    participant QE as QueryEngine
    participant TX as MiningTaskExecutionTxService(REQUIRES_NEW)
    participant PG as PG
    JOB->>PG: selectPendingForDispatch (batch 5)
    JOB->>DS: dispatch(task) @Transactional
    DS->>PG: CAS PENDING→RUNNING + insert轮次行
    DS->>PR: sendFirst(taskId,roundNo,cursor)
    PR->>MQ: topic adc-data-mining-task-test:task-execute
    MQ->>CO: consume(MiningTaskMessage)
    CO->>EX: executeOnePage
    EX->>EX: 状态/轮次校验 + restoreRequest(条件快照)
    EX->>QE: execute(一页 pageSize=1000)
    QE-->>EX: clipNo 页
    EX->>TX: insertPageAndAccumulate
    TX->>PG: insertIgnoreReturning(跨轮去重) + accumulate(原子累加+心跳)
    alt 还有下一页
        EX->>PR: sendNextPage(新游标) 链式自驱动
        PR->>MQ: 续页消息
    else 本页为空/达上限
        EX->>TX: finishRound (收尾CAS+统计校准)
        TX->>PG: round SUCCESS + task SUCCESS
    end
```

### 逐步调用链

1. **创建**：MiningTaskServiceImpl.createTask(L90，@Transactional)：collectTime 相对/固定互斥 + dt 可派生校验 → tagFilterFolder.validateProtocol → normalizeFrameGrouping → fold → validateCrossDomainOr(20007) → route(20004/20005) → ConditionRange.validateFilter → 组装 MiningTaskDO（conditionSnapshot、dailyRerun=relativeMode、status=PENDING、totalRounds=1）→ insert。
2. **派发**：`J/job/MiningTaskDispatchJob.scanPendingTasks`(L32) → MiningTaskSchedulerServiceImpl.dispatchRound(L42) → selectPendingForDispatch → dispatchOne：MiningTaskDispatchService.dispatch(L25，CAS PENDING→RUNNING + 插轮次行) → MiningTaskProducer.sendFirst。同周期 guardStaleRounds(L38) 看护回收（心跳超时 600000ms）。
3. **消费**：MiningTaskConsumer.consume(L24) → MiningTaskExecutor.executeOnePage(L71) → executePageInternal(L120)：状态/轮次校验 → restoreRequest → queryEngine.execute(L141) → txService.insertPageAndAccumulate(L152) → sendNextPage(L74) 链式续页；finishRound(L184) 收尾。executeAllPages(L85) 为直连备选路径。
4. **异常语义**：FatalException→failTask 置 FAILED 不重投；RetryableException→按投递次数重试（max-retry=3）超限置 FAILED；坏消息丢弃。
5. **每日续跑**：MiningTaskDailyRerunJob.rerunRelativeTasks（cron `0 0 2 * * ?`）：相对时间任务 SUCCESS/FAILED→PENDING 轮次+1，limit 1000。

**幂等三重保障**（MiningTaskConsumer L26-27 注释）：结果表唯一索引 (task_id,clip_no) + 状态/轮次校验 + 轮次收尾 CAS。**防重唯一屏障是 PENDING→RUNNING CAS，分布式锁仅降噪**。
**数据去向**：PG mining_task / mining_task_round / mining_task_result；RocketMQ 链式消息。

## 流 6：Tagger 自动打标全链路

### 6a. 实时事件驱动（clip 创建→缺口→攒批→派发）

```mermaid
sequenceDiagram
    participant MQ as RocketMQ(clip-standardize-callback)
    participant CC as ClipCreatedConsumer
    participant RG as RealtimeGapService
    participant GL as TaggerGapLedgerService(REQUIRES_NEW)
    participant RR as RequirementResolver
    participant WL as TaggerAccumulateWindowLock(Redisson)
    participant DS as TaggerDispatchService
    participant PP as pipeline-platform
    MQ->>CC: ClipCreatedMessage
    CC->>RG: onClipCreated(clipNo)
    RG->>RG: clipRepository.selectClipByClipNo (不存在→隔离)
    RG->>GL: recordGaps (独立事务先提交)
    GL->>RR: resolve/resolveAll (scope+时间窗+ACTIVE版本)
    GL->>GL: insertIgnore gap (UK clip_no+tagger_id)
    RG->>WL: executeLocked
    WL->>RG: claimIntoOpenTask (REQUIRES_NEW)
    RG->>RG: 找/建全局唯一READY实例 + CAS认领
    alt count ≥ batchSize(N=5)
        RG->>DS: dispatchInstance
        DS->>DS: closeReadyWindow (REQUIRES_NEW CAS关窗)
        DS->>DS: 锁内快照 → 锁外dispatchClosedTask
        DS->>DS: validateAndAlign + getOrCreateBatch(幂等键)
        DS->>DS: DispatchGroupAssembler按pipeline_id分组
        DS->>PP: HttpPipelinePlatformClient.dispatch (逐组)
        PP-->>DS: instanceCode = pipeline_run_id
        DS->>DS: 登记run_ref(settleStatus=PENDING) + 批次收态
    end
```

关键方法：RealtimeGapService.onClipCreated(L53)/claimIntoOpenTask(L105)；TaggerGapLedgerService.recordGaps(L61)；RequirementResolver.resolve(L67)/resolveAll(L77)；TaggerDispatchService.dispatchInstance(L89)/dispatchClosedTask(L134)/dispatchGroup(L292)；TaggerTaskStateTxService.closeReadyWindow(L30)。
**窗口超时兜底**：AccumulationTriggerScheduler（fixedDelay 5s）扫 T=1500s 超时 READY 实例 → dispatchInstance(L44)。
**事务要点**：缺口写入/认领 REQUIRES_NEW 先提交（**缺口是事实，不随发起失败回滚**）；关窗 REQUIRES_NEW CAS；窗口锁内快照、锁外派发（失败补偿 reopenWindow）。

### 6b. 平台派发三通道（`J/service/tagger/platform/HttpPipelinePlatformClient.java`）

dispatch(L74)：local profile→stubDispatch 模拟；feignDispatch(L158)→PipelineRunRemoteClient.startPipelineRunByParameters（服务发现）；httpDispatch(L128)→RestClient POST `{baseUrl}/pipeline/api/v1/pipelines/{pipelineId}/runs/parameters`。返回 data.instanceCode 即 pipeline_run_id。listKnownPipelines(L97)。

### 6c. 回调结算（正常链路）

```mermaid
sequenceDiagram
    participant MQ as RocketMQ(clip-tagger-callback)
    participant PC as PipelineCallbackConsumer
    participant CR as TaggerCallbackRecordService
    participant CB as PipelineCallbackService
    participant PG as PG(tagger_*)
    MQ->>PC: PipelineCallbackMessage
    PC->>CR: record (到达即记, 独立事务, try-catch不阻断)
    CR->>PG: insertIgnoreBatch callback_record (append-only全量事实)
    PC->>CB: handleCallback @Transactional
    CB->>PG: selectByRun(run_ref)
    alt run_ref 不存在
        CB-->>PC: false → saveCallback隔离(pending_event)
    else 已登记
        CB->>CB: settleOneResult: markCallbackReceived
        loop 逐 result
            CB->>CB: classify (ALREADY_TAGGED/EMPTY_SESSION视同成功)
            CB->>PG: history追加(countByIdempotency幂等)
            CB->>PG: convergeStatus (advanceAchieved版本单调 / updateConverged)
        end
        CB->>CB: settleIfComplete (收齐clipCount?)
        CB->>PG: 结算 run_ref → batch → task
    end
```

关键方法：PipelineCallbackConsumer(L35)；TaggerCallbackRecordService.record(L51)；PipelineCallbackService.handleCallback(L79)/settleOneResult(L83)/classify(L485)/isPlatformSuccess(L552)/resolveErrorCode(L563)/settleIfComplete(L404,L781)/buildNewStatus(L632)/advanceAchieved(L661)/shouldAdvanceAchieved(L685)/shouldConverge(L697)。
**超时兜底**：RunTimeoutPatrolScheduler（fixedDelay 6s，batch 100）→ settleRunByPatrol(L125)：settleIfComplete 成功则正常结算；否则 settleTimeoutRun(L96)：CAS run→TIMEOUT → updateToFailedByRunId → 逐在途 markFailedByEntity（释放执行权+置 FAILED，交统一 RETRY 轮承接）→ markSettled → settleBatchAndTaskIfComplete。

### 6d. 手动回调结算（manual-callback-settle）

`PipelineCallbackService.settleManualResult`(L151，@Transactional)：
1. 事务内**双检 run_ref**(L153)：已登记→转 settleOneResult 正常链路（防幂等槽占用）。
2. 无 results 走 buildItemFailedResults；逐 result：selectByCode 未登记→hasUnregistered（整条留人工）；pipeline 绑定不一致仅 WARN **仍入账**；countByIdempotency(L190) 查重。
3. settleManualOneResult(L204)：成功/ALREADY_TAGGED/EMPTY_SESSION → buildManualSuccessOutcome(L236，版本全缺失返回 null 跳过)；**其余失败不入账**。
4. settleManualAccepted(L256)：selectByClipNoAndTaggerIdForUpdate 锁行 → **规则1** DISPATCHED 同版本丢弃(L264) → **规则2** 版本≤achieved 丢弃(L271) → **规则3** 接受：buildManualHistory（trigger_type=BACKFILL、trigger_mode=MANUAL，batchId/sourceTaskId/dispatchedAt=null）insert → convergeStatus → resolveGapCloseOnly(L292，**仅 CLOSE 绕开 MARK_FAILED**)。
5. 返回 !hasUnregistered。

**隔离-重放路由**（`J/service/tagger/TaggerPendingEventService.java`）：replayReadyEvents(L71)→replay(L88)：PIPELINE_CALLBACK→handleCallback true→markDone；false→isExpired(L128)? 未超窗→release 重试（覆盖回调先于 run_ref 落库乱序）；已超窗→settleManualResult true→markDone / false→quarantine。CLIP_CREATED→onClipCreated→markDone/waitOrQuarantine(L134)。replayQuarantined(L57)：PIPELINE_CALLBACK **不刷新** first_received_at（人工授权即视为确认手动发起），CLIP_CREATED 刷新。

### 6e. 错误通知（tagger-error-notice）

`J/service/tagger/TaggerErrorNoticeService.scanOnce`(L50)：cleanupExpired(L71，保留期清理) → 窗口查 tagger_callback_record FAILED 聚合（tagger/error_code × 数量/clip 数）→ 每类最近 3 条去重 error_message 示例 → decideLevel(L107)：LEVEL_PLATFORM（窗口失败≥10）/ LEVEL_PERSISTENT（Redis `tagger:error-notice:continuous-rounds` 连续轮次≥5）/ LEVEL_SUMMARY → TaggerDingTalkNotifier（群机器人 webhook + HmacSHA256 加签，未配置/失败降级日志）。**任何失败都发，阈值仅升级文案**。触发：TaggerErrorNoticeScheduler（fixedDelay 600s，默认关）。

### 6f. 补漏/重试/对账/覆盖率

| 服务 | 核心方法 | 职责 |
|---|---|---|
| TaggerBackfillTaskService | createBackfillTask(L101)/createBackfillTaskWithGapSpan(L140)/scanAndDispatchOnce(L220)/pause(L287)/resume(L298)/close(L323,336)/dispatchFailedRetryOnce(L546)/createAndDispatchRetryTask(L627)/createAndDispatchManualRetryTask(L676)/getProgress(L438) | BACKFILL/RETAG/RETRY 作业行生命周期；分段串行续跑（backfill_segment cursor 每页持久化） |
| TaggerJobLifecycleService | tryComplete(L42)/terminateVersionSuperseded(L77) | 独立事务 Bean 防自调用失效；版本落后批量终结 |
| TaggerDispatchRecoveryService | recover(L34) | SENDING 悬挂批次恢复 |
| TaggerGapReconcileService | importCandidates(L121)/reconcileClips(L168)/importWarehouseCandidates(L398)/importByCondition(L532) | 候选逐项复核补入无主缺口；数仓五元组直推；圈选导入+扇出 BACKFILL |
| TaggerFailedGapService | pageFailedGaps(L70)/deleteFailedGaps(L134)/retryFailedGaps(L166) | 失败缺口分页/仅滞留行可删/重试（版本落后直接删行等数仓重刷） |
| TaggerCoverageService | importSnapshot(L57) | T+1 快照 completeFlag 把关，仅供展示不参与在线判定 |

**并发防护贯穿**：advisory lock + FOR UPDATE + CAS + Redisson 窗口锁；gap.task_id 单字段承担归属+认领互斥+失败归集（NULL=待处理，原子 CAS 认领）。

## 附录：8 篇设计文档与代码对应（`doc/`）

| 文档 | 设计要点 | 实现状态 |
|---|---|---|
| clip-query-module-design.md（2852 行） | QueryEngine 唯一门面，Plan→Execute→Merge→Fetch 四阶段；并行+熔断；严格一致性；SPI DataSourceAdapter；双字段条件模型 | **已实现**（QueryEngineImpl/QueryPlanBuilder/QueryExecutor/ResultMerger/ClipDetailFetcher）。差异：统计端点实际在 ClipQueryController.statistics；clip 元数据走 SelectDB 而非纯 PG |
| clip-tag-summary-design.md | 时间窗+分组清单+明细段三源拼装；帧对齐/段合并/valueless/质量汇总 | **已实现**（流 3） |
| clip-target-list-design.md | 目标物列表/帧查询，target_id 行域，去重，漂移帧剔除 | **已实现**（getTargetList/getTargetFrames/dropDriftedFrameRows/dedupTargetTags） |
| dist-tag-warehouse-plan.md | dist-tag 快路径：统计视图加 collect_time + join clip 元数据单条 SQL；护栏+回退 | **应用侧已实现**（DistributionServiceImpl.tagDistributionFast/tagDistributionFromWarehouse/canDirectQuery/canTagFastQuery）；**数仓侧 collect_time 列改造待外部就绪**，就绪前自动回退交集路径 |
| tag-cross-row-and-semantics.md | 身份锚模型：簇内同行、身份簇间跨行 AND（HAVING SUM>0）；WHERE OR 仅预过滤；行域拆分；dt 未就绪 1==1 占位 | **已实现**（TaggingQueryBuilder/TagFormRouter/TagScopeProperties.identityTagCodes） |
| tag-filter-or-combine-design.md | joiner 顶层左结合折叠；Phase1 同行域 OR、Phase2 跨行域 OR→UNION；20007；灰度开关 | **已实现**（TagFilterFolder.fold/ConditionGroupReqVO.joiner/crossDomainOrEnabled 默认 false）；createTask 与 execute 同一预检顺序 |
| tagger-error-notice-design.md | callback_record 到达即记/独立事务/append-only/UK 去重；分级告警；Redis 连续轮次；钉钉加签；保留期清理 | **已实现**（流 6e，DDL tagger-callback-record-schema.sql） |
| tagger-manual-callback-settle-design.md | 手动 run 超窗入账三规则；失败不入账；BACKFILL/MANUAL history；仅 CLOSE；双检 run_ref；重放不刷新窗口 | **已实现**（流 6d，与文档变更点逐条吻合） |

**唯一「待外部就绪」项**：dist-tag 数仓 collect_time 列改造与统一宽表 dt 分区列（当前 1==1 占位），应用侧均已实现自动回退/占位恢复开关。