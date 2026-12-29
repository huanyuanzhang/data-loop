# 01 — 项目总览（logsim-platform-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。项目根：`/Users/deepway/self-test/data-loop/logsim-platform-frontend`。

## 1. 定位

LogSim 仿真平台独立前端仓库（`README.md`），由原 `logsim-platform/frontend` 目录经 git-filter-repo 拆分而来（保留提交历史，见 `docs/standalone-and-wujie-integration.md` §2）。面向自动驾驶算法回归验证：管理 bag 数据资产 → 组建场景集 → 创建仿真任务（板卡执行）→ 模型回灌（ONNX/BC/HBM）与对比评测 → 查看评测报告与产物 → 运维板卡/评测服务器/存储。

两种运行形态：
- **独立访问**：完整 Logo + 侧边栏布局（`S/layout/MainLayout.tsx`）。
- **Wujie 微前端**：嵌入 adc-portal-admin，隐藏侧边栏只渲染内容（embedded 检测，见 02 文档）。

## 2. 框架与版本（`package.json`）

| 依赖 | 版本 | 用途 |
|---|---|---|
| react / react-dom | ^19.2.1 | UI 框架（StrictMode） |
| react-router-dom | ^7.10.1 | createBrowserRouter 数据路由 |
| antd | ^6.0.0 | 组件库（ConfigProvider zhCN + 主题 token，`S/main.tsx`） |
| @ant-design/icons | ^6.1.0 | 图标 |
| @ant-design/charts | ^2.6.5 | 图表（Dashboard/ONNX 概览/BI 大盘） |
| axios | ^1.13.2 | 双 HTTP 客户端（`A/http.ts`、`A/adc/http.ts`） |
| dayjs | ^1.11.19 | 时间处理 |
| typescript | ~5.9.3 | strict + noUnusedLocals/Parameters（`tsconfig.app.json`） |
| vite | ^7.2.4 | 构建（@vitejs/plugin-react ^5.1.1） |

无状态管理库、无 CSS 框架（手写 `S/styles/global.css`）、无测试框架、无 ESLint 配置。

## 3. 目录结构（140 个 src 文件）

```
src/
├── main.tsx                 # ReactDOM.createRoot + ConfigProvider(主题#165DFF) + AntdApp
├── App.tsx                  # ApiErrorToastBridge + RouterProvider；useEffect 启动 migrateLocalProjectBindings
├── routes/router.tsx        # 41 条子路由（见 04 文档），basename 取 import.meta.env.BASE_URL
├── layout/MainLayout.tsx    # 侧边栏 Menu（6 个一级分组）+ Outlet + Wujie 嵌入检测
├── api/                     # 请求层（19 个 logsim 业务模块 + adc/ 3 个业务模块）
│   ├── http.ts              # logsim axios 实例 + getData/postData + buildApiUrl + formatHttpError
│   ├── apiNotify.ts         # 全局错误通知器（去抖 2500ms）
│   ├── types.ts             # ApiResponse / PageResult
│   └── adc/                 # http.ts(ADC axios) / types.ts(AdcCommonResult/AdcPageResult) / dataset.ts / dict.ts / user.ts
├── pages/                   # 36 个页面文件，按域分包（ClustersPage/HbmModelsPage 未路由）
│   ├── dashboard/           # DashboardPage（平台概览）
│   ├── data/                # LogManagePage（数据管理）/ StoragePage（存储服务）
│   ├── scenario/            # ScenarioLibraryPage（ADC 数据集列表）/ ScenarioLibraryDetailPage（logsim 场景库 bag 列表+预热）/ mockData.ts(USE_MOCK=false)
│   ├── sim/                 # SimProjectsPage / SimWorkspacePage / ScenarioSetDetailPage / SimJobDetailPage / SimInstancesPage / ReplayPage(占位) / LegacySimRedirect
│   ├── onnxReplay/          # Overview / Models / Configs / ScenarioSets(+Detail) / Tasks(+Detail) / ReplayEvaluationTaskDetail / HbmModelsPage(未路由)
│   ├── hbmReplay/           # HbmReplayTasksPage / HbmReplayTaskDetailPage
│   ├── eval/                # EvaluationsPage（评测项管理）/ EvalReportsPage / EvalReportDetailPage / TaskEvalSummaryPage
│   ├── platform/            # RecordTypesPage / DictsPage
│   ├── algo/                # AlgoVersionsPage（算法接入/整包上传）
│   ├── runtime/             # BoardsPage / BoardDetailPage / SchedulerPage / EvalServersPage / ClustersPage(未路由)
│   └── reports/             # BIReportPage（mock 占位）
├── components/              # 38 个组件
│   ├── sim/                 # SimJobsPanel / CreateSimJobModal / SimJobCaseList / JobArtifactsModal / SimCaseArtifactsDrawer / SimCaseDispatchLogDrawer / ScenarioSetsPanel / TaskTypeTabs / SimCaseArtifactsLinks
│   ├── eval/                # EvalItemSelector / EvalTemplateSelect / BagEvalConfigModal / TaskEvalSummaryPanel / EvalCheckerHover / EvalScoreCards / CheckerResultTable / SceneEvalCatalogPanel
│   ├── hbmReplay/           # HbmEvalPairModal / HbmEvalReportPanel / HbmPackDownloadButton / CompareSyncedVideoModal / HbmBoardProgressCell / HbmEvalMetricItems / TaskEvalSummaryCard
│   ├── runtime/             # BoardRuntimeTabs
│   └── 通用                 # ReplayArtifactBrowser / StatusTag / OnnxStatusBadge / TaskTypeTag / PreheatStatusCell / PingCodeLink / PageBreadcrumb / TableEllipsisCell / BrandLogo / ApiErrorToastBridge / RouteErrorFallback / ReplayPageHeader / ReplayRefreshConfirmContent
├── hooks/                   # usePageQuery / useSimProjects / useOnnxReplayConfigs / useHbmEvalReports / useTaskTypeTabOrder
├── types/                   # index.ts（仿真域）/ onnxReplay.ts（回灌域）/ dataset.ts（ADC 数据集）
├── constants/               # simulation.ts / dict.ts / dataset.ts / dataAssets.ts
├── utils/                   # 19 个工具模块（见 03/05 文档）
├── styles/global.css        # 全局样式 + 嵌入模式
├── mock/data.ts             # 遗留假数据（仅 ReplayPage / BIReportPage 引用）
└── vite-env.d.ts            # ImportMetaEnv 类型声明（16 个 VITE_* 变量）
```

