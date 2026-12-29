# 04 — API 清单（adc-data-mining）

> 路径约定见 [AGENT.md](AGENT.md)。
> 管理端实际 URL = `/admin-api/mining` + 下表路径（`R/application.yml` L69-70）；RPC = `/rpc-api/mining`（内网免鉴权）。
> 出参统一 `CommonResult<T>`；业务错误一律 HTTP 200 + error(code,msg)，例外：CLIP_NOT_FOUND / SHARE_CONDITION_NOT_FOUND 对外码 404。
> 共 **24 个 Controller、92 个管理端点 + 5 个 RPC 端点**。

## 1. Clip 查询与详情

### ClipQueryController（`J/controller/admin/ClipQueryController.java`，`/clips`，无权限注解）

| 方法+路径 | 入参 | 出参 | 用途 |
|---|---|---|---|
| POST /clips/query | ClipQueryReqVO | ClipQueryRespVO | Clip 分页查询（双源引擎） |
| POST /clips/statistics | ClipQueryConditionReqVO | ClipStatisticsRespVO | 命中计数 |
| POST /clips/clipNoList | ClipQueryConditionReqVO | ClipNoListRespVO | 编号全量不分页，达上限（10000）即停不报错 |
| POST /clips/tagHitFrameRange | TagFrameRangeReqVO | List\<TagFrameRangeRespVO\> | 标签条件命中首尾帧（单 clip），熔断/超时不降级直接报错 |

### ClipDetailController（`J/controller/admin/ClipDetailController.java`，`/clips`；Clip 不存在抛 404）

| 方法+路径 | 入参 | 出参 | 用途 |
|---|---|---|---|
| GET /clips/getOne/byNo | clipNo | ClipRespVO | Clip 详情 |
| GET /clips/tagSummary/byNo | clipNo | ClipTagSummaryRespVO | 标签汇总 (tagCode,tagValue,resultSource) 分组×首尾帧 |
| GET /clips/tagSummary/byFullGroupKey | clipNo | ClipTagSummaryFullGroupRespVO | 完整分组键（+targetId）汇总，分组直接来自 PG infra_tag_result |
| GET /clips/tagSummary/quality/byNo | clipNo | ClipTagSummaryRespVO | 质量标签汇总（默认 cate_clip_metric 目录，所有类型展示值） |
| GET /clips/tagSummary/batchByNo | clipNos（逗号分隔≤50） | List\<ClipTagSummaryRespVO\> | 批量汇总，不存在编号跳过 |
| GET /clips/tagSummary/frames | clipNo, level(CLIP/FRAME), tagCode, tagValue?, resultSource, firstFrameNo, lastFrameNo | ClipTagFramesRespVO | 段内真实命中帧明细 |
| GET /clips/tagSummary/targets | clipNo | ClipTargetListRespVO | 目标物列表（target×标签×首尾帧） |
| GET /clips/tagSummary/targetFrames | clipNo, targetId | ClipTargetFramesRespVO | 单目标物按帧分段标签 |
| POST /clips/tagResults/by/clipNos/tagCode | ClipTagResultQueryReqVO | List\<ClipTagResultsRespVO\> | 批量明细行（≤500 clip × ≤100 组合，纳秒归一+对齐帧吸附） |

### DistributionController（`J/controller/admin/DistributionController.java`，`/clips/distribution`）

POST /tags → TagDistributionRespVO；POST /time → TimeDistributionRespVO；POST /quality → QualityDistributionRespVO；POST /all → AllDistributionRespVO。入参均 DistributionReqVO。/all 走直查快路径+交集回退；单分布端点固定走交集路径。

## 2. 挖掘任务与条件

### MiningTaskController（`J/controller/admin/MiningTaskController.java`，`/miningTask`）

