# 03 — 数据模型（adc-open-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。前端无数据库，「数据模型」= TS 类型 + 浏览器存储结构 + 与后端 VO/DTO 的对应。

## 1. 类型体系总览

| 类型域 | 文件 | 来源 |
|---|---|---|
| `API` 命名空间（开放平台管理/门户 VO） | `V/adc-open/typings.d.ts`（502 行，declare namespace API） | `npm run openapi` 由 `C/open-api.json` 生成，勿手改 |
| 打标台 DTO 对齐类型 | `P/station/types.ts` | 手写，注释「对齐后端 OpenAPI DTO」 |
| 离线队列条目 | `P/station/offlineQueue.ts` QueuedOp | 前端自有 |
| Wujie 宿主 props | `S/utils/microApp.ts` WujieProps | 前端自有（宿主契约） |
| 模板遗留类型 | `V/ant-design-pro/typings.d.ts`（API.CurrentUser/LoginResult/RuleList 等）、`S/typings.d.ts`、`types/index.d.ts` | 模板生成/声明，活跃业务不消费 |
| Schema 文档模型 | `P/portal/schema-doc.ts` SchemaNode/FlatParam | 前端自有（JSON Schema 摊平） |

## 2. API 命名空间核心类型（`V/adc-open/typings.d.ts`）

### 2.1 应用域

| 类型 | 关键字段 | 说明 |
|---|---|---|
| `AppSaveReqVO` | id?（修改必填）、appCode（创建必填、不可变更）、appName、description? | 创建/修改应用 |
| `AppRespVO` | id、appCode、appName、appKey、appSecret（**仅后 4 位**）、enabledStatus、creator/createTime/updater/updateTime | 详情/分页行 |
| `AppSecretRespVO` | appCode、appKey、appSecret（**完整值仅创建/重置返回一次**） | SecretModal 一次展示 |
| `AppPageReqVO` | pageNo（从 1）、pageSize（≤200）、appName?（模糊）、appCode?（精确）、enabledStatus? | 分页筛选 |
| `AppStatusReqVO` | id、enabledStatus | 启用/禁用 |

### 2.2 API 域

| 类型 | 关键字段 | 说明 |
|---|---|---|
| `ApiSaveReqVO` | id?、apiCode（不可变更）、name、path（**不含 /open 前缀**）、method、invokeType、serviceName?（FEIGN 必填）、serviceUrl?（HTTP 必填，仅 host:port）、timeoutMs?、tenantCheck?、requestSchema?/responseSchema?（JSON Schema 文本，**发布前必填**） | 创建/修改 |
| `ApiRespVO` | 同上 + publishedStatus + 审计字段 | 详情/分页行 |
| `ApiPageReqVO` | pageNo/pageSize/name?/path?/method?/invokeType?/publishedStatus? | 分页筛选 |

### 2.3 服务组域

`ServiceGroupSaveReqVO`（id?/name/description?）、`ServiceGroupRespVO`（+enabledStatus+审计）、`ServiceGroupPageReqVO`（pageNo/pageSize/name?）、`ServiceGroupStatusReqVO`（id/enabledStatus）、`ServiceGroupApiReqVO`（groupId/apiId，组内增删 API）。

### 2.4 授权域

| 类型 | 字段 | 语义 |
|---|---|---|
| `AppServiceGroupGrantReqVO` | appId、groupId、expireAt?（空=永不过期） | 授予服务组；撤销为逻辑删除，重新授权复活原行 |
| `AppServiceGroupRespVO` | appId、groupId、groupName、expireAt?、createTime（授权时间）等 | 已授权列表行 |
| `AppTenantGrantReqVO` | appId、tenantId、expireAt? | 授予租户（后端校验租户合法性） |
| `AppTenantRespVO` | appId、tenantId、expireAt?、createTime 等 | 已授权租户行 |

### 2.5 门户公开域

| 类型 | 字段 | 说明 |
|---|---|---|
| `PublicApiRespVO` | apiCode、name、path、method、tenantCheck、groupIds[]、description | 目录行（**不带 schema 大字段**） |
| `PublicApiPageReqVO` | pageNo/pageSize/keyword?（名称/路径/描述模糊）/groupId? | POST /web/apis 请求体 |
| `PublicApiDetailRespVO` | 同上 + requestSchema/responseSchema | GET /web/api-detail；入参位置由 method 推导（GET=查询串，其余=请求体） |
| `PublicGroupRespVO` | id、name、apiCount（组内已发布 API 数） | GET /web/groups，仅含已发布 API 的组 |

### 2.6 通用包装

