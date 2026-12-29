# 05 — 核心业务流（adc-portal-admin）

> 路径约定见 [AGENT.md](AGENT.md)。每条流：入口 → 函数级调用链 → mermaid 时序图 → 数据去向。行号为勘探快照，定位以函数名为准。后端内部逻辑见 ../adc-data-mining/05-business-flows.md。

## 流 1：登录鉴权（账密 + 验证码 + 钉钉/ihome 统一登录）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant LF as LoginForm.vue
    participant V as Verifition 验证码
    participant API as A/login/index.ts
    participant BE as adc-portal /system/auth
    participant AU as utils/auth.ts
    participant CB as OpenLoginCallback.vue
    U->>LF: 输入租户/账号/密码 → getCode()
    alt captchaEnable=true
        LF->>V: verify.show() 滑块
        V->>BE: POST /system/captcha/get + /check
        V-->>LF: @success handleLogin({captchaVerification})
    else 关闭验证码
        LF->>LF: handleLogin({})
    end
    LF->>LF: getTenantId() 按租户名 setTenantId
    LF->>API: login(loginForm) POST /system/auth/login (isEncrypt:false)
    API->>BE: 认证
    BE-->>LF: TokenType{accessToken,refreshToken}
    LF->>AU: setToken() → wsCache + 父域 Cookie
    LF->>LF: rememberMe→setLoginForm(RSA 加密) / push(redirect)
    Note over U,CB: 统一登录分支
    U->>LF: doSocialLogin()/doIhomeLogin()
    LF->>CB: 钉钉 oauth2 → ihome /open/login → 回调 /open-login-callback?dw-open-token=…
    CB->>CB: handleCallbackLogin 清旧会话(removeToken/deleteUserCache/resetState)
    CB->>CB: prepareTenantSelection 域名租户/记忆租户/手选
    CB->>API: socialLogin('50', openToken, 'open-login')
    API->>BE: POST /system/auth/social-login (isToken:false)
    BE-->>CB: TokenType → setToken → replace(redirect)
```

### 调用链（`V/Login/components/LoginForm.vue`）

1. `getCode()`(L186)：`VITE_APP_CAPTCHA_ENABLE=false` 直接 `handleLogin({})`；否则 `verify.value.show()`（`S/components/Verifition`，`A/login` getCode/reqCheck → `/system/captcha/get|check`），成功回调 handleLogin。
2. `handleLogin(params)`(L247)：`getTenantId()`（tenantOptions 按名找 id → `authUtil.setTenantId`，写 wsCache+TENANT_ID Cookie）→ `validForm()` → `LoginApi.login({...loginForm, captchaVerification})` → `authUtil.setToken(res)`（`S/utils/auth.ts` setToken：wsCache ACCESS_TOKEN/REFRESH_TOKEN + `setTokenToCookie` domain=.deepway-inc.com）→ rememberMe 分支 setLoginForm（password 经 `S/utils/jsencrypt.ts` RSA 加密，30 天）→ redirect：含 `sso` 原地重载；外部 http URL 追加 accessToken/tenantId/refreshToken 跳转；否则 `push(redirect || '/')`。
3. 租户初始化 `onMounted`(L376)：`fetchTenantList()`（`A/system/tenant` getTenantList）→ `getLoginFormCache()` → `getTenantByWebsite(location.host)`（GET `/system/tenant/get-by-website`）→ 不在列表默认选第一个。
4. 统一登录：`doSocialLogin()`(L300) 拼钉钉 `login.dingtalk.com/oauth2/auth`（client_id=`<DINGTALK_CLIENT_ID>`）→ redirect_uri=ihome `/open/login`（appCode/poolCode=`<占位>`）→ 回门户 `/open-login-callback`；`doIhomeLogin()`(L340) 直跳 ihome。
5. 回调（`V/Login/OpenLoginCallback.vue`）：`handleCallbackLogin`(L202) 防重入 → `getUnifiedToken()`（query/hash 依次找 dw-open-token/token/accessToken）→ 清旧会话 → `prepareTenantSelection`(L157)：域名租户命中直接 `completeLogin`；记忆租户（`getUnifiedLoginTenantId`）命中直接进；否则展示选租户面板 → `confirmTenantLogin`(L147) setTenantId+setUnifiedLoginTenantId → `completeLogin`(L100)：**先从 URL 移除 token 防重复消费** → `LoginApi.socialLogin('50', openToken, 'open-login')` → setToken → replace(redirect)。
6. 守卫配合：`S/permission.ts` 对 `/open-login-callback` 无条件放行（L69），避免旧 token 的用户初始化拦截换会话。

**数据去向**：wsCache(localStorage) + 父域 Cookie；后续导航触发流 2。

## 流 2：会话初始化与动态路由（每次冷进入）

### 时序图

```mermaid
sequenceDiagram
    participant G as permission.ts beforeEach
    participant D as dictStore
    participant U as userStore
    participant P as permissionStore
    participant H as routerHelper
    participant R as vue-router
    G->>G: getAccessToken()? → syncSharedCookies()
    G->>D: setDictMap() 异步(sessionStorage 60s 缓存)
    G->>U: setUserInfoAction()
    U->>U: wsCache(USER) 缓存优先
    U->>U: getInfo() GET /system/auth/get-permission-info
    U->>U: permissions=Set / roles / user / wsCache(USER,ROLE_ROUTERS=menus)
    G->>P: generateRoutes()
    P->>P: filterExcludedRoutes(roleRouters)
    P->>H: generateRoute(menus,true) 精确匹配 views 组件
    P-->>G: addRouters(+404 兜底) / routers(remaining+动态)
    G->>R: addRoute(逐条) → next(redirect 带参重放)
    R-->>G: 渲染 MicroLayout → getIntegratedRouters 菜单
