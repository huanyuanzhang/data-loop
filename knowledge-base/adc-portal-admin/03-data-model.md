# 03 — 数据模型（adc-portal-admin）

> 路径约定见 [AGENT.md](AGENT.md)。前端无 DB，模型 = TS 类型/接口 + Pinia state + wsCache 缓存结构；与后端 VO 一一对应处已标注。

## 1. 认证与用户

| 类型 | 位置 | 关键字段 | 对应后端 |
|---|---|---|---|
| `UserLoginVO` | `A/login/types.ts` | username/password/captchaVerification/socialType?/socialCode?/socialState? | POST /system/auth/login 入参 |
| `TokenType` | `A/login/types.ts` | id/accessToken/refreshToken/userId/userType/clientId/expiresTime | 登录/刷新返回 OAuth2 token |
| `UserVO`(登录域) | `A/login/types.ts` | id/username/nickname/deptId/email/mobile/sex/avatar/loginIp/loginDate | system 用户 |
| `UserInfoVO`(store) | `S/store/modules/user.ts` | permissions:Set\<string\>/roles:string[]/isSetUser/user:{id,avatar,nickname,deptId} | GET /system/auth/get-permission-info 的 {user,roles,permissions,menus} |
| `LoginFormType` | `S/utils/auth.ts` | tenantName/username/password(RSA 加密存储)/rememberMe | wsCache loginForm，30 天 |

缓存键（`S/hooks/web/useCache.ts` CACHE_KEY）：`user`、`roleRouters`(菜单树)、`tenantId`、`visitTenantId`、`unifiedLoginTenantId`、`loginForm`、`dictCache`、`isDark/lang/theme/layout`。token 键：`ACCESS_TOKEN`/`REFRESH_TOKEN`（wsCache 包装 `{c,e,v}`）。

## 2. 路由模型（`types/router.d.ts` 全局声明）

- `AppCustomRouteRecordRaw`（后端菜单原始形状）：`name/path/component(字符串路径,可带?query)/componentName/icon/redirect/parentId/visible/keepAlive/alwaysShow/children`。
- `AppRouteRecordRaw`（前端路由）：component 可为组件/懒加载函数；`meta: RouteMeta`。
- `RouteMeta` 扩展：hidden/alwaysShow/title/titleSuffix/icon/noCache/breadcrumb/affix/activeMenu/noTagsView/followAuth/canTo（+运行时 `query`）。
- 菜单→路由映射规则见 02 §2.2；`component='micro/MicroAppHost?appKey=xxx'` 表示微前端挂载点。

## 3. 标签树 / 版本（mining 域，`S/types/label/`）

### catalog.d.ts（对应 mining TagTree/TagCategory/TagDefinition VO）

| 类型 | 关键字段 |
|---|---|
| `TagTreeScope` | `'CURRENT_CHANGE' \| 'ACTIVE' \| 'VERSION'`（草稿/发布/指定版本） |
| `CatalogCategory` | parentCategoryCode(''=根)/categoryCode/categoryName/level/sortOrder/status/description/categoryPath/hasChildren/children?/tags? |
| `CatalogTag` | id/tagCode/tagName/categoryCode/valueType/valueUnit/status/description/tagPath/valueConfig/valueProgress? |
| `ValueType` | ENUM/NUMBER/STRING/BOOL；`TagValueConfig`=string[](枚举) 或 {min?,max?}(数值) |
| `TagValueProgress` | tagValue/isTagged/taggedClipCnt/taggedValuedClipCnt/taggedFrameCnt（published/progress 附带） |
| `PublishedTagTreeResponse` | versionCode/versionStatus?/editable?/totalCategories/totalTags/tree（current-change、published、progress 共用） |
| `TagTreeResponse` | tagTreeVersionCode/tagTreeVersionStatus/editable/total/categories（/nodes 分页响应） |
| `CategorySaveReq` / `TagSaveReq` | saveMode:'CREATE'\|'UPDATE'；标签 valueConfig 提交前 JSON.stringify（`A/label/catalog.ts` saveTag） |

### version.d.ts（对应 mining TagTreeVersion VO）

- `VersionStatus` 枚举：DRAFT=0 / PENDING=1 / PUBLISHED=2 / REJECTED=3 / DEPRECATED=4。
- `VersionVO`：versionCode/versionName/status/isActive/description/creator/createTime/reviewer/reviewTime/publishedTime/rejectReason/totalCategories/totalTags。
- `VersionReviewReq`：versionCode/approved/rejectReason?（通过/驳回同一接口）。
- `VersionDetail` = VersionVO + publishedDiff（`VersionPublishedDiff`：baseVersionCode/targetVersionCode + added/modified/removed 的 categories/tags；modified 项 {oldValue,newValue}）。
- ⚠️ `VersionDiff`（mock 形状）仅供 `getVersionDiff` Mock 使用，真实详情走 publishedDiff。

