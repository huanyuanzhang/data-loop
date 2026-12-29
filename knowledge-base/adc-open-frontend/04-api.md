# 04 — 路由与 API 清单（adc-open-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。前端「API」分两层：页面路由（config/routes.ts）与 HTTP 客户端（services/ + 页面级 service）。
> 消费的后端服务标注：【portal】=adc-portal（经 adc-gw 内网网关）、【open】=adc-open 网关（外网域，仓库不在本工作区）、【collection】=adc-data-collection（经 adc-open 转发）。

## 1. 页面路由清单（`C/routes.ts`）

| 路由 | 组件 | 布局 | 站点/鉴权 |
|---|---|---|---|
| `/station/:token`（:token=planNo） | `P/station/layout.tsx` → `P/station/login.tsx` | layout:false 自建 | 打标台，访问码 |
| `/station/:token/panel` | `P/station/panel.tsx` | 同上 | 打标台，stationToken |
| `/` | `P/portal/layout.tsx` → `P/portal/index.tsx` | layout:false 自建 | 门户，公开 |
| `/sign` | `P/portal/sign.tsx` | 同上 | 门户，公开（静态） |
| `/apis` | `P/portal/apis.tsx` | 同上 | 门户，公开 |
| `/errors` | `P/portal/errors.tsx` | 同上 | 门户，公开（静态） |
| `/open-platform-admin` | redirect → apps | ProLayout | 管理后台，登录态 |
| `/open-platform-admin/apps` | `P/admin/apps/index.tsx` | ProLayout | 同上 |
| `/open-platform-admin/apis` | `P/admin/apis/index.tsx` | ProLayout | 同上 |
| `/open-platform-admin/groups` | `P/admin/groups/index.tsx` | ProLayout | 同上 |
| `/open-platform-admin/authorization` | `P/admin/authorization/index.tsx` | ProLayout | 同上 |
| `./*` | `P/exception/404/index.tsx` | layout:false | 兜底 |

未挂路由的模板遗留页：`P/Welcome.tsx`、`P/Admin.tsx`、`P/table-list/`、`P/chatbot/`、`P/list/`、`P/exception/{403,500}`（403/500 组件存在但路由未引用）。

## 2. ADC 开放平台客户端（`V/adc-open/`，openapi 生成，勿手改）

文件名来自 swagger 中文 tag 拼音。统一 `request` from '@umijs/max'，响应 `{code,msg,data}`，页面以 skipErrorHandler+unwrapResult 消费。

### 2.1 应用管理 `guanlihoutaikaifangpingtaiyingyong.ts`（管理后台开放平台应用）→【portal】AppController（`/open/app`）

| 函数 | 方法 + 端点 | 用途 | 消费页面 |
|---|---|---|---|
| createApp | POST `/admin-api/open/app/create` | 创建应用，自动生成 appKey/appSecret，**完整密钥仅此次返回** | apps/index.tsx、AppFormModal |
| getApp | GET `/admin-api/open/app/get?id` | 详情（密钥仅后 4 位） | AppFormModal（编辑打开时重拉） |
| pageApps | POST `/admin-api/open/app/page` | 分页（appName 模糊/appCode 精确/enabledStatus） | apps/index.tsx ProTable、authorization 应用下拉 |
| resetSecret | PUT `/admin-api/open/app/reset-secret?id` | 重置密钥，原密钥立即失效、授权保留，新密钥仅此次返回 | apps/index.tsx |
| updateApp | PUT `/admin-api/open/app/update` | 修改（appCode 不可变更） | apps/index.tsx |
| updateStatus1 | PUT `/admin-api/open/app/update-status` | 启用/禁用（不允许删除，下线即禁用；签名验证实时生效） | apps/index.tsx |

### 2.2 API 管理 `guanlihoutaikaifangpingtaiApi.ts` →【portal】ApiController（`/open/api`）

| 函数 | 方法 + 端点 | 用途 | 消费页面 |
|---|---|---|---|
| createApi | POST `/admin-api/open/api/create` | 创建（初始草稿） | apis/index.tsx |
| getApi | GET `/admin-api/open/api/get?id` | 详情 | ApiFormModal（编辑重拉） |
| pageApis | POST `/admin-api/open/api/page` | 分页筛选 | apis/index.tsx ProTable |
| publishApi | PUT `/admin-api/open/api/publish?id` | 发布（后端校验转发目标+schema 完整性；前端 isSchemaRegistered 先拦截） | apis/index.tsx |
| unpublishApi | PUT `/admin-api/open/api/unpublish?id` | 下架（可重新发布；鉴权缓存失效） | apis/index.tsx |
| updateApi | PUT `/admin-api/open/api/update` | 修改（apiCode 不可变更；已发布状态同步失效鉴权缓存） | apis/index.tsx |