```

### 调用链

1. `S/permission.ts` beforeEach(L65)：无 token → 白名单或 `/login?redirect=`；有 token 且 `!userStore.getIsSetUser` → `registerFaIcons()` 并行 + `isRelogin.show=true` 抑制刷新弹窗 → `await userStore.setUserInfoAction()`。
2. `S/store/modules/user.ts` setUserInfoAction(L77)：无 token 直接 resetState 返回 null；缓存命中仍后台 `getInfo()` 刷新（失败静默用缓存，保证能进系统）；无缓存且请求失败 → deleteUserCache+removeToken+resetState → 守卫跳登录。成功写 `wsCache(USER)` 与 `wsCache(ROLE_ROUTERS=menus)`。
3. `S/store/modules/permission.ts` generateRoutes(L231)：读 roleRouters → `filterExcludedRoutes`（EXCLUDED_ROUTE_PATHS 12 个 yudao 残留前缀 + DISABLED_DYNAMIC_ROUTE_COMPONENTS=['trigger/version-management/index']）→ `generateRoute(res,true)` → addRouters 追加 404；routers=remaining+routerMap。
4. `generateRoute`（`S/utils/routerHelper.ts` L79）细节见 02 §2.2（根级补斜杠/同名折叠/component?query/精确匹配）。
5. 守卫 `permissionStore.getAddRouters`（flatMultiLevelRoutes 拍平）逐条 `router.addRoute` → `parseURL(redirect)` 还原 query → `next({...to,replace:true})` 重放。
6. 登出：`userStore.loginOut()`(L127) → `A/login` loginOut（POST /system/auth/logout）→ removeToken（wsCache+4 Cookie）→ `deleteUserCache()`（USER/ROLE_ROUTERS/VisitTenantId + `datasetClipDraft.clearAllOwners()` 防串号）→ resetState。

## 流 3：标签目录管理 / 标签树编辑（label/catalog）

### 时序图

```mermaid
sequenceDiagram
    participant P as catalog/index.vue
    participant C as useCatalogData.ts
    participant API as A/label/catalog.ts
    participant BE as adc-data-mining /mining
    P->>C: load(scope) 默认 ACTIVE
    alt ACTIVE
        C->>API: getPublishedTagTreeProgress() GET /tag-tree/published/progress (silent)
        API->>BE: 全量树+值进度
        Note over C: 空树/失败→getPublishedTagTree→仍失败→loadFromNodeApi
    else CURRENT_CHANGE
        C->>API: getCurrentChangeTagTree() 裸 axios GET /tag-tree/current-change
        Note over C: 401/失败只 warn→回退 /nodes 递归
    else VERSION
        C->>API: getCategoryTreeWithVersion() POST /tag-tree/nodes
    end
    C-->>P: roots/editable/versionCode
    P->>API: saveCategory/saveTag (saveMode CREATE|UPDATE)
    API->>BE: POST /tag-category/save | /tag-definition/save
    P->>C: reloadCategoryBranch / reloadTagNode
    alt scope=ACTIVE
        C->>API: 重新拉 progress 全量树→只替换目标节点(保进度)
    else 草稿
        C->>API: /nodes 祖父层取元信息→重建该支 / /tags/page 定向刷标签
    end
