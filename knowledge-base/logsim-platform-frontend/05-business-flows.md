# 05 — 核心用户业务流（logsim-platform-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。每条流给出：入口页面 → 函数级调用链（页面→hooks→API→后端端点）→ mermaid 时序图 → 数据去向。
> 行号为勘探快照，定位以函数/组件名为准。后端端点均相对 `/logsim`（ADC 端点特别标注 `/admin-api`）。

## 流 1：仿真任务创建与执行跟踪（板卡仿真）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant SP as SimProjectsPage
    participant WS as SimWorkspacePage
    participant JP as SimJobsPanel
    participant CM as CreateSimJobModal
    participant API as api/sim·simProject·scenarioSet·evaluation·recordType·algoVersion
    participant BE as logsim-platform
    U->>SP: 进入 /sim?taskType=control
    SP->>API: useSimProjects → fetchSimProjects
    API->>BE: GET /sim/projects?taskType
    U->>WS: 点项目 → /sim/control/projects/{projectKey}
    WS->>API: fetchSimProject(taskType, projectKey)
    API->>BE: GET /sim/projects/{taskType}/{projectKey}
    WS->>JP: Tabs(jobs) 渲染 SimJobsPanel
    JP->>API: usePageQuery → fetchSimJobs
    API->>BE: GET /sim/jobs?taskType&projectKey&page
    U->>CM: 新建任务
    CM->>API: fetchEnabledRecordTypes + fetchAlgoVersions(并行)
    API->>BE: GET /record-types/enabled · GET /algo/versions
    CM->>API: EvalItemSelector → fetchEvaluations(workspace)
    API->>BE: GET /evaluations?workspace
    U->>CM: 提交(多场景集)
    loop 每个场景集
        CM->>CM: buildCheckImageDict(evalItems)
        CM->>API: createSimJob({taskName,sceneLibIds:[setId],checkImageDict,...})
        API->>BE: POST /sim/jobs
    end
    CM->>WS: navigate 任务详情(单) / 工作区(多)
    Note over WS,BE: SimJobDetailPage.loadJob
    WS->>API: fetchSimJob + fetchScenarioSet/Bags + fetchTaskEvalSummary
    API->>BE: GET /sim/jobs/{id} · /scenario-sets/{id}(/bags) · /eval/reports/tasks/{id}
    loop status=RUNNING 每5s
        WS->>API: loadJob({silent:true})
        API->>BE: GET /sim/jobs/{id}
    end
    U->>WS: 重试/取消/重跑
    WS->>BE: POST /sim/jobs/{id}/retry|cancel|rerun
