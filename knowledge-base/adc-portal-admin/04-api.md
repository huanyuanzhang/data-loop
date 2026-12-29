# 04 — 路由与 API 清单（adc-portal-admin）

> 路径约定见 [AGENT.md](AGENT.md)。**动态路由的 path 由后端菜单表配置**（system/menu），前端只按 `component` 字符串匹配 `V/**` 组件；下表「已知路径」来自代码内 redirect/router.push/静态路由实测，其余以菜单配置为准。

## 1. 路由清单

### 1.1 静态路由（`S/router/modules/remaining.ts`）

| 路径 | 组件 | 用途 |
|---|---|---|
| `/` | MicroLayout（redirect `/data/slice`） | 首页入口 |
| `/redirect/:path(.*)` | `V/Redirect/Redirect.vue` | 页签刷新中转 |
| `/login` `/sso` | `V/Login/Login.vue` | 账密/SSO 登录 |
| `/social-login` | `V/Login/SocialLogin.vue` | 社交登录回调 |
| `/open-login-callback` | `V/Login/OpenLoginCallback.vue` | 钉钉/ihome 统一登录回调（选租户） |
| `/user/profile` | `V/Profile/Index.vue` | 个人中心 |
| `/user/notify-message` | `V/system/notify/my/index.vue` | 我的站内信 |
| `/dict/type/data/:dictType` | `V/system/dict/data/index.vue` | 字典数据 |
| `/codegen/edit` | `V/infra/codegen/EditTable.vue` | 代码生成配置 |
| `/job/job-log` | `V/infra/job/logger/index.vue` | 调度日志 |
| `/403` `/404` `/500` `/:pathMatch(.*)*` | `V/Error/*.vue` | 错误页 |
| `/tag/collection/plan/detail` | `V/label/collect_tag/plan/detail.vue` | 打标计划详情 |
| `/data-labeling/taskManage`(+`batch`,`clip`) | `V/data-label/{task,batch,clip}/index.vue` | 标注 V2 任务/批次/Clip 列表 |
| `/data-collection/*` `/data-management/*` `/data/visualization/*` `/pipeline/*` `/logsim/*` `/clip-viewer/*` `/ml-platform/*` `/data-dashboard/slice-analysis-dashboard/*` `/problem-analysis/*` | `V/micro/MicroAppHost.vue` | 微前端 catch-all（meta.query.appKey） |
| `/open/open-platform-admin/*` | redirect `/system/open-platform-admin/*` | 开放平台旧路径兼容 |

### 1.2 动态菜单页面（component → 组件 → 用途）

