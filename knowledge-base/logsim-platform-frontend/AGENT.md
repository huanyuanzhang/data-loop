# AGENT.md — logsim-platform-frontend 知识库入口（AI Agent 必读）

> 本文件是其他 AI Agent 理解本项目的**唯一入口**。先读本文件，再按需跳转专题文档。
> 所有结论均基于真实代码勘探，引用路径可跳转验证。

## 1. 项目一句话定位

**logsim-platform-frontend 是自动驾驶数据闭环中的「日志仿真平台前端」**：React SPA，覆盖数据资产（bag/场景库/场景集）→ 仿真任务（感知/规控/预测，板卡执行）→ 模型回灌与评测（ONNX/BC/HBM 回灌、对比评测）→ 评测报告 → 运行时资源（域控板卡/评测服务器/调度/存储）全链路操作界面。由原 `logsim-platform/frontend` 目录拆分而来，支持独立部署与 Wujie 微前端嵌入 adc-portal-admin 两种形态。

- 包名：`logsim-frontend`（`package.json`，version 0.0.1，private）
- 技术栈：**React 19.2 / TypeScript 5.9 / Vite 7.2 / Ant Design 6 / react-router-dom 7.10（createBrowserRouter）/ axios 1.13 / @ant-design/charts 2.6 / dayjs**（注意：不是 Vue）
- 源码规模：`src/` 下 140 个文件
- 消费后端：
  - **logsim-platform**（Nacos 服务名，确证于 adc-data-management 的 `SimPreheatFeignClient`）：HTTP 前缀 `/logsim`，本地 `127.0.0.1:7100`，测试/生产走 ADC 统一网关
  - **ADC 数据平台（yudao 框架）**：HTTP 前缀 `/admin-api`，数据集分页（adc-data-management）、字典/用户（adc-portal system 域）
- 本地端口：5180（strictPort）；构建产物 `dist/` → Nginx `/data/web/`

## 2. 路径约定（全知识库通用）

项目根：`/Users/deepway/self-test/data-loop/logsim-platform-frontend`

| 缩写 | 展开 |
|---|---|
| `S` | `src` |
| `A` | `src/api` |
| `P` | `src/pages` |
| `C` | `src/components` |
| `U` | `src/utils` |
| `H` | `src/hooks` |
| `T` | `src/types` |
| `K` | `src/constants` |

例：`A/http.ts` = 项目根 + `src/api/http.ts`。行号以勘探时快照为准，可能随代码演进漂移，定位以函数名/组件名为准。

## 3. 文档导航（按需读取）

| 文档 | 内容 | 什么时候读 |
|---|---|---|
| [01-overview.md](01-overview.md) | 定位、框架版本、目录结构、启动/构建命令 | 初次接触项目 |
| [02-architecture.md](02-architecture.md) | 路由/布局/Wujie 嵌入/双请求层/状态管理/轮询矩阵 + mermaid | 改代码前理解架构约束 |
| [03-data-model.md](03-data-model.md) | 核心 TS 类型、DTO→视图模型映射、状态枚举、与后端 VO 对应 | 涉及类型/状态字段 |
| [04-api.md](04-api.md) | 41 条前端路由清单 + 22 个 API 业务模块→后端端点全清单、网关前缀确证 | 对接接口/改页面 |
| [05-business-flows.md](05-business-flows.md) | 6 大核心用户业务流：页面→hooks→API→后端端点函数级调用链 + mermaid 时序图 | 理解/修改业务逻辑 |
| [06-data-flows.md](06-data-flows.md) | 请求拦截器/token 三级来源/错误处理/toast 桥/代理配置/非 axios 链接 | 排查请求/鉴权/报错 |
| [07-config-deploy.md](07-config-deploy.md) | vite.config.ts、5 个 env 文件、nginx.conf、多环境构建与部署 | 改配置/排障/部署 |
| [08-glossary.md](08-glossary.md) | 领域术语表（bag/场景集/回灌/HBM/checker/预热/UDF…）带代码锚点 | 遇到不懂的黑话 |

## 4. 模块地图（速查）