```

### 逐步调用链

1. **项目列表**：`P/sim/SimProjectsPage.tsx` → `H/useSimProjects.ts` reload(L40) → `A/simProject.ts` fetchSimProjects(L19) → GET `/sim/projects`；创建项目 createProject(L53) 附 `currentUserLabel()`（`U/simProjectsStorage.ts`）。
2. **工作区**：`P/sim/SimWorkspacePage.tsx` useEffect(L31) → fetchSimProject(L24) → GET `/sim/projects/{taskType}/{projectKey}`；`unassigned` 重定向 default（L63）；项目不存在回列表（L71）；Tabs jobs/sets 由 `?tab=` 驱动（parseWorkspaceTab）。
3. **任务列表**：`C/sim/SimJobsPanel.tsx` loader(L76) → `A/sim.ts` fetchSimJobs(L198) → GET `/sim/jobs`（compactQuery 去空值；ids 逗号拼接）；`usePageQuery` 竞态守卫。打开创建弹窗时拉场景集选项 fetchScenarioSets（L103，page1 size100 按 taskType+projectKey）。
4. **创建任务**：`C/sim/CreateSimJobModal.tsx`：
   - 打开时并行 fetchEnabledRecordTypes + fetchAlgoVersions（L45），算法版本过滤 `status==='ACTIVE' && packageBosUri && algoType 匹配`（L49-54）；
   - 评测项 `C/eval/EvalItemSelector.tsx` → fetchEvaluations（GET `/evaluations?workspace`，workspace 取 TASK_TYPE_META[taskType].workspace）→ configsToSelectedItems 展开模板树；
   - handleSubmit(L81)：`U/evalConfig.ts` buildCheckImageDict(L64) 按 evalName 合并 evalCmd（mergeCheckerCmds 同 flag 取参数多者）→ JSON 字符串即后端 sim_task.check_image_dict；
   - **每个场景集创建一个独立任务**（L99 循环 createSimJob，多集时任务名追加「· 集名」）→ POST `/sim/jobs`；
   - 单任务 navigate 详情（buildSimJobDetailPath），多任务回工作区 jobs tab。
5. **详情与轮询**：`P/sim/SimJobDetailPage.tsx` loadJob(L47)：fetchSimJob（GET `/sim/jobs/{id}`，并行 loadAlgoVersionNameMap）→ 有场景集则 fetchScenarioSet + fetchScenarioSetBags（场景名映射 buildBagSceneNameMap）→ fetchTaskEvalSummary（GET `/eval/reports/tasks/{id}`，失败静默置 null）；**status===RUNNING 时 5s setInterval 静默轮询**（L97-103）；进度 computeJobProgress 兜底（后端未下发时）。
6. **操作**：handleRun→runSimJob（POST `/sim/jobs/{id}/run`）；handleCancel→cancelSimJob；handleRerun→rerunSimJob（新任务并跳转）；handleRetry(L194)→retrySimJob（勾选 Case 时传 caseIds，canSelectCaseForRetry 过滤）；单 Case 重试在 `C/sim/SimJobCaseList.tsx` retrySimCase（POST `/sim/instances/{id}/retry`）。
7. **产物与可视化**：
   - 任务级：`C/sim/JobArtifactsModal.tsx` fetchJobArtifacts（GET `/sim/jobs/{id}/artifacts`）→ 下载 buildSimArtifactDownloadUrl；
   - Case 级：`C/sim/SimCaseArtifactsDrawer.tsx` fetchSimCaseArtifactTree（GET `/sim/cases/{pk}/artifacts/tree`）→ 预览原生 fetch buildSimArtifactPreviewUrl（L369）→ 大文件走 fetchSimArtifactSignedDownloadUrl（L258）；
   - **可视化回放**：openSimCaseViewer（`A/sim.ts` L316）→ fetchSimCaseViewer（GET `/sim/cases/{pk}/viewer`）→ available && viewerUrl 时 `window.open(viewerUrl)`（traffic-viewer + 签名 MCAP）；
   - 调度日志：`C/sim/SimCaseDispatchLogDrawer.tsx` fetchSimCaseDispatchLog（GET `/sim/instances/{pk}/dispatch-log`）。

**数据去向**：后端 sim_task/sim_case；产物 BOS；可视化 traffic-viewer；转可视化流水线 pipeline-platform（pipelineInstanceId 链接，`U/pipelineLinks.ts`）。

## 流 2：数据录入与场景库预热（bag 资产）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant LM as LogManagePage
    participant SL as ScenarioLibraryDetailPage
    participant BM as BagEvalConfigModal
    participant API as api/dataLog·scenario·scenarioLibrary·preheat
    participant BE as logsim-platform
    U->>LM: /data/logs
    LM->>API: usePageQuery → fetchDataLogs
    API->>BE: GET /data/logs?name&scenarioId
    U->>LM: 手工录入 bag
    LM->>API: createScenario({bagName,bosUrl,...})
    API->>BE: POST /scenarios
    LM->>API: addBagToScenarioLibrary(逐库)
    API->>BE: POST /scenario-libraries/{setId}/bags/{bagId}
    U->>SL: /scenario/library/{libraryId}
    SL->>API: fetchScenarioLibrary + fetchScenarioLibraryBags
    API->>BE: GET /scenario-libraries/{id} · /{id}/bags
    U->>SL: 预热到仿真存储
    SL->>API: submitLibraryPreheat(libraryId)
    API->>BE: POST /preheat {librarySetId}
    SL->>API: fetchLatestPreheat
    API->>BE: GET /preheat/jobs/latest?librarySetId
    loop isPreheatActive 每3s
        SL->>API: fetchLatestPreheat + reload({quiet:true})
        API->>BE: GET /preheat/jobs/latest · /scenario-libraries/{id}/bags
    end
    U->>BM: 评价项配置
    BM->>API: fetchBagEvalConfig / saveBagEvalConfig
    API->>BE: GET/POST /scenarios/{bagId}/eval-config
```

### 逐步调用链

