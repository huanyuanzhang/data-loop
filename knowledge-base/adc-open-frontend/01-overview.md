# 01 — 项目总览（adc-open-frontend）

> 路径约定见 [AGENT.md](AGENT.md)：项目根 `/Users/deepway/self-test/data-loop/adc-open-frontend`，`S`=src、`C`=config、`P`=src/pages、`V`=src/services。

## 1. 定位

ADC 数据闭环「开放平台」前端，**一个仓库承载三个站点**（`C/routes.ts`）：

| 站点 | 路由 | 部署域名（测试 / 生产） | 受众与鉴权 |
|---|---|---|---|
| 开发者门户 | `/` `/sign` `/apis` `/errors` | `adc-open-portal-test.deepway.com` / `adc-open-portal.deepway.com`（外网） | 外部开发者，公开无登录 |
| 开放平台管理后台 | `/open-platform-admin/{apps,apis,groups,authorization}` | `adc-open-portal-test.deepway-inc.com` / `adc-open-portal.deepway-inc.com`（内网） | 内部管理员；独立访问靠网关登录态，嵌入 adc-portal-admin 时靠 Wujie 宿主 token |
| 采集车打标台 | `/station/:token`（:token=计划号 planNo）、`/station/:token/panel` | 外网（经 adc-open 域转发接口） | 外网打标人员；访问码 + stationToken，接口 HMAC 签名 |

域名与站点映射来源：`C/routes.ts` 注释、`docs/features/adc-open-portal/README.md`（域名策略表）、根 `README.md`（「采集车打标平台因为需要外网访问，因此也部署在这个平台上」）。

业务背景：外部系统经 adc-open 网关调用 ADC 开放 API（应用凭证 + 服务组授权 + 租户隔离）；外网打标人员经打标台对采集车作业做时段打点，数据落 adc-data-collection。

## 2. 框架与版本（`package.json`）

| 类别 | 依赖 | 版本 |
|---|---|---|
| 框架 | @umijs/max（Umi Max，Webpack 构建） | ^4.7.3 |
| UI | react / react-dom | ^19.2.7 |
| 组件库 | antd | ^6.6.0 |
| 组件库 | @ant-design/pro-components | ^3.1.14-2 |
| AI 组件 | @ant-design/x / x-markdown / x-sdk | ^2.9.0（仅遗留 chatbot 页使用） |
| 服务端状态 | @tanstack/react-query | ^5.101.2 |
| 样式 | tailwindcss 4 / antd-style ^4.1.0 / Less（global.less） | 优先级 Tailwind > antd-style > CSS Modules > Less（AGENTS.md 约束） |
| 签名 | crypto-js | ^4.2.0（HMAC-SHA256 / MD5） |
| 时间 | dayjs（moment2dayjs 插件替换 moment） | ^1.11.21 |
| 语言 | typescript | ^7.0.2（typescript-go wrapper；docs 记录本机 tsc vfs panic 时用原生二进制，见 07） |
| Lint | @biomejs/biome（**非 ESLint/Prettier**） | ^2.5.3 |
| 测试 | vitest 4.1.10 + happy-dom + @testing-library/react | `vitest.config.ts` |
| 契约生成 | @umijs/max-plugin-openapi / @umijs/request-record | ^2.0.3 / ^1.1.4 |
| 工程 | husky 9 / lint-staged 17 / commitlint 21 / pnpm workspace | Node >= 22 |

pnpm workspace：`pnpm-workspace.yaml` 仅单包 + `allowBuilds` 白名单（esbuild/core-js 等 postinstall 放行）；`patches/` 目录当前为空。

## 3. 目录结构

源码规模：`src/`（排除 `.umi` 生成物）167 个文件，其中 TS/TSX/JS/样式 166 个（勘探实测；工作区清单口径 243 含生成物与文档）。

