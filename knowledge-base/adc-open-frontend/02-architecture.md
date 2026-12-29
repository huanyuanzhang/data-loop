# 02 — 前端架构（adc-open-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以函数/组件名为准。

## 1. 总体架构

```mermaid
flowchart LR
    subgraph 浏览器["adc-open-frontend（单仓三站点）"]
        PORTAL["开发者门户<br/>/ /sign /apis /errors<br/>P/portal/*"]
        ADMIN["管理后台<br/>/open-platform-admin/*<br/>P/admin/*"]
        STATION["打标台<br/>/station/:planNo(/panel)<br/>P/station/*"]
    end
    subgraph 宿主["adc-portal-admin（Wujie 宿主）"]
        HOST["micro/MicroAppHost?appKey=open<br/>挂载前缀 /open，props 注入 token"]
    end
    HOST -- "Wujie 加载内网域名" --> ADMIN
    PORTAL -- "/web/*（公开无签名）" --> OPENGW
    ADMIN -- "/admin-api/open/*（Bearer 登录态）" --> ADCGW["adc-gw 内网网关<br/>adc-gw[-test].deepway-inc.com"]
    STATION -- "/open/rpc-api/collection/tagging-station/*<br/>HMAC 四签名头" --> OPENGW["adc-open 网关（外网）<br/>adc-open[-test].deepway.com<br/>/open/** 验签转发 + /web/* 门户端点"]
    ADCGW --> PORTALBE["adc-portal system-server<br/>controller/open/{App,Api,ServiceGroup,Authorization}Controller"]
    OPENGW -- "按 path 转发" --> COLLECT["adc-data-collection<br/>TagStationApiImpl"]
    OPENGW -- "按 API 注册寻址" --> BACKENDS["各后端服务<br/>HTTP 直连 / FEIGN Nacos 发现"]
    PORTALBE -- "管控变更 DEL" --> REDIS[("Redis 共享键<br/>open:auth:{appId}<br/>open:app:{appKey}<br/>open:tenant:{appId}:{tenantId}")]
    OPENGW -- "读写鉴权缓存" --> REDIS
```

证据：`C/routes.ts`、`C/env-config.ts`、`S/requestErrorConfig.ts`、`P/station/service.ts`（BASE 前缀）、`docs/features/adc-open-portal/README.md`；对端锚点：adc-portal `adc-portal-system-server/src/main/java/com/deepway/adc/system/controller/open/`、adc-portal `adc-portal-system-api/.../enums/open/OpenCacheKeyConstants.java`、adc-data-collection `adc-data-collection-api/.../api/tagging/TagStationApi.java` 与 server `TagStationApiImpl.java`。

## 2. 路由与布局

### 2.1 路由树（`C/routes.ts`，声明式，未挂路由的页面不编译）

```
/station/:token                layout:false → P/station/layout.tsx（全屏浅色，title=采集车打标平台）
├── /station/:token            → P/station/login.tsx（:token 实为 planNo，login.tsx useParams 后改名使用）
└── /station/:token/panel      → P/station/panel.tsx
/                              layout:false → P/portal/layout.tsx（自建顶部导航 NAV_ITEMS 四项）
├── /                          → P/portal/index.tsx（接入指南，静态）
├── /sign                      → P/portal/sign.tsx（签名规范，静态）
├── /apis                      → P/portal/apis.tsx（API 目录，ProTable + 页内详情切换）
└── /errors                    → P/portal/errors.tsx（错误码静态表）
/open-platform-admin           name:管理后台 icon:CloudServerOutlined → ProLayout（plugin-layout）
├── redirect → /open-platform-admin/apps
├── apps                       → P/admin/apps/index.tsx
├── apis                       → P/admin/apis/index.tsx
├── groups                     → P/admin/groups/index.tsx
└── authorization              → P/admin/authorization/index.tsx
./*                            layout:false → P/exception/404
```

### 2.2 布局三层

1. **ProLayout**（仅管理后台）：`C/config.ts` layout 插件 + `C/defaultSettings.ts`（side 布局、深色侧边栏 #001529、主色 #2f54eb、title「ADC 开放平台」、logo:false）；运行时 `S/app.tsx` layout 配置 menuItemRender（Link prefetch）、actionsRender（LangDropdown，可被 settings.locale=false 关闭）、footerRender、自定义 ErrorBoundary。
2. **门户自建布局**：`P/portal/layout.tsx` sticky 顶栏 + NAV_ITEMS 高亮（useLocation 前缀匹配）+ Outlet；Tailwind 类 + 内联样式。
3. **打标台自建布局**：`P/station/layout.tsx` 100vh 全屏 + Outlet；panel 内部 JobInfoSidebar（左）+ Tabs（右：打标面板/时段记录），移动端（≤768px）自然滚动、侧栏可折叠（`P/station/panel.tsx` scrollHeight 计算、`JobInfoSidebar.tsx` mobileExpanded）。