- `CommonResult<T>` 形态：`{code?, msg?, data?}`——成功 code=0（兼容 200），解包 `S/utils/openResult.ts` unwrapResult。
- `PageResult<T>` 形态：`{total, list}`。
- 具体别名：CommonResultBoolean / CommonResultLong / CommonResultAppRespVO / CommonResultAppSecretRespVO / CommonResultPageResultAppRespVO / CommonResultApiRespVO / CommonResultPageResultApiRespVO / CommonResultServiceGroupRespVO / CommonResultPageResultServiceGroupRespVO / CommonResultListApiRespVO / CommonResultListAppServiceGroupRespVO / CommonResultListAppTenantRespVO / CommonResultListPublicGroupRespVO / CommonResultPageResultPublicApiRespVO / CommonResultPublicApiDetailRespVO。
- 查询参数类型：getAppParams/getApiParams/getGroupParams{id}、resetSecretParams/publishApiParams/unpublishApiParams{id}、listApisByGroupParams{groupId}、removeApiFromGroupParams{groupId,apiId}、listServiceGroupsParams/listTenantsParams{appId}、revokeServiceGroupParams{appId,groupId}、revokeTenantParams{appId,tenantId}、getPublishedApiDetailParams{apiCode}。

### 2.7 枚举值约定（前后端一致）

| 字段 | 取值 | 锚点 |
|---|---|---|
| enabledStatus（应用/服务组） | 1=启用，2=禁用 | typings.d.ts；`P/admin/components/status-tags.tsx` EnabledStatusTag |
| publishedStatus（API） | 1=草稿，2=已发布，3=已下架 | typings.d.ts；status-tags.tsx PublishedStatusTag |
| tenantCheck | 1=需租户（X-Tenant-Id），2=无需 | typings.d.ts；status-tags.tsx TenantCheckTag |
| invokeType | HTTP=直连 serviceUrl，FEIGN=Nacos serviceName（互斥） | typings.d.ts；`P/admin/apis/components/ApiFormModal.tsx` |

## 3. 打标台类型（`P/station/types.ts`，对齐 adc-data-collection DTO）