1. **数据管理列表**：`P/data/LogManagePage.tsx` loader(L66) → `A/dataLog.ts` fetchDataLogs → GET `/data/logs`；从场景库跳入时带 `?scenarioId=` 精确定位（name 仅展示，L71 注释）。
2. **手工录入**：manualForm 提交 → `A/scenario.ts` createScenario(L100) → POST `/scenarios`；随后对选中的每个场景库 addBagToScenarioLibrary（`A/scenarioLibrary.ts` L75）→ POST `/scenario-libraries/{setId}/bags/{bagId}`；新建场景库 createScenarioLibrary（POST `/scenario-libraries`）。
3. **删除**：deleteScenario（POST `/scenarios/{id}/delete`，同步移出关联场景库，**不删 BOS 文件**）；batchDeleteScenarios（POST `/scenarios/batch-delete`）。
4. **场景库详情**：`P/scenario/ScenarioLibraryDetailPage.tsx` refreshLibrary(L46) → fetchScenarioLibrary（GET `/scenario-libraries/{id}`，含 preheat 快照）；bag 列表 usePageQuery → fetchScenarioLibraryBags（GET `/scenario-libraries/{id}/bags`，支持 title/label/pingcode/carId/preheatStatus/evalCmd 过滤）。
5. **预热**：handlePreheat(L97) → `A/preheat.ts` submitLibraryPreheat(L55) → POST `/preheat` `{librarySetId}` → 返回 jobId → fetchLatestPreheat 取进度；**isPreheatActive（PENDING/RUNNING）时 3s 轮询**（L61-76）fetchLatestPreheat（GET `/preheat/jobs/latest?librarySetId=`）+ reload({quiet:true}) 刷新 bag 预热状态列（`C/PreheatStatusCell.tsx`）。语义：BOS → 仿真 Seaweed，路径与后续 NFS 一致（页面 Alert 文案）。
6. **bag 评价项配置**：`C/eval/BagEvalConfigModal.tsx` 打开 fetchBagEvalConfig（GET `/scenarios/{bagId}/eval-config`，返回 rows/commands/catalog）；保存 saveBagEvalConfig（POST 同路径 `{rows}`）；目录维护 `C/eval/SceneEvalCatalogPanel.tsx` → GET/POST `/scene-eval-catalog`；行校验 `U/sceneEval.ts` validateSceneEvalRow（时间/阈值/自定义命令）。
7. **场景库列表页（ADC 形态）**：`P/scenario/ScenarioLibraryPage.tsx` 走**另一套后端**：usePageQuery → `A/adc/dataset.ts` fetchDatasetPage → POST `/admin-api/data/dataset/page`（usageType 固定 SIMULATION）；字典 getSimpleDictDataList（GET `/admin-api/system/dict-data/simple-list`）；创建人远程搜索 getUserPage（GET `/admin-api/system/user/page`，status=0）；「新建数据集/详情」经 `U/portalLinks.ts` navigateToPortalDatasetCreate/Detail 跳主应用（Wujie bus `micro:navigate` 或 VITE_PORTAL_BASE_URL）。USE_MOCK=false（`P/scenario/mockData.ts` L11）。

**数据去向**：logsim bag_library/data_asset_library、preheat_job；ADC 数据集（adc-data-management）；预热拷贝 BOS→Seaweed。

## 流 3：场景集管理与 PingCode 导入

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant SS as ScenarioSetDetailPage / OnnxScenarioSetDetailPage
    participant API as api/scenarioSet·scenario
    participant BE as logsim-platform
    U->>SS: 创建场景集
    SS->>API: createScenarioSet({taskType,sceneName,projectKey})
    API->>BE: POST /scenario-sets (bagIds:[])
    U->>SS: 从数据资产添加 bag
    SS->>API: batchAddScenariosToSet(setId, scenarioIds)
    API->>BE: POST /scenario-sets/{id}/batch-add-from-scenarios
    U->>SS: PingCode 导入
    SS->>SS: parsePingCodeNos(文本域)
    SS->>API: importPingCodeBagsIntoScenarioSet(setId, nos)
    API->>BE: POST /scenario-sets/{id}/import-from-pingcode
    BE-->>SS: PingCodeImportResult(created/updated/skipped/linked/preheatJobId)
    U->>SS: 移除/批量移除
    SS->>BE: POST /scenario-sets/{id}/bags/{bagId}/delete · /batch-remove-bags
    U->>SS: 用选中 bag 直建回灌任务(ONNX 集详情页)
    SS->>BE: POST /onnx-replay/tasks 或 /hbm-replay/tasks (bagIds 子集)