```

### 调用链

1. 入口 `V/label/catalog/index.vue`：scope 单选（草稿 CURRENT_CHANGE / 发布 ACTIVE，L31）→ `handleScopeChange`(L352) → `load(scope)`；`onMounted` 默认 ACTIVE(L343)。
2. `V/label/catalog/composables/useCatalogData.ts` `load`(L558)：loadSequence 防竞速；ACTIVE→`loadActiveCatalog`(L494) **三级回退**：published/progress（含 valueProgress）→ published（silent）→ `loadFromNodeApi('ACTIVE')`；CURRENT_CHANGE→`loadCurrentChangeCatalog`(L526)：current-change 整树（**裸 axios**，`A/label/catalog.ts` L81，绕开统一 401 刷新，失败只 console.warn）→ 回退 /nodes；VERSION→/nodes。
3. 递归取数：`fetchNodePage`(L353)（POST /mining/tag-tree/nodes，pageSize=200 上限，循环翻页 MAX_PAGE_COUNT=500）→ `buildCatalogNode`(L408)（子目录递归 + `fetchAllTags`(L386) POST /tags/page 翻页取全）；并发闸 `withRequestSlot`(L54) MAX_CONCURRENT_REQUESTS=6、mapWithConcurrency FETCH_CONCURRENCY=4。
4. 行模型 `toCatalogTagRow`(L173)：valueConfig 归一化（ENUM 数组/NUMBER {min,max}）、valueProgress→值 chip（绿=已打标）。
5. 写操作（index.vue）：`handleSaveCategory`(L402 saveCategory) / `handleDeleteCategory`(L447 ElMessageBox 确认→deleteCategory) / 状态切换(L437 updateCategoryStatus 1启用2下线) / `handleSaveTag`(L478 saveTag，valueConfig JSON.stringify) / `handleDeleteTag`(L494 deleteTag)。入参 saveMode CREATE/UPDATE（`S/types/label/catalog.d.ts`）。
6. 局部刷新：`reloadCategoryBranch`(L627)——ACTIVE 走 `refreshActiveNode`(L588) 重拉 progress 全量树后**只替换目标节点**（/tags/page 不带进度，直接重建会丢进度）；草稿走祖父层 /nodes 取最新元信息（hasChildren 可能变化）→ buildCatalogNode 重建该支，定位失败整树兜底。`reloadTagNode`(L674)：ACTIVE 同上；草稿 fetchAllTags 定向刷。
7. `editable` 门控：取数完成前按只读（L546），响应 editable=false 隐藏写按钮。

**数据去向**：mining 草稿表（infra_tag_* 版本化，见 mining 知识库流 1）；前端仅局部替换 roots，不整页刷新。

## 流 4：标签树版本审核 / 发布 / 回滚（label/version）

### 时序图

```mermaid
sequenceDiagram
    participant P as version/index.vue
    participant API as A/label/version/index.ts
    participant BE as adc-data-mining /mining/tag-version
    P->>API: getVersionPage() POST /page
    BE-->>P: {total,list}→records 映射
    P->>API: submitReview(versionCode) POST /submit-review
    P->>API: getVersionDetail(versionCode) GET /detail(publishedDiff)
    P->>API: reviewVersion({versionCode,approved:true,rejectReason:''}) POST /review
    BE->>BE: 发布 diff 落库+isActive 切换(后端事务)
    P->>API: deprecateVersion PUT /abandon | requestOffline POST /request-offline
    P->>API: rollbackVersion({targetVersionCode}) POST /rollback
