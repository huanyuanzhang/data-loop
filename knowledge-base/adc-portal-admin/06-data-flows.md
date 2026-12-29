# 06 — 数据流（adc-portal-admin）

> 路径约定见 [AGENT.md](AGENT.md)。核心文件：`S/config/axios/service.ts`（367 行）、`S/utils/auth.ts`、`S/permission.ts`、`S/store/modules/{user,permission,dict}.ts`。

## 1. 请求拦截器（service.ts L63-129）

按序执行：
1. **baseURL 分流**：`/dl/`、`/data-label/` 开头且配置 `VITE_LABEL_API_URL` → 改 baseURL 到标注后端；`/pipeline/` 开头且配置 `VITE_PIPELINE_API_URL` → pipeline 服务。
2. **token 注入**：`requiresAccessToken(config)`（L48）= `headers.isToken!==false` 且 url 不含白名单 `['/login','/auth/refresh-token']`（白名单带 /auth 前缀，防业务接口 `/collection/trigger/tasks/refresh-token-by-events` 误判）。命中白名单删除 Authorization/visit-tenant-id；否则 `Authorization='Bearer '+getAccessToken()`。
3. **租户头**：`VITE_APP_TENANT_ENABLE==='true'` 时 `tenant-id=getTenantId()`；有 Authorization 且存在访问租户时加 `visit-tenant-id`（租户切换拜访场景）。
4. **GET 防缓存**：Cache-Control/Pragma no-cache；POST form-urlencoded 时 qs.stringify body。
5. **API 加密**：`headers.isEncrypt && !isEncrypted` → `ApiEncrypt.encryptRequest(data)`（AES-ECB，`S/utils/encrypt.ts`）+ 加密标识头 `X-Api-Encrypt:true`（`VITE_APP_API_ENCRYPT_HEADER`）。登录接口显式 `isEncrypt:false`。

## 2. 响应拦截器与错误处理（L132-234）

```mermaid
flowchart TD
    R[响应] --> DEC{X-Api-Encrypt:true?}
    DEC -->|是| AES[ApiEncrypt.decryptResponse]
    DEC -->|否| BLOB
    AES --> BLOB{responseType blob/arraybuffer?}
    BLOB -->|是且非 json| RET[直接返回二进制]
    BLOB -->|json| PARSE[Response.json 解析]
    BLOB -->|否| CODE{data.code}
    PARSE --> CODE
    CODE -->|0/200| OK[返回 data 整体, index.ts 再解包 .data]
    CODE -->|401| AUTH[retryAuthorizedRequest]
    CODE -->|500| M500[ElMessage errMsg500 + reject]
    CODE -->|901| M901[ElMessage HTML 演示环境提示 + reject]
    CODE -->|ignoreMsgs| IGN[静默 reject 无效/过期刷新令牌]
    CODE -->|其他非0| NOTI[ElNotification.error msg + reject]
    HTTP[HTTP 层错误] --> H401{status 401 且需 token?}
    H401 -->|是| AUTH
    H401 -->|否| MSG[Network Error/timeout/status 映射 i18n 提示]
```

- `silent:true`（SilentRequestConfig）抑制所有全局提示，错误仍 reject 给调用方自行回退（如 published/progress、current-change）。
- `ignoreMsgs=['无效的刷新令牌','刷新令牌已过期']`：只抑制提示；「无效的刷新令牌」在 code≠0 分支直接 `handleAuthorized()` 登出。
- 业务码 401 但请求本身免 token（登录失败）→ 不刷新，直接 reject（防重复消费社交授权码）。
- 错误文案映射 `S/config/axios/errorCode.ts` + i18n `sys.api.*`。

## 3. Token 刷新（单飞 + 至多重试一次）