```
adc-open-frontend/
├── config/                  # Umi 配置：config.ts / routes.ts / env-config.ts / defaultSettings.ts
│                            #   oneapi.json（模板契约）/ open-api.json（ADC 契约）/ md-raw-loader.cjs
├── src/
│   ├── app.tsx              # 运行时配置入口（getInitialState/layout/request/rootContainer）
│   ├── requestErrorConfig.ts# 拦截器 + 错误处理
│   ├── access.ts            # 模板遗留权限（恒 false，见 02）
│   ├── global.tsx           # 仅 import '../tailwind.css'
│   ├── global.less / global.style.ts / loading.tsx / manifest.json / service-worker.js（模板 PWA 遗留）
│   ├── pages/
│   │   ├── portal/          # 门户 4 页 + layout.tsx + components/ApiDetail.tsx + schema-doc.ts（schema 摊平/curl 示例）
│   │   ├── admin/           # apps/apis/groups/authorization 4 页 + components/（Modal、status-tags、admin-table.css）
│   │   │   └── apis/schema.ts  # JSON Schema 文本校验/格式化/登记判定
│   │   ├── station/         # login.tsx / panel.tsx / layout.tsx / service.ts / sign.ts / types.ts
│   │   │   ├── offlineQueue.ts / _mock.ts / style.ts
│   │   │   ├── hooks/useTagTimer.ts
│   │   │   └── components/  # TagPanel / TagButton / TimeRecords / JobInfoSidebar
│   │   ├── exception/       # 403 / 404 / 500
│   │   └── Welcome.tsx / Admin.tsx / table-list/ / chatbot/ / list/   # 模板遗留，未挂路由
│   ├── services/
│   │   ├── adc-open/        # ★ 生成客户端：应用/API/服务组/授权/门户端点/dispatcher + typings.d.ts（502 行 API 命名空间）
│   │   └── ant-design-pro/  # 模板生成客户端（/api/login、/api/rule 等），仅遗留页消费
│   ├── utils/               # microApp.ts / openResult.ts / formatTime.ts / format.ts / chinaDivision.ts（未被业务引用）
│   ├── components/          # ErrorBoundary / OfflineBanner / Footer / HeaderDropdown / RightContent(Lang/Version) 等
│   └── locales/             # zh-CN(默认)/zh-TW/en-US/ja-JP/pt-BR/fa-IR/id-ID/bn-BD 8 语言
├── scripts/                 # openapi-merge.mjs（契约重录）/ fix-tpl-preload.js + tpl-templates.json（Trae 环境修复）
│                            #   i18n-remove.js / extract-tpl-to-json.py / setup-tpl-fix.sh
├── mock/                    # 模板 mock：user/rule(listTableList)/notices/route/fakeList；活跃路由不消费
├── tests/                   # setupTests.ts + __mocks__（mermaid/raw）
├── public/                  # favicon/logo/icons/scripts/loading.js（首屏防白屏）
├── docs/                    # 项目自带知识库（见 §6）
├── .agents/skills/          # 共享技能：antd/pro-page/pro-upgrade/knowledge-base-generator/project-code-review/apifox-*
├── .trae/documents/offline-operation-queue.md  # 离线队列设计文档（与实现一致）
├── nginx.conf               # 部署配置（见 07）
├── .env / .env.dev / .env.test / .env.prod     # 打标台签名凭证（真实密钥入库，文档用占位符）
├── AGENTS.md / CLAUDE.md    # AI 入口；CLAUDE.md 内容仅「@AGENTS.md」
├── package.json / pnpm-workspace.yaml / pnpm-lock.yaml / tsconfig.json / vitest.config.ts
├── biome.json / .commitlintrc.js / .lintstagedrc / .husky/ / tailwind.config.js / tailwind.css
└── README.md / README.zh-CN.md / CODE_OF_CONDUCT.md / LICENSE
```

## 4. 启动与构建（`package.json` scripts）

| 命令 | 作用 |
|---|---|
| `pnpm dev` / `npm run dev` | `UMI_ENV=dev MOCK=none max dev`，本地开发直连测试域（无 mock） |
| `npm start` | `UMI_ENV=dev max dev`（带模板 mock） |
| `npm run start:test` / `start:pre` / `start:prod` | UMI_ENV=test/pre/prod + MOCK=none 的 dev server |
| `npm run build:dev` / `build:test` / `build:prod` | `UMI_ENV=… max build` → `dist/`（部署映射 dev01 / ali-adc-test / online01，见 `C/env-config.ts` 头注释） |
| `npm run openapi` | `max openapi`：由 C/oneapi.json + C/open-api.json 重新生成 V/ 两目录（**勿手改生成物**） |
| `node scripts/openapi-merge.mjs` | 从两个后端 springdoc 源合并重录 C/open-api.json（先于 openapi 执行） |
| `npm run lint` | Biome lint + `tsc --noEmit` |
| `npm test` / `test:coverage` / `test:ui` | Vitest（happy-dom，include `src/**/*.test.*`） |
| `npm run preview` | `max preview --port 8000` 预览构建产物 |
| `*:trae` 系列 | 同功能 + `NODE_OPTIONS=--require=./scripts/fix-tpl-preload.js`（Trae 环境 .tpl 透明编码修复） |