```

### 逐步调用链

1. **入口**：仿真侧 `C/sim/ScenarioSetsPanel.tsx`（工作区 sets tab）→ `P/sim/ScenarioSetDetailPage.tsx`；回灌侧 `P/onnxReplay/OnnxScenarioSetsPage.tsx` → `P/onnxReplay/OnnxScenarioSetDetailPage.tsx`（taskType 固定 onnx）。
2. **CRUD**：`A/scenarioSet.ts` createScenarioSet(L72，bagIds 初始 [])、updateScenarioSet(L88，bagIds 全量 number[])、deleteScenarioSet、fetchScenarioSetBags(L110，BagDto→ScenarioRecord)。
3. **加 bag**：单条 addBagToScenarioSet（POST `/scenario-sets/{setId}/bags/{bagId}`）；批量 batchAddScenariosToSet(L120)（POST `/scenario-sets/{setId}/batch-add-from-scenarios`，注释：data_asset_library 场景先同步进 bag_library 再关联）——ScenarioSetDetailPage L302、OnnxScenarioSetDetailPage L409/L448。
4. **PingCode 导入**：`A/scenario.ts` parsePingCodeNos(L190，按换行/逗号/制表符拆分) → importPingCodeBagsIntoScenarioSet（`A/scenarioSet.ts` L140）→ POST `/scenario-sets/{setId}/import-from-pingcode` `{pingCodeNos}`；返回 `PingCodeImportResult`（sliceCount/created/updated/skipped/linkedToSceneSet/linkedToLibrarySet/bags/failures/preheatJobId，L174-187）——OnnxScenarioSetsPage L133、OnnxScenarioSetDetailPage L470。导入可触发预热（preheatJobId）。
5. **导出成集**：`A/scenario.ts` exportScenariosToSet(L147) → POST `/scenario-sets/export-from-scenarios`（scenarioIds + sceneSetId/sceneSetName + taskType）。
6. **直建任务**：OnnxScenarioSetDetailPage 选中 bag 后 createOnnxReplayTask / createHbmReplayTask（L32-33 导入），或携 `?setId=&bagIds=` 跳回灌任务页触发 openCreate 预填（OnnxReplayTasksPage L529-580、HbmReplayTasksPage L160-174）。
7. **归属项目**：assignSetProject（POST `/scenario-sets/{setId}/assign-project`）。

**数据去向**：scene_set/scene_set_bag、bag_library；PingCode 切片数据经后端拉取入库。

## 流 4：ONNX/BC 单回灌任务（创建→执行→产物→判定）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant MP as OnnxReplayModelsPage
    participant TP as OnnxReplayTasksPage
    participant DP as OnnxReplayTaskDetailPage
    participant AB as ReplayArtifactBrowser
    participant API as api/onnxReplay
    participant BE as logsim-platform
    U->>MP: 上传模型产物
    MP->>API: checkReplayModelArtifact → uploadReplayModelArtifact
    API->>BE: GET /onnx-replay/model-registry/upload/check · POST .../upload(multipart)
    MP->>API: createOnnxReplayModel + createOnnxReplayModelArtifact
    API->>BE: POST /onnx-replay/model-registry · .../{id}/artifacts
    U->>TP: 创建任务(可多集×多链路)
    TP->>API: openCreate → fetchOnnxReplayModels + fetchScenarioSets(taskType=onnx)
    API->>BE: GET /onnx-replay/model-registry · /scenario-sets
    loop 每集×每draft
        TP->>API: createOnnxReplayTask({modelVersionId,modelArtifactId,sceneSetId,bagIds,batchId,serialExecution,configPath,runMode})
        API->>BE: POST /onnx-replay/tasks (120s)
    end
    TP->>DP: navigate /sim/onnx-replay/tasks/{id}
    DP->>API: fetchOnnxReplayTask + fetchReplayModelExecutionDetail
    API->>BE: GET /onnx-replay/tasks/{id} (+/board-progress) · /model-execution-detail
    loop shouldKeepPollingCompare 每10s(可见且无在途)
        DP->>BE: GET /onnx-replay/tasks/{id}
    end
    U->>AB: 查看产物
    AB->>API: fetchOnnxReplayCaseArtifacts(caseId, refresh)
    API->>BE: GET /onnx-replay/cases/{id}/artifacts
    AB->>BE: 原生fetch GET /onnx-replay/artifacts/preview?uri (视频/JSON)
    U->>DP: 人工判定
    DP->>API: submitOnnxReplayVerdict(caseId,{verdict,comment})
    API->>BE: POST /onnx-replay/results/{id}/verdict
```

