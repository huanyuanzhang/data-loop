---
status: completed
owner: AI
source_paths:
  - config/routes.ts
  - config/env-config.ts
  - config/open-api.json
  - scripts/openapi-merge.mjs
  - src/app.tsx
  - src/global.less
  - src/pages/portal/
  - src/pages/admin/
  - src/requestErrorConfig.ts
  - src/services/adc-open/
  - src/utils/microApp.ts
  - src/utils/openResult.ts
  - src/utils/formatTime.ts
related_tasks:
  - docs/90-tasks/adc-open-portal/plan.md
  - docs/90-tasks/adc-open-proto-v1-20260911/plan.md
  - docs/90-tasks/adc-microapp-integration-skill-20260911/plan.md
  - docs/90-tasks/adc-open-admin-route-registration-20260911/plan.md
  - docs/90-tasks/admin-timestamp-format-20260914/plan.md
last_updated: 2026-09-14
---

# ADC 开放平台门户与管理后台

ADC 开放平台前端：对外提供「开发者门户」（外网域名），对内提供「管理后台」（走测试网关），对接同一套后端契约（管理接口 + 开放公开端点）。

## 域名策略

| 环境 | 外网域名 | 内网域名 |
| --- | --- | --- |
| 测试 | `adc-open-portal-test.deepway.com` | `adc-open-portal-test.deepway-inc.com` |
| 生产 | `adc-open-portal.deepway.com` | `adc-open-portal.deepway-inc.com` |

| 站点 | 页面 | 接口前缀 |
| --- | --- | --- |
| 开发者门户（外网域名） | `/` `/sign` `/apis` `/errors` | `/web/*`（门户端点，公开无需签名；统一 HTTP 200，错误见 `code`） |
| 管理后台（内网域名） | `/open-platform-admin/*` | `/admin-api/open/*` |

- dev/test（`UMI_ENV=dev/test` 本地或部署）直连测试域名，不再走本地代理：`src/requestErrorConfig.ts` 拦截器按前缀改写 `baseURL`（`/admin-api/` → 测试网关、`/web/` 与 `/open/` → 测试外网域名）
- 门户页面访问域名与门户接口域名分离：页面仍使用 `adc-open-portal-test.deepway.com`，`/web/*` 与 `/open/*` 接口在 dev/test 固定请求 `https://adc-open-test.deepway.com`
- 门户端点原为 `/open/public/*`，2026-09-11 后端拆分迁移为 `/web/*`；`/open/**` 仅保留为开放 API 网关转发前缀（开发者调用入口，前端不请求）
- 生产环境同域部署（页面与接口同源，`NODE_ENV=production` 时不改写）；`src/app.tsx` 的 `request.baseURL = ''`

## 路由

```text
/（门户布局，layout:false，自建导航）
├── /            接入指南（Hero + 4 步接入 + 调用地址提示）
├── /sign        签名规范（请求头表 + 待签名串六段以 \n 连接：appKey, method, pathWithQuery, timestamp, nonce, MD5(body) + 示例/curl + 密钥警告）
├── /apis        API 目录（ProTable：关键词 + 服务组筛选，POST /web/apis + GET /web/groups；
│                点击 API 名称切换页内文档详情：GET /web/api-detail 取 schema，摊平参数表 + curl/响应示例）
└── /errors      错误码参考（静态分组表）

/open-platform-admin（ProLayout 菜单布局）
├── /open-platform-admin/apps           应用管理（分页/筛选、创建/编辑、重置密钥一次展示、启用禁用）
├── /open-platform-admin/apis           API 管理（分页/筛选、创建/编辑、HTTP⇄FEIGN 互斥寻址、发布/下架）
├── /open-platform-admin/groups         服务组管理（分页、创建/编辑、启用禁用、管理组内 API）
└── /open-platform-admin/authorization  授权管理（选应用 → 服务组授权/租户授权 Tab、授予/撤销、过期时间）
```

后台页面在独立访问时使用 ProLayout；被 ADC 以 Wujie 加载时，子应用识别 `embedded` 和 `innerPath`，仅对 `/open-platform-admin/*` 隐藏自身侧边栏、顶栏和页脚。ADC 注册入口使用内网域名：测试为 `https://adc-open-portal-test.deepway-inc.com/`，生产为 `https://adc-open-portal.deepway-inc.com/`。Nginx 对 `/open-platform-admin/*` 深链直接回落到对应页面入口，避免目录补斜杠时生成 HTTP 重定向。

ADC 宿主使用 `appKey=open`、挂载前缀 `/open`，远程菜单下的四个页面映射如下：

| ADC 页面地址 | 子项目内部地址 |
| --- | --- |
| `/open/open-platform-admin/apps` | `/open-platform-admin/apps` |
| `/open/open-platform-admin/apis` | `/open-platform-admin/apis` |
| `/open/open-platform-admin/groups` | `/open-platform-admin/groups` |
| `/open/open-platform-admin/authorization` | `/open-platform-admin/authorization` |

测试环境的 ADC 子应用入口为 `https://adc-open-portal-test.deepway-inc.com/`，生产环境为 `https://adc-open-portal.deepway-inc.com/`。远程菜单组件统一使用 `micro/MicroAppHost?appKey=open`。

根路径指向门户；门户右上角「管理后台」与后台可互链。

## API 契约

