# 04 — 路由与 API 清单（logsim-platform-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。所有 logsim 端点均相对 `VITE_API_BASE_URL`（默认 `/logsim`）；ADC 端点相对 `VITE_ADC_API_BASE_URL`（默认 `/admin-api`）。

## 0. 后端服务名 / 网关前缀确证

| 事实 | 证据 |
|---|---|
| 业务后端 Nacos 服务名 **`logsim-platform`** | `adc-data-management/adc-data-management-server/src/main/java/com/deepway/adc/data/management/framework/rpc/simulation/SimPreheatFeignClient.java` L14 `name = "logsim-platform"`，出站端点 `/logsim/preheat/datasets`（POST/GET）、`/logsim/preheat/datasets/clips`（GET） |
| logsim HTTP 前缀 **`/logsim`** | `.env` 注释「Controller 前缀 /logsim」；`A/http.ts` L5 默认 `/logsim`；本地代理目标 `http://127.0.0.1:7100` |
| ADC 前缀 **`/admin-api`**（yudao 网关） | `A/adc/http.ts` L5；`A/adc/types.ts` 注释「芋道 yudao 框架统一响应结构（adc 网关）」 |
| 测试网关 `https://adc-gw-test.deepway-inc.com` | `.env.dev` / `.env.test` / `.env`（VITE_ADC_PROXY_TARGET） |
| 生产网关 `https://adc-gw.deepway-inc.com` | `.env.prod` |
| 数据集接口属 adc-data-management | `POST /admin-api/data/dataset/page`（`A/adc/dataset.ts`，DatasetRecord 对应后端 DatasetRespVO） |
| 字典/用户接口属 yudao system 域（adc-portal） | `GET /admin-api/system/dict-data/simple-list`、`GET /admin-api/system/user/page`（`A/adc/dict.ts`、`A/adc/user.ts`） |

## 1. 前端路由清单（`S/routes/router.tsx`，41 条子路由）