环境加载链：`C/config.ts` L10-25 手动解析 `.env.{UMI_ENV}`（Umi 默认不加载该命名文件）→ 注入 process.env → define 将 `STATION_APP_KEY/SECRET`、`UMI_ENV`、`COMMIT_HASH`、`__APP_VERSION__` 编译进 bundle。详见 07。

## 5. 环境配置速览

- `C/env-config.ts`：dev/test/pre/prod 四套 `apiDomains`（`/admin-api/`→adc-gw 域；`/web/`、`/open/`→adc-open 域），`enableDomainRewrite` 四环境均 true。
- `.env`：通用注释；`.env.dev`/`.env.test`/`.env.prod`：各环境打标台 `STATION_APP_KEY=<占位符>`、`STATION_APP_SECRET=<占位符>`（**真实值已入库，安全隐患见 07 §6**）。
- `C/config.ts` proxy：仅 devServer 的 `/open/` → `https://adc-open-test.deepway.com`（changeOrigin），规避浏览器 CORS 预检。
- mock 开关：`C/config.ts` mock.include 仅 `src/pages/**/_mock.ts`（即打标台 `_mock.ts`，但 `P/station/service.ts` USE_MOCK=false 已切真实接口）；根 `mock/` 为模板遗留。

## 6. 已有文档资产与时效性（吸收勘误）

| 资产 | 状态 |
|---|---|
| `AGENTS.md` | 有效：技术栈/目录/约束（Biome、勿改 .umi 与生成物、antd info 前置、样式优先级）与代码一致 |
| `docs/INDEX.md` + `docs/features/adc-open-portal/README.md` | **最有价值**：域名策略/路由/契约/页面行为要点与代码高度一致（2026-09-14 更新）；但「生产同域部署不改写域名」一句与 `C/env-config.ts` prodConfig.enableDomainRewrite=true 不符，以代码为准 |
| `docs/features/frontend-runtime/README.md` | 部分过时：「getInitialState 拉取当前用户」已不成立（现仅返回 settings）；Webpack 而非 UtooPack 的 Wujie 兼容决策仍有效 |
| `docs/features/authentication-and-access/`、`docs/00-overview/project-summary.md` | **过时**：描述的 /user/login 登录页、currentUser、slim 路由集均已移除；现鉴权见 02/06 |
| `docs/features/rule-management/`、`ai-chatbot/`、`localization-and-quality/` | 对应模板遗留页（table-list/chatbot），未挂活跃路由 |
| `docs/90-tasks/` | 任务史：adc-open-portal、adc-open-proto-v1-20260911、契约对比、微前端集成、路由注册、时间戳格式等 |
| `.trae/documents/offline-operation-queue.md` | 离线队列设计，与 `P/station/offlineQueue.ts`/`useTagTimer.ts` 实现一致 |
| `docs/cheatsheet.*.md`、根 README.zh-CN.md | Ant Design Pro 模板自带，非业务 |

## 7. 测试与质量

- 单测：`S/access.test.ts`、`S/app.test.tsx`、`S/requestErrorConfig.test.ts`、`P/admin/apis/schema.test.ts`、`P/portal/schema-doc.test.ts`、`P/table-list/index.test.tsx`、`S/utils/*.test.ts`；`vitest.config.ts` 排除 .umi 与 Umi 集成测试，coverage 排除生成物。
- 门禁（AGENTS.md）：`npm run lint`、行为变更跑 `npm test`、antd 代码后 `npx antd lint ./src`、发布/配置变更 `npm run build`；husky + lint-staged + commitlint（conventional）。