```

### 调用链（`V/label/version/index.vue`）

1. 列表：`load`(L246 getVersionPage) → POST `/mining/tag-version/page`（pageNo/pageSize/versionCode/versionName/status/isActive）→ `{records,total}`；`handleQuery`(L254) 重置页码。
2. 提交审核：`handleSubmitReview`(L269) → `submitReview(row.versionCode)`（POST params versionCode）→ 刷新。状态门控：status=0 草稿才显示。
3. 审核：`handleApprove`(L279)/`handleReject`(L283) 打开 `VersionDetailDialog`（`components/VersionDetailDialog.vue`，getVersionDetail GET /detail 展示 publishedDiff）→ `handleDialogApprove`(L288) `reviewVersion({versionCode,approved:true,rejectReason:''})`；`handleDialogReject`(L301) 必填原因 → approved:false。status=1 待审核才显示。
4. 废弃：`handleDeprecate`(L337) → `deprecateVersion`（**PUT** /abandon params versionCode）。
5. 申请下线：`handleRequestOffline`(L362) → `requestOffline`（POST /request-offline，当前生效版本）。
6. 回滚：`handleRollback`(L348) → `rollbackVersion({targetVersionCode})`（POST /rollback，后端以历史快照新建草稿，不直接改上线版本）。
7. 查看树：`handleViewTree`(L379) → `VersionTreeDialog`（scope=VERSION + versionCode 走 catalog /nodes）。
8. ⚠️ Mock 边界：`createVersion/updateVersion/getVersionDiff`（`A/label/version/index.ts` L103/126/194）为前端内存 Mock，页面新建/编辑/diff 旧入口未接后端；真实差异数据走 getVersionDetail.publishedDiff。

**状态机**（`S/types/label/version.d.ts` VersionStatus）：0 DRAFT → 1 PENDING → 2 PUBLISHED(isActive=1) / 3 REJECTED；4 DEPRECATED；后端流转事务与锁见 mining 知识库流 1。

## 流 5：Clip 检索 / 详情 / 圈选数据集 / 挖掘任务（data/mining/search）

### 时序图

```mermaid
sequenceDiagram
    participant P as DataSearchPage.vue
    participant TF as TagFilter/tag-filter.ts
    participant S as A/data/slice(ClipApi)
    participant BE as adc-data-mining /mining/clips
    participant DS as datasetClipDraft store
    participant MT as A/data/mining/task
    P->>P: handleQuery() 清勾选+pageNum=1
    P->>S: queryClips(buildQueryRequest) POST /clips/query
    S->>BE: collectTime+metadataFilter+tagFilter+page(游标)
    BE-->>P: clips/pageInfo/sourceExecutions/tagQuerySql
    P->>S: getClipStatistics POST /clips/statistics (并行,seq 防竞速)
    P->>P: 全选 handleSelectAllClips → getClipNoList POST /clips/clipNoList
    P->>DS: saveManualDatasetDraft(clipNos,'SEARCH') sessionStorage
    P->>P: router.push('/dataset?view=create')
    P->>S: getClipDetail GET /clips/getOne/byNo (详情弹窗)
    P->>S: getClipTagSummary/quality/targets/frames/tagHitFrameRange (汇总弹窗)
    P->>MT: createMiningTask POST /miningTask/create (条件快照)
    MT-->>P: 任务页 goRetrieve→clipSearchPreset→检索页 applySearchPreset