| 页面组件（V/） | 已知路径 | 用途 |
|---|---|---|
| `data/mining/search/index.vue` → components/DataSearchPage.vue | `/data-mining/search` | **Clip 检索工作台**（条件构建/标签筛选/游标分页/全选圈选/导出/存挖掘任务/快捷条件） |
| `data/mining/task/index.vue` | `/data-mining/task` | 挖掘任务列表/详情/轮次/命中 clip/重跑/同步导入数据集 |
| `data/mining/dashboard/{index,tag,collection-capacity}.vue` | — | 挖掘看板（标签/采集产能） |
| `data/retrieve/index.vue` → components/DataSearchPage.vue | — | 数据检索（另一套检索页，1534 行版） |
| `data/slice/index.vue` | `/data/slice` | 切片数据查询（首页默认落点） |
| `data/clip/index.vue` | — | Clip 资产列表（/data/clip/page） |
| `data/raw/index.vue` | — | 原始数据列表 |
| `data/dataset/index.vue` | `/dataset` | 数据集列表/新建/详情/版本/仿真评价配置 |
| `data/tagger/index.vue`（壳→TaggerListView/TaggerDetailView） | — | **Tagger 管理**（?view=detail&id= 切换） |
| `data/tagger-backfill/index.vue` | — | 补扫作业管理 |
| `data/tagger-pending-event/index.vue` | — | 待处理事件（隔离/重放） |
| `data/tagger-record/index.vue` | — | 打标记录/失败回调/失败缺口 |
| `data/trigger/index.vue` | — | 触发数据列表 |
| `label/catalog/index.vue` | — | **标签目录管理**（草稿/发布 scope 切换，目录+标签 CRUD） |
| `label/version/index.vue` | — | **标签树版本管理**（提交审核/审核/废弃/下线/回滚） |
| `label/workbench/index.vue` | — | 标签工作台（概览+Mock 操作日志） |
| `label/labeling-result/index.vue` | — | 打标结果查询（mining tag-result 游标分页） |
| `label/collect_tag/{plan,record,clip,access-code}/` | — | 采集车打标：计划/记录/Clip/访问码 |
| `label/{project,provider,task,dataset,delivery,scene}/` | — | V1 标注（/dl/**） |
| `data-label/{project,provider,requirement,batch,task,clip}/` | `/data-labeling/*` | 标注 V2（/data-label/**） |
| `trigger/{config-management,rule-management,rule-engine,event-center,release-management,upload-task,vehicle-info}/` | — | Trigger 控制台（/collection/trigger/**；version-management 已并入配置管理，动态注册被禁用） |
| `vehicle-test/{case-library,test-plan,data-plan,trip-record}/` | — | 测试平台（/tc/**） |
| `openPlatformAdmin/{apps,apis,groups,authorization}/` | `/system/open-platform-admin/*` | 开放平台管理（/open/**） |
| `system/{user,role,menu,dept,post,dict,tenant,tenantPackage,oauth2,notice,notify,mail,sms,social,loginlog,operatelog,area}/` | `/system/*` | 系统管理（yudao） |
| `infra/{codegen,config,file,fileConfig,job,redis,apiAccessLog,apiErrorLog,dataSourceConfig,build,druid,server,skywalking,swagger,webSocket,demo}/` | `/infra/*` | 基础设施（yudao） |

## 2. API 客户端层清单（A/ = src/api）

> 默认 baseURL = `VITE_BASE_URL + /admin-api`。下表端点为相对 baseURL 路径；**加粗 = 消费 adc-data-mining**。

### 2.1 认证与系统（→ adc-portal system/infra 服务）

| 模块 | 端点（方法） | 用途 |
|---|---|---|
| `login/index.ts` | `/system/auth/login`(POST,不加密)、`/system/auth/logout`、`/system/auth/get-permission-info`(GET)、`/system/auth/refresh-token`(裸 axios POST)、`/system/auth/register`、`/system/auth/send-sms-code`、`/system/auth/sms-login`、`/system/auth/social-login`(POST,isToken:false)、`/system/auth/social-auth-redirect`、`/system/auth/reset-password`、`/system/captcha/get`、`/system/captcha/check`、`/system/tenant/get-id-by-name`、`/system/tenant/get-by-website` | 登录/登出/权限信息/刷新/验证码/社交/租户 |
| `login/oauth2/index.ts` | `/system/oauth2/authorize`(GET/POST) | OAuth2 授权（SSO） |
| `system/user|role|menu|dept|post|permission/` | `/system/user/*`(page/create/update/delete/update-status/update-password/export-excel/import…)、`/system/role/*`、`/system/menu/{simple-list,list,get,create,update,delete}`、`/system/dept/*`、`/system/post/*`、`/system/permission/{list-role-menus,assign-role-menu,assign-role-data-scope,list-user-roles,assign-user-role}` | 用户/角色/菜单/部门/岗位/授权 |
| `system/dict/` | `/system/dict-type/*`、`/system/dict-data/*`（含 simple-list） | 字典 |
| `system/tenant|tenantPackage|oauth2|notice|notify|mail|sms|social|loginLog|operatelog|area/` | `/system/tenant/*`、`/system/tenant-package/*`、`/system/oauth2/*`、`/system/notice/*`、`/system/notify/*`、`/system/mail/*`、`/system/sms-*`、`/system/social-*`、`/system/login-log/*`、`/system/operate-log/*`、`/system/area/*` | 租户/套餐/OAuth2/通知/邮件/短信/社交/日志/地区 |
| `infra/` | `/infra/{config,file,file-config,codegen,job,job-log,redis,api-access-log,api-error-log,data-source-config}/*`、`/infra/file/upload`、`/infra/file/presigned-url` | 基础设施 |

### 2.2 ★ adc-data-mining 消费清单（/admin-api/mining/**）

**两种拼接模式**（AGENT.md 事实 4）：相对路径走默认 baseURL；绝对前缀 `joinUrl(VITE_BASE_URL,'/admin-api/mining/…')` 绕开默认 baseURL。

| 前端模块 | 端点 | 用途 |
|---|---|---|
| `label/catalog.ts`（相对） | **POST `/mining/tag-tree/nodes`**（getCategoryChildren/getCategoryTreeWithVersion，scope+parentCategoryCode 分页≤200） | 目录树懒加载/递归取数 |
| | **GET `/mining/tag-tree/published`**（getPublishedTagTree，可 silent） | 发布全量树 |
| | **GET `/mining/tag-tree/published/progress`**（getPublishedTagTreeProgress，silent 可回退） | 发布树+值级打标进度 |
| | **GET `/mining/tag-tree/current-change`**（getCurrentChangeTagTree，**裸 axios** 绕开统一 401） | 草稿整树（editable/versionStatus） |
| | **POST `/mining/tag-category/save`**（saveMode CREATE/UPDATE）、`/mining/tag-category/delete`(params categoryCode)、`/mining/tag-category/change-status`(status 1启用/2下线) | 目录 CRUD |
| | **POST `/mining/tag-tree/tags/page`**（getTagPage）、`/mining/tag-definition/save`（valueConfig JSON 串）、`/mining/tag-definition/delete`(params tagCode) | 标签 CRUD |
| `label/version/index.ts`（相对） | **POST `/mining/tag-version/page`**、`/mining/tag-version/submit-review`(params versionCode)、`/mining/tag-version/review`({versionCode,approved,rejectReason})、**PUT `/mining/tag-version/abandon`**、**POST `/mining/tag-version/request-offline`**、`/mining/tag-version/rollback`({targetVersionCode})、**GET `/mining/tag-version/detail`**(publishedDiff) | 版本全生命周期 |
| | ⚠️ createVersion/updateVersion/getVersionDiff 为 **Mock**（注释预留 `/label/version/create|update|diff`） | 未接后端 |
| `data/mining/tag.ts`（相对） | **`/mining/tag-tree/published`、`/published/progress`、`/nodes`、`/tags/page`** 的检索页封装 | 检索页标签树/条件候选 |
| `label/labeling-result/index.ts`（相对） | **POST `/mining/tag-result/page`**（游标）、**GET `/mining/tag-result/result-source/list`**、`/mining/tag-tree/tags/page` | 打标结果查询 |
| `data/slice/index.ts`（绝对前缀 `/admin-api/mining/clips`） | **POST `/clips/query`**（queryClips）、`/clips/clipNoList`（getClipNoList 全选）、`/clips/statistics`（总数）、`/clips/distribution/quality`、`/clips/distribution/all`、**GET `/clips/getOne/byNo`**（详情）、`/clips/tagSummary/byNo`、`/clips/tagSummary/batchByNo`(≤50)、`/clips/tagSummary/frames`、`/clips/tagSummary/quality/byNo`、`/clips/tagSummary/targets`、**POST `/clips/tagHitFrameRange`** | Clip 检索引擎/详情/标签汇总/分布 |
| `data/mining/task/index.ts`（绝对 `/admin-api/mining/miningTask`） | **GET `/miningTask/page`、`/miningTask/get/detail`、`/miningTask/get/clips`；POST `/miningTask/create`、`/miningTask/rerun`** | 挖掘任务 |
| `data/mining/quickCondition.ts`（绝对 `/admin-api/mining/quick/conditions`） | **GET `/getList`；POST `/save`；DELETE `/delete/{id}`** | 快捷条件（常用查询） |
| `data/tagger/index.ts`（绝对 `/admin-api/mining/tagger*`） | **tagger**: GET `/page`、`/get/detail`、`/pipeline/metadata`；POST `/create/full`、`/update`、`/online`、`/offline`、`/bind` | Tagger 主档 |
| | **taggerVersion**: POST `/register`、`/activate`；GET `/list` | 版本 |
| | **taggerScope**: POST `/save`、`/delete`；GET `/list` | 适用来源 |
| | **taggerTag**: GET `/list`(taggerCode)；POST `/save`(批量幂等)、`/delete`、`/deleteByTag` | 标签值关联 |
| | **taggerClip**: GET `/status/page`、`/get/detail`；POST `/replayClipCreated` | clip 打标状态 |
| | **taggerBackfillTask**: GET `/page`、`/detail`、`/progress`；POST `/create`、`/pause`、`/resume`、`/close`(receiveTaskId 移交) | 补扫作业 |
| | **taggerPendingEvent**: GET `/quarantined/list`；POST `/replay` | 隔离事件 |
| | **taggerCallbackRecord**: GET `/page` | 失败回调 |
| | **taggerGapReconcile**: POST `/import`、`/importByCondition/preview`、`/importByCondition`(timeout 120s) | Gap 对账导入 |
| | **taggerFailedGap**: GET `/page`；POST `/retry`(并入 MANUAL RETRY 任务)、`/delete`(仅滞留行) | 失败缺口 |
| `label/workbench.ts`（相对） | GET `/infra/tag-dashboard/overview`（**注意：infra 前缀，非 mining**）；getRecentOperations 为 Mock | 工作台概览 |

### 2.3 数据资产（→ adc-data-management，/admin-api/data/**）

| 模块 | 端点 | 用途 |
|---|---|---|
| `data/clip/index.ts` | POST `/data/clip/page`、`/data/clip/export-search`(游标分批)；GET `/data/clip/statistics`、`/data/clip/artifacts`、`/data/clip/bag-file-refs` | Clip 资产/产物/交付路径导出 |
| `data/slice/index.ts`（部分） | POST `/data/slice/page`、`/data/slice/retry-clip`(≤100 条) | 切片数据/人工重试切 clip |
| `data/raw/index.ts` | POST `/data/raw/page`、`/data/raw/retry-clip` | 原始数据 |
| `data/dataset/index.ts` | `/data/dataset/{page,get,detail-statistics,no/preview,archive,freeze,delete,sync,create,create/preview/overview,create/preview/page,mining-latest-round,mining-task/unbound,by-mining-tasks,version/create,version/release,version/deprecate,version/update-description,versions,items/batch-add-clips,items/remove,items/update-status,join-candidates,tag-overview,tag-key-details}` | 数据集全生命周期 |
| `data/dataset/sync.ts` | `/data/dataset-sync/dataset/{id}/replicas`、`/data/dataset-sync/sync/task{,/page,/{id},/{id}/clips,/{id}/retry,/{id}/cancel}` | 数据集副本同步 |
| `data/trigger/index.ts` | POST `/data/trigger/page` | 触发数据 |
| `data/label/index.ts` | POST `/data-label/project/page`（标注项目候选，走默认网关） | 检索页标注项目筛选 |

### 2.4 采集域（→ adc-data-collection，/admin-api/collection/**）

| 模块 | 端点 |
|---|---|
| `trigger/config/index.ts` | `/collection/trigger/defs{,/versions}`、`/collection/trigger/configs{,/versions,/versions/import,/versions/{id},/versions/gray-release,/versions/formal-release,/releases,/deliveries}`、`/collection/trigger/vehicle{,/stats,/online-detail/{id},/vehicle-types}`、`/collection/trigger/vehicles/software-versions` |
| `trigger/event/index.ts` | `/collection/trigger/events`、`/collection/trigger/trigger-events/{id}/{upload-task,resend-files,send-data-lake}`、`/collection/trigger/tasks/refresh-token-by-events` |
| `trigger/uploadTask|uploadFile|ruleEngine/` | `/collection/trigger/tasks{,/refresh-token}`、`/collection/trigger/files`、`/collection/upload-rule-engine/{page,get,create,{id},conflicts}` |
| `label/collect-tag.ts` | `/collection/tagging/plan/{page,detail/{id},create,update,reset-link/{id}}`、`/collection/tagging/vehicle/{candidates,create}`、`/collection/tagging/access-code/{page,create,update,disable/{id}}`、`/collection/tagging/record/{page,batch-act}`、`/collection/tagging/clip/{page,detail/{id},rematch}` |

### 2.5 标注域

| 模块 | 端点 | 后端 |
|---|---|---|
| `label/{project,provider,task,dataset,delivery,scene}.ts` | `/dl/{project,provider,task,dataset,delivery,scene-label}/*`（page/get/create/update/delete/update-status/enabled-list；task 另有 clip/page、rerun、pipeline-runs；delivery/import） | V1 标注后端（`VITE_LABEL_API_URL` 分流，未配则走网关） |
| `data-label/{project,provider,requirement,batch,task,clip}/index.ts` | `/data-label/project/*`(含 spec/upload|delete)、`/data-label/provider/*`(含 reset-secret)、`/data-label/requirement/*`(publish/complete)、`/data-label/batch/*`(dispatch-supplier/batch-dispatch-provider/rerun-failed)、`/data-label/task/*`(submit/complete/append/pipeline-run-logs)、`/data-label/batch-clip/*`(export-csv/export-odd-csv/update-status/invalid/invalid-recover/gt-history/accept-export/delivery-record*/reflow-record*) | 标注 V2（`A/data-label/request.ts` 不解包 Result） |

