# AGENT.md — adc-open-frontend 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。已吸收项目内 `AGENTS.md`、`docs/`（INDEX/features/90-tasks）、`.trae/documents/offline-operation-queue.md`，并以实际代码校验（过时处已标注）。

## 1. 项目一句话定位

**adc-open-frontend 是 ADC 数据闭环「开放平台」的前端单仓三站点**：① 外网**开发者门户**（接入指南/签名规范/API 目录/错误码，公开无登录）；② 内网**开放平台管理后台**（应用/API/服务组/授权四管理页，经 Wujie 嵌入 adc-portal-admin）；③ 外网**采集车打标台**（访问码登录→选车→计时打点→提交作业，HMAC 签名经 adc-open 网关转发 adc-data-collection）。基于 Ant Design Pro v6 模板改造。

- 包名：`ant-design-pro` v6.0.3（`package.json`，模板名未改）
- 技术栈：Umi Max 4.7 / React 19 / TypeScript / antd 6 / ProComponents 3 / TanStack React Query 5 / Tailwind 4 + antd-style / Biome / Vitest 4 / pnpm
- 三套接口前缀：`/web/*`（门户公开端点）、`/admin-api/open/*`（管理端）、`/open/rpc-api/collection/tagging-station/*`（打标台签名端点）

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/adc-open-frontend`

| 缩写 | 展开 |
|---|---|
| `S` | `src` |
| `C` | `config` |
| `P` | `src/pages` |
| `V` | `src/services` |

例：`P/station/service.ts` = 项目根 + `src/pages/station/service.ts`。行号为勘探快照，定位以函数名/组件名为准。`S/.umi/` 为 Umi 生成物，**勿改勿引用为业务证据**。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、框架版本、目录结构、启动/构建命令、环境文件 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 三站点路由/布局、Wujie 微前端、请求层、状态管理、构建管线 + mermaid | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | API 命名空间 VO 类型、打标台 types、浏览器存储结构、与后端 DTO 对应 | 涉及类型/状态字段 |
| [04-api.md](04-api.md) | 路由清单 + 全部 API 客户端函数→后端端点→消费服务映射 | 对接接口/改页面 |
| [05-business-flows.md](05-business-flows.md) | 6 条核心业务流：函数级调用链 + mermaid 时序图 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | 请求拦截器/token/签名/错误处理/离线队列/时钟/代理数据流 | 排查请求与状态问题 |
| [07-config-deploy.md](07-config-deploy.md) | 构建配置、.env 多环境、nginx.conf、OpenAPI 契约重录、质量门禁 | 改配置/部署/排障 |
| [08-glossary.md](08-glossary.md) | 术语表（appKey/apiCode/服务组/stationToken/planItemId/Wujie…）带代码锚点 | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
adc-open-frontend/
├── config/                    # Umi 配置（非 src）
│   ├── config.ts              # defineConfig 主配置：插件/openAPI 双契约/proxy/define 注入
│   ├── routes.ts              # 三站点路由树（station / portal / open-platform-admin）
│   ├── env-config.ts          # 4 环境接口域名映射（拦截器消费）
│   ├── defaultSettings.ts     # ProLayout 主题（深色侧边栏 #001529，主色 #2f54eb）
│   ├── oneapi.json            # 模板契约（生成 services/ant-design-pro）
│   ├── open-api.json          # ADC 开放平台契约快照（生成 services/adc-open）
│   └── md-raw-loader.cjs      # .md 以文本导入的 webpack loader
├── src/
│   ├── app.tsx                # 运行时：getInitialState(仅 settings)/layout/request/rootContainer
│   ├── requestErrorConfig.ts  # 请求拦截器（域名改写+Bearer）+ 模板错误处理
│   ├── access.ts              # 模板遗留 canAdmin（currentUser 从未注入，恒 false）
│   ├── pages/
│   │   ├── portal/            # 开发者门户：index/sign/apis/errors + layout + ApiDetail + schema-doc
│   │   ├── admin/             # 管理后台：apps/apis/groups/authorization + 各 Modal + status-tags
│   │   ├── station/           # 打标台：login/panel/layout + service/sign/types/offlineQueue
│   │   │   ├── hooks/useTagTimer.ts   # 计时+乐观更新+离线重放核心 hook
│   │   │   └── components/    # TagPanel/TagButton/TimeRecords/JobInfoSidebar
│   │   ├── exception/         # 403/404/500
│   │   └── (Welcome/Admin/table-list/chatbot/list)  # 模板遗留页，未挂路由
│   ├── services/
│   │   ├── adc-open/          # ★ ADC 契约生成客户端（6 文件 34 函数 + typings.d.ts），勿手改
│   │   └── ant-design-pro/    # 模板契约生成客户端（/api/*），仅遗留页使用
│   ├── utils/                 # microApp(Wujie)/openResult(解包)/formatTime/format/chinaDivision
│   ├── components/            # ErrorBoundary/OfflineBanner/Footer/RightContent 等共享组件
│   └── locales/               # 8 语言（zh-CN 默认）
├── scripts/openapi-merge.mjs  # 双 springdoc 源合并重录 open-api.json
├── nginx.conf                 # 部署：CORS 全开 + exportStatic 深链 + 缓存策略
├── .env / .env.dev / .env.test / .env.prod  # 打标台签名凭证（含真实密钥，文档一律占位符）
├── mock/                      # 模板 mock（user/rule/notices），活跃路由不消费
├── docs/                      # 项目自带文档（INDEX/features/90-tasks），部分过时见 01 文档
├── AGENTS.md / CLAUDE.md      # AI 入口（CLAUDE.md 仅 @AGENTS.md 引用）
└── package.json / pnpm-workspace.yaml / vitest.config.ts / biome.json / tsconfig.json
```

