# 08 — 领域术语表（adc-data-mining）

> 按字母/主题分组。每个术语给出：定义 + 代码锚点。路径约定见 [AGENT.md](AGENT.md)。

## 数据对象类

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **clip** | 一段自动驾驶采集数据片段（时间区间+车辆+产物）。业务键 `clip_no`；PG dm_clip 与数仓 clip_id 列同值无需转换 | `J/dal/dataobject/ClipDO.java` |
| **clip_no / clipId** | 同一列 clip_no 的两种叫法；对外一律 clipNo | ClipMapper.xml |
| **artifact（产物）** | clip 的文件产物元数据（raw.bag/clip.mcap/gt.3d_box 等 17 种类型），本服务只读，写入由数据接入链路负责 | `J/dal/dataobject/ArtifactDO.java`、ArtifactTypeEnum |
| **对齐帧（aligned frames）** | dm_clip_frame.frameIds jsonb 纳秒时间戳数组；帧号从 1 起编排，在应用侧排序去重 | `J/dal/dataobject/ClipFrameDO.java`、ClipTagSummaryServiceImpl.parseAlignedFrames |
| **targetId（目标物）** | 帧级标注目标物 ID；标签结果可挂 target（帧级）或不挂（clip 级）；无目标只比无目标 | TagResultDO.targetId |
| **entityType / entityId** | 标签结果挂载实体；CLIP 时 entityId=clip_no | TagResultDO |
| **labelStatus** | dm_clip 的 JSONB 标注状态 `{"taskType":labelStatus}`，1=标注中 2=已验收，taskType 与 artifactName 匹配 | ClipDO |
| **预热状态（preheatStatus）** | 数据集条目在数仓的预热/GT 预热状态，详情回填 | ClipSelectdbMapper.selectPreheatStatusByItemNos |

## 标签体系类

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **标签树（tag tree）** | 目录（category）+标签定义（definition）组成的树；目录 children 与 tags 互斥 | TagTreeNodeRespVO |
| **标签树版本** | 草稿=基线快照+净变更（snapshotData/diffData JSONB）；提交审核压缩为不可变完整快照；全局至多一个 is_active=1 | `J/dal/dataobject/tag/TagTreeVersionDO.java` |
| **categoryPath / tagPath** | 物化路径；目录子孙展开用 category_path 前缀匹配 | TagDefinitionMapper.selectTagCodesByCategoryPath |
| **valueType** | BOOL/ENUM/NUMBER/STRING/JSON；NUMBER 双写 tagValueNum 数值列；NUMBER/BOOL/JSON 在通用汇总接口抹值为 NULL（valueless） | TagValueTypeEnum、resolveValuelessTagCodes |
| **valueConfig** | 标签值配置 JSONB（枚举选项/数值范围等） | TagDefinitionDO |
| **taggerKey** | 标签结果必填来源键：自动链路=tagger_code，人工/数采=resultSource 同值 | TagResultDO L42-43 |
| **resultSource / source** | 结果来源枚举 MANUAL/RULE/AI/IMPORT/MINING/DC_MANUAL/DC_HISTORY_MANUAL/TOPIC/AUTOLABEL；DC_MANUAL 为数采自动打标独占（重匹配先删后写只删此来源） | `A/enums/TagResultSourceEnum.java` |
| **tagUsage（使用登记）** | (tagCode,tagValue) 只记「用过没有」；空串=标签级哨兵行；删除/修改标签前的守卫 | TagUsageDO、TagUsageGuard |
| **身份标签（identity tags）** | 5 个 tag_participant_type_* 标签，作为跨行 AND 的身份锚 | yml query.tag-scope.identity-tag-codes |
| **质量标签目录** | cate_clip_metric，默认质量汇总目录；统计口径排除目录 | yml query.tag-stat |

## 标签修改类

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **两段式修改** | submit（待确认记录）→ confirm（写回结果表）；批量确认逐条独立事务部分成功 | TagModifyRecordServiceImpl |
| **operationType** | 1 CREATE / 2 UPDATE / 3 DELETE | TagModifyOperationTypeEnum |
| **recordStatus** | 1 待确认 / 2 已生效 / 3 已撤销 / 4 已废弃（SUPERSEDED） | TagModifyRecordStatusEnum |
| **tagValueOld（旧值）** | UPDATE/DELETE 的原始行定位键；CREATE 为 NULL | TagModifyRecordDO |
| **identityHash** | 业务键 SHA-256，在途幂等去重 | TagModifyRecordDO L61-62 |
| **sourceSnapshot** | 确认写回时抓拍原行数组 JSONB（审计/追溯） | TagModifyRecordDO L63-66 |
| **最新优先裁决** | 同目标键在途记录互废：CREATE 与 UPDATE/DELETE 互不互通；UPDATE/DELETE 按废弃键全等只留最后一条 | TagModifyRecordRepository L90-118 |
| **targetKey / 咨询锁** | 业务目标键 → pg_advisory_xact_lock 串行化；多键去重升序加锁防死锁 | TagModifyRecordMapper.lockTargetKey |
| **B 方案（确认写回）** | 定位原行→带分区键物理删旧→纯插入新行，不走 createResults | confirmRecord L282-286 |
| **纳秒字符串** | startTime/endTime 对外以纳秒字符串传输，防 JS Number 精度丢失 | TagModifySubmitItemVO |