```

### 调用链（`V/data/mining/search/components/DataSearchPage.vue`，3477 行）

1. 查询：`handleQuery`(L1998) → `loadData(true)`(L1806)：`syncSearchToUrl()`（`S/hooks/web/useUrlTableState.ts`，筛选/分页/标签条件 JSON 写 URL query，恢复时 onRestore 触发查询；有 miningTask preset 待消费时跳过防竞速 L1797）→ `refreshStatistics()`(L1638，POST /mining/clips/statistics，statisticsSeq 丢弃迟到响应，**不阻塞列表**) → `SliceApi.queryClips(buildQueryRequest(direction))`(L1612：collectTime=buildTimeRange、metadataFilter、tagFilter=serializeTagGroups(tagGroups)、resultSources、page{pageNum,pageSize,startClipId/endClipId,direction}、sort) → `applyQueryResult`(L1819：list/queryId/sourceExecutions/tagQuerySql/errors/warnings/hasMore/hasPrev/firstClipId/lastClipId)。
2. 标签条件：`S/components/TagFilter/TagFilterDialog.vue` + `tag-filter.ts`（serializeTagGroups/deserializeTagGroups，ClipConditionGroup 协议）；候选树 `components/useTagTree.ts` → `A/data/mining/tag.ts` getMiningPublishedTagTreeProgress（失败回退 published）。条件 chips `TagConditionChips.vue`；URL 序列化 toUrlTagGroups/fromUrlTagGroups(L1656/1682) 只存恢复所需字段。
3. 翻页：`handleNextPage`(L2129)/`handlePrevPage`(L2124) 用游标 firstClipId/lastClipId + direction，非 offset 分页。
4. 全选圈选：`handleSelectAllClips`(L1878) → `SliceApi.getClipNoList`（POST /clips/clipNoList，selectAllSeq 防条件变化迟到响应）→ selectAllClipNos → `syncSelectAllToTable`(L1863) 勾选当前页。
5. 新建数据集：`createDatasetFromSelection`(L1918) → `saveManualDatasetDraft(selectedClips,'SEARCH')`（`V/data/dataset/draft-transfer.ts` → datasetClipDraft store，只存 clipNo、租户+账号 key、TTL 30min，失败提示清理存储）→ `router.push('/dataset?view=create')`。
6. 加入已有数据集：`openJoinDataset`(L1947) → `getJoinCandidates('CLIP')`（`A/data/dataset` /data/dataset/join-candidates）→ `confirmJoinDataset`(L1963) → `batchAddClips({datasetId,clipNoList,publish,publishUseType})`（/data/dataset/items/batch-add-clips；仿真数据集发布必选 useType；published=false 提示手动发布）。
7. 详情/汇总：`ClipDetailDialog.vue`(L166 getClipDetail GET /clips/getOne/byNo)；`ClipTagSummaryDialog.vue`：tab 状态工厂 createSummaryTabState(L738 getClipTagSummary / L745 getClipQualityTagSummary)、`getClipTagHitFrameRange`(L853，条件命中首尾帧)、`getClipTargetList`(L950 目标物)、`getClipTagFrameDetail`(L989 帧明细)。
8. 存挖掘任务：`openSaveMiningTask`(L1586 默认绝对时间) → `saveMiningTask`(L1594) → `MiningTaskApi.createMiningTask({name,remark,condition{collectTime ABS|REL days,metadataFilter,tagFilter,resultSources}})`（POST /mining/miningTask/create）。
9. 快捷条件：`S/components/CommonQueryFavorites/index.vue` → `A/data/mining/quickCondition.ts` getList/save/delete；`applyQuickCondition`(L1554) 还原快照 → deserializeTagGroups → handleQuery。
10. 任务→检索联动：`V/data/mining/task/index.vue` `goRetrieve`(L405)：parseSnapshot(conditionSnapshot) → `clipSearchPresetStore.set({miningTaskId,…})` → push('/data-mining/search')；检索页 `applySearchPreset`(L2340) 消费 preset 后 clear。任务页另有 `handleRerun`(L491 rerunMiningTask)、`getMiningTaskClips`(L564 命中分页)、`handleSyncImport`(L476 同步导入数据集)、miningTaskPreset 锁定新建数据集。
11. 导出：`useClipExport.ts` + `clipCsv.ts`/`clipJson.ts`；交付路径清单走 `A/data/clip` exportSearchClips（/data/clip/export-search 游标分批）；仿真离线导入走 `A/logsim/offlineDataset.ts`。

**数据去向**：mining 检索引擎（SelectDB 双源+PG 详情，见 mining 知识库流 2/3）；圈选草稿 sessionStorage；数据集/任务落 adc-data-management 与 mining。

## 流 6：Tagger 打标器管理（data/tagger 家族）

### 时序图

```mermaid
sequenceDiagram
    participant L as TaggerListView.vue
    participant D as TaggerDetailView.vue
    participant API as A/data/tagger/index.ts
    participant BE as adc-data-mining /mining/tagger*
    L->>API: getTaggerPage GET /tagger/page
    L->>API: getTaggerMetadata GET /tagger/pipeline/metadata
    L->>API: createTagger POST /tagger/create/full (主档+版本+scopes+tags)
    L->>API: setTaggerOnline POST /tagger/online|offline
    D->>API: getTaggerDetail GET /tagger/get/detail
    D->>API: updateTagger / bindTaggerPipeline
    D->>API: registerTaggerVersion POST /taggerVersion/register
    D->>API: activateTaggerVersion POST /taggerVersion/activate
    D->>API: saveTaggerScope POST /taggerScope/save
    D->>API: saveTaggerTag POST /taggerTag/save (值粒度批量幂等)
    Note over L,BE: 运维页：backfill/pending-event/record 同域接口