```mermaid
sequenceDiagram
    participant R1 as 请求A(401)
    participant R2 as 请求B(401,并发)
    participant S as service.ts
    participant BE as /system/auth/refresh-token
    R1->>S: retryAuthorizedRequest(configA)
    R2->>S: retryAuthorizedRequest(configB)
    S->>S: refreshTokenPromise 单飞(共用一次刷新)
    S->>BE: 裸 axios POST params refreshToken + tenant-id(resolveTenantId)
    BE-->>S: TokenType → 校验 code/字段 → getRefreshToken()===本次值?
    S->>S: setToken(新) / failedRefreshToken=undefined
    S->>S: configA._authRetried=true, 换新 Authorization
    S->>S: isEncrypt→isEncrypted=true(防重复加密)
    S-->>R1: service(configA) 重放
    S-->>R2: service(configB) 重放
    Note over S: 刷新失败→failedRefreshToken=该值(熔断)→handleAuthorized
```

关键函数（service.ts）：
- `refreshToken(value)`(L259)：全局 `refreshTokenPromise` 单飞；**裸 axios**（不走 service 拦截器，防递归）；`resolveTenantId()`(L241) localStorage 丢失时回退 TENANT_ID Cookie 并自愈写回；成功校验 code∈{0,200} 且 accessToken/refreshToken 均为非空字符串；**会话已切换（getRefreshToken()!==本次值）则丢弃结果**；失败记 `failedRefreshToken`（同一刷新令牌不再重试）。
- `retryAuthorizedRequest(config)`(L314)：`_authRetried` 每请求至多重试一次；旧 token 迟到响应若当前 token 已更新则直接重放不再刷新；刷新等待期间切换新会话 → 用新会话重试不弹旧过期提示。
- `refreshAccessToken()`(L303)：导出给 wujie 子应用共用（`getMicroAppProps`），同一单飞与失效提示。
- `handleAuthorized()`(L341)：`isRelogin.show` 全局一次；已在 login 页不弹窗；ElMessageBox「重新登录」→ `resetRouter()` + `deleteUserCache()` + `removeToken()` + `window.location.href=自身`（重走守卫）。
- 守卫初始化用户信息期间 `isRelogin.show=true`（`S/permission.ts` L95），抑制并发 401 弹窗。

## 4. 会话存储与跨应用共享（S/utils/auth.ts）

| 存储 | 键 | 说明 |
|---|---|---|
| wsCache(localStorage) | ACCESS_TOKEN/REFRESH_TOKEN | 真源，`{c,e,v}` 包装 |
| 父域 Cookie | ACCESS_TOKEN/REFRESH_TOKEN/TENANT_ID/VISIT_TENANT_ID | domain=.deepway-inc.com; secure; SameSite=Lax; 7 天；localhost 退化 path=/ |
| wsCache | tenantId/visitTenantId/unifiedLoginTenantId/loginForm/user/roleRouters | 租户/记住我/用户/菜单 |
| sessionStorage | dictCache(60s)/dataset:create:draft:<tenant>:<user>(30min) | 字典/圈选草稿 |

- `syncSharedCookies()`(L68)：每次导航有会话即重写 Cookie（消除 localStorage 有会话但 Cookie 缺失空窗；登出后不写防复活）。注释明确：不解决同父域多环境互相覆盖。
- `getTenantId()`(L126) 兜底自愈：子应用裸 setItem 破坏 wsCache 包装时，识别裸数字并修复回包装格式。
- wujie props（`S/micro-apps.ts` getMicroAppProps）：token 快照 + `getAccessToken()` 函数 + `refreshAccessToken` + tenantId/visitTenantId/baseUrl；子应用刷新走宿主单飞。
- 登录跳外部 URL（可视化工程）：query 追加 accessToken/tenantId/refreshToken（LoginForm handleLogin / OpenLoginCallback completeLogin）。

## 5. 权限数据流