## 查询引擎类

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **metadataFilter / tagFilter** | 双字段条件模型：元数据条件（车辆/时间/质量等）+ 标签条件；结构即路由 | QueryPlanBuilder |
| **双源（metadata/tagging）** | metadata→ads_dm_clip_artifact；tagging→标签检索视图；并行查询后交集 | MetadataSourceAdapter/TaggingSourceAdapter |
| **严格一致性** | 任一源超时/失败→空集或报错，不做查库降级 | ResultMerger、yml L165 注释 |
| **FRAME / COMBINE 模式** | 标签检索物理表切换：v_tag_result_frame（帧宽表）/ v_tag_result_retrieval（合并检索） | yml query.sources.tagging.table-mode |
| **行域（row domain）** | clip(ego)/target/frame 三种标签行域；跨域条件需拆分路由 | TagFormRouter.splitByRowDomain |
| **身份锚（identity anchor）** | 身份标签簇间跨行 AND：HAVING SUM>0；WHERE OR 仅预过滤 | TaggingQueryBuilder.buildUnifiedWhereClause |
| **joiner / 左结合折叠** | 顶层条件组连接符，`(A OR B) AND C` 左结合折叠 | TagFilterFolder.fold |
| **跨行域 OR** | Phase2 能力（UNION），灰度开关默认 false→20007 | cross-domain-or-enabled |
| **dt** | 数仓分区日期列；未就绪以 1==1 占位；缺 collectTime/dt→10007 | precheckTagQuery |
| **时间窗（CreateTimeWindow）** | 由 v_dwd_clip_tag_date 日期串在 Java 侧收敛的 create_time 月份分区窗口；左闭右开；SQL 绝不做日期运算 | TagCreateTimeWindowResolver |
| **gaps-and-islands** | TagSegmentMapper 的 CTE+窗口算法：一次扫描产出连续标签段（FRAME U-段/CLIP 区间/UNIVERSE 全集） | TagSegmentMapper.xml L22 |
| **keyset 游标翻页** | (create_time,id) 行值比较 seek 索引尾部，O(pageSize) 任意深度；LIMIT+1 探测 hasNext；无 total | TagResultRepository L43-83 |
| **熔断器（CircuitBreaker）** | 自研源级熔断：timeout/失败阈值/冷却，per-source 配置 | `J/framework/observability/` |
| **dist-tag 快路径** | 分布统计单条 SQL 直查数仓（统计视图 join clip 元数据），护栏不满足回退 clipIds 交集 | DistributionServiceImpl.tagDistributionFast |

## 挖掘任务类

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **conditionSnapshot** | 任务固化的条件快照 JSON（collectTime/metadataFilter/tagFilter，不含 page/sort） | MiningTaskDO |
| **相对时间任务 / dailyRerun** | collectTime 为相对区间（如近 7 天）的任务每日 02:00 续跑，轮次+1 | MiningTaskDailyRerunJob |
| **轮次（round）** | 一次完整执行；mining_task_round 是统计权威源，任务表汇总只是冷存快照 | MiningTaskRoundDO |
| **链式驱动** | 派发首条 MQ 消息→消费一页→发续页消息自驱动，无需调度器逐页派发 | MiningTaskProducer.sendNextPage |
| **跨轮去重** | mining_task_result 唯一索引 (task_id,clip_no)；insertIgnoreReturning | MiningTaskResultMapper |
| **心跳看护** | 页级 heartbeatTime；stale-timeout 600000ms 超时回收 | guardStaleRounds、selectStaleRounds |
| **快捷条件（quick condition）** | 用户保存/共享的条件快照，USER/SHARED 可见性，软删除 | QuickConditionDO |