根目录：`index.html`（zh-CN，标题 LogSim Platform，入口 /src/main.tsx）、`vite.config.ts`、`nginx.conf`、`tsconfig.json`（references app+node）、`tsconfig.app.json`（ES2022/strict/bundler）、`tsconfig.node.json`、`.env*` 5 个、`docs/standalone-and-wujie-integration.md`、`public/logo.png|svg`。

## 4. 启动与构建（`package.json` scripts）

| 命令 | 实际执行 | 环境文件 | API 地址 |
|---|---|---|---|
| `npm run dev` | `vite --mode env.local` | `.env` + `.env.local` | 相对 `/logsim`、`/admin-api`，Vite 代理到本机 7100 / 测试网关 |
| `npm run dev:test` | `vite --mode test` | `.env` + `.env.test` | 测试网关绝对地址 |
| `npm run build` / `build:prod` | `tsc -b && vite build --mode prod` | `.env` + `.env.prod` | 生产统一网关 |
| `npm run build:dev` | `tsc -b && vite build --mode dev` | `.env` + `.env.dev` | 测试统一网关 |
| `npm run build:test` | `tsc -b && vite build --mode test` | `.env` + `.env.test` | 测试统一网关 |
| `npm run preview` | `vite preview --mode env.local` | 同 dev | 预览构建产物 |

- 本地访问 `http://127.0.0.1:5180/`（`vite.config.ts`：host 0.0.0.0、port `VITE_PORT`||5180、strictPort）。
- 本地 `/logsim` 代理到 `http://127.0.0.1:7100`（logsim-platform 后端）；`/admin-api` 代理到测试网关（`VITE_ADC_PROXY_TARGET`）。
- 构建先 `tsc -b` 类型检查再 vite build；产物 `dist/`（`VITE_OUT_DIR`）。
- 部署：`dist/ → /data/web/` + 根目录 `nginx.conf`（与 pipline-frontend 布局一致，`README.md` §独立部署）。
- 注意：`VITE_*` 构建时烘焙进产物，换 API 地址必须改对应 env 文件后重新构建（`docs/standalone-and-wujie-integration.md` §3）。

## 5. 可复用的既有文档

| 文档 | 内容 | 与代码一致性 |
|---|---|---|
| `README.md` | 启动/环境/部署/目录结构 | 一致（dev 代理目标 7100、网关地址均与 .env 吻合） |
| `docs/standalone-and-wujie-integration.md` | 拆分独立仓库、多环境、统一 API 根、Wujie 检测/隐藏侧边栏、宿主约定（embedded/token）、Nginx CORS/缓存、验证清单 | 一致；§10 列出关键实现位置（MainLayout/global.css/http.ts/.env.*/vite.config.ts/nginx.conf）与 3 个改造提交 |