### labeling-result.d.ts

`LabelingResultVO`/`LabelingResultPageParams`（游标分页：cursor/direction/createTimeStart/End/tagCode/categoryCode/entityType/entityId/source→resultSource/tagValue/tagValueOperator）；响应 {list,hasNext,nextCursor,prevCursor}（`A/label/labeling-result/index.ts` 映射为 records）。

## 4. Clip 检索模型（`A/data/slice/index.ts`，对应 mining ClipQueryReqVO/RespVO）

| 类型 | 说明 |
|---|---|
| `ClipTimeRange` | {start?,end?}；挖掘任务相对模式另含 days |
| `ClipMetadataFilter` | clipNo/clipNos[]/vehicleIds/sourceTypes/sourceRefIds/pingcodes/qualityStatus/standardizationStatus/artifactTypes/cutSourceType/cutSourceIds/lifecycleStatus/labelingStatus/datasetStatus/taskTypeList |
| `ClipCondition` | categoryCode/tagPath/field/operator/value/valueType |
| `ClipConditionGroup` | logic(AND/OR)/joiner(组间)/conditions[]/children[]（递归协议，前端 TagFilter 组件序列化） |
| `ClipOperator` | EQ/IN/IN_ALL/NOT_IN/GT/LT/GTE/LTE/LIKE/BETWEEN/EXISTS/CONTAINS |
| `ClipQueryRequest` | collectTime+dataset?+metadataFilter?+tagFilter?+resultSources?+page+sort?+querySource?('DATASET'\|'EXPORT'\|'MINING_SEARCH') |
| `ClipPageRequest` | pageNum/pageSize/startClipId/endClipId/direction('NEXT'\|'PREV')——**游标分页** |
| `ClipVO` | clipId/clipNo/clipPath/vehicleId/startTime/endTime(ns)/durationSec/sourceType/tags/tagDetails/artifacts/qualityStatus/processStatus/labelingStatus/hasGT/gtProjectNames/labelStatus/datasetStatus/playbackUrl/lifecycleStatus/preheatStatus/gtPreheatStatus/itemStatus |
| `ClipQueryResponse` | queryId/clips/total/pageInfo(hasMore/hasPrev/firstClipId/lastClipId)/sourceExecutions(源级耗时/超时/错误)/errors/warnings/tagQuerySql/tagFrameRangeAvailable |
| `ClipDatasetScope` | datasetId/versionId/onlyVersionIncrement/versionReleaseTime/itemStatus/clipPreheatStatusList/gtPreheatStatusList |
| 枚举 | ClipSourceType=COLLECTION/TRIGGER/PINGCODE/MANUAL/MINING；QualityStatus=PASS/WARNING/FAIL/UNKNOWN；ProcessStatus=SEGMENTED/STANDARDIZING/STANDARDIZED/FAILED；LifecycleStatus=ACTIVE/ARCHIVED/DEPRECATED |
| 标签汇总 | `ClipTagSummaryResponse`/`ClipTagSummaryGroup`/`ClipTagSummarySegment`(levels/firstFrameTs/lastFrameTs/firstFrameNo/lastFrameNo)、`ClipTarget`/`ClipTargetTag`、`ClipTagFrameDetailResponse`、`ClipTagHitFrameRangeItem`(unitNo/scope EGO\|TARGET/targetId/首尾帧 ns 字符串) |
| 分布 | `ClipDistributionRequest`(distributionType TAG/TIME/QUALITY+bucketSpec)、`AllDistributionResponse`(tag/time/quality buckets+errors) |