### 2.6 其他域

| 模块 | 端点 | 后端 |
|---|---|---|
| `open/{application,api,serviceGroup,authorization}/` | `/open/app/*`(reset-secret/update-status)、`/open/api/*`(publish/unpublish)、`/open/service-group/*`(api-list/add-api/remove-api)、`/open/authorization/{app-service-group,app-tenant}/{grant,list,revoke}` | 开放平台 |
| `tc/{case,caseImport,category,set,testPlan,dataPlan,tripRecord}/` | `/tc/cases{,/batch,/batch/move,/batch/enabled,/batch/link,/export}`、`/tc/imports{,/classify,/confirm}`、`/tc/categories`、`/tc/sets{,/tree,/structure}`、`/tc/test-plans`、`/tc/data-plans`、`/tc/trip-records` | 测试平台（vehicle-test） |
| `logsim/task.ts` 等 | 独立 axios：baseURL=`VITE_BASE_URL+/logsim`，`/sim/projects`、`/algo/versions`、`/record-types/enabled`、`/runtime/boards` 等；`success:false` 判错，120s 超时 | logsim 仿真平台 |
| `logsim/offlineDataset.ts`、`scenario.ts` | 离线数据集/场景（检索页仿真导入用） | logsim |

## 3. 请求层出口汇总

| 出口 | 触发 | 目标 |
|---|---|---|
| 默认 service | 绝大多数 | `VITE_BASE_URL/admin-api/**` → 网关按前缀分发 mining/data/collection/system/infra/open/tc/data-label |
| labelApiUrl 分流 | url 以 `/dl/`、`/data-label/` 开头且配置了 `VITE_LABEL_API_URL` | 标注后端直连 |
| pipelineApiUrl 分流 | url 以 `/pipeline/` 开头 | pipeline 平台（`VITE_PIPELINE_API_URL`） |
| 绝对前缀 | mining clips/miningTask/quickCondition/tagger* | `VITE_BASE_URL/admin-api/mining/**`（不叠默认 baseURL） |
| 裸 axios | refresh-token、current-change 草稿树、logsim 实例 | 各自 baseURL，自管 token/错误 |