| 路径 | 页面组件 | 说明 |
|---|---|---|
| `/`（index） | Navigate → dashboard | 根重定向 |
| `/dashboard` | `P/dashboard/DashboardPage.tsx` | 平台概览 |
| `/data/logs` | `P/data/LogManagePage.tsx` | 数据管理（bag 列表/手工录入/删除） |
| `/data/storage` | `P/data/StoragePage.tsx` | 存储服务（Seaweed 集群快照） |
| `/scenario/library` | `P/scenario/ScenarioLibraryPage.tsx` | 场景库（ADC 数据集列表，usageType=SIMULATION） |
| `/scenario/library/:libraryId` | `P/scenario/ScenarioLibraryDetailPage.tsx` | logsim 场景库 bag 列表 + 预热 |
| `/sim` | `P/sim/SimProjectsPage.tsx` | 仿真项目列表（?taskType=） |
| `/sim/:taskType/projects/:projectId` | `P/sim/SimWorkspacePage.tsx` | 项目工作区（?tab=jobs\|sets） |
| `/sim/:taskType/projects/:projectId/sets/:setId` | `P/sim/ScenarioSetDetailPage.tsx` | 场景集详情 |
| `/sim/:taskType/projects/:projectId/jobs/:jobId` | `P/sim/SimJobDetailPage.tsx` | 仿真任务详情 |
| `/sim/onnx-replay` | `P/onnxReplay/OnnxReplayOverviewPage.tsx` | 回灌概览 |
| `/sim/onnx-replay/models` | `P/onnxReplay/OnnxReplayModelsPage.tsx` | 模型管理（?type=hbm 切 HBM） |
| `/sim/onnx-replay/hbm-models` | Navigate → models?type=hbm | 兼容 |
| `/sim/onnx-replay/configs` | `P/onnxReplay/OnnxReplayConfigsPage.tsx` | YAML 配置库 |
| `/sim/onnx-replay/sets` | `P/onnxReplay/OnnxScenarioSetsPage.tsx` | ONNX 场景集 |
| `/sim/onnx-replay/sets/:setId` | `P/onnxReplay/OnnxScenarioSetDetailPage.tsx` | 场景集详情（PingCode 导入/直建任务） |
| `/sim/onnx-replay/tasks` | `P/onnxReplay/OnnxReplayTasksPage.tsx` | 回灌任务（?category=single\|evaluation、?status、?batchId、?mode、?modelType、?archived） |
| `/sim/onnx-replay/tasks/:taskId` | `P/onnxReplay/OnnxReplayTaskDetailPage.tsx` | 单回灌任务详情 |
| `/sim/onnx-replay/evaluation-tasks/:taskId` | `P/onnxReplay/ReplayEvaluationTaskDetailPage.tsx` | 评测回灌任务详情 |
| `/sim/hbm-replay` | Navigate → /sim/hbm-replay/tasks | 兼容 |
| `/sim/hbm-replay/tasks` | `P/hbmReplay/HbmReplayTasksPage.tsx` | HBM 回灌任务 |
| `/sim/hbm-replay/tasks/:taskId` | `P/hbmReplay/HbmReplayTaskDetailPage.tsx` | HBM 任务详情 |
| `/sim/:taskType` | `P/sim/LegacySimRedirect.tsx` | 旧工作区重定向 |
| `/sim/jobs` | LegacySimRedirect | 旧任务列表重定向 |
| `/sim/instances` | `P/sim/SimInstancesPage.tsx` | Case 实例列表（?jobId=&taskType=） |
| `/sim/replay` | `P/sim/ReplayPage.tsx` | 可视化回放**占位页**（mock） |
| `/scenario/sets`、`/scenario/sets/:setId` | LegacySimRedirect | 旧场景集重定向 |
| `/eval/reports` | `P/eval/EvalReportsPage.tsx` | 评测报告列表 |
| `/eval/reports/tasks/:taskId` | `P/eval/TaskEvalSummaryPage.tsx` | 任务评测汇总 |
| `/eval/reports/:instanceId` | `P/eval/EvalReportDetailPage.tsx` | 单 Case 评测详情 |
| `/platform/evaluations` | `P/eval/EvaluationsPage.tsx` | 评测项管理 |
| `/platform/eval-servers` | `P/runtime/EvalServersPage.tsx` | 评测服务器 |
| `/platform/record-types` | `P/platform/RecordTypesPage.tsx` | 录制类型 |
| `/platform/dicts` | `P/platform/DictsPage.tsx` | 字典管理 |
| `/algo/versions` | `P/algo/AlgoVersionsPage.tsx` | 算法接入 |
| `/runtime/boards` | `P/runtime/BoardsPage.tsx` | 板卡列表 |
| `/runtime/boards/:boardId` | `P/runtime/BoardDetailPage.tsx` | 板卡详情 |
| `/runtime/scheduler` | `P/runtime/SchedulerPage.tsx` | 调度视图 |
| `/runtime/clusters` | Navigate → /runtime/boards | 兼容 |
| `/reports/bi` | `P/reports/BIReportPage.tsx` | 监控大盘（mock 占位） |

未路由死代码：`P/runtime/ClustersPage.tsx`、`P/onnxReplay/HbmModelsPage.tsx`。

## 2. logsim API 模块清单（19 个，base `/logsim`）

### 2.1 仿真任务 `A/sim.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchSimJobIds | GET `/sim/jobs/ids` | 筛选条件下全部任务 id（全选过滤结果） |
| fetchSimJobs | GET `/sim/jobs` | 分页任务列表（taskType/status/id/name/timeFrom/timeTo/ids/projectKey/unassigned） |
| fetchSimJob | GET `/sim/jobs/{id}` | 任务详情（并行拉算法版本名映射） |
| createSimJob | POST `/sim/jobs` | 创建任务（taskName/taskType/sceneLibIds/recordType/algoVersionIds/checkImageDict/msgType/msgPath/projectKey/creator） |
| runSimJob | POST `/sim/jobs/{id}/run` | 提交执行 |
| cancelSimJob | POST `/sim/jobs/{id}/cancel` | 取消 |
| rerunSimJob | POST `/sim/jobs/{id}/rerun` | 重跑（创建新任务） |
| retrySimJob | POST `/sim/jobs/{id}/retry` | 重试失败 Case（可选 caseIds 子集） |
| retrySimCase | POST `/sim/instances/{id}/retry` | 单 Case 重试 |
| fetchSimInstances | GET `/sim/instances` | Case 实例分页（taskId/status） |
| fetchJobArtifacts | GET `/sim/jobs/{jobId}/artifacts` | 任务产物汇总（SimCaseArtifactSummary[]） |
| fetchSimCaseArtifactTree | GET `/sim/cases/{casePk}/artifacts/tree` | Case 产物文件树 |
| fetchSimCaseViewer / openSimCaseViewer | GET `/sim/cases/{casePk}/viewer` | 可视化链接（available+viewerUrl→window.open traffic-viewer） |
| buildSimArtifactDownloadUrl | GET `/sim/artifacts/download?uri=` | 产物下载直链（buildApiUrl） |
| buildSimArtifactPreviewUrl | GET `/sim/artifacts/preview?uri=` | 产物预览直链（原生 fetch/媒体 src） |
| fetchSimArtifactSignedDownloadUrl | GET `/sim/artifacts/signed-download-url?uri=` | BOS 签名下载 URL |
| fetchSimCaseDispatchLog | GET `/sim/instances/{casePk}/dispatch-log` | Case 调度日志事件流 |