| 方法+路径 | 入参 | 出参 | 用途 |
|---|---|---|---|
| POST /miningTask/create | MiningTaskCreateReqVO | MiningTaskDetailRespVO | 创建（确定性预检，status=PENDING） |
| GET /miningTask/get/detail | id | MiningTaskDetailRespVO | 详情+条件快照+最近 N 轮 |
| GET /miningTask/page | status?, keyword?, creator?, pageNum=1, pageSize=20 | MiningTaskListRespVO | 分页列表 |
| POST /miningTask/rerun | id | MiningTaskRespVO | 重跑 CAS，排队/执行中返回 30001 |
| GET /miningTask/get/latestRound | id, roundNo? | MiningTaskLatestRoundRespVO | 轮次信息，超范围 30005 |
| GET /miningTask/get/clips | id, roundNo?, pageNum, pageSize | MiningTaskClipPageRespVO | 结果 clipNo 分页（roundNo=截止该轮累计去重） |

### QuickConditionController（`/quick/conditions`）

GET /getList → List\<QuickConditionRespVO\>（自己的+SHARED，更新时间倒序）；POST /save（QuickConditionSaveReqVO）→ Long；DELETE /delete/{id} → Boolean（软删除仅创建者可删）。

### ShareConditionController（`/conditions/share`，预留）

POST ""（ShareConditionReqVO）→ Map\<String,String\> 创建短链；GET /{shareId} → ShareConditionReqVO（不存在 404）。

## 3. 标签管理（tag 子包，权限注解最完整）

### TagCategoryController（`J/controller/admin/tag/TagCategoryController.java`，`/tag-category`）

| 端点 | 入参 | 出参 | 权限 |
|---|---|---|---|
| POST /save | TagCategorySaveReqVO | String(categoryCode) | `mining:tag-category:save` |
| POST /change-status | TagCategoryStatusReqVO | Boolean | `mining:tag-category:change-status` |
| POST /delete | categoryCode(RequestParam) | Boolean | `mining:tag-category:delete` |

### TagDefinitionController（`/tag-definition`）

POST /save（TagDefinitionSaveReqVO）→ String，权限 `mining:tag-definition:save`；POST /delete（tagCode）→ Boolean，权限 `mining:tag-definition:delete`。均作用于草稿版本。

### TagTreeController（`/tag-tree`）

| 端点 | 入参 | 出参 | 权限 |
|---|---|---|---|
| GET /published | 无 | TagTreeRespVO | **@PermitAll + @TenantIgnore** |
| GET /published/progress | 无 | TagTreeRespVO（带打标进度） | @PermitAll + @TenantIgnore |
| GET /current-change | 无 | TagTreeCurrentChangeRespVO（无草稿返回虚拟草稿） | `mining:tag-tree:nodes` |
| POST /nodes | TagTreeNodeQueryReqVO | TagTreeNodeListRespVO | `mining:tag-tree:nodes` |
| POST /tags/page | TagTreeTagPageReqVO | PageResult\<TagTreeTagRespVO\> | `mining:tag-tree:tags:page` |

### TagVersionController（`/tag-version`）

| 端点 | 入参 | 出参 | 权限 |
|---|---|---|---|
| POST /submit-review | versionCode | Boolean | `mining:tag-version:submit` |
| POST /review | TagVersionReviewReqVO | Boolean | `mining:tag-version:review` |
| **PUT** /abandon | versionCode | Boolean | `mining:tag-version:delete` |
| POST /rollback | TagVersionRollbackReqVO | TagVersionRespVO | `mining:tag-version:rollback` |
| GET /detail | versionCode | TagVersionDetailRespVO（含发布差异） | `mining:tag-version:detail` |
| POST /page | TagVersionPageReqVO | PageResult\<TagVersionRespVO\> | `mining:tag-version:query` |

### TagResultController（`/tag-result`）

| 端点 | 入参 | 出参 | 权限 |
|---|---|---|---|
| POST /create | TagResultBatchSaveReqVO | Void | **@PermitAll + @TenantIgnore**（供内部/外部链路写入） |
| POST /page | TagResultPageReqVO | TagResultPageRespVO | `mining:tag-result:query`（游标翻页） |
| GET /result-source/list | 无 | List\<TagResultSourceSimpleRespVO\> | `mining:tag-result:query` |

### TagModifyRecordController（`/tag-modify`，提交-确认两段式；**权限点本期暂不挂接，仅 TODO 注释**）