### 逐步调用链

1. **模型准备**：`P/onnxReplay/OnnxReplayModelsPage.tsx`（?type=hbm 切 HBM 表单）：checkReplayModelArtifact（秒传检查）→ uploadReplayModelArtifact（`A/onnxReplay.ts` L57，multipart，10min 超时，onUploadProgress 封顶 99→100）→ createOnnxReplayModel（modelType/version/configIds）→ createOnnxReplayModelArtifact（登记 bosUri/configPath/hbm 关联）；YAML 配置 `P/onnxReplay/OnnxReplayConfigsPage.tsx` CRUD `/onnx-replay/configs`，`H/useOnnxReplayConfigs.ts` 供下拉。HBM bundle 三件套上传 uploadHbmBundle/replaceHbmBundle（file+config+lodApp，30min）。
2. **创建任务**：`P/onnxReplay/OnnxReplayTasksPage.tsx`：
   - openCreate(L383)：并行 fetchOnnxReplayModels + fetchScenarioSets（taskType=onnx）；支持 URL 预填 `?modelId=&artifactId=&artifactType=&setId=&bagIds=&create=1`（L529-580，消费后清 query）；
   - submit(L582)：单回灌分支（L644）**每场景集 × 每任务 draft 创建一个任务**；taskCount>1 时 `sharedBatchId = crypto.randomUUID()`（L601）；serialExecution 默认 true（任务内逐 case 提交流水线）；configPath 选 `__CONTAINER_DEFAULT__` 时传 undefined（容器默认）；createOnnxReplayTask（POST `/onnx-replay/tasks`，120s 超时，注释：服务端流水线提交已异步但建 case 多仍放宽）；
   - 单任务跳详情（runMode=HBM 跳 HBM 详情页 L672），多任务按 batchId 过滤列表（applyBatchFilter）。
3. **列表轮询**：L317-348：10s tick，条件=tab 可见 && 无在途（pollingRef）&& 列表含 RUNNING/QUEUED；reload({quiet:true})；visibilitychange 回前台立即 tick。
4. **详情**：`P/onnxReplay/OnnxReplayTaskDetailPage.tsx` load(L198)：fetchOnnxReplayTask（`A/onnxReplay.ts` L222：GET `/onnx-replay/tasks/{id}`；enableCompareEval 或 runMode=COMPARE 时再 GET `/board-progress` → mergeBoardProgress，失败回退原 task）+ fetchReplayModelExecutionDetail（执行模型快照）；shouldKeepPollingCompare（`U/hbmReplayDisplay.ts` L52）为真时 10s 轮询（inFlight+visibility 守卫）。
5. **Case 操作**：retryOnnxReplayCase/refreshOnnxReplayCase（POST `/onnx-replay/cases/{id}/retry|refresh`）；任务级 retry/refresh/cancel；整批 cancelOnnxReplayBatch（POST `/onnx-replay/batches/{batchId}/cancel`）；仅重评测 retryOnnxCompareEval（POST `/onnx-replay/cases/{id}/eval/retry`，确认文案：不重跑 ONNX/HBM，真值优先隔离 onnx/ 目录）。
6. **产物浏览**：`C/ReplayArtifactBrowser.tsx`：loadTree 默认 fetchOnnxReplayCaseArtifacts（GET `/onnx-replay/cases/{id}/artifacts?refresh=`，L325）；媒体/JSON 预览用**原生 fetch** buildArtifactPreviewUrl（L534，不带 Authorization）；单文件下载优先 fetchArtifactSignedDownloadUrl（BOS 签名，L412）回落 buildArtifactDownloadUrl；勾选打包 downloadArtifactArchive（POST `/onnx-replay/artifacts/batch-download`，responseType blob，timeout 0，L781 → a.click 保存 zip）。
7. **对比与判定**：fetchCompareArtifacts（GET `/onnx-replay/cases/{id}/compare-artifacts`）→ `C/hbmReplay/CompareSyncedVideoModal.tsx` 双视频同步播放（resolveArtifactPlayUrl，`U/compareVideos.ts`）；useHbmEvalReports 拉 nn_eval.json（见流 6）；submitOnnxReplayVerdict（POST `/onnx-replay/results/{caseId}/verdict`，Verdict 4 值+comment）。