### 2.2 仿真项目 `A/simProject.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchSimProjects | GET `/sim/projects?taskType=` | 项目列表 |
| fetchSimProject | GET `/sim/projects/{taskType}/{projectKey}` | 按业务键取项目 |
| createSimProject | POST `/sim/projects` | 创建（taskType/name/description/createdBy/projectKey） |
| updateSimProject | POST `/sim/projects/{id}` | 改名/描述 |
| deleteSimProject | POST `/sim/projects/{id}/delete` | 删除（仅空项目） |
| assignJobProject | POST `/sim/jobs/{jobId}/assign-project` | 任务归属项目 |
| assignSetProject | POST `/scenario-sets/{setId}/assign-project` | 场景集归属项目 |

### 2.3 场景/bag `A/scenario.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchScenarios | GET `/scenarios` | bag 分页（name/label） |
| fetchScenarioIds | GET `/scenarios/ids` | 筛选结果全量 id |
| fetchScenario | GET `/scenarios/{id}` | bag 详情 |
| createScenario | POST `/scenarios` | 手工录入 bag（bagName/bosUrl/carId/label/scene…） |
| updateScenario | POST `/scenarios/{id}` | 更新 |
| deleteScenario | POST `/scenarios/{id}/delete` | 删除（同步移出场景库，不删 BOS 文件） |
| batchDeleteScenarios | POST `/scenarios/batch-delete` | 批量删除 |
| exportScenariosToSet | POST `/scenario-sets/export-from-scenarios` | bag 导出为场景集 |
| importScenariosFromPingCode | POST `/scenarios/import-from-pingcode` | PingCode 工单号批量导入（可挂场景集/场景库） |
| searchDataPlatformDatasets | GET `/scenarios/data-platform/datasets` | 数据平台数据集搜索（logsim 代理） |
| importScenariosFromDataset | POST `/scenarios/import-from-dataset` | 按数据集导入 bag |
| fetchBagEvalConfig | GET `/scenarios/{bagId}/eval-config` | bag 评价项配置 |
| saveBagEvalConfig | POST `/scenarios/{bagId}/eval-config` | 保存评价项配置（rows） |

### 2.4 场景集 `A/scenarioSet.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchScenarioSetIds | GET `/scenario-sets/ids` | 全量 id |
| fetchScenarioSets | GET `/scenario-sets` | 分页（taskType/name/ids/projectKey/unassigned） |
| fetchScenarioSet | GET `/scenario-sets/{id}` | 详情 |
| createScenarioSet | POST `/scenario-sets` | 创建（taskType/sceneName/bagIds:[]/projectKey） |
| updateScenarioSet | POST `/scenario-sets/{id}` | 更新（含 bagIds 全量） |
| deleteScenarioSet | POST `/scenario-sets/{id}/delete` | 删除 |
| fetchScenarioSetBags | GET `/scenario-sets/{setId}/bags` | 集内 bag 列表 |
| addBagToScenarioSet | POST `/scenario-sets/{setId}/bags/{bagId}` | 加 bag |
| batchAddScenariosToSet | POST `/scenario-sets/{setId}/batch-add-from-scenarios` | 批量加（data_asset_library 同步进 bag_library 再关联） |
| removeBagFromScenarioSet | POST `/scenario-sets/{setId}/bags/{bagId}/delete` | 移出 bag |
| removeBagsFromScenarioSet | POST `/scenario-sets/{setId}/batch-remove-bags` | 批量移出 |
| importPingCodeBagsIntoScenarioSet | POST `/scenario-sets/{setId}/import-from-pingcode` | PingCode 导入进集 |