另有 `SliceDataRespVO`/`VizDataItem`（切片数据，adc-data-management /data/slice/page）、`ClipRespVO`/`ClipArtifactGroupRespVO`/`ClipBagFileRefRespVO`（`A/data/clip/index.ts`，/data/clip/**）。

## 5. 挖掘任务 / 快捷条件（mining 域）

- `MiningTaskVO`（`A/data/mining/task/index.ts`）：id/taskNo/taskName/remark/dailyRerun/status/creator/totalHitCount/totalRounds/latestIncrementCount/lastError/conditionSnapshot(对象或 JSON 字符串)/rounds[]。
- `MiningTaskRoundVO`：roundNo/status/hitCount/incrementCount/pageCount/incrementPreview[]/startTime/endTime/errorMsg。
- `MiningTaskCreateReqVO`：name/remark/condition{collectTime(含 days),metadataFilter,tagFilter,resultSources}。
- `QuickConditionVO`/`QuickConditionSnapshot`（`A/data/mining/quickCondition.ts`）：name/conditionSnapshot/visibility('USER'|'SHARED')/userId；snapshot 兼容双重 JSON 编码（parseSnapshot 最多解 2 层）。

## 6. Tagger 家族（`A/data/tagger/index.ts`，对应 mining tagger* VO）

| 类型 | 关键字段 |
|---|---|
| `TaggerVO` | id/taggerCode/taggerName/status(ONLINE/OFFLINE)/versionId/versionNo/pipelineId/pipelineName/owner/description/tagCnt(值粒度关联行数) |
| `TaggerVersionVO` | id/taggerId/version/status(ACTIVE/DEPRECATED)/releaseNote/activatedAt/activatedBy |
| `TaggerScopeVO` | id/taggerId/sourceType/enabled/effectiveFrom/effectiveTo（适用来源） |
| `TaggerTagVO` / `TaggerTagSaveReqVO` | taggerCode/tagCode/tagValue 值粒度关联；批量保存幂等（已存在跳过、已删除复活） |
| `TaggerDetailVO` | 主档+versions+scopes+tags 聚合 |
| `TaggerCreateReqVO` | taggerCode/taggerName/owner/description/pipelineId/version?{version,releaseNote,activate}/scopes[]/tags[]（create/full 一次建全） |
| `TaggerBackfillTaskVO` | 补扫作业（BACKFILL/RETAG/RETRY），target_version 创建时冻结 |
| `ClipTagStatusVO` / `ClipTagDetailVO` | clip×tagger 达成态/尝试态 + history |
| 其他 | TaggerPendingEventVO(QUARANTINED 隔离事件)/TaggerCallbackRecordVO(FAILED 回调)/TaggerFailedGapRowVO(失败缺口)/TaggerGapReconcile*(对账导入) |

## 7. 数据集 / 标注 V2（摘要）

- `A/data/dataset/index.ts`：DatasetVO/版本/条目（join-candidates、batch-add-clips、tag-overview 等 30+ 接口）；`A/data/dataset/sync.ts` 副本同步任务。
- `A/data-label/*/index.ts`：project/requirement/batch/task/clip/provider（V2 标注，Result 包装不解包，见 `A/data-label/request.ts`）。
- `A/label/{project,task,dataset,provider,scene,delivery}.ts`：V1 标注 `/dl/**`。
- `A/data/label/index.ts`：`DataLabelProjectVO`（code 即 task_type）；常量 NO_LABEL_PROJECT_CODE='no_label'、FZ_QUICK_LABEL_PROJECT 兜底。

## 8. Pinia store 结构

| store | state | 备注 |
|---|---|---|
| `admin-user` | permissions:Set/roles/isSetUser/user | `S/store/modules/user.ts`；setUserInfoAction 缓存优先+后台刷新失败不阻塞 |
| `permission` | routers/addRouters/menuTabRouters | getters getAddRouters(拍平)/getIntegratedRouters(统一菜单)；persist:false |
| `app` | breadcrumb/collapse/uniqueOpened/hamburger/tagsView/logo/layout/isDark/mobile/footer/theme/sizeMap… | `S/store/modules/app.ts`，wsCache 持久化+THEME_PRESET_VERSION 迁移 |
| `dict` | dictMap:Map/isSetDict | sessionStorage dictCache 60s；getSimpleDictDataList 全量拉取 |
| `clipSearchPreset` | miningTaskId/miningTaskName/collectTime/metadataFilter/tagFilter/resultSources | persist:true；set/clear |
| `miningTaskPreset` | miningTaskId/miningTaskName/miningTaskNo/hitCount | persist:true；isPresetLocked getter |
| `datasetClipDraft` | clipNos[]/source('SEARCH'\|'VERSION_PANEL')/createdAt/version | 手动 sessionStorage，key=`dataset:create:draft:<tenant>:<user>`，TTL 30min，读取状态 ok/none/expired/stale/invalid |
| locale/lock/tagsView | 语言/锁屏/页签列表 | 模板通用 |

## 9. 与后端 VO 对应约定

- mining 域：前端类型字段与后端 `controller/vo` 驼峰一致（见 ../adc-data-mining/04-api.md）；分页响应两种形状并存——`{total,list}`（tag-tree/tags/page、tag-version/page）与 `{rows,total}`/`{list,pageNum,pageSize,total,totalPages}`（tagger normalizePage、miningTask）；游标分页 `{list,hasNext,nextCursor,prevCursor}`（tag-result、clips/query pageInfo）。
- system/infra 域：yudao CommonResult `{code,data,msg}`，request 层解包后业务只见 data；code 0/200 均视为成功。
- 时间：后端可能返回 number(ms) 或 string；帧时间戳为**纳秒字符串**（防 JS 精度丢失，ClipTagSummarySegment/ClipTarget 注释明确）。