**数据去向**：后端 replay_task/replay_case；流水线 pipeline-platform（pipelineInstanceId/pipelineTaskId 关联，`U/pipelineLinks.ts` 跳 instances）；产物 BOS；PingCode 工单链接（issueId）。

## 流 5：评测回灌任务（ONNX_BC / ONNX_HBM 三链路）

### 时序图

```mermaid
sequenceDiagram
    participant U as 用户
    participant TP as OnnxReplayTasksPage(?category=evaluation)
    participant ED as ReplayEvaluationTaskDetailPage
    participant API as api/onnxReplay
    participant BE as logsim-platform
    U->>TP: 创建评测回灌(ONNX+BC 或 ONNX+HBM)
    TP->>TP: evaluationTasks(type)→[ONNX draft, BC/HBM draft]
    loop 每场景集
        TP->>API: createReplayEvaluationTask({evaluationType,onnx:{modelVersionId,modelArtifactId,configPath},target:{...},sceneSetId,bagIds,serialExecution})
        API->>BE: POST /onnx-replay/evaluation-tasks (120s)
    end
    TP->>ED: navigate /sim/onnx-replay/evaluation-tasks/{id}
    ED->>API: fetchReplayEvaluationTask
    API->>BE: GET /onnx-replay/evaluation-tasks/{id}
    loop QUEUED/RUNNING 每10s
        ED->>BE: GET /onnx-replay/evaluation-tasks/{id}
    end
    Note over ED: 每Case三阶段 onnxStatus/targetStatus/evalStatus
    U->>ED: 查看某阶段产物(视频/指标/文件树)
    ED->>API: fetchReplayEvaluationCaseArtifacts(taskId,caseId,lane)
    API->>BE: GET /onnx-replay/evaluation-tasks/{taskId}/cases/{caseId}/artifacts?lane=ONNX|TARGET|EVAL
    U->>ED: 重新运行/停止任务组
    ED->>BE: POST /onnx-replay/evaluation-tasks/{id}/retry|cancel
```

### 逐步调用链

1. **创建**：OnnxReplayTasksPage `?category=evaluation`（菜单「评测回灌任务」）；evaluationTasks(L137) 固定两条 draft：ONNX + （ONNX_HBM→HBM / ONNX_BC→BC）；submit 评测分支（L605）校验双链路模型/产物齐全 → 每集 createReplayEvaluationTask（`A/onnxReplay.ts` L192，POST `/onnx-replay/evaluation-tasks`，120s）；单集跳详情，多集刷新评测列表（evaluationLoader → fetchReplayEvaluationTasks GET `/onnx-replay/evaluation-tasks`）。
2. **详情**：`P/onnxReplay/ReplayEvaluationTaskDetailPage.tsx` load(L37) → fetchReplayEvaluationTask（GET `/onnx-replay/evaluation-tasks/{id}`）；QUEUED/RUNNING 10s 轮询（L51-55）；deriveEvaluationCounts(L316)：三阶段全终态=completed、全 SUCCEEDED=succeeded、任一 FAILED/CANCELLED=failed。
3. **三阶段产物**：EvaluationArtifactActions → setArtifactView({lane}) → Modal 内 ReplayArtifactBrowser loadTree=fetchReplayEvaluationCaseArtifacts（GET `/onnx-replay/evaluation-tasks/{taskId}/cases/{caseId}/artifacts?lane=`，L224）；toReplayCase(L268) 把评测 case 适配成 ReplayCase（ONNX lane 用 onnxCaseId、TARGET 用 targetCaseId、EVAL 用自身 id）。
4. **重试/取消**：retryReplayEvaluationTask（POST `.../retry`，只重跑失败/取消阶段，成功复用）；cancelReplayEvaluationTask（POST `.../cancel`，停两条回灌链路+已提交评测流水线）。
5. **HBM 手动配对（替代路径）**：HBM 任务详情页 `C/hbmReplay/HbmEvalPairModal.tsx`：fetchHbmEvalCandidates（GET `/hbm-replay/tasks/{taskId}/cases/{caseId}/eval-candidates?onnxTaskId=`，L85）列出可配对 ONNX Case → selectHbmOnnxEval（POST `/hbm-replay/tasks/{taskId}/cases/{caseId}/eval` `{onnxCaseId}`，L104）发起对比评测。

