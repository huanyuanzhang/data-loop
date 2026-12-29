# 01 — 项目总览（adc-portal-admin）

> 路径约定见 [AGENT.md](AGENT.md)（`S`=src，`A`=src/api，`V`=src/views，`B`=build/vite）。

## 1. 定位

自动驾驶数据闭环平台的**管理后台前端 / 门户主应用**：
- 包名 `iov-data-closedloop`（`package.json`），页面标题「数据闭环」（`.env` `VITE_APP_TITLE`）。
- 面向数据/算法/标注/测试/运维人员：标签体系管理、Clip 检索与圈选、挖掘任务、tagger 打标器运维、数据集构建、标注任务管理、Trigger 控制台、系统管理。
- 同时是**微前端宿主**：统一登录、统一菜单、统一会话，挂载 7+ 个子应用（`S/micro-apps.ts`）。
- 后端为 RuoYi-Vue-Pro（yudao）风格 Java 微服务群，经网关 `VITE_BASE_URL + /admin-api` 访问（`docs/01-architecture/context.md`，已按代码校验）。

## 2. 框架与版本（package.json 实测）

| 类别 | 依赖 | 版本 |
|---|---|---|
| 核心 | vue | 3.5.34 |
| 构建 | vite | 8.0.10 |
| 语言 | typescript | 6.0.3（vue-tsc 3.2.8） |
| 路由 | vue-router | 5.0.6 |
| 状态 | pinia / pinia-plugin-persistedstate | 3.0.4 / 4.7.1 |
| UI | element-plus / @element-plus/icons-vue | 2.13.7 / 2.3.2 |
| HTTP | axios / qs | 1.16.0 / 6.15.1 |
| 微前端 | wujie / wujie-vue3 | 2.0.2 / 2.0.2 |
| CSS | unocss / sass | 66.6.8 / 1.99 |
| i18n | vue-i18n | 11.4.0 |
| 图表 | echarts / echarts-wordcloud | 6.0.0 / 2.1.0 |
| 加密 | crypto-js / jsencrypt | 4.2.0 / 3.5.4 |
| 缓存 | web-storage-cache / js-cookie | 1.1.1 / 3.0.8 |
| 富文本/表单 | @wangeditor-next/editor / @form-create/element-ui | 5.7.0 / 3.2.38 |
| 流程/甘特 | bpmn-js / dhtmlx-gantt | 18.16.0 / 9.1.1 |
| 视频/流 | video.js / @microsoft/fetch-event-source / livekit-client | 8.23.8 / 2.0.1 / 2.18.9 |
| 工具 | lodash-es / dayjs / @vueuse/core / mitt | 4.18.1 / 1.11.20 / 14.3.0 / 3.0.1 |

运行要求：`node >= 20.19.0`、`pnpm >= 8.6.0`（engines）。包管理 pnpm；`pnpm-workspace.yaml` 声明 `micro-apps/*` 工作区（**当前仓库无该目录**，`dev:micro`/`dev:all` 脚本实际不可用，子应用需另行克隆）。

## 3. 目录结构（实际勘探，826 个 src 下 .vue/.ts/.tsx）