- 契约快照：`config/open-api.json`（30 个 path / 36 个 operationId / 40 个 schema，2026-09-11 重录）
- 后端已拆分为双契约源，用 `node scripts/openapi-merge.mjs` 合并导出后再 `npm run openapi`（勿手改生成物）：
  - 管理端：`https://adc-gw-test.deepway-inc.com/admin-api/open/v3/api-docs`（聚合文档，脚本只取 `/admin-api/open/**` 及可达 schema，排除 system/infra 噪音）
  - 门户端：`https://adc-open-test.deepway.com/v3/api-docs`（`/web/apis`、`/web/groups`、`/web/api-detail`、`/open/**`）
- 客户端：`src/services/adc-open/`（`npm run openapi` 生成，勿手改；契约变更后重跑）
- 接口覆盖率：业务接口 29 个（应用/API/服务组/授权各管理接口 + 门户 3 个 `/web/*` 端点）全部被页面使用；剩余 7 个为开放 API 网关转发接口（`/open/**` 的 GET/POST/PUT/DELETE/OPTIONS/HEAD/PATCH dispatcher），非页面职责
- 2026-09-11 契约同步落地：`/open/public/*` → `/web/*`；应用管理路径 `/application/*` → `/app/*`（生成函数名不变）；`ApiSaveReqVO`/`ApiRespVO` 新增 `requestSchema`/`responseSchema`；门户新增 `PublicApiDetailRespVO`（含两段 schema）；管理类响应补充 `creator`/`updater`/`updateTime` 审计字段。历史差异对比见 [接口契约对比任务](../../90-tasks/apifox-contract-comparison-20260910/process.md)。
- 统一响应 `{code, msg, data}`；成功约定 `code=0`（兼容 `200`），由 `src/utils/openResult.ts` 解包
- 分页 `PageResult { total, list }`；`enabledStatus: 1 启用 / 2 禁用`；`publishedStatus: 1 草稿 / 2 已发布 / 3 已下架`；`tenantCheck: 1 需租户 / 2 无需`；`invokeType: HTTP | FEIGN`
- 本地 `requestErrorConfig.ts` 负责统一错误处理；业务错误在各页 `message` 提示，表格降级为空态

## 页面行为要点

- 应用：创建/重置密钥返回完整 `appSecret`，SecretModal 一次展示（复制 + 我已保存）；列表展示 `appKey` 与密钥后 4 位；编辑弹窗打开时调 `getApp` 重新拉详情；操作列顺序：编辑 → 重置密钥 → 禁用/启用；成功提示带 `✅` 前缀及业务语义
- API：`apiCode` 创建时必填、编辑不可变更（点分命名示例 `order.list.query`）；`serviceName`（FEIGN）与 `serviceUrl`（HTTP）互斥置空提交；表单含「入参/出参定义」JSON Schema 文本域（格式化并校验、根节点必须为 object、编辑格式化展示、存库紧凑字符串）；**未登记两段 schema 的 API 前端拦截发布**（后端同为发布前必填约定）；发布/下架使鉴权缓存失效（后端提示）；编辑弹窗打开时调 `getApi` 重新拉详情；列顺序：业务标识 → 名称 → 路径 → 方法 → 调用类型 → 状态 → 租户校验 → 参数定义（已登记/未登记） → 超时(ms) → 操作
- 门户目录详情：左侧服务组导航使用 `GET /web/groups` 返回的 `apiCount` 展示各组数量，并以各组数量之和展示“全部”；列表不带 schema 大字段，点击名称后 `GET /web/api-detail` 合并展示；参数定义兼容标准 JSON Schema 与根对象直接列出字段的示例 JSON；schema 摊平为点号路径参数表（`a.b`、数组 `a[].b`、按深度缩进），示例值按 `example → enum 首项 → 类型兜底` 生成，请求示例 curl 与 `{code:0,msg:'',data:…}` 响应示例可一键复制；详情接口失败静默降级为列表行信息；两态皆缺时展示未登记警告
- 服务组：禁用确认（组内 API 对已授权应用立即不可调用）；「管理 API」弹窗内添加/移除（禁用的候选组不可添加）；编辑弹窗打开时调 `getGroup` 重新拉详情；字段缺失注释
- 授权：已撤销授权复活原行（后端语义）；过期时间提交 ISO `yyyy-MM-dd'T'HH:mm:ss`（`src/utils/formatTime.ts`），空=永不过期；服务组/租户 Tab 区域带业务提示
- 时间展示：`T→空格、截毫秒`（`formatDateTime`）；兼容后端返回的 ISO 字符串、秒/毫秒时间戳和空值

## 验证

- `npm run biome:lint`、`npx antd lint ./src`、`npm test`
- 类型检查：本机 `npm run lint` 中 `tsc`（typescript-go wrapper）存在 vfs panic 环境问题，改用原生二进制
  `node_modules/@typescript/typescript-darwin-arm64/lib/tsc --noEmit -p tsconfig.json`
- `npm run build`
- 2026-09-11 实测：门户 `/web/apis`、`/web/groups`、`/web/api-detail` 已可正常访问（含 CORS 放行本地 origin，缺失 apiCode 返回 `code=1001008001`）；管理接口经测试网关需平台登录态（未登录返回 `401 账号未登录`），页面接口失败时 toast 提示并展示空态，不白屏

## 未实现（超出契约或原型注明）

- 管理后台登录认证（原型无此设计，内部网络）；`/user/login` 模板路由已移除
- 服务组「授权应用数」列（后端 VO 无该字段）
- 门户展示开放 API 的实际调试调用（外部开发者侧，非本仓库职责）