**数据去向**：后端 replay_evaluation_task/case（关联 onnxTaskId/targetTaskId 两个 ReplayTask）；评测流水线 nn_eval 产物 BOS。

## 流 6：HBM 回灌与评测报告查看

### 时序图（HBM 回灌 + 报告）

```mermaid
sequenceDiagram
    participant U as 用户
    participant HT as HbmReplayTasksPage
    participant HD as HbmReplayTaskDetailPage
    participant ER as EvalReportsPage/TaskEvalSummaryPage
    participant API as api/hbmReplay·onnxReplay·evalReport
    participant BE as logsim-platform
    U->>HT: 创建 HBM 回灌
    HT->>API: fetchHbmModels(过滤完整bundle) + fetchScenarioSets(onnx) + fetchScenarioSetBags
    API->>BE: GET /hbm-models · /scenario-sets · /scenario-sets/{id}/bags
    HT->>API: createHbmReplayTask({sceneSetId,bagIds,hbmModelId,clearBoardUdfCache})
    API->>BE: POST /hbm-replay/tasks (120s)
    HT->>HD: navigate /sim/hbm-replay/tasks/{id}
    HD->>API: fetchHbmReplayTask → mergeBoardProgress(task, boardProgress)
    API->>BE: GET /hbm-replay/tasks/{id}
    HD->>HD: presentHbmTask + createHbmFalseFailGate(假失败噪声门)
    loop shouldKeepPollingHbm 每5s
        HD->>BE: GET /hbm-replay/tasks/{id}
    end
    U->>HD: 打包下载
    HD->>API: packHbmCaseArtifacts / packHbmTaskArtifacts
    API->>BE: POST /hbm-replay/cases/{id}/artifacts/pack · /tasks/{id}/artifacts/pack (10min)
    HD->>HD: triggerHbmPackDownload(a.click 签名URL)
    U->>ER: /eval/reports
    ER->>API: fetchEvalReports → parseCheckerBundle(checkerResult)
    API->>BE: GET /eval/reports
    U->>ER: 任务汇总 /eval/reports/tasks/{taskId}
    ER->>API: fetchTaskEvalSummary + fetchSimJob + fetchScenarioSetBags
    API->>BE: GET /eval/reports/tasks/{id} · /sim/jobs/{id} · /scenario-sets/{id}/bags
```

### 逐步调用链（HBM）

1. **创建**：`P/hbmReplay/HbmReplayTasksPage.tsx` openCreate(L148)：loadHbmModels（fetchHbmModels page1 size100，**过滤 modelUri+configUri+lodAppUri+bundleSha256 四字段齐全的完整 bundle**，L100-102；仅一个时自动选中）+ loadSets（fetchScenarioSets taskType=onnx）；选集后 loadBags 默认全选 bag；submit(L176) → createHbmReplayTask（`A/hbmReplay.ts` L23，POST `/hbm-replay/tasks`，120s）→ 跳详情。clearBoardUdfCache 开关：默认复用板上 UDF，勾选先删板卡目录再下发切包。
2. **详情**：`P/hbmReplay/HbmReplayTaskDetailPage.tsx` load(L73)：fetchHbmReplayTask（GET `/hbm-replay/tasks/{id}` 返回 HbmReplayTaskDetail{task,boardProgress} → mergeBoardProgress 把影子 sim_case 板卡进度合入 case.hbmBoard）→ presentHbmTask（`U/hbmReplayDisplay.ts` L187，createHbmFalseFailGate 抑制 saveLocation 噪声导致的假失败展示）；fetchReplayModelExecutionDetail + fetchHbmModel 补模型信息；shouldKeepPollingHbm（L71）为真 5s 轮询。
3. **产物/打包**：loadHbmTree → fetchHbmCompareArtifacts（GET `/hbm-replay/cases/{id}/compare-artifacts`）取 view.hbm 树 → ReplayArtifactBrowser；`C/hbmReplay/HbmPackDownloadButton.tsx`：Case 级 packHbmCaseArtifacts / 任务级 packHbmTaskArtifacts（POST `.../artifacts/pack`，10min）→ HbmArtifactPack{downloadUrl,fileName} → triggerHbmPackDownload（a.click）；COMPARE 模式用 packCompareHbmCaseArtifacts（`A/onnxReplay.ts`）。
4. **重试/重跑/取消**：retryHbmReplayTask（重置失败 HBM case 重新调度板卡 lod_app，**不跑 ONNX**）/refreshHbmReplayTask/refreshHbmReplayCase/cancelHbmReplayTask。
5. **NN-Eval 报告**：`H/useHbmEvalReports.ts`（ONNX/HBM 详情页共用）：对 evalStatus=SUCCEEDED 的 case → fetchHbmCompareArtifacts → findNnEvalJsonUri（`U/nnEvalReport.ts` L56，eval 树找 nn_eval.json，回落 compareEvalPrefix 拼接）→ fetchNnEvalReport（L83，**原生 fetch 预览接口**，kind=external 报错）→ NnEvalReport（micro/macro/classes）→ `C/hbmReplay/HbmEvalReportPanel.tsx`/TaskEvalSummaryCard 展示；aggregateNnEvalReports 任务级聚合。