### 2.5 场景库 `A/scenarioLibrary.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchScenarioLibraries | GET `/scenario-libraries` | 分页 |
| fetchScenarioLibrary | GET `/scenario-libraries/{id}` | 详情（含 preheat 进度） |
| createScenarioLibrary | POST `/scenario-libraries` | 创建 |
| deleteScenarioLibrary | POST `/scenario-libraries/{id}/delete` | 删除 |
| addBagToScenarioLibrary | POST `/scenario-libraries/{setId}/bags/{bagId}` | 加 bag |
| removeBagFromScenarioLibrary | POST `/scenario-libraries/{setId}/bags/{bagId}/delete` | 移出 |
| fetchScenarioLibraryBags | GET `/scenario-libraries/{setId}/bags` | 集内 bag 分页（title/label/pingcode/carId/preheatStatus/evalCmd） |
| removeBagsFromScenarioLibrary | POST `/scenario-libraries/{setId}/batch-remove-bags` | 批量移出 |

### 2.6 预热 `A/preheat.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchLatestPreheat | GET `/preheat/jobs/latest?librarySetId=\|datasetId=` | 最新预热进度（PreheatProgress） |
| submitLibraryPreheat | POST `/preheat` `{librarySetId}` | 提交预热（BOS→仿真 Seaweed） |

### 2.7 数据日志 `A/dataLog.ts` / 存储 `A/storage.ts` / 概览 `A/dashboard.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchDataLogs | GET `/data/logs` | 日志分页（name/sensor/scenarioId） |
| fetchDataLog | GET `/data/logs/{id}` | 日志详情 |
| fetchStorageStatus | GET `/storage/status` | Seaweed 集群快照（节点/磁盘/卷/控制台链接） |
| fetchDashboardSummary | GET `/dashboard/summary` | 平台统计（任务/Case/板卡/里程/时长） |
| fetchDashboardTrends | GET `/dashboard/trends` | 按日趋势（startDate/endDate/days） |
| fetchRecentRuns | （复用 GET `/sim/jobs` page=1 size=8） | 最近运行 |

### 2.8 评测报告 `A/evalReport.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchEvalReports | GET `/eval/reports` | 评测记录分页 |
| fetchEvalReport | GET `/eval/reports/{id}` | 单 Case 评测详情 |
| fetchEvalRegression | GET `/eval/reports/{id}/regression` | 回归对比摘要 |
| fetchTaskEvalSummary | GET `/eval/reports/tasks/{taskId}` | 任务级 checker 矩阵汇总 |

### 2.9 评测项管理 `A/evaluation.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchEvaluations | GET `/evaluations?workspace=` | 评测模板分页 |
| fetchEvaluation | GET `/evaluations/{id}` | 详情 |
| createEvaluation | POST `/evaluations` | 创建（name/imageUrl/dockerRunTemplate/workspace/items） |
| updateEvaluation | POST `/evaluations/{id}` | 更新 |
| deleteEvaluation | POST `/evaluations/{id}/delete` | 删除 |

### 2.10 评测服务器 `A/evalServer.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchEvalServers | GET `/runtime/eval-servers` | 服务器列表（agentDeployStatus/心跳/ssh 密码恒掩码 ******） |
| registerEvalServer | POST `/runtime/eval-servers` | 注册 |
| deleteEvalServer | POST `/runtime/eval-servers/{serverId}/delete` | 删除 |
| probeEvalServerHealth | GET `/runtime/eval-servers/{serverId}/health` | 健康探测 |
| fetchRecentPullJobs | GET `/runtime/eval-servers/pull-jobs?limit=` | 最近拉镜像作业 |
| fetchEvaluationPullJobs | GET `/evaluations/{evaluationId}/pull-jobs` | 评测项拉镜像作业 |
| triggerEvaluationPull | POST `/evaluations/{evaluationId}/pull?labels=` | 触发拉镜像 |
| provisionEvalServer | POST `/runtime/eval-servers/provision` | 一键部署（SSH 安装 agent） |
| bootstrapEvalServer | POST `/runtime/eval-servers/{serverId}/bootstrap` | 重装/修复 agent |
| fetchEvalInstallScript | POST `/runtime/eval-servers/install-script` | 生成安装脚本 |