| 端点 | 入参 | 出参 | 用途 |
|---|---|---|---|
| POST /submit | TagModifySubmitReqVO | List\<TagModifyRecordRespVO\> | 批量提交，单事务任一失败整批回滚 |
| GET /page | TagModifyPageReqVO | PageResult\<TagModifyRecordRespVO\> | 待确认列表与修改历史共用（clipNo 必填） |
| POST /confirm | id(RequestParam) | TagModifyRecordRespVO | 单条确认写回结果表 |
| POST /confirm/batch | TagModifyConfirmBatchReqVO | TagModifyConfirmBatchRespVO | 批量确认，逐条独立事务返回成功/失败明细 |

## 4. Tagger 自动打标（12 Controller，均无 @PreAuthorize）

### TaggerController（`/tagger`）

POST /create/full（TaggerFullCreateReqVO→TaggerDetailRespVO，一站式单事务建档）；POST /update（TaggerUpdateReqVO→Boolean）；POST /bind（id, pipelineId?→Boolean，空=解绑）；POST /online（id→Boolean，需 ACTIVE 版本+已绑流水线）；POST /offline（id→Boolean）；GET /get（id→TaggerRespVO）；GET /get/detail（id→TaggerDetailRespVO）；GET /page（keyword?, status?逗号分隔, tagCode?, tagValue?, pageNum, pageSize→TaggerPageRespVO，标签反查）；GET /pipeline/metadata（→TaggerPipelineMetadataRespVO，流水线字典+来源类型枚举首位 ALL）。

### TaggerTagController（`/taggerTag`）

GET /list（taggerCode→List\<TaggerTagRespVO\>，值粒度）；GET /tagged-tags（→List\<TaggerTagValueTreeNodeRespVO\>，**@PermitAll+@TenantIgnore**）；GET /untagged-tags（同上）；POST /save（TaggerTagSaveReqVO→TaggerTagSaveRespVO，整批校验整批生效、复活复用）；POST /delete（id→Boolean，逻辑删除，不存在 31008）；POST /deleteByTag（taggerCode, tagCode→Integer 删除行数）。

### TaggerVersionController（`/taggerVersion`）

POST /register（TaggerVersionRegisterReqVO→Long，默认 DEPRECATED）；POST /activate（id→Boolean，旧 ACTIVE 自动废弃）；GET /list（taggerId→List\<TaggerVersionRespVO\>）；GET /get/active（taggerId→TaggerVersionRespVO）。

### TaggerScopeController（`/taggerScope`）

POST /save（TaggerScopeSaveReqVO→Long，upsert）；POST /delete（id→Boolean）；GET /list（taggerId→List\<TaggerScopeRespVO\>）。

### TaggerBackfillTaskController（`/taggerBackfillTask`）

POST /create（TaggerBackfillTaskCreateReqVO→Long，target_version 取当前 ACTIVE 冻结分母）；POST /pause（id→Boolean，RUNNING→PAUSED 仅停新发起）；POST /resume（id→Boolean，版本落后触发批量终结）；POST /close（id, receiveTaskId?→Boolean，PAUSED→CLOSED 不可逆+定向移交）；GET /detail（id→TaggerBackfillTaskRespVO 含分段）；GET /page（status?, taggerId?, targetVersion?, taskType?, pageNum, pageSize→TaggerBackfillTaskPageRespVO，仅作业行）；GET /progress（id→TaggerBackfillProgressRespVO）。

### TaggerClipController（`/taggerClip`）

GET /status/page（clipNo?, taggerId?, attemptStatus?, pageNum, pageSize→TaggerClipStatusPageRespVO，三表联查）；GET /get/detail（clipNo, historyLimit=50→TaggerClipDetailRespVO，覆盖视图+历史）；POST /replayClipCreated（clipNo→Boolean，事件丢失人工兜底幂等）；**POST /callBack**（PipelineCallbackMessage→void，平台流水线回调 HTTP 入口）。

### TaggerCoverageController（`/taggerCoverage`）

POST /import（TaggerCoverageImportReqVO→Integer，数仓 T+1 快照 completeFlag 把关）；GET /detail（taggerId→TaggerCoverageRespVO，最新完整快照 C/N）。

### TaggerFailedGapController（`/taggerFailedGap`）