| 前端类型 | 后端 DTO（adc-data-collection-api `api/tagging/dto/`） | 关键字段 |
|---|---|---|
| `CommonResult<T>` | framework CommonResult | code=0 成功 |
| `LoginReq` | TagStationLoginReqDTO | accessCode（8 位）、planNo |
| `LoginResp` | TagStationLoginRespDTO | stationToken、planId/planNo/planName、tagger、vehicleScope[]（车辆白名单）、dateFrom/dateTo |
| `OpenTaskReq` | TagStationOpenTaskReqDTO | stationToken、vehicleNo |
| `OpenTaskResp` | TagStationOpenTaskRespDTO | taskId/taskName/vehicleNo/bizDate/tagger、recordCount、expireTime、**runningItems[]**（断线重连恢复） |
| `RunningItem` | （OpenTaskResp/PanelResp 内嵌） | planItemId、startMillis（服务端盖章） |
| `PanelResp` | TagStationPanelRespDTO | taskId、groups[]、runningItems? |
| `PanelGroup` / `PanelButton` / `CategoryNode` | TagStationPanelRespDTO 内嵌 / TagCategoryNodeDTO | group：categoryCode+categoryPath（根→叶目录链快照）+buttons；button：planItemId/tagCode/tagName/valueType(ENUM/BOOL)/tagValue/sortOrder |
| `ClockResp` | TagStationClockRespDTO | serverTime（毫秒） |
| `StartReq` / `StartResp` | TagStationStartReqDTO / RespDTO | req：stationToken/planItemId/clientStartMillis?；resp：startMillis（服务端盖章） |
| `StopReq` | TagStationStopReqDTO | stationToken/planItemId/**clientRequestId（离线重放幂等键）**/clientEndMillis?/clockOffsetMillis? |
| `StationRecord` | TagStationRecordRespDTO | recordId/planItemId/tagCode/tagName/tagValue/startTime/endTime/durationMs/recordStatus/inputMode/**duplicate（幂等命中标记）** |
| `ManualRecordReq` | TagStationManualRecordReqDTO | stationToken/planItemId/startTime/endTime/clientRequestId?（service 已封装，**当前无 UI 入口**） |
| `SubmitReq` / `SubmitResp` | TagStationSubmitReqDTO / RespDTO | req：stationToken/remark?；resp：taskId/discardedCount/discardedPlanItemIds[]/recordCount/taskStatus(2=已提交) |
| `DeleteRecordReq` | TagStationDeleteRecordReqDTO | stationToken/recordId/clientRequestId? |

枚举：`RecordStatus` 1=待筛选/2=已筛选/3=已作废；`InputMode` 1=实时打点/2=手工补录（渲染映射 `P/station/components/TimeRecords.tsx` STATUS_TEXT/INPUT_MODE_TEXT）。

前端派生类型：`PanelView`（task+panel 合并视图）、`ClockView`（serverTime + clockSkewMs + level:'OK'|'WARN'|'ERROR'|'NETWORK_ERROR'，阈值判定在 `P/station/panel.tsx` loadPanel/refreshClock：≤2000ms OK，≤60000ms WARN，否则 ERROR）。

## 4. 前端自有模型

### 4.1 离线队列 `QueuedOp`（`P/station/offlineQueue.ts`）

```ts
{ id, type:'start'|'stop', planItemId, stationToken,
  clientRequestId,            // stop 幂等键，格式 cli-{clientEnd}-{planItemId}
  clientStartMillis?, clientEndMillis?, clockOffsetMillis?, queuedAt }
```

存储于 sessionStorage `station_offline_queue`（JSON 数组）；纯函数 CRUD：loadQueue/saveQueue/addToQueue/removeFromQueue/clearQueue；isNetworkError 判定（navigator.onLine / 'Network Error' / ERR_NETWORK）；genOpId。

### 4.2 Wujie 契约 `WujieProps`（`S/utils/microApp.ts`）

`{ embedded?, appKey?, token?, basePath?, currentPath?, currentFullPath?, innerPath? }`；运行时全局 `__POWERED_BY_WUJIE__` / `$wujie.props`。

### 4.3 Schema 文档模型（`P/portal/schema-doc.ts`）

`SchemaNode`（JSON Schema 解析树）、`FlatParam`（点号路径摊平行：`a.b`、数组 `a[].b`）；函数 parseSchemaJson/typeText/flattenSchema/sampleValue/sampleObject/buildQuery/buildCurl/buildResponseExample/exampleText。示例值生成优先级 example → enum 首项 → 类型兜底。管理端 schema 文本处理在 `P/admin/apis/schema.ts`：prettySchema/compactSchema/validateSchemaText（根必须 object）/isSchemaRegistered（发布拦截判定）。

## 5. 浏览器存储结构清单

| 存储 | key | 内容 | 生命周期 | 锚点 |
|---|---|---|---|---|
| sessionStorage | `station_token` | stationToken 字符串 | 关 tab 即清 | `P/station/service.ts` saveStationToken/getStationToken/clearStationToken |
| sessionStorage | `station_task` | OpenTaskResp JSON | 同上 | service.ts saveTaskInfo/getTaskInfo/clearTaskInfo |
| sessionStorage | `station_offline_queue` | QueuedOp[] JSON | 同上；clearStationToken 联动 clearQueue | offlineQueue.ts |
| localStorage | `station_verified_{accessCode}_{yyyy-MM-dd}` | '1'（当日已二级校验） | 按日期自然失效 | `P/station/login.tsx` isVerifiedToday/markVerifiedToday |
| localStorage / sessionStorage | `ACCESS_TOKEN` | 平台登录 token（宿主写入，本仓只读） | 宿主管理 | `S/utils/microApp.ts` getWujieAccessToken |
| localStorage | ProTable persistenceKey（如 `portal-published-apis`） | 列显示偏好 | 持久 | `P/portal/apis.tsx` columnsState |

## 6. React Query 缓存键（服务端状态索引）

| queryKey | 数据 | 页面 |
|---|---|---|
| `['open','public','groups']` | PublicGroupRespVO[] | `P/portal/apis.tsx` |
| `['apps','all']` | AppRespVO[]（pageSize 200 全量下拉） | `P/admin/authorization/index.tsx` |
| `['groups','all']` | ServiceGroupRespVO[]（授予候选） | 同上 |
| `['authz','groups',appId]` | AppServiceGroupRespVO[]（enabled:!!appId） | 同上 |
| `['authz','tenants',appId]` | AppTenantRespVO[] | 同上 |

mutation 成功后的刷新策略：授权页 refetch 对应 query；apps/apis/groups 列表页 `actionRef.current?.reload()`（ProTable 自管数据，不走 query 缓存）。

## 7. 与后端 VO 的对应关系（生成契约）

`V/adc-open/typings.d.ts` 的 API.* 与 adc-portal `adc-portal-system-server/src/main/java/com/deepway/adc/system/controller/open/vo/` 下 17 个 VO **同名一一对应**（api/ 3 个、app/ 5 个、authorization/ 4 个、servicegroup/ 5 个）；门户 Public* 类型对应 adc-open 网关侧契约（仓库不在本工作区，以 `C/open-api.json` 快照为准）。打标台 types.ts 与 adc-data-collection `api/tagging/dto/` 15 个 TagStation*DTO 对应（见 §3 表）。契约漂移时以重录流程（07 §4）同步，勿手改生成物。