### 2.11 运行时板卡/调度 `A/runtime.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchBoards | GET `/runtime/boards` | 板卡列表 |
| fetchBoard | GET `/runtime/boards/{boardId}` | 详情 |
| probeBoardHealth | GET `/runtime/boards/{boardId}/health` | agent 健康探测 |
| setBoardMaintenance | POST `/runtime/boards/{boardId}/maintenance` | 置维护 |
| resumeBoard | POST `/runtime/boards/{boardId}/resume` | 恢复 |
| cancelBoardJob | POST `/runtime/boards/{boardId}/cancel` | 取消板上任务 |
| executeBoardJob | POST `/runtime/boards/{boardId}/execute` | 手动下发执行（BoardExecuteRequest） |
| fetchBoardCases | GET `/runtime/boards/{boardId}/cases?limit=` | 板上 Case 历史 |
| fetchBoardSysinfo | GET `/runtime/boards/{boardId}/sysinfo` | 系统快照（CPU/内存/磁盘/进程/算法） |
| fetchBoardAlgoStatus | GET `/runtime/boards/{boardId}/algo/status` | 算法版本激活状态（OTA symlink） |
| provisionBoard | POST `/runtime/boards/provision`（5min 超时） | 一键部署板卡 agent |
| bootstrapBoard | POST `/runtime/boards/{boardId}/bootstrap`（5min） | 重装 agent |
| deleteBoard | POST `/runtime/boards/{boardId}/delete` | 删除 |
| execBoardCommand | POST `/runtime/boards/{boardId}/exec` | 远程命令（command/timeoutSec） |
| fetchSchedulerSnapshot | GET `/runtime/scheduler` | 调度快照（板卡泳道 active/queued/recent + orchestrator） |

### 2.12 算法接入 `A/algoVersion.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchAlgoVersions | GET `/algo/versions` | 版本列表 |
| fetchAlgoVersion | GET `/algo/versions/{id}` | 详情 |
| createAlgoVersion | POST `/algo/versions` | 创建 |
| updateAlgoVersion | POST `/algo/versions/{id}` | 更新 |
| deleteAlgoVersion | POST `/algo/versions/{id}/delete` | 删除 |
| uploadAlgoPackage | POST `/algo/versions/upload`（multipart，60min 超时） | 算法整包上传（file+name/algoType/branch/commitHash/image） |

### 2.13 字典 `A/dict.ts` / 录制类型 `A/recordType.ts` / 评价项目录 `A/sceneEvalCatalog.ts`

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchDictTypes | GET `/dicts` | 字典类型分页 |
| fetchEnabledDictTypes | GET `/dicts/enabled` | 启用类型 |
| createDictType / updateDictType / deleteDictType | POST `/dicts`、`/dicts/{id}`、`/dicts/{id}/delete` | 类型 CRUD |
| fetchDictItems | GET `/dicts/{typeCode}/items` | 字典项分页 |
| fetchEnabledDictItems | GET `/dicts/{typeCode}/items/enabled` | 启用项（场景集页用） |
| createDictItem | POST `/dicts/{typeCode}/items` | 新建项 |
| updateDictItem / deleteDictItem | POST `/dicts/items/{id}`、`/dicts/items/{id}/delete` | 项更新/删除 |
| fetchRecordTypes / fetchEnabledRecordTypes | GET `/record-types`、`/record-types/enabled` | 录制类型 |
| createRecordType / updateRecordType / deleteRecordType | POST `/record-types`、`/record-types/{id}`、`/record-types/{id}/delete` | CRUD |
| fetchSceneEvalCatalog / saveSceneEvalCatalog | GET/POST `/scene-eval-catalog` | bag 评价项目录（evalCmd/evalDesc） |

