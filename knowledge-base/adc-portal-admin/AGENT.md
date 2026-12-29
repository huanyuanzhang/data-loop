# AGENT.md — adc-portal-admin 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。项目自带 `AGENTS.md`（UI 契约）、`CLAUDE.md`/`docs/`（业务文档）可吸收，但 `PROJECT_TREE.md` 与部分 docs 已过时（见事实 10），以实际代码为准。

## 1. 项目一句话定位

**adc-portal-admin 是自动驾驶数据闭环的「管理后台前端 / 门户主应用」**（package.json 名 `iov-data-closedloop`，页面标题「数据闭环」）：承载登录鉴权、后端菜单驱动的动态路由与权限、标签树目录/版本管理、Clip 多条件检索工作台、挖掘任务、tagger 打标器管理、数据集、数据标注 V2、Trigger 控制台、系统/基础设施管理等页面，并以 wujie + iframe 混合微前端挂载数据采集、数据管理、可视化、pipeline、logsim、clip-viewer、学习平台等子应用。

- 技术栈：Vue 3.5 / Vite 8 / TypeScript 6 / Element Plus 2.13 / Pinia 3（persistedstate）/ vue-router 5（createWebHistory）/ axios 1.16 / wujie 2 / UnoCSS / vue-i18n 11
- 后端网关：`VITE_BASE_URL` + `/admin-api`（`S/config/axios/config.ts`），按 URL 前缀路由到不同微服务（见 04 文档）
- 重点消费：**adc-data-mining `/admin-api/mining/**`**（标签树/版本/打标结果/clip 检索引擎/挖掘任务/quickCondition/tagger 全家族）

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/adc-portal-admin`

| 缩写 | 展开 |
|---|---|
| `S` | `src` |
| `A` | `src/api` |
| `V` | `src/views` |
| `B` | `build/vite` |

例：`S/config/axios/service.ts` = 完整绝对路径拼接。行号为勘探快照，定位以函数名/组件名为准。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、依赖版本、目录结构、启动/构建命令、环境文件 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 分层架构、动态路由生成、布局、权限、请求层、状态管理、微前端、构建插件 + mermaid | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | 核心 TS 类型（Token/路由/标签树/Clip 检索/Tagger）、11 个 store 结构、与后端 VO 对应 | 涉及类型/状态字段 |
| [04-api.md](04-api.md) | 路由清单（静态+动态页面）、API 客户端全清单（模块→端点→后端服务），mining 消费重点标注 | 对接接口/找页面 |
| [05-business-flows.md](05-business-flows.md) | 6 大业务流函数级调用链 + mermaid 时序图（登录/路由初始化/标签目录/版本审核/Clip 检索/Tagger） | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | 拦截器、token 刷新单飞、错误码处理、权限/字典数据流、跨应用共享、URL 状态、环境代理 | 排查请求/会话/数据去向 |
| [07-config-deploy.md](07-config-deploy.md) | vite/插件/UnoCSS/tsconfig、6 环境矩阵、nginx.conf、构建产物、UI 静态检查 | 改配置/部署/排障 |
| [08-glossary.md](08-glossary.md) | 领域术语表（clip/tagger/scope/gap/preset/wujie/租户…）带代码锚点 | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
adc-portal-admin/
├── S/
│   ├── main.ts / permission.ts      # 入口装配 + 全局路由守卫（含 wujie 重复导航兜底）
│   ├── micro-apps.ts                # 11 个微前端子应用配置（main/standalone/micro/iframe）
│   ├── config/axios/                # config.ts(base_url) / service.ts(拦截器+刷新) / index.ts(get/post/…)
│   ├── router/                      # index.ts(createWebHistory) + modules/remaining.ts(静态路由)
│   ├── store/modules/               # user/permission/app/dict/locale/lock/tagsView + 3 业务 preset + bpm/
│   ├── api/                         # 10 域：data(含 mining/tagger/slice/dataset/clip/raw/trigger)
│   │                                #   label(标签树/版本/打标结果/采集打标) data-label(V2 标注)
│   │                                #   login system infra open trigger tc logsim
│   ├── views/                       # 页面：data/ label/ data-label/ trigger/ system/ infra/
│   │                                #   vehicle-test/ openPlatformAdmin/ Login/ micro/ Home/ …
│   ├── components/                  # 55 个全局组件：DataTablePage/Dialog/AppDialog/Select/TagFilter/
│   │                                #   CommonQueryFavorites/DictTag/ContentWrap/Pagination/Verifition…
│   ├── layout/                      # Layout.vue + MicroLayout.vue（统一菜单外壳，实际主用）
│   ├── hooks/web/                   # useCache(wsCache)/useUrlTableState/useTable/useMessage/useI18n…
│   ├── directives/permission/       # hasPermi.ts / hasRole.ts（v-hasPermi / v-hasRole）
│   ├── utils/                       # auth.ts(token/租户/Cookie) routerHelper.ts(动态路由生成)
│   │                                # encrypt.ts(AES/RSA) dict.ts(DICT_TYPE) permission.ts url.ts…
│   ├── types/label/                 # catalog.d.ts / version.d.ts / labeling-result.d.ts …
│   └── styles/                      # theme.scss / semantic.scss / var.css（--app-* 语义变量）
├── B/index.ts                       # Vite 插件装配（AppSelectResolver 全局接管 el-select）
├── types/                           # 全局声明：router.d.ts / env.d.ts / global.d.ts
├── .env .env.local .env.dev .env.test .env.stage .env.prod
├── vite.config.ts / uno.config.ts / tsconfig.json / nginx.conf
├── scripts/check-ui.mjs             # UI 契约静态检查（pnpm check:ui）
└── docs/ AGENTS.md CLAUDE.md PROJECT_TREE.md   # 项目自带文档（部分过时）
```

