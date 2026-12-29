# 02 — 前端架构（adc-portal-admin）

> 路径约定见 [AGENT.md](AGENT.md)。模块边界规则吸收自 `docs/01-architecture/module-boundaries.md` 并按代码校验。

## 1. 分层架构

```mermaid
flowchart TB
    subgraph 入口
        MAIN[S/main.ts 装配] --> PERM[S/permission.ts 路由守卫]
        MAIN --> WUJIE[wujie-vue3 + micro:navigate bus]
    end
    subgraph 路由与布局
        PERM --> ROUTER[S/router/index.ts createWebHistory]
        ROUTER --> REMAIN[modules/remaining.ts 静态路由]
        ROUTER --> DYN[后端菜单动态路由 addRoute]
        DYN --> LAYOUT[S/layout/MicroLayout.vue 统一菜单外壳]
        LAYOUT --> HOST[V/micro/MicroAppHost.vue wujie/iframe 容器]
        LAYOUT --> PAGE[业务页面 V/**]
    end
    subgraph 状态
        USER[store user 权限/角色] --> PERM
        PSTORE[store permission 路由树] --> DYN
        DICT[store dict 字典] --> PAGE
        PRESET[clipSearchPreset/miningTaskPreset/datasetClipDraft] --> PAGE
    end
    subgraph 请求层
        PAGE --> API[A/** 10 域 API 客户端]
        API --> REQ[S/config/axios/index.ts get/post/put/delete/download/upload]
        REQ --> SVC[service.ts axios 实例+拦截器]
        SVC --> GW[网关 VITE_BASE_URL + /admin-api]
        SVC --> LABEL[VITE_LABEL_API_URL /dl/ /data-label/]
        SVC --> PIPE[VITE_PIPELINE_API_URL /pipeline/]
    end
```

边界规则（`docs/01-architecture/module-boundaries.md`）：api 层不含 UI；views 不直接建 axios 实例（例外：`A/label/catalog.ts` getCurrentChangeTagTree 为绕开统一 401 处理直接用裸 axios；`A/logsim/task.ts` 独立实例）；components 原则上无业务（DictTag/ConfigGlobal 例外读 store）。

## 2. 路由体系

### 2.1 静态路由（`S/router/modules/remaining.ts`）

- `/`（Home，MicroLayout，redirect `/data/slice`）、`/redirect/:path(.*)`、`/user/profile`、`/user/notify-message`、`/dict/type/data/:dictType`、`/codegen/edit`、`/job/job-log`。
- 登录族：`/login`、`/sso`、`/social-login`、`/open-login-callback`（统一登录回调）。
- 错误页：`/403` `/404` `/500` + 兜底 `/:pathMatch(.*)*`。
- 业务直达：`/tag/collection/plan/detail`（打标计划详情）、`/data-labeling/taskManage`（+`batch`/`clip` 子路由；入口 name 特意用 `DataLabelTaskListEntry` 避免与动态菜单同名路由互相替换）。
- 微前端 catch-all：`/data-collection/:subPath(.*)*`、`/data-management/…`、`/data/visualization/…`、`/pipeline/…`、`/logsim/…`、`/clip-viewer/…`、`/ml-platform/…`、`/data-dashboard/slice-analysis-dashboard/…`、`/problem-analysis/…` → 全部渲染 `V/micro/MicroAppHost.vue`，`meta.query.appKey` 指定子应用。
- 开放平台旧路径 redirect：`/open/open-platform-admin/*` → `/system/open-platform-admin/*`。

### 2.2 动态路由生成（后端菜单驱动）

```mermaid
sequenceDiagram
    participant G as permission.ts beforeEach
    participant U as userStore
    participant P as permissionStore
    participant H as routerHelper.generateRoute
    participant R as vue-router
    G->>U: setUserInfoAction()
    U->>U: GET /system/auth/get-permission-info
    U->>U: wsCache(USER/ROLE_ROUTERS=menus)
    G->>P: generateRoutes()
    P->>P: filterExcludedRoutes(屏蔽 /member /mall /ai 等 + trigger/version-management)
    P->>H: generateRoute(menus, isRoot=true)
    H->>H: import.meta.glob 精确匹配 component→views 组件
    H->>H: 根级补 / · 同名折叠 · component?query 解析
    P->>P: addRouters = routerMap + 404 兜底; routers = remaining + routerMap
    G->>R: addRoute(每条) → next(redirect 带参重放)
```