## Tagger 自动打标类

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **tagger（打标器）** | 一个自动打标能力（如 weather），taggerCode 业务唯一；绑定 pipelineId 才可上线 | TaggerDO |
| **ACTIVE 版本** | 同一 tagger 至多一个 ACTIVE 版本；登记默认 DEPRECATED，激活互斥 | TaggerVersionMapper |
| **scope（生效范围）** | sourceType（ALL 通配）+ effectiveFrom/To 时间窗，界定管哪段时间产生的 clip | TaggerScopeDO |
| **requirement（应打要求）** | resolve 判定 clip 命中哪些 (tagger,目标版本)；只读判定不产生缺口 | RequirementResolver、TaggerRequirementController |
| **gap（缺口）** | 应打未打（MISSING）/版本落后（STALE）/失败（FAILED）的待办索引；UK(clip_no,tagger_id)；派生可重建；闭环即删行 | TaggerClipTagGapDO |
| **gap.taskId 认领** | 单字段承担归属+认领互斥+失败归集：NULL=待处理，UPDATE SET task_id WHERE task_id IS NULL 原子 CAS | TaggerClipTagGapMapper.claim |
| **滞留行（stranded）** | 无主/失败归集的缺口行，仅滞留行可人工删除 | claimStrandedById/deleteStrandedById |
| **攒批窗口（N/T）** | 实时缺口攒够 N=5 或超时 T=1500s 触发派发；Redisson 窗口锁互斥「归入」与「关窗」 | TaggerAccumulateWindowLock、AccumulationTriggerScheduler |
| **REALTIME 实例行 / 作业行** | tagger_tagging_task 一张表两种行型：REALTIME 攒批实例 / BACKFILL/RETAG/RETRY 作业 | TaggerTaggingTaskDO L8-12 |
| **targetVersion 冻结** | 作业行声明版本落库不可改，不随 ACTIVE 漂移；版本落后触发批量终结（VERSION_SUPERSEDED） | TaggerJobLifecycleService |
| **dispatch batch / idempotencyKey** | 派发批次；task_id+触发窗口+序号确定性哈希防重复 run | TaggerDispatchBatchDO、IdempotencyKeyBuilder |
| **run_ref** | 批次:流水线 run=1:N 的登记；clipCount=预期入账总数；settleStatus PENDING/SETTLED | TaggerPipelineRunRefDO |
| **settle（结算）** | 回调收齐 clipCount 才结算 run→batch→task；超时巡检兜底置 TIMEOUT | settleIfComplete、RunTimeoutPatrolScheduler |
| **history（真相源）** | append-only，一行=一次执行入账；声明版本 vs actualCodeVersion 核对 | TaggerClipTagHistoryDO |
| **callback_record（全量事实）** | 到达即记（独立事务），不做入账过滤；与 history 互补；错误通知数据源 | TaggerCallbackRecordDO |
| **status 双维度（方案 D）** | 行内正交：达成态 achieved（单调不减，可由 history 重建）/ 尝试态 attempt（事件驱动，不可重建） | TaggerClipTagStatusDO L14-16 |
| **advanceAchieved** | 仅 SUCCESS 且版本更高才前进达成态 | TaggerClipTagStatusMapper.xml L33 |
| **手动结算三规则** | 规则1 DISPATCHED 同版本丢弃；规则2 版本≤achieved 丢弃；规则3 接受（BACKFILL/MANUAL history，仅 CLOSE 缺口） | settleManualAccepted L264-292 |
| **pending_event（隔离-重放）** | 本地未完成消费事件（等 run 关联/clip 落库），持久化后才 ACK；租约认领；超窗转手动结算；人工授权重放不刷新窗口 | TaggerPendingEventDO、TaggerPendingEventService |
| **backfill segment（分段续跑）** | 作业按稳定扫描键闭区间分段，段间串行；cursor 每页持久化只表示位置不当进度 | TaggerBackfillSegmentDO |
| **coverage stat（覆盖率快照）** | T+1 数仓完整快照（requiredN/achievedC/missingM/staleS，G=M+S=N−C）；completeFlag 把关；仅供展示不参与在线判定 | TaggerCoverageStatDO |
| **对账（reconcile）** | 候选逐项复核补入无主缺口；数仓五元组直推；圈选导入+扇出 BACKFILL | TaggerGapReconcileService |
| **错误通知分级** | PLATFORM（窗口失败≥10）/PERSISTENT（Redis 连续轮次≥5）/SUMMARY；任何失败都发，阈值仅升级文案 | TaggerErrorNoticeService.decideLevel |
| **GapAction** | 错误码附带处置：DELETE_IF_VERSION_MATCHED（版本达标视同覆盖删行）/ KEEP_AS_FAILED（保留记 FAILED） | TaggerErrorCodeEnum |
| **EMPTY_SESSION / ALREADY_TAGGED** | 平台回调特殊码，视同成功 | isPlatformSuccess/classify |

## 基础设施类

| 术语 | 定义 | 代码锚点 |
|---|---|---|
| **双数据源** | PG（Hikari+MP，事务）+ SelectDB（Druid+纯 MyBatis，MySQL 协议，只读）；框架自动装配显式排除 | DataSourceConfiguration/SelectDBConfiguration |
| **dws/ads/dwd** | 数仓分层库名占位符，XML 装载期替换；仅生产分库 | SelectDbSchemaProperties |
| **独立事务 Bean** | REQUIRES_NEW 独立 Bean 规避同类自调用 AOP 事务失效 | TaggerTaskStateTxService 等 |
| **降噪锁** | @Scheduled 的 Redisson tryLock 仅防多节点重复执行，正确性靠 DB CAS | ScheduledTaskLockAspect |
| **@RunOnEveryNode** | 跳过调度锁每节点执行（当前无使用者） | framework/scheduling |
| **CommonApi** | 框架 Feign 契约（OAuth2Token/Permission/Tenant/DictData/ApiErrorLog），目标 adc-portal | adc-framework-common jar |
| **RPC 免鉴权通道** | /rpc-api/mining/** 在 tenant+security 双放行 | yml L74、L92 |
| **@TenantIgnore** | 跳过租户改写（tag 域表无 tenant_id 列） | tag 域 6 DO |
| **@KeySequence** | PG 序列主键（IdType.INPUT，表 id 无 DEFAULT） | MybatisPlusConfiguration |