```
logsim-platform-frontend/
├── src/
│   ├── main.tsx / App.tsx      # 入口：ConfigProvider(zhCN,主题) + AntdApp + RouterProvider；启动时迁移本地项目绑定
│   ├── routes/router.tsx       # createBrowserRouter，41 条子路由，全部 lazyWithRetry + Suspense
│   ├── layout/MainLayout.tsx   # 侧边栏菜单 + Wujie 嵌入检测（embedded 时不渲染侧边栏）
│   ├── api/                    # 19 个 logsim 业务模块 + http/types/apiNotify；api/adc/ 3 个 ADC 业务模块 + http/types
│   │   ├── http.ts             # logsim axios：/logsim，ApiResponse{success}，token 注入，错误 toast
│   │   └── adc/http.ts         # ADC axios：/admin-api，AdcCommonResult{code===0}，token+tenant-id
│   ├── pages/                  # 36 个页面文件：dashboard/data/scenario/sim/onnxReplay/hbmReplay/eval/platform/algo/runtime/reports（ClustersPage/HbmModelsPage 未路由）
│   ├── components/             # 38 个组件：sim/（任务面板/产物抽屉）、eval/（评测选择/汇总）、hbmReplay/（对比/打包）、runtime/、通用
│   ├── hooks/                  # usePageQuery（分页+竞态守卫）、useSimProjects、useOnnxReplayConfigs、useHbmEvalReports、useTaskTypeTabOrder
│   ├── types/                  # index.ts（仿真域 466 行）、onnxReplay.ts（回灌域 437 行）、dataset.ts（ADC 数据集）
│   ├── constants/              # simulation.ts（任务类型/路径构建/菜单/旧路由重定向 390 行）、dict/dataset/dataAssets
│   ├── utils/                  # 19 个：checkerResult/nnEvalReport/evalConfig/simJobProgress/hbmReplayDisplay/onnxReplayDisplay/portalLinks/pipelineLinks…
│   ├── styles/global.css       # 全局样式 + 嵌入模式（body.embedded-app）
│   └── mock/data.ts            # 遗留假数据：仅 ReplayPage（3D 回放占位）与 BIReportPage（监控大盘）仍在用
├── docs/standalone-and-wujie-integration.md  # 独立拆分 + Wujie 集成指南（与代码一致，可复用）
├── .env / .env.local / .env.dev / .env.test / .env.prod  # 多环境（构建时烘焙）
├── vite.config.ts              # loadEnv + 条件代理（仅相对路径 base 时）
├── nginx.conf                  # 静态站 + SPA 回退 + CORS（Wujie 跨域）+ 缓存策略
├── index.html / tsconfig*.json / package.json
└── public/logo.png|svg
```

## 5. 十条关键架构事实（改代码前必知）

1. **双 axios 实例、双后端、双响应协议**：`A/http.ts`（base `/logsim`，`ApiResponse{success:boolean,code:string,message,data}`，success=false 即报错）与 `A/adc/http.ts`（base `/admin-api`，yudao `AdcCommonResult{code:number,msg,data}`，code≠0 且 ≠200 即报错）。分页结构也不同：logsim `records/total` vs ADC `list/total`（`A/types.ts`、`A/adc/types.ts`）。
2. **token 三级来源，无登录页/无路由守卫**：`$wujie.props.token` → `localStorage.ACCESS_TOKEN` → `sessionStorage.ACCESS_TOKEN`，统一补 `Bearer ` 前缀（两个 http.ts 的 resolveAccessToken）。ADC 客户端额外注入 `tenant-id` 头（`VITE_ADC_TENANT_ID` || localStorage `tenant-id`）。401 只 toast「登录已过期」，不做跳转。
3. **无全局状态库**（无 redux/zustand）：页面级 useState/useEffect + 5 个自定义 hooks；跨页面持久化仅 localStorage（token、tab 顺序 `logsim.taskTypeTabOrder`、本地用户 `logsim.localUserId`）。`H/usePageQuery.ts` 用 latestRequestRef 丢弃过期响应，支持 quiet 静默刷新。
4. **轮询矩阵**（全部 setInterval，无 WebSocket/SSE）：仿真任务详情 RUNNING 5s；场景库预热 3s；ONNX 列表/详情 10s（visibilitychange + inFlight 防重入）；HBM 详情 5s；评测回灌详情 10s；板卡/调度 10s；评测服务器 30s；评测项拉镜像作业 5s。
5. **API 层做 DTO→视图模型映射**：number id→string、`BagDto→ScenarioRecord`、`SceneSetDto→ScenarioSet`、`SimTaskDto→SimJob`（前端补算 progress/passRate）、model-registry `artifactType→replayType`/`bosUri→uri`（normalizeRegistryModel）。页面不直接消费后端 DTO。
6. **Wujie 嵌入双检测**：`__POWERED_BY_WUJIE__ || $wujie.props.embedded` → 不渲染侧边栏 + `body.embedded-app` 类（`S/layout/MainLayout.tsx`）；跳主应用走 `$wujie.bus.$emit('micro:navigate')`，独立运行回落 `VITE_PORTAL_BASE_URL`（`U/portalLinks.ts`，未配置则提示无法跳转）。
7. **非 axios 链接必须走 buildApiUrl**：下载/预览 URL 用 `A/http.ts` 的 buildApiUrl 拼同一 API 根（`buildSimArtifactDownloadUrl`/`buildArtifactPreviewUrl` 等）；产物预览与 nn_eval.json 用**原生 fetch**（不带 Authorization 头，依赖网关放行 GET 预览）。
8. **错误 toast 全局桥**：`A/apiNotify.ts` 模块级 notifier + 同文案 2500ms 去抖；`C/ApiErrorToastBridge.tsx` 挂 antd App.message；axios 错误默认 toast，可用 config `skipErrorToast` 退出；`formatHttpError` 对超时/网络/502-504 给「后端不可用」提示（文案仍引用单体仓库时代的 7100/start_backend.sh）。
9. **路由全懒加载 + chunk 失效自愈**：`U/lazyWithRetry.ts` 捕获动态 import 失败自动 reload 一次（sessionStorage `logsim.chunkReload` 防循环）；每条路由挂 `RouteErrorFallback`；旧路由（/sim/jobs、/scenario/sets、/sim/:taskType 等）经 `LegacySimRedirect` + `legacySimRedirect()` 兼容重定向。
10. **环境地址构建时烘焙**：`VITE_*` 在 build 时写入产物，改地址必须重新构建；dev/test/prod 用网关绝对地址（不走 Vite 代理），仅本地相对路径 `/logsim`、`/admin-api` 触发 vite 条件代理。Nginx 只做静态站 + SPA 回退 + CORS，**不代理 API**。遗留占位页：ReplayPage（3D 回放占位，mock 数据）、BIReportPage（mock 指标）；`P/runtime/ClustersPage.tsx`、`P/onnxReplay/HbmModelsPage.tsx` 已不在路由中（死代码）。