## 5. 十条关键架构事实（改代码前必知）

1. **单仓三站点，路由即边界**（`C/routes.ts`）：`/station/:token`（:token 实为计划号 planNo）与 `/`（门户）均 `layout:false` 自建布局；仅 `/open-platform-admin/*` 走 ProLayout。Welcome/chatbot/table-list 等模板页**不在路由中**，属死代码。
2. **无前端登录页/RBAC**：`S/app.tsx` getInitialState 只返回 settings；`S/access.ts` canAdmin 依赖的 currentUser 从未注入（模板遗留）。管理后台鉴权靠 **Wujie 宿主 token**（`S/utils/microApp.ts` getWujieAccessToken：props.token → localStorage ACCESS_TOKEN → sessionStorage ACCESS_TOKEN）注入 `Authorization: Bearer`；独立访问内网域名时依赖网关登录态（未登录 401）。
3. **双响应约定并存**：全局 errorConfig 按模板 `{success,errorCode}` 约定（`S/requestErrorConfig.ts`），而真实后端统一 `{code,msg,data}`——所有业务页面以 `skipErrorHandler:true` 绕过全局处理，用 `S/utils/openResult.ts` unwrapResult（code=0 兼容 200）自行解包；打标台 `P/station/service.ts` 自带 unwrap（仅 code=0）。
4. **域名改写拦截器**：`S/requestErrorConfig.ts` requestInterceptors 按前缀查 `C/env-config.ts` API_DOMAINS 改写 baseURL（`/admin-api/`→adc-gw 内网网关；`/web/`、`/open/`→adc-open 外网域）。dev 下 `/open/` 例外走 devServer proxy（`C/config.ts` proxy，避免签名请求触发 CORS 预检）。四环境 enableDomainRewrite 均为 true（docs 中「生产同域不改写」说法已过时，以代码为准）。
5. **管理端后端是 adc-portal，不是独立服务**：`/admin-api/open/{app,api,service-group,authorization}/**` 由 adc-portal system-server `controller/open/` 四 Controller 实现（经 adc-gw 内网网关）。adc-open 网关（仓库不在本工作区）承担数据面：`/open/**` 签名鉴权转发 + `/web/*` 门户公开端点；两侧共享 Redis 键 `open:auth:{appId}` / `open:app:{appKey}` / `open:tenant:{appId}:{tenantId}`（portal 管控变更时 DEL，adc-open 读写，契约见 adc-portal `OpenCacheKeyConstants.java`）。
6. **打标台链路**：`P/station/service.ts` → `/open/rpc-api/collection/tagging-station/*`（HMAC 签名）→ adc-open 网关按 path 转发 → adc-data-collection `TagStationApiImpl`（契约 `TagStationApi.java`，rpc-api 免平台登录/免租户，访问控制=访问码+stationToken 双层）。
7. **打标台签名算法**（`P/station/sign.ts`）：`HMAC-SHA256(appSecret, appKey\nMETHOD\npathWithQuery\ntimestamp\nnonce\nMD5(body))` → Base64，四头 X-App-Key/X-Timestamp/X-Nonce/X-Signature。凭证经 `C/config.ts` define 从 `.env.{UMI_ENV}` 注入 STATION_APP_KEY/SECRET；**sign.ts 含开发兜底默认凭证、.env.* 含真实密钥且入库**（安全隐患，见 07 文档；知识库一律占位符）。
8. **打标台状态全在浏览器存储**：sessionStorage `station_token`/`station_task`/`station_offline_queue`（同生命周期，刷新不丢关闭即清）+ localStorage `station_verified_{accessCode}_{date}`（当日二级校验免重复）。乐观更新+断网入队+online 事件重放，stop 以 `clientRequestId` 幂等（`P/station/hooks/useTagTimer.ts` + `offlineQueue.ts`）。
9. **时钟治理**：panel 每 30s 拉 `/clock` 校准；偏差 ≤2s OK / ≤60s WARN（可打点有时长误差）/ >60s ERROR（**全部按钮禁用**）；网络失败标 NETWORK_ERROR 不阻塞（离线队列兜底）；页面关闭 beforeunload/pagehide 用 `fetch keepalive` 批量 stop（stopAllBeacon）。
10. **OpenAPI 双契约生成，勿手改生成物**：`npm run openapi` 由 `C/oneapi.json`（模板）+ `C/open-api.json`（ADC，`scripts/openapi-merge.mjs` 从管理端/门户端两个 springdoc 源合并重录）生成 `V/ant-design-pro/` 与 `V/adc-open/`。adc-open 客户端文件名为 swagger 中文 tag 的拼音（如 guanlihoutaikaifangpingtaiyingyong.ts=管理后台开放平台应用）。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **应用（app）**：外部调用方身份，appCode 业务标识 + appKey/appSecret 签名凭证；密钥仅创建/重置时完整返回一次，列表脱敏后 4 位；不允许删除，下线即禁用。
- **API**：开放接口注册项，apiCode + path（不含 /open 前缀）+ method；invokeType HTTP（直连 serviceUrl）/FEIGN（Nacos serviceName）互斥；状态 1 草稿/2 已发布/3 已下架；发布前必须登记 requestSchema/responseSchema（JSON Schema 文本）。
- **服务组（service group）**：API 的授权打包单位；应用获授服务组才能调用组内已发布 API；组禁用→组内 API 立即不可调用。
- **租户授权**：tenantCheck=1 的 API 需携带 X-Tenant-Id 且应用已获该租户授权；平台校验后以 tenant-id 头注入后端。
- **打标台**：计划（planNo）→ 访问码（8 位，去 I/O）→ stationToken 会话 → 选车 open-task → 面板按 planItemId 计时打点 → 时段记录（StationRecord）→ submit 结算。
- **Wujie 嵌入**：adc-portal-admin 以 appKey=open、挂载前缀 /open 加载本仓管理后台；仅 `/open-platform-admin/*` 切 pure 布局隐藏自身导航。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **adc-portal**：管理端 `/admin-api/open/**` 的实现方（system-server controller/open/）；共享 Redis open:* 缓存键契约；Wujie 宿主 adc-portal-admin 提供登录 token。
- **adc-open**（网关服务，仓库不在本工作区）：`/open/**` 签名验签/防重放/授权校验/转发，`/web/*` 门户公开端点；打标台请求经其转发。
- **adc-data-collection**：打标台真实后端（TagStationApi/TagStationApiImpl，`/rpc-api/collection/tagging-station/*`）。
- **勘误**：CROSS-PROJECT-MAP.md 中「MINING -- /admin-api/mining --> adc-open-frontend」连线**与本仓代码不符**——src 内无任何 `/admin-api/mining` 调用（已 grep 验证）；本仓不直接消费 mining/management 接口。
- **adc-portal-admin**：Wujie 宿主（远程菜单 micro/MicroAppHost?appKey=open），映射 `/open/open-platform-admin/*` → 本仓 `/open-platform-admin/*`。