GET /page（taggerCode?, clipNo?, targetVersion?, attemptStatus?, errorCode?, pageNum, pageSize→TaggerFailedGapPageRespVO）；POST /delete（TaggerFailedGapDeleteReqVO→Integer，仅滞留行可删）；POST /retry（TaggerFailedGapRetryReqVO→Long 任务 ID，版本落后行直接删行等数仓重刷、全落后时 data=null）。

### TaggerGapReconcileController（`/taggerGapReconcile`）

POST /import（TaggerGapReconcileReqVO→TaggerGapReconcileRespVO，候选逐项复核补入无主缺口）；POST /importWarehouse（TaggerWarehouseGapImportReqVO→TaggerGapReconcileRespVO，数仓五元组直推+可选 cleanupObsolete）；POST /importByCondition/preview（TaggerGapImportFilterReqVO→TaggerGapImportPreviewRespVO，无副作用计数超限禁导）；POST /importByCondition（TaggerGapConditionImportReqVO→TaggerGapConditionImportRespVO，圈选导入+扇出 BACKFILL 作业）。

### TaggerCallbackRecordController（`/taggerCallbackRecord`）

GET /page（taggerCode?, clipNo?, errorMessage?前缀, pageNum, pageSize→TaggerCallbackRecordPageRespVO，仅 FAILED id 倒序）。

### TaggerPendingEventController（`/taggerPendingEvent`）

GET /quarantined/list（limit=100→List\<TaggerPendingEventRespVO\>）；POST /replay（id→Boolean，隔离事件重置 WAITING 授权重放）。

### TaggerRequirementController（`/taggerRequirement`）

GET /resolve（clipNo→RequirementResolveRespVO，只读判定命中 (tagger,目标版本)+未命中原因，不产生缺口）。

## 5. 核心 VO 字段结构

### 标签修改族（`J/controller/vo/tag/`）

- **TagModifySubmitReqVO**：`records: List<TagModifySubmitItemVO>` @NotEmpty @Valid。
- **TagModifySubmitItemVO**：clipNo*、tagCode*、tagValue（CREATE/UPDATE 必填）、tagValueNum?、tagValueOld（UPDATE/DELETE 必传，ENUM 非空白、NUMBER/BOOL 允许空串）、valueType*（ENUM/NUMBER/BOOL）、**startTime/endTime 纳秒字符串**（防 JS 精度丢失）、targetId?、operationType*（1/2/3）、remark?。
- **TagModifyConfirmBatchReqVO**：`ids: List<Long>` @NotEmpty；前端须先拉该 clip 全部待确认 id（非仅当前页）。
- **TagModifyConfirmBatchRespVO**：successList: List\<TagModifyRecordRespVO\> + failureList: List\<TagModifyConfirmFailureVO\>。
- **TagModifyConfirmFailureVO**：id / tagCode（记录不存在时 null）/ tagValue（DELETE 或不存在时 null）/ reason。
- **TagModifyRecordRespVO**：id/clipNo/tagCode/tagName/tagValue/tagValueOld/valueType/startTime/endTime（纳秒字符串）/targetId/operationType/recordStatus/operatorName/updaterName/remark/createTime（yyyy-MM-dd HH:mm:ss）。
- **TagModifyPageReqVO**：extends PageParam；clipNo* + recordStatus? + operationType?。

### 标签结果族

- **TagResultSaveReqVO**：id?（修改必填）/entityType*/entityId*/entityVin*（≤128）/targetId?/tagCode*/tagValue*/confidence(0~1)/startTime/endTime(Long)/source/sourceId/sourceExt/resultSource（≤64）/**taggerKey**（≤64，空白拒绝）/tagTreeVersion?（≤32，不传回退当前上线版本）/creator?/updater?。BatchSaveReqVO 即 `results: List<TagResultSaveReqVO>`。
- **TagResultPageReqVO**：pageSize*（1~200）、cursor?、direction?（NEXT/PREV）、entityType/entityId/resultSource 精确匹配（**不支持模糊，两亿行防索引失效**）、createTimeStart*/createTimeEnd*（必填，跨度≤1 年）。
- **TagResultPageRespVO**：list + hasNext + nextCursor + prevCursor（**无 total**）。
- **TagResultRespVO**：SaveReqVO 基础上增 tagName/valueType/valueUnit/tagValueNum/status/审计字段。