### 2.14 ONNX 回灌 `A/onnxReplay.ts`（BASE=`/onnx-replay`）

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| uploadReplayModelArtifact | POST `{BASE}/model-registry/upload?artifactType=&overwrite=`（multipart，10min） | 上传 ONNX/BC/HBM 产物 |
| checkReplayModelArtifact | GET `{BASE}/model-registry/upload/check` | 秒传/重名检查（contentMd5） |
| fetchOnnxReplayModels | GET `{BASE}/model-registry` | 模型版本分页（keyword/modelType/artifactType） |
| createOnnxReplayModel | POST `{BASE}/model-registry` | 创建模型版本（modelType/version/configIds） |
| updateOnnxReplayModel | POST `{BASE}/model-registry/{modelId}/update` | 更新 |
| deleteOnnxReplayModel | POST `{BASE}/model-registry/{modelId}/delete` | 删除 |
| createOnnxReplayModelArtifact | POST `{BASE}/model-registry/{modelId}/artifacts` | 登记产物（bosUri/configPath/hbm 关联） |
| deleteOnnxReplayModelArtifact | POST `{BASE}/model-registry/{modelId}/artifacts/{artifactId}/delete` | 删除产物 |
| fetchOnnxReplayConfigs | GET `{BASE}/configs?enabledOnly=` | YAML 配置常量 |
| createOnnxReplayConfig / updateOnnxReplayConfig / deleteOnnxReplayConfig | POST `{BASE}/configs`、`{BASE}/configs/{id}/update`、`{BASE}/configs/{id}/delete` | 配置 CRUD |
| fetchOnnxReplaySummary / fetchOnnxReplayTrends | GET `{BASE}/dashboard/summary`、`{BASE}/dashboard/trends?days=` | 回灌概览 |
| fetchOnnxReplayTasks | GET `{BASE}/tasks` | 单回灌任务分页（taskCategory/runMode/modelType/batchId/artifactsArchived） |
| createOnnxReplayTask | POST `{BASE}/tasks`（120s） | 创建单回灌任务 |
| fetchOnnxReplayTask | GET `{BASE}/tasks/{taskId}`（+ `{BASE}/tasks/{taskId}/board-progress`） | 详情（COMPARE 时合板卡进度） |
| fetchReplayModelExecutionDetail | GET `{BASE}/tasks/{taskId}/model-execution-detail` | 执行模型快照 |
| cancelOnnxReplayTask | POST `{BASE}/tasks/{taskId}/cancel`（120s） | 取消（DB 置 CANCELLED，异步停流水线） |
| retryOnnxReplayTask / refreshOnnxReplayTask | POST `{BASE}/tasks/{taskId}/retry`、`/refresh` | 重试失败 Case / 全量重跑 |
| fetchOnnxReplayCaseArtifacts | GET `{BASE}/cases/{caseId}/artifacts?refresh=` | Case 产物树（可强制刷新） |
| retryOnnxReplayCase / refreshOnnxReplayCase | POST `{BASE}/cases/{caseId}/retry`、`/refresh` | 单 Case 重试/重跑 |
| retryOnnxCompareEval | POST `{BASE}/cases/{caseId}/eval/retry` | 仅重提 NN-Eval |
| cancelOnnxReplayBatch | POST `{BASE}/batches/{batchId}/cancel`（120s） | 整批取消 |
| submitOnnxReplayVerdict | POST `{BASE}/results/{caseId}/verdict` | 人工判定（verdict/comment） |
| fetchReplayEvaluationTasks | GET `{BASE}/evaluation-tasks` | 评测回灌任务分页 |
| createReplayEvaluationTask | POST `{BASE}/evaluation-tasks`（120s） | 创建评测回灌（onnx+target 双链路） |
| fetchReplayEvaluationTask | GET `{BASE}/evaluation-tasks/{taskId}` | 详情 |
| fetchReplayEvaluationCaseArtifacts | GET `{BASE}/evaluation-tasks/{taskId}/cases/{caseId}/artifacts?lane=ONNX\|TARGET\|EVAL` | 按 lane 取产物 |
| retryReplayEvaluationTask / cancelReplayEvaluationTask | POST `{BASE}/evaluation-tasks/{taskId}/retry`、`/cancel` | 重试/停止任务组 |
| buildArtifactPreviewUrl / buildArtifactDownloadUrl | GET `{BASE}/artifacts/preview?uri=`、`{BASE}/artifacts/download?uri=` | 预览/下载直链 |
| fetchArtifactSignedDownloadUrl | GET `{BASE}/artifacts/signed-download-url?uri=` | BOS 签名 URL |
| downloadArtifactArchive | POST `{BASE}/artifacts/batch-download`（blob，timeout 0） | 勾选文件打包 zip 下载 |
| fetchCompareArtifacts | GET `{BASE}/cases/{caseId}/compare-artifacts` | 对比产物三棵树 |
| packCompareHbmCaseArtifacts | POST `{BASE}/cases/{caseId}/hbm-artifacts/pack`（10min） | COMPARE 模式 HBM 产物打包 |
| fetchHbmModels / fetchHbmModel | GET `/hbm-models`、`/hbm-models/{id}` | HBM 模型列表/详情 |
| createHbmModel / updateHbmModel / deleteHbmModel | POST `/hbm-models`、`/hbm-models/{id}/update`、`/hbm-models/{id}/delete` | HBM CRUD |
| uploadHbmBundle | POST `/hbm-models/upload`（multipart file+config+lodApp，30min） | 上传完整 bundle |
| replaceHbmBundle | POST `/hbm-models/{id}/upload-bundle`（multipart，30min） | 替换 bundle |