### 2.3 Wujie 微前端嵌入（管理后台）

- 检测：`S/utils/microApp.ts` `isWujieEmbedded()`（`__POWERED_BY_WUJIE__` 或 props.embedded）；`shouldUseEmbeddedOpenPlatformAdminLayout()` 仅当嵌入路径（props.innerPath/currentPath）或浏览器路径命中 `/open-platform-admin` 前缀才返回 true。
- 生效：`S/app.tsx` layout 返回 `pure:true` + menuRender/headerRender/footerRender/actionsRender/collapsedButtonRender 全 false + contentStyle 清零；rootContainer 中 `EmbeddedAdminBodyState` 给 body 切换 `embedded-open-platform-admin` 类。
- 宿主约定（docs/features/adc-open-portal/README.md）：adc-portal-admin 以 appKey=open、挂载前缀 /open 注册，页面映射 `/open/open-platform-admin/apps` → 本仓 `/open-platform-admin/apps`；入口为内网域名。
- 配套部署：`nginx.conf` CORS 全开（Access-Control-Allow-Origin * + Cross-Origin-Resource-Policy cross-origin + OPTIONS 204）供宿主跨域 fetch 入口 HTML；`C/config.ts` exportStatic 为每路由生成 index.html，nginx `try_files $uri $uri/index.html /index.html` 避免目录补斜杠 301 破坏 HTTPS scheme。
- 构建器决策：保持 Webpack（max build），因 Wujie 将外部脚本内联注入，UtooPack 依赖 `document.currentScript.src` 会失效（docs/features/frontend-runtime/README.md 决策表）。

## 3. 权限与鉴权架构

**本仓没有前端登录页与 RBAC**（模板 /user/login 已移除）：

