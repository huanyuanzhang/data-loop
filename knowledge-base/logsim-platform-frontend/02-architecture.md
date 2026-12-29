# 02 — 前端架构（logsim-platform-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。行号为勘探快照，定位以函数/组件名为准。

## 1. 总体架构图

```mermaid
flowchart TB
    subgraph Host["运行形态"]
        Standalone["独立访问<br/>完整侧边栏"]
        Wujie["Wujie 嵌入 adc-portal-admin<br/>$wujie.props: embedded/token/userId<br/>隐藏侧边栏"]
    end
    subgraph App["React SPA"]
        Main["main.tsx<br/>ConfigProvider(zhCN,主题) + AntdApp"]
        AppTsx["App.tsx<br/>ApiErrorToastBridge + migrateLocalProjectBindings"]
        Router["routes/router.tsx<br/>createBrowserRouter(basename=BASE_URL)<br/>41 子路由 · lazyWithRetry + Suspense"]
        Layout["layout/MainLayout.tsx<br/>Menu 6 分组 + Outlet<br/>embedded 检测"]
        Pages["pages/* 36 页面文件<br/>useState/useEffect + hooks"]
        Hooks["hooks/<br/>usePageQuery(竞态守卫)<br/>useSimProjects / useOnnxReplayConfigs<br/>useHbmEvalReports / useTaskTypeTabOrder"]
        ApiL["api/*.ts 19 业务模块<br/>DTO→视图模型映射"]
        AdcL["api/adc/*.ts 3 模块<br/>数据集/字典/用户"]
        Http["api/http.ts<br/>base /logsim · 30s<br/>token 注入 · success 校验"]
        AdcHttp["api/adc/http.ts<br/>base /admin-api · 30s<br/>token + tenant-id · code===0"]
        Notify["api/apiNotify.ts<br/>去抖 2500ms → App.message"]
    end
    subgraph Backend["后端"]
        GW["ADC 统一网关<br/>测试 adc-gw-test / 生产 adc-gw"]
        LogSim["logsim-platform<br/>/logsim/** · 本地 :7100"]
        ADC["adc-data-management /data/**<br/>yudao system /system/**"]
    end
    Standalone --> Main
    Wujie --> Main
    Main --> AppTsx --> Router --> Layout --> Pages
    Pages --> Hooks --> ApiL --> Http
    Pages --> AdcL --> AdcHttp
    Http --> Notify
    AdcHttp --> Notify
    Http -->|本地 Vite 代理 / 构建烘焙绝对地址| GW --> LogSim
    AdcHttp --> GW --> ADC
```

## 2. 路由（`S/routes/router.tsx`）

- `createBrowserRouter`，`basename` = `import.meta.env.BASE_URL`（去尾斜杠，L77-78）；根路由 `/` 挂 `MainLayout` + `errorElement: RouteErrorFallback`。
- index 重定向 `/dashboard`；**全部页面 `lazyWithRetry(() => import(...))` + `withSuspense`**（Spin fallback），每条路由独立 errorElement。
- 兼容重定向：`/sim/:taskType`、`/sim/jobs`、`/scenario/sets(/:setId)` → `LegacySimRedirect`（`U/../constants/simulation.ts` 的 `legacySimRedirect()` 解析旧 query taskType/projectId/tab）；`/runtime/clusters` → `/runtime/boards`；`/sim/onnx-replay/hbm-models` → `/sim/onnx-replay/models?type=hbm`；`/sim/hbm-replay` → `/sim/hbm-replay/tasks`。
- 动态段：`:libraryId`、`:taskType/:projectId(/sets/:setId|/jobs/:jobId)`、`:setId`、`:taskId`、`:boardId`、`:instanceId`。
- 完整 41 条子路由清单见 [04-api.md](04-api.md) §1。
- **无路由守卫/权限码**：不校验登录态，token 缺失时请求 401 由响应拦截器 toast。

## 3. 布局与 Wujie 嵌入（`S/layout/MainLayout.tsx`）