## 6. 核心领域概念速览（详见 08-glossary.md）

- **bag / 场景（ScenarioRecord）**：一段采集日志数据，业务键 bagName（数据编号），BOS 路径 bosUrl；预热 = BOS → 仿真 Seaweed 存储拷贝。
- **场景集（ScenarioSet）/ 场景库（ScenarioLibrarySet）**：bag 的集合；场景集按 taskType 归属仿真项目；「场景库」列表页实际展示 ADC 数据集（usageType=SIMULATION）。
- **仿真任务（SimJob = 后端 sim_task）/ Case（SimJobCase = sim_case）**：一个场景集创建 N 个任务，每 bag 一个 Case；11 态 SimStatus（PENDING→PREFETCHING→RUNNING→UPLOADING_SIM→VIZ_CONVERT→EVALUATING→UPLOADING_EVAL→SUCCEEDED/FAILED/POST_FAILED/CANCELED）。
- **回灌（ReplayTask）**：模型产物在 bag 上重放，runMode ONNX/BC/HBM/COMPARE；评测回灌（ReplayEvaluationTask）= ONNX + 目标（BC/HBM）+ 统一评测三链路。
- **checkerResult**：msim_bag_checker 的 result.json（checkers_result，result_code===0 为通过）；check_image_dict 由选中评测项合并生成。
- **板卡（Board）/ 评测服务器（EvalServer）**：域控板卡跑仿真（masterIp/slaveIp/rosDomainId/agent），评测服务器跑 docker 评测镜像。
- **产物（ArtifactNode）/ BOS / MCAP**：bos:/ URI 文件树；可视化经 traffic-viewer 打开签名 MCAP；流水线产物跳 pipeline-platform instances 页。

## 7. 与其他项目的关系（详见 ../CROSS-PROJECT-MAP.md）

- **后端**：logsim-platform（本前端唯一业务后端，`/logsim/**`；adc-data-management 经 `SimPreheatFeignClient`（name="logsim-platform"）调 `/logsim/preheat/datasets*`，即数据平台→仿真预热出站）。
- **ADC 数据平台**：`/admin-api/data/dataset/page`（adc-data-management 数据集）、`/admin-api/system/dict-data/simple-list`、`/admin-api/system/user/page`（yudao system 域）。
- **主应用**：adc-portal-admin（Wujie 宿主，传 embedded/token/userId；场景库「新建数据集/详情」跳主应用 /dataset）。
- **旁路链接**：pipeline-platform 前端（designer/instances，仿真转可视化流水线 viz-convert-result）、traffic-viewer（MCAP 可视化）、PingCode（工作项 L4-xxxxx）。