```

### 调用链

1. 壳 `V/data/tagger/index.vue`：route.query.view=detail&id → TaggerDetailView，否则 TaggerListView（`openTaggerDetail` push 同路径带 query）。
2. 列表 `TaggerListView.vue` `load`(L515)：标签树节点筛选时 `loadByCategoryNode`(L493)（目录→tagCodes→`Promise.all(getTaggerPageByTagCode)` 并行分页合并）；普通 `getTaggerPage({keyword,status,tagCode,tagValue,pageNum,pageSize})`（GET /mining/tagger/page，normalizePage 统一 {rows,total}）。
3. 新建：`openCreate`(L604) → `getTaggerMetadata()`（GET /tagger/pipeline/metadata，pipeline 候选+sourceTypes）→ `submitCreate`(L612) 校验标签草稿完整性/ENUM 值 → `createTagger({taggerCode,taggerName,owner,description,pipelineId,version?{version,releaseNote,activate},scopes[],tags[]})`（POST /tagger/create/full 一次建全）。
4. 上下线：`changeOnline`(L553) → `setTaggerOnline(id, online)`（POST /tagger/online|offline params id）→ load。
5. 详情 `TaggerDetailView.vue`：`loadDetail`(L476 getTaggerDetail)；编辑主档 `updateTagger`(L549)；绑流水线 `bindTaggerPipeline`(L571)；登记版本 `registerTaggerVersion`(L589 POST /taggerVersion/register) → `activateTaggerVersion`(L603，ACTIVE 唯一由后端保证)；适用来源 `saveTaggerScope`(L643)/deleteTaggerScope/getTaggerScopeList。
6. 标签关联 `TaggerTagEditor.vue` + `composables/useTagCatalog.ts`/`useTagFilterTree.ts`：`getTaggerTagList(taggerCode)`（不校验主档存在）、`saveTaggerTag`（批量幂等：已存在跳过/已删除复活；tagCode 须在发布树、ENUM 值须在枚举域）、`deleteTaggerTag`(值行逻辑删)、`deleteTaggerTagByTag`(整标签解绑)。
7. 运维页（同域绝对前缀接口，见 04 §2.2）：
   - `V/data/tagger-backfill/`：getBackfillTaskPage/Detail/Progress、createBackfillTask（target_version 后端冻结）、pause/resume/close（receiveTaskId 缺口移交）。
   - `V/data/tagger-pending-event/`：getQuarantinedPendingEvents（仅 QUARANTINED）、replayPendingEvent（研判后授权重放）。
   - `V/data/tagger-record/`：getClipTagStatusPage/getClipTagDetail/replayClipCreated、getTaggerCallbackRecordPage（FAILED 回调）、getTaggerFailedGapPage/retryTaggerFailedGap（清零 fail_count 并入 MANUAL RETRY 任务）/deleteTaggerFailedGap（仅滞留行）、importGapReconcile/previewGapReconcileByCondition/importGapReconcileByCondition（**timeout 120s**，服务端分页并行）。

**数据去向**：mining tagger 域表（主档/版本/scope/tag/gap/backfill/history，见 mining 知识库流 4-6）；前端无本地状态残留，操作后统一 load 刷新。