### 2.3 服务组管理 `guanlihoutaikaifangpingtaifuwuzu.ts` →【portal】ServiceGroupController（`/open/service-group`）

| 函数 | 方法 + 端点 | 用途 |
|---|---|---|
| createGroup | POST `/admin-api/open/service-group/create` | 创建（默认启用） |
| getGroup | GET `/admin-api/open/service-group/get?id` | 详情（GroupFormModal 编辑重拉） |
| pageGroups | POST `/admin-api/open/service-group/page` | 分页；authorization 授予候选下拉 |
| updateGroup | PUT `/admin-api/open/service-group/update` | 修改 |
| updateStatus | PUT `/admin-api/open/service-group/update-status` | 启用/禁用（禁用→组内 API 对所有应用立即不可调用，授权保留） |
| addApiToGroup | POST `/admin-api/open/service-group/add-api` | 组内添加 API（GroupApisModal） |
| removeApiFromGroup | DELETE `/admin-api/open/service-group/remove-api?groupId&apiId` | 组内移除 API |
| listApisByGroup | GET `/admin-api/open/service-group/api-list?groupId` | 组内 API 列表 |

### 2.4 授权管理 `guanlihoutaikaifangpingtaishouquan.ts` →【portal】AuthorizationController（`/open/authorization`）

| 函数 | 方法 + 端点 | 用途 |
|---|---|---|
| grantServiceGroup | POST `/admin-api/open/authorization/app-service-group/grant` | 授予服务组（复活原授权行并更新有效期；DEL open:auth:{appId}） |
| listServiceGroups | GET `/admin-api/open/authorization/app-service-group/list?appId` | 应用已授权服务组 |
| revokeServiceGroup | DELETE `/admin-api/open/authorization/app-service-group/revoke?appId&groupId` | 撤销（逻辑删除，缓存失效） |
| grantTenant | POST `/admin-api/open/authorization/app-tenant/grant` | 授予租户（后端校验租户合法性；DEL open:tenant） |
| listTenants | GET `/admin-api/open/authorization/app-tenant/list?appId` | 应用已授权租户 |
| revokeTenant | DELETE `/admin-api/open/authorization/app-tenant/revoke?appId&tenantId` | 撤销租户（实时校验立即生效） |

### 2.5 门户公开端点 `kaifangpingtaimenhuduandi.ts`（开放平台门户端点）→【open】

| 函数 | 方法 + 端点 | 用途 | 消费页面 |
|---|---|---|---|
| pagePublishedApis | POST `/web/apis` | 已发布 API 目录分页（keyword/groupId），每项带所属服务组，不返回内部寻址字段 | portal/apis.tsx ProTable |
| listPublishedGroups | GET `/web/groups` | 含已发布 API 的服务组列表（apiCount），供分组导航 | portal/apis.tsx useQuery |
| getPublishedApiDetail | GET `/web/api-detail?apiCode` | 已发布 API 详情含 requestSchema/responseSchema；不存在/未发布返回 code=1001008001 | portal/components/ApiDetail.tsx |

三者公开无需签名；统一 HTTP 200，业务错误看 code。

### 2.6 开放网关转发 `openApiDispatcherController.ts` →【open】

dispatch/dispatch1..4：GET/POST/PUT/DELETE/PATCH `/open/**`。**前端页面不直接调用**（契约生成物保留）；打标台走手写签名客户端（§3），外部开发者按门户签名规范自行调用。

### 2.7 汇总 `index.ts`

`V/adc-open/index.ts` 聚合导出上述模块。

## 3. 打标台页面级客户端（`P/station/service.ts`，手写）

BASE = `/open/rpc-api/collection/tagging-station`；所有请求经 `P/station/sign.ts` signRequest 计算 HMAC 四头；USE_MOCK=false（mock 分支保留于 `P/station/_mock.ts`）。链路：【open】验签/防重放/应用鉴权 → 按 path 转发【collection】`TagStationApiImpl`（契约 `adc-data-collection-api/.../api/tagging/TagStationApi.java`，PREFIX=`/rpc-api/collection/tagging-station`，免平台登录/免租户）。