- 菜单 `buildMenuItems`（L49）6 个一级分组：平台概览 / 数据资产（场景库·数据管理·存储服务）/ 仿真任务（`SIM_SIDEBAR_TYPES`=perception/control/prediction）/ 模型回灌与评测（概览·模型管理·YAML 配置库·场景集·回灌任务[单回灌/评测回灌]）/ 结果分析（评测报告）/ 平台配置（评测项·评测服务器·录制类型·字典·算法接入·域控板卡[板卡列表/调度视图]·监控大盘）。
- 选中/展开态由 `K/simulation.ts` 的 `getMenuSelectedKey`/`getMenuOpenKeys` 从 pathname+search 推导（支持 `?category=evaluation`、`?taskType=` 等 query 级菜单）。
- 嵌入检测（L134-138）：`__POWERED_BY_WUJIE__ || $wujie.props.embedded` → 不渲染 `<aside>` 侧边栏，容器加 `app-shell-embedded`/`app-content-embedded` 类；`useEffect` 给 body 切换 `embedded-app` 类并在卸载时清理（L156-161，配套 `S/styles/global.css`）。
- 宿主跳转（`U/portalLinks.ts`）：嵌入时 `$wujie.bus.$emit('micro:navigate', {path, query})`；独立时 `VITE_PORTAL_BASE_URL` 绝对跳转；未配置返回 false（页面提示）。用于场景库「新建数据集」（预填 usageType=SIMULATION + returnPath）与「数据集详情」。

## 4. 请求层（双 axios 实例）

| | `A/http.ts`（logsim） | `A/adc/http.ts`（ADC/yudao） |
|---|---|---|
| baseURL | `VITE_API_BASE_URL` \|\| `/logsim`（L5） | `VITE_ADC_API_BASE_URL` \|\| `/admin-api`（L5） |
| 超时 | 30000ms（上传/创建类按调用覆盖：120s/5min/10min/30min/60min） | 30000ms |
| 请求头 | Authorization: Bearer（三级 token 来源） | Authorization + `tenant-id`（`VITE_ADC_TENANT_ID` \|\| localStorage `tenant-id`） |
| 成功判定 | `body.success === false` → reject（L105-114） | `body.code !== 0 && !== 200` → reject（L74-83） |
| 错误文案 | `formatHttpError`：超时/网络/502-504→后端不可用提示；404/No static resource→接口不存在；优先 body.message | `formatAdcError`：优先 body.msg；401→登录已过期 |
| toast | 默认 notifyApiError，`config.skipErrorToast` 可退出 | 一律 notifyApiError |
| 解包 | `getData/postData` 返回 `data.data` | `adcGet/adcPost` 返回 `data.data` |
| 其他 | `buildApiUrl` 供下载/预览链接统一根地址 | `withCredentials: false` |

token 解析链（两实例相同，`resolveAccessToken`）：`$wujie.props.token` → `localStorage.ACCESS_TOKEN` → `sessionStorage.ACCESS_TOKEN`，`normalizeBearerToken` 补前缀。详见 [06-data-flows.md](06-data-flows.md)。

## 5. 状态管理

**无全局 store**。三层：

1. **页面局部 state**：useState/useEffect/useMemo/useCallback；表单用 antd Form。
2. **共享 hooks**（`S/hooks/`）：
   - `usePageQuery<T>(loader, deps)`：page/pageSize/total/records/loading/error + reload({quiet})；`latestRequestRef` 递增 requestId 丢弃过期响应（L19-46）；deps 变化自动重载。几乎所有列表页复用。
   - `useSimProjects(taskType)`：项目 CRUD 封装（fetchSimProjects/create/update/delete + canDeleteProject 仅空项目可删）。
   - `useOnnxReplayConfigs(enabledOnly)`：YAML 配置常量 → Select options；防 `data:null` 崩溃（L21）。
   - `useHbmEvalReports(cases)`：对 evalStatus=SUCCEEDED 的 case 并发拉 nn_eval.json，reportKey 去重 + loadedKeys 缓存 + cancelled 守卫。
   - `useTaskTypeTabOrder`：仿真类型 tab 顺序持久化 localStorage `logsim.taskTypeTabOrder`。