| 站点 | 鉴权方式 | 代码锚点 |
|---|---|---|
| 门户 | 完全公开，/web/* 无需签名无需登录 | `V/adc-open/kaifangpingtaimenhuduandi.ts` 注释 |
| 管理后台（嵌入） | Wujie props.token → 拦截器注入 `Authorization: Bearer <token>`（宿主 adc-portal-admin 的平台登录态） | `S/utils/microApp.ts` getWujieAccessToken、`S/requestErrorConfig.ts` requestInterceptors |
| 管理后台（独立） | 同拦截器兜底读 localStorage/sessionStorage `ACCESS_TOKEN`；无 token 时依赖内网网关登录态，未登录接口 401，页面 toast+空态不白屏 | 同上；docs/features/adc-open-portal/README.md 验证节 |
| 打标台 | 双层：8 位访问码（login）→ stationToken（后续所有请求体/查询携带）；接口层 HMAC 签名（应用凭证） | `P/station/login.tsx`、`P/station/service.ts`、`P/station/sign.ts` |

- `S/access.ts` canAdmin 依赖 initialState.currentUser，但 `S/app.tsx` getInitialState 仅返回 `{settings}`，currentUser 从未注入 → **canAdmin 恒 false，且活跃路由未配置 access 属性**，该文件为模板遗留（有单测 `S/access.test.ts`）。
- 管理端数据权限由后端 adc-portal 承担（平台登录态 + 接口权限），前端不做菜单级权限裁剪。

## 4. 请求层架构

```mermaid
flowchart TD
    A["页面调用<br/>V/adc-open/*（生成客户端）或 P/station/service.ts（手写签名客户端）"] --> B["umi request（axios 封装，plugin-request）<br/>S/app.tsx request = { baseURL:'', ...errorConfig }"]
    B --> C["requestInterceptors（S/requestErrorConfig.ts）<br/>1. ENABLE_DOMAIN_REWRITE 时按前缀查 API_DOMAINS 改写 baseURL<br/>2. dev 且 /open/ 例外：不改写，走 devServer proxy<br/>3. getWujieAccessToken() 有值则加 Authorization Bearer"]
    C --> D["后端响应 {code,msg,data}"]
    D --> E{"调用方是否 skipErrorHandler:true？"}
    E -- "是（全部业务页面）" --> F["unwrapResult（S/utils/openResult.ts）<br/>code=0/200 → data；否则 throw Error(msg)"]
    F --> G["页面自处理：message.error / ProTable 空态 / react-query onError"]
    E -- "否（模板遗留路径）" --> H["errorThrower 按 {success,errorCode} 约定抛 BizError<br/>errorHandler 按 showType 分级提示"]
```

- 生成客户端统一 `import { request } from '@umijs/max'`（`C/config.ts` openAPI.requestLibPath）。
- **双约定并存是历史包袱**：errorConfig 的 ResponseStructure 是 Pro 模板 `{success,data,errorCode,errorMessage,showType}`；ADC 后端实际 `{code,msg,data}`。业务代码全部 `skipErrorHandler:true` + unwrapResult 自行解包（grep 可见于 P/admin/*、P/portal/apis.tsx、ApiDetail.tsx）；打标台 service.ts 自带 unwrap（仅 code===0）。
- 服务端状态：管理后台/门户用 **React Query**（useQuery/useMutation，`@umijs/max` 导出或 @tanstack/react-query 直引）；列表页用 **ProTable request** 自管分页；打标台用 **useState + 自定义 hook**（useTagTimer），无全局 store。
- 响应拦截器为空数组（`S/requestErrorConfig.ts` responseInterceptors: []）。

## 5. 状态管理

| 层 | 机制 | 内容 |
|---|---|---|
| 全局初始状态 | plugin-initialState（`S/app.tsx` getInitialState） | 仅 settings（defaultSettings），无用户信息 |
| 服务端状态 | React Query 缓存 | queryKey：`['open','public','groups']`（门户服务组）、`['apps','all']`、`['groups','all']`、`['authz','groups',appId]`、`['authz','tenants',appId]`（授权页）；mutation 成功后 refetch/actionRef.reload |
| 页面局部状态 | useState/useRef | ProTable actionRef、Modal 开关、editing 记录、打标台 timers/pending/records/clock |
| 打标台会话 | sessionStorage | `station_token`、`station_task`（open-task 响应）、`station_offline_queue`（离线操作队列）——同生命周期，刷新不丢、关闭即清 |
| 打标台免验缓存 | localStorage | `station_verified_{accessCode}_{yyyy-MM-dd}`（当日选车免二级确认） |
| 宿主 token | Wujie props / localStorage / sessionStorage | `ACCESS_TOKEN`（读取优先级见 06） |
| 表格列偏好 | localStorage | ProTable columnsState persistenceKey（如 `portal-published-apis`） |

无 Redux/Zustand/dva；plugin-model 已启用（`C/config.ts` model:{}）但 src 下无自定义 model 文件。

## 6. 构建与工程管线

- **构建器**：Umi Max（Webpack）。`C/config.ts`：hash:true（增量发布防缓存）、publicPath '/'、esbuildMinifyIIFE、routePrefetch + manifest（路由预加载）、exportStatic（每路由独立 HTML，配合 nginx 深链）、headScripts 注入 `public/scripts/loading.js` 防首屏白屏、chainWebpack 注册 md-raw-loader（.md 作为文本导入，供门户/文档页使用）。
- **插件集**：model / initialState / layout / locale（默认 zh-CN，antd 联动，baseNavigator）/ antd（appConfig + configProvider variant:'filled'，字体 AlibabaSans）/ request / reactQuery / access / moment2dayjs / analytics（GA4）/ tailwindcss / openapi / request-record。
- **契约生成**：openAPI 双条目（oneapi.json → services/ant-design-pro；open-api.json → services/adc-open，projectName:'adc-open'，mock:false）。重录流程见 07 §4。
- **define 注入**：process.env.{CI,COMMIT_HASH,UMI_ENV,STATION_APP_KEY,STATION_APP_SECRET} + __APP_VERSION__/__UMI_VERSION__（`C/config.ts` define）。COMMIT_HASH 优先环境变量，回退构建机 `git rev-parse HEAD`。
- **别名**：`@`→src（tsconfig paths）、`@@`→src/.umi、`@root`→项目根（config alias + tsconfig）。
- **质量**：Biome（biome.json）+ husky/lint-staged/commitlint；Vitest（happy-dom）；`scripts/fix-tpl-preload.js` 为 Trae 环境 .tpl 透明编码问题的 fs.readFileSync 拦截修复（*:trae 脚本专用）。

## 7. 架构约束清单（改代码前核对）

1. 勿改 `S/.umi/`（生成物）与 `V/ant-design-pro/`、`V/adc-open/`（openapi 生成，契约变更走重录流程）。
2. 新页面挂 `C/routes.ts` 才会编译；页面级代码就近放 `P/<feature>/`（AGENTS.md 约束）。
3. 业务请求一律 `skipErrorHandler:true` + unwrapResult，勿依赖模板 errorThrower。
4. 打标台新接口必须走 `P/station/service.ts` signedPost/signedGet（签名 pathWithQuery 必须与实际请求 URL 完全一致，含查询串编码）。
5. 样式优先级 Tailwind > antd-style > CSS Modules > Less；写 antd 代码前 `npx antd info <Component> --format json`（AGENTS.md）。
6. 管理后台改动需同时验证独立访问与 Wujie 嵌入两种形态（pure 布局分支）。