| 函数 | 方法 + 端点（BASE 后缀） | 后端契约方法 | 用途 |
|---|---|---|---|
| stationLogin | POST `/login` | login | 访问码+planNo → stationToken/计划信息/车辆白名单/日期范围 |
| stationOpenTask | POST `/open-task` | openTask | 选车打开作业 → taskId/runningItems（同车同日仅一个进行中作业） |
| stationPanel | GET `/panel?stationToken` | panel | 打标面板（目录链+按钮）+runningItems |
| stationClock | GET `/clock?stationToken` | clock | 服务端时钟（30s 校准） |
| stationStart | POST `/start` | start | 开始打点 → 服务端盖章 startMillis |
| stationStop | POST `/stop` | stop | 停止打点结算记录（clientRequestId 幂等） |
| stationManualRecord | POST `/manual-record` | addManualRecord | 手工补录（**已封装，当前无 UI 入口**） |
| stationRecordList | GET `/record-list?stationToken` | recordList | 当前作业记录列表 |
| stationSubmit | POST `/submit` | submit | 提交作业（未结束打点废弃 discardedCount） |
| stationDeleteRecord | POST `/delete-record` | deleteRecord | 删除记录（clientRequestId 幂等） |
| stationLogout | POST `/logout?stationToken`（签名 POST 空 body） | logout | 登出 |
| stopAllBeacon | POST `/stop`（fetch keepalive，逐 planItemId） | stop | 页面关闭前批量停止计时 |

辅助：signedPost/signedGet（签名+unwrap）、saveStationToken/getStationToken/clearStationToken（联动 clearQueue）、saveTaskInfo/getTaskInfo/clearTaskInfo（sessionStorage）。

## 4. 模板遗留客户端（`V/ant-design-pro/`，活跃路由不消费）

`api.ts`：GET `/api/currentUser`、GET `/api/login/outLogin`、POST `/api/login/account`、GET `/api/notices`、GET/POST/PUT/DELETE `/api/rule`；`login.ts`：POST `/api/login/captcha` 等。由 `C/oneapi.json` 生成，供 `P/table-list/`、`mock/` 模板演示用；`S/access.ts` 的 API.CurrentUser 亦属此域。

## 5. 消费的后端服务与接口域（供全局图谱）

| 后端服务 | 接口域 | 前缀 | 网络路径 | 证据 |
|---|---|---|---|---|
| **adc-portal**（system-server） | 开放平台管控面：应用/API/服务组/授权 26 端点 | `/admin-api/open/**` | 浏览器 → adc-gw 内网网关（Bearer 登录态）→ portal `controller/open/` 四 Controller | `V/adc-open/guanlihoutai*.ts`；portal AppController `@RequestMapping("/open/app")` 等 |
| **adc-open**（网关，仓库不在工作区） | 门户公开端点 3 + 开放转发 dispatcher 5 | `/web/*`、`/open/**` | 浏览器 → adc-open 外网域（dev 走 devServer proxy） | `V/adc-open/kaifangpingtaimenhuduandi.ts`、`openApiDispatcherController.ts`、`C/env-config.ts` |
| **adc-data-collection** | 打标台 RPC 11 端点 | `/open/rpc-api/collection/tagging-station/*` → 内部 `/rpc-api/collection/tagging-station/*` | 浏览器（HMAC 签名）→ adc-open 验签转发 → collection TagStationApiImpl | `P/station/service.ts`；collection TagStationApi.java/TagStationApiImpl.java |
| adc-portal（间接） | Redis 共享缓存键契约 | `open:auth:{appId}` / `open:app:{appKey}` / `open:tenant:{appId}:{tenantId}` | portal 管控变更 DEL，adc-open 读写 | portal `OpenCacheKeyConstants.java` |
| 外部 AI demo | chatbot SSE | `https://api.x.ant.design/api/big_model_glm-4.5-flash`（可 CHAT_API_URL 覆盖） | 遗留页未挂路由 | `P/chatbot/service.ts` |

**不消费**：mining（/admin-api/mining）、management、collection 管理端（/admin-api/collection）——src 内 grep 无命中；CROSS-PROJECT-MAP 的 mining→本仓连线待修正（见 AGENT.md §7 勘误）。