关键实现（`S/utils/routerHelper.ts`）：
- `modules = import.meta.glob('../views/**/*.{vue,tsx}')`；菜单叶子用**精确路径匹配**（归一化去 `../views/` 与扩展名后 `===`），避免 V1 `label/*` 误命中 V2 `data-label/*`。
- `component` 含 `?` → qs.parse 进 `meta.query`（MicroAppHost 的 appKey/entryUrl 即此机制）。
- 顶级目录挂 `MicroLayout`，非顶级目录挂 `ParentLayout`（仅 RouterView 占位，防重复外壳）；顶级非目录菜单自动包一层 MicroLayout 父路由。
- vue-router 5 适配：根级相对路径补 `/`（防 Invalid path 崩溃）；父子同名 → 父改名 `xxxParent` 并折叠同名叶子；`flatMultiLevelRoutes` 把 >2 级嵌套拍平（keep-alive 兼容）。
- `S/router/index.ts`：`router.onError` 捕获动态 import 失败（构建后 chunk 哈希变化）→ `window.location.assign(to.fullPath)`；`S/main.ts` 监听 `vite:preloadError` → reload。`resetRouter` 白名单保留 Redirect/Login/NoFound/Home。

### 2.3 导航守卫（`S/permission.ts`）

- `/open-login-callback` 直接放行（先换新会话，不能被旧 token 初始化拦截）。
- 有 token：`syncSharedCookies()`；去 `/login` 且无 redirect → 重定向 `/`；首次进入并行加载字典（`dictStore.setDictMap`）、fa 图标（`registerFaIcons`）、用户信息、动态路由；失败 → `/login?redirect=…`。
- 无 token：白名单 `['/login','/social-login','/open-login-callback','/auth-redirect','/bind','/register','/oauthLogin/gitee']` 放行，其余重定向登录。
- afterEach①：duplicated 导航且命中子应用入口 → `bumpMicroAppReset(app.name)` 重建子应用（wujie sync 写地址栏不经 vue-router，重复点菜单「没反应」的兜底）；afterEach②：useTitle + NProgress done。

## 3. 布局

- **MicroLayout**（`S/layout/MicroLayout.vue`，TSX）：当前实际主外壳。左侧 Logo+Menu（消费 `permissionStore.getIntegratedRouters` 统一菜单树）、顶部 ToolHeader、TagsView 页签、ElScrollbar+AppView 内容区；移动端抽屉+遮罩。
- **Layout**（`S/layout/Layout.vue`）：传统多模式布局（useRenderLayout），保留供切换。
- 统一菜单树 `buildIntegratedRouters`（`S/store/modules/permission.ts`）：宿主权限路由树为唯一真相源；`HIDDEN_MENU_PREFIXES=['/data-collection','/data-management']` 路由仍注册但菜单不展示（由后端菜单树驱动分组）；`SUB_APP_GROUP_CONFIG` 当前为空数组。
- 主题：`S/config/theme.ts` + `S/styles/theme.scss`/`semantic.scss`/`var.css`，业务只用 `--app-*` 语义变量；appStore 持久化主题/布局偏好，`THEME_PRESET_VERSION` 变更时重置预设。

## 4. 权限控制

| 层级 | 机制 | 代码 |
|---|---|---|
| 菜单/路由 | 后端按角色过滤菜单树；前端再过滤 EXCLUDED_ROUTE_PATHS 与禁用组件 | `S/store/modules/permission.ts` |
| 按钮 | `v-hasPermi="['system:user:create']"`（无权限直接移除 DOM）、`v-hasRole` | `S/directives/permission/hasPermi.ts`/`hasRole.ts` |
| 函数 | `checkPermi()` / `checkRole()`（super_admin 短路） | `S/utils/permission.ts` |
| 子应用 | `getMicroMenusByApp`/`getMicroPermissionsByApp`：按 basePath/appKey 裁剪菜单与权限（`*:*:*` 与 `appKey:` 前缀放行） | `S/store/modules/permission.ts` |
| 请求 | 后端二次鉴权（Bearer token + tenant-id）；前端 401 统一刷新/重登 | `S/config/axios/service.ts` |

权限数据源：`getInfo()`（GET `/system/auth/get-permission-info`）返回 `{user, roles, permissions, menus}`；permissions 存 `Set<string>`，超管通配 `*:*:*`。

## 5. 请求层封装

```mermaid
flowchart LR
    CALL[API 函数] --> WRAP[index.ts request 包装 Content-Type]
    WRAP --> AX[service.ts axios 实例 baseURL=base_url timeout=30s]
    AX --> RI[请求拦截器]
    RI -->|/dl/ /data-label/| LB[labelApiUrl 分流]
    RI -->|/pipeline/| PB[pipelineApiUrl 分流]
    RI --> TOK[Bearer token + tenant-id/visit-tenant-id]
    TOK --> ENC[isEncrypt→AES 加密+X-Api-Encrypt]
    ENC --> BE[后端]
    BE --> RO[响应拦截器]
    RO -->|blob/arraybuffer| DL[直接返回二进制]
    RO -->|code 0/200| OK[返回 data]
    RO -->|401| REF[retryAuthorizedRequest 刷新单飞]
    RO -->|500/901/其他| ERR[ElMessage/ElNotification + reject]
```