### 2.15 HBM 回灌 `A/hbmReplay.ts`（BASE=`/hbm-replay`）

| 函数 | 方法 端点 | 用途 |
|---|---|---|
| fetchHbmReplayTasks | GET `{BASE}/tasks` | 任务分页 |
| createHbmReplayTask | POST `{BASE}/tasks`（120s） | 创建（sceneSetId/bagIds/hbmModelId/clearBoardUdfCache） |
| fetchHbmReplayTask | GET `{BASE}/tasks/{taskId}` | 详情（HbmReplayTaskDetail{task,boardProgress}→mergeBoardProgress） |
| cancelHbmReplayTask | POST `{BASE}/tasks/{taskId}/cancel`（120s） | 取消 |
| retryHbmReplayTask / refreshHbmReplayTask | POST `{BASE}/tasks/{taskId}/retry`、`/refresh` | 重试/重跑（不跑 ONNX） |
| retryHbmReplayCase / refreshHbmReplayCase | POST `{BASE}/cases/{caseId}/retry`、`/refresh` | 单 Case |
| fetchHbmEvalCandidates | GET `{BASE}/tasks/{taskId}/cases/{caseId}/eval-candidates?onnxTaskId=` | 可配对的 ONNX Case 候选 |
| selectHbmOnnxEval | POST `{BASE}/tasks/{taskId}/cases/{caseId}/eval` `{onnxCaseId}` | 选定 ONNX 真值发起对比评测 |
| fetchHbmCompareArtifacts | GET `{BASE}/cases/{caseId}/compare-artifacts` | 对比产物（取 hbm 树） |
| packHbmCaseArtifacts / packHbmTaskArtifacts | POST `{BASE}/cases/{caseId}/artifacts/pack`、`{BASE}/tasks/{taskId}/artifacts/pack`（10min） | Case/任务级打包 |
| triggerHbmPackDownload | （纯前端 a.click downloadUrl） | 触发签名 URL 下载 |

## 3. ADC API 模块清单（3 个，base `/admin-api`，yudao 协议）

| 函数 | 方法 端点 | 用途 | 消费页面 |
|---|---|---|---|
| fetchDatasetPage（`A/adc/dataset.ts`） | POST `/data/dataset/page` | 数据集分页，**usageType 固定 SIMULATION**；pageNo/pageSize/keyword/datasetType/sourceType/status/creator | ScenarioLibraryPage |
| getSimpleDictDataList（`A/adc/dict.ts`） | GET `/system/dict-data/simple-list` | 精简字典（dataset_usage_type/dataset_type/dataset_source_type/dataset_status，`K/dict.ts`） | ScenarioLibraryPage |
| getUserPage（`A/adc/user.ts`） | GET `/system/user/page` | 用户分页（status=0 启用，username 模糊）→「创建人」下拉 | ScenarioLibraryPage |

## 4. 外部系统链接（非 API，构建时烘焙）

| 目标 | URL 构建 | 锚点 |
|---|---|---|
| pipeline-platform 设计器 | `{VITE_PIPELINE_UI_BASE_URL}/designer`（默认 https://adc-pipline-frontend.deepway-inc.com） | `U/pipelineLinks.ts` buildPipelineDesignerUrl |
| pipeline 实例详情 | `{base}/instances?instanceId=`（纯数字）或 `?instanceCode=` | buildPipelineInstanceUrl；仿真转可视化流水线 id `VITE_SIM_VIZ_PIPELINE_ID`（viz-convert-result） |
| traffic-viewer（MCAP 可视化） | 后端 viewer 接口返回 viewerUrl；旧 getFoxgloveUrl 固定 https://traffic-viewer.deepway-inc.com/（已 deprecated） | `A/sim.ts` openSimCaseViewer、`K/simulation.ts` getFoxgloveUrl |
| PingCode 工作项 | `https://pingcode.deepway.com/pjm/items/{L4-xxxxx}` | `U/pingcodeLinks.ts` buildPingCodeItemUrl |
| adc-portal-admin 主应用 | Wujie bus `micro:navigate` 或 `VITE_PORTAL_BASE_URL` + `/dataset?view=create\|detail` | `U/portalLinks.ts` |