```
adc-portal-admin/
├── S/
│   ├── main.ts                 # 装配：i18n→store→全局组件→ElementPlus→router→指令→wujie bus→mount
│   ├── permission.ts           # router.beforeEach 守卫 + afterEach（wujie 重建/标题/进度条）
│   ├── micro-apps.ts           # 子应用注册表 + getMicroAppProps()
│   ├── App.vue
│   ├── api/                    # 10 域（见 04）：data data-label infra label login logsim open system tc trigger
│   ├── components/             # 55 个组件目录，unplugin-vue-components 自动注册（B/index.ts globs）
│   ├── config/axios/           # config.ts / service.ts / index.ts / errorCode.ts
│   ├── config/theme.ts         # GI 主题预设（DEFAULT_THEME/GI_COLORS/THEME_PRESET_VERSION）
│   ├── directives/             # index.ts + permission/{hasPermi,hasRole}.ts + showPicker/
│   ├── hooks/web/              # 24 个 composables（useCache/useUrlTableState/useTable/useMessage…）
│   ├── layout/                 # Layout.vue / MicroLayout.vue + components/（Menu/TagsView/ToolHeader/Logo…）
│   ├── locales/                # zh-CN.ts / en.ts
│   ├── plugins/                # unocss svgIcon vueI18n elementPlus animate.css echarts formCreate tongji
│   ├── router/                 # index.ts + modules/remaining.ts（唯一静态路由模块）
│   ├── store/                  # index.ts(createPinia+persistedstate) + modules/（11 项，见 03）
│   ├── styles/                 # index.scss theme.scss semantic.scss var.css variables.scss global.module.scss
│   ├── types/                  # 本地声明 + label/{catalog,version,labeling-result,collect-tag,workbench}.d.ts
│   ├── utils/                  # auth/routerHelper/encrypt/dict/permission/url/download/formatTime…
│   └── views/                  # 页面（见 04 路由清单）
├── B/                          # index.ts(插件装配) + optimize.ts(optimizeDeps include/exclude)
├── types/                      # 全局声明：router.d.ts env.d.ts global.d.ts components.d.ts…
├── scripts/                    # check-ui.mjs + lib/ + ui-exceptions.json（UI 契约检查）
├── docs/                       # 项目自带知识库（INDEX.md 入口；部分过时）
├── public/ index.html          # 入口 HTML（ViteEjsPlugin 注入）
├── nginx.conf                  # 部署用 server 块（见 07）
├── vite.config.ts uno.config.ts tsconfig.json
├── eslint.config.mjs prettier.config.js stylelint.config.js postcss.config.js
├── .env .env.local .env.dev .env.test .env.stage .env.prod
└── AGENTS.md CLAUDE.md PROJECT_TREE.md README.md
```

> 注意：`PROJECT_TREE.md` 中 api/ai、bpm、erp、mall、member、mes、mp、pay、wms、iot、im 及对应 views 目录**实际不存在**（yudao 模板残留描述）；`S/store/modules/bpm/` 目录存在但属模板遗留。实际业务域以 04 文档为准。

## 4. 启动 / 构建 / 检查命令（package.json scripts）

| 命令 | 作用 |
|---|---|
| `pnpm i` | 安装依赖 |
| `pnpm dev` | 本地开发 `vite --mode env.local`（默认网关走测试环境 adc-gw-test） |
| `pnpm dev-server` / `dev:test` / `dev:prod` | 以 dev/test/prod 模式起 dev server |
| `pnpm build:local/dev/test/stage/prod` | 对应模式构建（node 8G 内存上限），产物 `dist/` |
| `pnpm serve:dev` / `serve:prod` | 构建后 vite preview |
| `pnpm ts:check` | vue-tsc --noEmit（8G 内存） |
| `pnpm lint:eslint` / `lint:format` / `lint:style` | ESLint/Prettier/Stylelint 修复 |
| `pnpm check:ui` / `pnpm check` | UI 契约静态检查 `node scripts/check-ui.mjs`（禁固定色/数字字号绕开 --app-* 变量；例外登记 `scripts/ui-exceptions.json`） |
| `pnpm dev:micro` / `dev:all` | 联动子应用 dev（依赖 micro-apps/* 工作区，当前仓库缺失） |
| `pnpm clean` / `clean:cache` | 清 node_modules / 构建缓存 |

## 5. 环境配置（.env* 概览，详见 07）

| 文件 | 用途 | VITE_BASE_URL（网关） |
|---|---|---|
| `.env` | 公共：标题/端口 5173/租户开关/验证码开关/API 加密开关与密钥（占位）/百度统计与地图 key（占位） | — |
| `.env.local` | 本地开发（`pnpm dev`），可配 `VITE_LABEL_API_URL` 直连标注后端、子应用指向本地 dev server | `https://adc-gw-test.deepway-inc.com` |
| `.env.dev` | 开发环境构建 | `https://adc-portal-test.deepway-inc.com` |
| `.env.test` | 测试环境构建（drop console/debugger） | `https://adc-gw-test.deepway-inc.com` |
| `.env.stage` | 预发布（BASE_URL/BASE_PATH 为空，同域部署） | `''` |
| `.env.prod` | 生产 | `https://adc-gw.deepway-inc.com` |

所有环境 `VITE_API_URL=/admin-api`；`base_url = joinUrl(VITE_BASE_URL, VITE_API_URL)`（`S/config/axios/config.ts`）。统一登录（ihome/钉钉）appCode/poolCode/clientId 等敏感值按环境注入，本文档一律以 `<占位符>` 表示。