3. **localStorage/sessionStorage**：ACCESS_TOKEN、tenant-id、USER_ID/userId、`logsim.localUserId`（随机本地身份，`U/simProjectsStorage.ts` currentUserLabel：wujie userName→userId→本地随机）、`logsim.customProjects`/`logsim.projectMembership`（历史本地项目，App 启动时 `U/migrateLocalProjects.ts` 一次性迁移到后端并打 flag `logsim.projectMembership.migrated.v1`）、sessionStorage `logsim.chunkReload`。

## 6. 轮询与实时性（无 WebSocket/SSE）

| 页面 | 触发条件 | 间隔 | 防重入/静默 |
|---|---|---|---|
| `P/sim/SimJobDetailPage.tsx` L97-103 | job.status===RUNNING | 5s | loadJob({silent:true}) |
| `P/scenario/ScenarioLibraryDetailPage.tsx` L61-76 | isPreheatActive(preheat.status) | 3s | fetchLatestPreheat + reload({quiet:true}) |
| `P/onnxReplay/OnnxReplayTasksPage.tsx` L317-370 | 列表含 RUNNING/QUEUED 且 tab 可见 | 10s | pollingRef + visibilitychange |
| `P/onnxReplay/OnnxReplayTaskDetailPage.tsx` L231-247 | shouldKeepPollingCompare(task) | 10s | inFlight + visibility |
| `P/hbmReplay/HbmReplayTaskDetailPage.tsx` L107-125 | shouldKeepPollingHbm(task) | 5s | catch 静默 |
| `P/onnxReplay/ReplayEvaluationTaskDetailPage.tsx` L51-55 | QUEUED/RUNNING | 10s | — |
| `P/runtime/BoardsPage.tsx` L82 / `BoardDetailPage.tsx` L199 / `SchedulerPage.tsx` L268 | 挂载即轮询 | 10s | — |
| `P/runtime/EvalServersPage.tsx` L166 | 挂载即轮询 | 30s | load(true) |
| `P/eval/EvaluationsPage.tsx` L121 | 编辑中评测项 | 5s | 拉镜像作业进度 |

## 7. 错误处理与自愈

- **API 错误**：拦截器 → `notifyApiError`（同文案 2500ms 去抖）→ `C/ApiErrorToastBridge.tsx` 注入的 antd `App.message.error`（duration 5s）。
- **路由错误**：`C/RouteErrorFallback.tsx`（isRouteErrorResponse 区分 HTTP 错误；chunk 加载失败给「开发服务可能已重启」文案 + 刷新/返回概览按钮）。
- **chunk 失效**：`U/lazyWithRetry.ts` 动态 import 失败且命中 chunk 错误特征 → sessionStorage 标记后 `window.location.reload()` 一次。
- **后端不可用**：`formatHttpError` 的 backendDownHint 提示检查 7100 与 `bash_script/start_backend.sh`（单体仓库遗留文案，独立仓库无此脚本）。

## 8. 遗留/占位模块（改代码前注意）

- `P/sim/ReplayPage.tsx`：3D 回放**占位页**，任务/实例下拉用 `S/mock/data.ts` 假数据；真实可视化入口是 `openSimCaseViewer`（traffic-viewer + 签名 MCAP）。
- `P/reports/BIReportPage.tsx`：监控大盘用 mock `biMetrics`。
- `P/runtime/ClustersPage.tsx`、`P/onnxReplay/HbmModelsPage.tsx`：文件存在但 router 未引用（死代码；HBM 模型管理已并入 OnnxReplayModelsPage `?type=hbm`）。
- `P/scenario/mockData.ts`：`USE_MOCK=false`，场景库列表走真实 ADC 接口。