## 5. 十条关键架构事实（改代码前必知）

1. **路由 = 静态 remaining + 后端菜单动态生成**：登录守卫 `S/permission.ts` → `userStore.setUserInfoAction()`（GET `/system/auth/get-permission-info`，menus 存 wsCache `roleRouters`）→ `permissionStore.generateRoutes()` → `generateRoute()`（`S/utils/routerHelper.ts`，`import.meta.glob('../views/**/*.{vue,tsx}')` 精确匹配 component 路径）→ `router.addRoute`。vue-router 5 约束：根级 path 补 `/`、父子同名折叠、`flatMultiLevelRoutes` 降级三级以上嵌套。
2. **会话双存储**：wsCache(localStorage) 是真源（`S/utils/auth.ts`），同时写父域 Cookie `domain=.deepway-inc.com`（ACCESS_TOKEN/REFRESH_TOKEN/TENANT_ID/VISIT_TENANT_ID）供同域子应用共享；每次导航 `syncSharedCookies()` 消除空窗。租户头 `tenant-id`/`visit-tenant-id` 由 `VITE_APP_TENANT_ENABLE` 开关。
3. **401 刷新单飞 + 至多重试一次**：`S/config/axios/service.ts` 业务码 401 与 HTTP 401 都走 `retryAuthorizedRequest`；`refreshTokenPromise` 全局单飞，`failedRefreshToken` 熔断同一刷新令牌，`_authRetried` 防循环；失败 `handleAuthorized` 弹「重新登录」→ resetRouter+deleteUserCache+removeToken+原地刷新。`silent:true` 配置抑制全局错误提示（可回退请求用）。
4. **mining 接口用绝对前缀绕开默认 baseURL**：`A/data/slice/index.ts`、`A/data/tagger/index.ts`、`A/data/mining/task/index.ts`、`A/data/mining/quickCondition.ts` 用 `joinUrl(VITE_BASE_URL, '/admin-api/mining/…')` 拼完整 URL（网关前缀已含 admin-api，不能再叠默认 `/admin-api`）；而 `A/label/catalog.ts`、`A/label/version/index.ts`、`A/data/mining/tag.ts` 走相对路径 `/mining/**`（默认 baseURL 拼接）。两种写法并存，新增接口先确认所属模式。
5. **特殊 baseURL 分流**：请求拦截器把 `/dl/`、`/data-label/` 开头请求重定向到 `VITE_LABEL_API_URL`（数据标注本地后端，可注释回退网关），`/pipeline/` 重定向到 `VITE_PIPELINE_API_URL`；logsim 用独立 axios 实例（`A/logsim/task.ts`，baseURL=`VITE_BASE_URL+/logsim`，120s 超时，`success:false` 判错）。
6. **API 加解密**：`VITE_APP_API_ENCRYPT_ENABLE=true`，AES-ECB/Pkcs7 32 位密钥（`S/utils/encrypt.ts`），请求头 `isEncrypt` 触发加密 + `X-Api-Encrypt:true` 标识；响应按同名头解密；重试时 `isEncrypted` 防重复加密。密钥明文在 `.env`（敏感，文档一律占位符）。
7. **微前端混合挂载**：`S/micro-apps.ts` 11 项配置，type=main/standalone/micro(wujie)/iframe；`V/micro/MicroAppHost.vue` 承载 catch-all 路由（`S/router/modules/remaining.ts`），props 注入 token/getAccessToken/refreshAccessToken/tenantId（`getMicroAppProps`）；重复导航到入口 → `bumpMicroAppReset` 销毁重建（`S/permission.ts` afterEach）；子应用→宿主导航仅放行 `micro:navigate` 白名单 `['/dataset','/data-mining/search']`（`S/main.ts`）。
8. **权限三件套**：菜单级（后端菜单树过滤 + `EXCLUDED_ROUTE_PATHS` 屏蔽 yudao 残留模块 /member /mall /ai 等）、按钮级 `v-hasPermi`/`v-hasRole`（`S/directives/permission/`，超管 `*:*:*` / `super_admin`）、函数级 `checkPermi/checkRole`（`S/utils/permission.ts`）。子应用权限按 appKey 前缀裁剪（`permissionStore.getMicroPermissionsByApp`）。
9. **跨页大数据走 Pinia preset 而非 URL**：`clipSearchPreset`（挖掘任务→检索页条件）、`miningTaskPreset`（任务→新建数据集锁定）persist:true；`datasetClipDraft`（圈选 clipNo→新建数据集）手动同步写 sessionStorage，key 带租户+账号、TTL 30min、只存 clipNo（`S/store/modules/datasetClipDraft.ts`）。列表页筛选/分页用 `useUrlTableState` 写 URL query。
10. **部分 API 仍是 Mock、自带文档部分过时**：`A/label/version/index.ts` 的 createVersion/updateVersion/getVersionDiff 与 `A/label/workbench.ts` 的 getRecentOperations 为前端 Mock（注释标明待替换）；`PROJECT_TREE.md` 列出的 api/ai、bpm、erp、mall 等目录实际不存在（实际 10 域见 04）；`docs/features/trigger-console` 的 `/admin-api/trigger/**` 端点已演进为 `/collection/trigger/**`。`S/store/modules/dict.ts` 引用的 `@/api/system/dict/types` 不存在（@ts-ignore 的类型导入，DictDataVO 实际在 `A/system/dict/dict.data.ts`）。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **clip**：一段自动驾驶采集数据片段，业务键 `clipNo`；检索引擎双源（metadata+tagging）游标分页。
- **标签树 scope**：`CURRENT_CHANGE`(草稿)/`ACTIVE`(当前发布)/`VERSION`(指定版本)；目录=category、标签=tagDefinition，值类型 ENUM/NUMBER/STRING/BOOL。
- **tagger**：自动打标器，绑定 pipeline；前端管理主档/版本/适用来源(scope)/标签关联(tag)/补扫作业(backfill)/待处理事件/失败缺口。
- **挖掘任务**：条件快照 + 轮次(round)增量命中；「查看命中」经 clipSearchPreset 跳检索页。
- **数据集 dataset**：版本化圈选 clip 集合；检索页全选→草稿→新建/加入数据集。
- **租户**：tenant-id 请求头 + 父域 Cookie；统一登录（钉钉/ihome，socialType=50）回调后选租户。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **adc-data-mining**：`/admin-api/mining/**` —— 标签树/目录/定义/版本、tag-result、clips 检索引擎、miningTask、quick/conditions、tagger 全家族（04 文档重点标注）。
- **adc-data-management**：`/admin-api/data/**`（clip/slice/raw/dataset/dataset-sync/trigger）。
- **adc-data-collection**：`/admin-api/collection/**`（trigger 控制台、采集打标 tagging）。
- **adc-portal（system/infra）**：`/admin-api/system/**`、`/admin-api/infra/**`（认证/用户/角色/菜单/租户/字典/文件/日志）。
- **数据标注 V2 后端**：`/admin-api/data-label/**`、`/dl/**`（可经 VITE_LABEL_API_URL 直连）；**open 平台** `/admin-api/open/**`；**测试平台** `/admin-api/tc/**`；**logsim** `/logsim/**`；**pipeline** `/pipeline/**`。
- **子应用**（wujie/iframe）：adc-data-collection、adc-data-management 前端、traffic-viewer 可视化、pipeline-platform 前端、logsim、clip-viewer、ml-platform、阿里云 BI 看板。