### 逐步调用链（评测报告）

1. **列表**：`P/eval/EvalReportsPage.tsx` usePageQuery → fetchEvalReports（GET `/eval/reports`）→ toEvalReport 推导 passed；每行 parseCheckerBundle（`U/checkerResult.ts` L163，解析 msim_bag_checker result.json：checkers_result 叶子 result_code===0 通过；dockerOnly 识别编排元数据）→ `C/eval/EvalCheckerHover.tsx` 悬浮展示 checker 明细；关键字前端过滤（dataId/bagName/jobName/taskId）。
2. **单 Case 详情**：`P/eval/EvalReportDetailPage.tsx` fetchEvalReport（GET `/eval/reports/{id}`）+ fetchEvalRegression（GET `/eval/reports/{id}/regression`）→ CheckerResultTable/EvalScoreCards（computeEvalScores：safety/compliance/comfort/progress）。
3. **任务汇总**：`P/eval/TaskEvalSummaryPage.tsx` loadSummary(L25)：并行 fetchTaskEvalSummary（GET `/eval/reports/tasks/{taskId}`，checkerColumns×cases 矩阵）+ fetchSimJob（取 taskType/projectKey/scenarioSetId）→ fetchScenarioSetBags 建场景名映射 → `C/eval/TaskEvalSummaryPanel.tsx` 渲染通过率+矩阵；仿真任务详情页内嵌同面板（showMatrix=false，「全屏查看」跳本页）。

**数据去向**：后端 hbm_replay（影子 sim_task/sim_case 板卡执行）、评测报告来自 sim_case.checkerResult；打包 zip 落 BOS 签名下载；nn_eval.json 经预览接口读取。

## 附：跨流公共机制

| 机制 | 说明 | 锚点 |
|---|---|---|
| 分页/竞态 | 所有列表 usePageQuery；latestRequestRef 丢弃过期响应；quiet 轮询不闪 loading | `H/usePageQuery.ts` |
| 错误提示 | 拦截器统一 toast（去抖 2500ms）；页面 catch 仅做本地状态回退 | `A/http.ts`、`A/apiNotify.ts` |
| 上传进度 | multipart + onUploadProgress（封顶 99，完成置 100）；超时按体量放宽（10min/30min/60min） | `A/onnxReplay.ts`、`A/algoVersion.ts` |
| 下载三通道 | 直链 buildApiUrl（小文件）/ BOS 签名 URL（大文件）/ 后端打包 zip（blob） | `A/sim.ts`、`A/onnxReplay.ts`、`A/hbmReplay.ts` |
| 身份 | creator/createdBy 用 currentUserLabel()（Wujie userName→userId→本地随机），服务端不强制鉴权解析 | `U/simProjectsStorage.ts` |
| 旧路由兼容 | legacySimRedirect 解析 taskType/projectId/tab 重定向新工作区路径 | `K/simulation.ts` L357 |