- `S/config/axios/config.ts`：`base_url=joinUrl(VITE_BASE_URL,VITE_API_URL)`、`request_timeout=30000`、`result_code=200`、默认 `application/json`。
- `S/config/axios/index.ts`：get/post/postOriginal/put/patch/delete/download(blob)/upload(multipart)；**统一解包返回 `res.data`**（业务层拿到的是后端 CommonResult.data）。例外：`A/data-label/request.ts` 只包 post 且**不解包**（V2 后端 Result 包装由调用方读 res.data）。
- 拦截器/刷新/错误处理细节见 [06-data-flows.md](06-data-flows.md)。
- GET 防缓存头、POST form-urlencoded qs 序列化、paramsSerializer `qs.stringify(allowDots)`。

## 6. 状态管理（Pinia）

`S/store/index.ts`：createPinia + pinia-plugin-persistedstate。11 个模块（详见 03）：

| 模块 | 职责 | 持久化 |
|---|---|---|
| user | 用户/permissions(Set)/roles/isSetUser | wsCache(USER) 手动 |
| permission | routers/addRouters/menuTabRouters + 统一菜单树 | persist:false（菜单走 wsCache roleRouters） |
| app | 布局/主题/侧栏/页签/水印/移动端 | wsCache 手动 |
| dict | 字典 Map | sessionStorage 60s |
| locale / lock / tagsView | 语言 / 锁屏 / 页签 | 各自策略 |
| clipSearchPreset | 挖掘任务→检索页条件预设 | persist:true |
| miningTaskPreset | 任务→新建数据集锁定预设 | persist:true |
| datasetClipDraft | 圈选 clipNo 跨路由草稿 | 手动同步 sessionStorage（租户+账号 key，TTL 30min） |
| bpm/ | 模板遗留工作流状态 | — |

## 7. 微前端架构

- 注册表 `S/micro-apps.ts`：main(主应用)、data-collection/data-management/pipeline/logsim/clip-viewer/ml-platform（type=micro，wujie）、data-labeling（standalone，本地页面全屏）、data-visualization/slice-analysis-dashboard/problem-analysis（iframe，traffic-viewer 与阿里云 BI）。
- 容器 `V/micro/MicroAppHost.vue`：appKey 来自 `meta.query.appKey` 或路径前缀匹配；entryUrl 支持菜单级覆盖（`component=micro/MicroAppHost?entryUrl=…`）；`normalizeInnerPath` 把宿主路径映射为子应用内部路径（含 logsim 旧菜单 `/sim/{taskType}` → `/sim?taskType=` 兼容）；resetNonce 变化销毁重建 WujieView。
- 会话共享：`getMicroAppProps()` 传 `token/getAccessToken()/refreshAccessToken/tenantId/visitTenantId/baseUrl`；wujie 启动 props 是快照，子应用经函数读当前会话；父域 Cookie 兜底（`S/utils/auth.ts`）。
- 跨应用导航：`WujieVue.bus.$on('micro:navigate')` 白名单 `['/dataset','/data-mining/search']`（`S/main.ts`）。
- nginx 对 js/mjs 加 CORS 头（map 限定 localhost/127.0.0.1/*.deepway-inc.com），供跨域 wujie 拉取子应用资源（`nginx.conf`）。

## 8. 构建配置架构

- `vite.config.ts`：base=VITE_BASE_PATH；server.port=VITE_PORT/host 0.0.0.0；**本地代理已注释**（后端网关支持跨域，直连 VITE_BASE_URL）；alias `@/→src/`；scss `charset:false` + additionalData 自动注入 variables.scss（variables/global.module 自身跳过防重复注入）；build terser（drop_console/debugger 按环境）、outDir=VITE_OUT_DIR、codeSplitting 仅 echarts 单独分组（form-create 不单独分组，防 element-plus 被并入入口静态依赖）。
- `B/index.ts` 插件：Vue/VueJsx/UnoCSS/progress/ElementPlus 样式按需/AutoImport（vue、vue-router、useI18n、useMessage、useTable、useCrudSchemas、required、DICT_TYPE）/Components（**AppSelectResolver 把 ElSelect 全局替换为 `S/components/Select/index.vue`**，多选自带复选框+全选/反选；必须排在 ElementPlusResolver 前）/构建期 ESLint/VueI18n/svg-icons/gzip 压缩(>10KB 产 .gz)/Ejs/top-level-await。
- UI 契约：`AGENTS.md` + `scripts/check-ui.mjs`（DataTablePage 栅格/按钮归属/语义变量等静态检查）。