```
后端菜单表(system_menu) ──角色过滤──> GET /system/auth/get-permission-info
  → userStore{permissions:Set, roles, user} + wsCache(USER, ROLE_ROUTERS)
  → permissionStore.generateRoutes → filterExcludedRoutes → generateRoute
  → addRouters(注册路由) / routers(菜单树=remaining+动态)
  → getIntegratedRouters(隐藏 /data-collection /data-management 前缀) → Menu 组件
  → 按钮 v-hasPermi(permissions.has) / v-hasRole(roles)
  → 子应用 getMicroPermissionsByApp(appKey 前缀裁剪) → wujie props/菜单
```

- 权限标识形如 `system:user:create`；超管 `*:*:*`；角色超管 `super_admin`。
- 菜单 CRUD 在 `V/system/menu/`（`A/system/menu`），改菜单后需重新登录/刷新拉取（roleRouters 缓存于 wsCache）。
- 字典流：守卫异步 `dictStore.setDictMap()` → sessionStorage 命中直接用；否则 `getSimpleDictDataList()`（`A/system/dict/dict.data.ts`）全量 → 按 dictType 分组 Map → 缓存 60s；`DICT_TYPE` 枚举（`S/utils/dict.ts`，如 TAG_SOURCE_TYPE='tag_source_type'）+ `getStrDictOptions/getDictLabel` 供筛选下拉与 DictTag 渲染。

## 6. URL 状态与跨页预设流

- `useUrlTableState`（`S/hooks/web/useUrlTableState.ts`）：查询/分页时 `syncToUrl` 写 query（number/boolean/alwaysKeys 类型还原，数组 JSON 串）；前进后退/keep-alive 恢复触发 `onRestore` 查询；编辑表单不写 URL。检索页标签条件经 toUrlTagGroups 精简序列化（L1656）。
- 大条件跨页走 Pinia persist：clipSearchPreset（任务→检索）、miningTaskPreset（任务→新建数据集锁定）；圈选 clipNo 走 datasetClipDraft（手动同步 sessionStorage，可 catch 配额失败；`deleteUserCache` 时 `clearAllOwners()` 防串号）。
- 子应用→宿主：`micro:navigate` bus 白名单 `['/dataset','/data-mining/search']`（S/main.ts L74）。

## 7. 环境变量与代理

- **无本地 dev 代理**：`vite.config.ts` server.proxy 整段注释（后端网关已支持跨域），浏览器直连 `VITE_BASE_URL`（测试/生产网关域名）。
- 环境矩阵见 07；关键变量：`VITE_BASE_URL`（网关）、`VITE_API_URL=/admin-api`、`VITE_LABEL_API_URL`（标注直连，可注释回退）、`VITE_PIPELINE_API_URL`、`VITE_APP_TENANT_ENABLE`、`VITE_APP_CAPTCHA_ENABLE`、`VITE_APP_API_ENCRYPT_*`（密钥占位）、`VITE_MICRO_*_URL`（子应用地址）、`VITE_APP_IHOME_*`/`VITE_APP_DINGTALK_*`（统一登录，占位）、`VITE_CLIP_VIEWER_BASE_URL`、`VITE_OPEN_PORTAL_URL`。
- 类型声明 `types/env.d.ts`（ImportMetaEnv）；⚠️ 部分实际使用的变量（VITE_MICRO_*、VITE_PIPELINE_API_URL、VITE_BAIDU_MAP_KEY 等）未全部列入声明，靠 vite/client 兜底。
- 生产跨域：nginx 对 js/mjs 按 Origin map（localhost/127.0.0.1/*.deepway-inc.com）加 `Access-Control-Allow-Origin` + `Cross-Origin-Resource-Policy: cross-origin`，供 wujie 跨域 fetch 子应用资源（`nginx.conf`）。
- API 加密数据流：请求 body AES 加密→`X-Api-Encrypt:true`→后端解密处理→响应加密→前端按响应头解密→JSON 解析；重试请求 `isEncrypted` 标记防二次加密（service.ts L338）。