### 标签汇总族（`J/controller/vo/clip/`）

- **ClipTagSummaryRespVO**：clipNo / frameCount（对齐帧总数）/ truncated（每分组 300 段、单 clip 5000 段截断）/ groups[]；TagGroupVO：tagCode/tagName/tagPath/categoryNamePath/valueType/tagValue（通用接口 NUMBER/BOOL/JSON 恒 null，质量接口全展示）/resultSource/level（CLIP/FRAME，可 null）/segments[]；TagSegmentVO：firstFrameTs/lastFrameTs（纳秒字符串）/firstFrameNo/lastFrameNo（从 1 起）。
- **ClipTagSummaryFullGroupRespVO**：同上，TagGroupVO 多 **targetId**（clip 级无目标为 null 省略），同键内 CLIP 层在前。
- **ClipTagResultQueryReqVO**：clipNos*（≤500）+ 旧单组合 tagCode/tagValue + tagCodeValues: List\<TagCodeValue\>（合并去重≤100，组合间 OR、组合内值可空）。

### 标签树族

- **TagTreeRespVO**：versionCode/totalCategories/totalTags/tree: List\<TagTreeNodeRespVO\>。
- **TagTreeNodeRespVO**：parentCategoryCode/categoryCode/categoryName/level/categoryPath/sortOrder/description/status/审计四字段/**children 与 tags 互斥**（目录要么挂子目录要么挂标签，错误码 30104/30105）。

## 6. RPC 端点（api 模块对外 Feign 契约）

服务名 `adc-data-mining`（`A/enums/ApiConstants.java` L13），前缀 `/rpc-api/mining`（L19）。消费方式：引 Nexus jar `com.deepway.adc.datamini:adc-data-mining-api` → 启用 Feign → Nacos 服务发现调用。

### TagResultApi（`A/api/tag/TagResultApi.java`；实现 `J/api/tag/TagResultApiImpl.java`）

| 端点 | 入参 DTO | 出参 | 用途 |
|---|---|---|---|
| POST /rpc-api/mining/tag-result/create | TagResultBatchSaveReqDTO | Boolean | 批量写入标签结果 |
| POST /rpc-api/mining/tag-result/delete-by-entity | TagResultDeleteByEntityReqDTO（entityType*+entityId*+source*） | Integer | 按实体身份删除指定来源结果（CLIP 重匹配先删 DC_MANUAL 旧结果） |
| POST /rpc-api/mining/tag-result/list-by-entity | TagResultListByEntityReqDTO（entityType*+entityId*+source?+resultSources?≤8+createTimeStart*/End*，@AssertTrue 跨度≤1 年） | List\<TagResultRespDTO\> | 按实体身份查询（分区裁剪必填时间窗） |

### TagTreeApi（`A/api/tag/TagTreeApi.java`；实现 `J/api/tag/TagTreeApiImpl.java`）

| 端点 | 入参 | 出参 | 用途 |
|---|---|---|---|
| GET /rpc-api/mining/tag-tree/list-descendant-tag-codes | categoryCode | List\<String\> | 目录子孙标签编码展开（category_path 前缀匹配） |
| GET /rpc-api/mining/tag-tree/published | 无 | TagTreeRespDTO | 全量当前上线标签树 |

共享枚举 `A/enums/TagResultSourceEnum.java` 放 api 模块供外部写入方复用同一取值。

## 7. 权限现状小结

| 域 | 权限注解 |
|---|---|
| tag 子包 6 Controller | @PreAuthorize 完整（mining:tag-*:*） |
| TagModifyRecordController | 权限点已规划（mining:tag-modify:create/query/confirm）但 TODO 暂缓 |
| Tagger 域 12 Controller | 无方法级权限注解 |
| Clip 查询/详情/分布/挖掘/快捷条件 | 无方法级权限注解 |
| @PermitAll 端点 | /tag-tree/published(/progress)、/tag-result/create、/taggerTag/tagged-tags、/taggerTag/untagged-tags（均 +@TenantIgnore） |