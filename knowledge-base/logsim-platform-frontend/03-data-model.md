# 03 — 数据模型（logsim-platform-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。前端类型集中在 `T/index.ts`（仿真域，466 行）、`T/onnxReplay.ts`（回灌域，437 行）、`T/dataset.ts`（ADC 数据集）；响应包装在 `A/types.ts` 与 `A/adc/types.ts`。

## 1. 响应包装与分页（两套协议）

| 类型 | 文件 | 结构 | 对应后端 |
|---|---|---|---|
| `ApiResponse<T>` | `A/types.ts` L1-8 | `{success:boolean, code:string, message:string, data:T, timestamp?, requestId?}` | logsim-platform 统一响应 |
| `PageResult<T>` | `A/types.ts` L10-16 | `{records:T[], total, totalPages, page, pageSize}` | logsim 分页（page 从 1 起） |
| `AdcCommonResult<T>` | `A/adc/types.ts` L2-6 | `{code:number, msg?, data:T}`，code===0 成功 | yudao CommonResult（ADC 网关） |
| `AdcPageResult<T>` | `A/adc/types.ts` L9-12 | `{list:T[], total}` | yudao PageResult |
| `AdcPageParam` | `A/adc/types.ts` L15-18 | `{pageNo, pageSize}` | yudao 分页入参 |

`A/adc/dataset.ts` 的 `fetchDatasetPage` 做双向适配：入参 page→pageNo，出参 list→records（补算 totalPages），从而复用 `usePageQuery`。

## 2. 领域关系图

```mermaid
erDiagram
    SimProject ||--o{ SimJob : "projectKey"
    SimProject ||--o{ ScenarioSet : "projectKey"
    ScenarioSet ||--o{ ScenarioRecord : "bagIds"
    ScenarioLibrarySet ||--o{ ScenarioRecord : "bagIds"
    SimJob ||--o{ SimJobCase : "cases(每bag一个)"
    SimJobCase }o--|| ScenarioRecord : "bagName/dataAssetId"
    SimJob }o--o| AlgoVersion : "algoVersionIds"
    SimJobCase ||--o| EvalReportRecord : "checkerResult"
    ReplayTask ||--o{ ReplayCase : "cases"
    ReplayTask }o--|| ModelVersion : "modelVersionId"
    ModelVersion ||--o{ ModelArtifact : "artifacts(ONNX/BC/HBM)"
    ModelVersion }o--o{ ReplayConfigConstant : "configIds/configPath"
    ReplayTask }o--o| HbmModel : "hbmModelId"
    ReplayCase }o--o| HbmBoardProgress : "hbmBoard(影子sim_case)"
    ReplayEvaluationTask ||--o{ ReplayEvaluationCase : "三阶段"
    ReplayEvaluationCase }o--|| ReplayCase : "onnxCaseId/targetCaseId"
    Board ||--o{ SimJobCase : "currentCaseId/调度"
    DatasetRecord ||--o{ ScenarioRecord : "import-from-dataset"
```

## 3. 仿真域核心类型（`T/index.ts`）

| 类型 | 关键字段 | 说明 / 后端对应 |
|---|---|---|
| `SimStatus`（L1-12） | 11 态枚举 | 见 §5 状态机；对应 sim_task/sim_case.status |
| `SimTaskType`（L15） | perception/control/prediction/e2e/onnx | 被测算法模块；onnx 走独立回灌入口 |
| `ScenarioRecord`（L34-55） | id, dataId(=bagName), name(场景展示名), source, tags, bosUrl/url/filePath, carId, masterIp, pingcodeNumber, preheatStatus/Bytes/At | bag 视图模型；由 `BagDto` 映射（`A/scenario.ts` toScenario） |
| `ScenarioSet`（L57-67） | id, name, taskType, sceneCount, scenarioIds, projectId/projectKey | 场景集；后端 scene_set（`SceneSetDto.bagIds`） |
| `SimJob`（L144-164） | id, name, taskType, mode('开环'), scenarioSetId/scenarioSet, algoVersion, status, cases?, progress?, passRate?, evalItems?, projectKey | 仿真任务视图；后端 **sim_task**（`SimTaskDto`，`A/sim.ts` L19-34） |
| `SimJobCase`（L69-89） | id, caseId, dataId/bagName, dataAssetId, pingcodeNumber, status, result, checkerResult, resultBosUri, resultUploadedAt, artifactsArchivedAt, pipelineInstanceId | 单 bag 执行实例；后端 **sim_case**（`SimCaseDto` L36-52）；pipelineInstanceId=mcap_convert_sim 流水线实例 |
| `SimJobProgress` / `SimJobPassRate`（L120-134） | total/finished/succeeded/failed/running/pending/percent；passed/evaluated/percent | 列表由后端下发；详情前端 `U/simJobProgress.ts` computeJobProgress/computeJobPassRate 补算 |
| `SimJobEvalItem`（L136-142） | evalName, checkerKey, cnName, passed, msg | 任务级评价结果（checker 聚合） |
| `SimCaseArtifactSummary`（L96-108） | casePk, caseId, archived, bagUri, mcapUri, viewerUrl, pipelineInstanceId, logUris[] | GET /sim/jobs/{id}/artifacts |
| `SimCaseViewerLink`（L110-118） | mcapUri, signedMcapUrl, viewerUrl, available, message | GET /sim/cases/{pk}/viewer；traffic-viewer 签名 MCAP |
| `EvaluationConfig` / `EvaluationItem`（L193-213） | name, imageUrl, dockerRunTemplate, workspace, items[{evalCmd, evalDesc}] | 评测模板；后端 evaluation + evaluation_item；docker 模板默认 `msim_bag_checker/case_checker.py`（`A/evaluation.ts` DEFAULT_DOCKER_RUN_TEMPLATE） |
| `SceneEvalRow` / `BagEvalConfig`（L222-243） | evalCmd, startTime/endTime, custom, lower/upperOp+Value+Infinite, leak；bagId, rows, commands, catalog | bag 级评价项配置（GET/POST /scenarios/{bagId}/eval-config） |
| `AlgoVersion`（L270-286） | name, algoType, image, branch, commit, useSimTime, status(ACTIVE/DEPRECATED), packageBosUri/Sha256/SizeBytes/FileName/UploadedAt | 算法接入；整包上传后才有 packageBosUri（创建任务仅显示已上传整包的 ACTIVE 版本） |
| `Board`（L333-349） | boardId, masterIp, slaveIp, rosDomainId, status, agentVersion/Port, lastHeartbeat, currentTaskId/CaseId, totalCasesRun, activeAlgoVersionId | 域控板卡 |
| `BoardSysinfo`（L403-438） | host/cpu/memory/disks/storage/accelerator/processes/directories/agent/algo | 板卡运行时快照（GET /runtime/boards/{id}/sysinfo） |
| `EvalReportRecord`（L255-268） | taskId, caseId, dataId/bagName, status, result, passed, checkerResult | 评测报告行；passed 由 result/status 推导（`A/evalReport.ts` toEvalReport） |
| `DictTypeConfig`/`DictItemConfig`/`RecordTypeConfig`（L297-329） | typeCode, name/label, enabled, sortOrder | 平台字典/录制类型 |

## 4. 回灌域核心类型（`T/onnxReplay.ts`）

| 类型 | 关键字段 | 说明 |
|---|---|---|
| `TaskStatus`（L1） | QUEUED/RUNNING/SUCCEEDED/FAILED/CANCELLED | 回灌任务 5 态 |
| `ReplayRunMode`（L3） | ONNX/BC/HBM/COMPARE | 回灌模式；COMPARE=对比评测 |
| `Verdict`（L5-9） | FIXED/NOT_FIXED/PARTIALLY_FIXED/NEEDS_BOARD_VERIFICATION | 人工判定（POST /onnx-replay/results/{caseId}/verdict） |
| `ArtifactNode`（L13-19） | name, path, uri?, type(directory/mcap/video/image/json/text/other), children? | 产物文件树（BOS） |
| `ModelVersion`（L21-44） | id, name(=modelType), version, modelType(LOD/VLD…), artifacts[], configs[], configPaths[], configIds[] | 模型注册表版本；`normalizeRegistryModel`（`A/onnxReplay.ts` L37-55）把后端 modelType→name、artifactType→replayType、bosUri→uri |
| `ModelArtifact`（L46-63） | replayType(ONNX/BC/HBM), uri, artifactName, contentMd5/Sha256, hbmModelId, configPath, useContainerDefault | 模型产物；configPath 空=容器默认配置 |
| `ReplayConfigConstant`（L394-407） | name, configPath(如 config/lod360.yaml), enabled, sortOrder, modelVersionIds[] | YAML 配置库（可被多模型复用） |
| `ReplayTask`（L182-204） | id, name, modelVersionId/modelName, status, batchId, serialExecution, configPath, runMode, enableCompareEval, hbmModelId, clearBoardUdfCache, cases[] | 回灌任务；batchId 同批多任务共享（前端 crypto.randomUUID 生成） |
| `ReplayCase`（L72-112） | issueId/issueTitle(PingCode), dataAssetId, dataUri, pipelineTaskId, pipelineInstanceId, status(null=Pending 未提交), mcapUri/videoUri/metricsUri, artifacts[], verdict, artifactsArchivedAt；对比 lanes：compareOnnx/Hbm/EvalPrefix, onnxNormalizeStatus, hbmStatus, hbmSimTaskId/CaseId, hbmBoard, evalStatus, evalPipelineInstanceId, evalMetricsUri, udfStatus, udfPipelineInstanceId | 单 bag 回灌实例；status 从 pipeline-instance 同步 |
| `CompareLaneStatus`（L114-123） | PENDING/RUNNING/READY/WAITING/SUBMITTED/SUCCEEDED/FAILED/SKIPPED/CANCELLED | 对比评测各 lane 状态（9 态） |
| `HbmModel`（L125-139） | modelUri, configUri, lodAppUri, bundlePrefix, bundleSha256, calibNote | HBM 完整 bundle（模型+配置+lod_app 三件套，创建任务仅显示四字段齐全者） |
| `HbmBoardProgress`（L141-152） | caseId, simTaskId/simCaseId, masterIp, simStatus, prefetchStep, saveLocation, resultBosUri, progressPercent | 影子 sim_case 的板卡进度；`mergeBoardProgress`（`U/hbmReplayDisplay.ts` L31）合入 ReplayCase.hbmBoard |
| `ReplayEvaluationTask`/`ReplayEvaluationCase`（L206-241） | evaluationType(ONNX_BC/ONNX_HBM), onnxTaskId/targetTaskId, onnxModel/targetModel；case 三阶段 onnxStatus/targetStatus/evalStatus + 各 ResultBosUri | 评测回灌任务组 |
| `CompareArtifactView`（L159-168） | compareOnnx/Hbm/EvalPrefix, onnx[]/hbm[]/eval[] 三棵产物树, evalMetricsUri | 对比产物视图 |
| `HbmArtifactPack`（L170-180） | fileName, uri, downloadUrl, expiresInSeconds, fileCount, bytes, caseCount | 打包下载（签名 URL） |
| `CreateTaskRequest`（L343-360）/`CreateHbmTaskRequest`（L362-368）/`CreateReplayEvaluationRequest`（L253-261） | 见 05 文档流 4/5/6 | 创建入参 |
| `NnEvalReport`（`U/nnEvalReport.ts` L38-54） | micro/macro_over_gt_classes{precision,recall,f1,map}, classes[{gt,det,tp,fp,fn,map,ate2d_m…}] | nn_eval.json 评测报告（原生 fetch 预览接口读取） |

## 5. 状态枚举与状态机

### SimStatus（仿真任务/Case，`T/index.ts` L1-12）

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> PREFETCHING: 提交执行(run)
    PREFETCHING --> RUNNING: 预热完成上板
    RUNNING --> UPLOADING_SIM: 仿真产物上传
    UPLOADING_SIM --> VIZ_CONVERT: 转可视化流水线
    RUNNING --> EVALUATING: 评测
    EVALUATING --> UPLOADING_EVAL: 评测产物上传
    UPLOADING_EVAL --> SUCCEEDED
    VIZ_CONVERT --> SUCCEEDED
    RUNNING --> FAILED
    EVALUATING --> FAILED
    SUCCEEDED --> POST_FAILED: 后处理失败
    PENDING --> CANCELED: cancel
    RUNNING --> CANCELED: cancel
    FAILED --> PENDING: retry(重置失败Case)
```

> 注：前端按状态渲染（`C/StatusTag.tsx` renderSimStatus）；`U/simJobProgress.ts` 的 CASE_PIPELINE_STEPS=['排队','仿真','评测/转可视化','完成'] 把 11 态归并为 4 步展示；UPLOADING_SIM/VIZ_CONVERT 与 EVALUATING/UPLOADING_EVAL 为并行双 lane（parallelLaneLabel）。具体流转由后端驱动，此图为前端展示语义归纳。

### 其他枚举

| 枚举 | 值 | 锚点 |
|---|---|---|
| TaskStatus（回灌） | QUEUED/RUNNING/SUCCEEDED/FAILED/CANCELLED | `T/onnxReplay.ts` L1；展示元数据 ONNX_TASK_STATUS_META（`U/onnxReplayDisplay.ts` L5） |
| CompareLaneStatus | 9 态（见 §4） | `T/onnxReplay.ts` L114；中文映射 COMPARE_LANE_TEXT（`P/onnxReplay/OnnxReplayTaskDetailPage.tsx` L86-96） |
| PreheatJobStatus | PENDING/RUNNING/SUCCEEDED/FAILED/SKIPPED/CANCELLED/PARTIAL/READY | `A/preheat.ts` L3-11；isPreheatActive=前两者 |
| BoardStatus | IDLE/BUSY/OFFLINE/MAINTENANCE | `T/index.ts` L331 |
| Verdict | 4 值 | `T/onnxReplay.ts` L5；ONNX_VERDICT_META（`U/onnxReplayDisplay.ts` L16） |
| ReplayEvaluationType | ONNX_BC / ONNX_HBM | `T/onnxReplay.ts` L206 |
| DatasetType / UsageType / SourceType / Status | CLIP/SLICE_DATA；GENERAL/ANNOTATION/GT/TRAINING/EVALUATION/SIMULATION；MINING/MANUAL/COLLECTION/IMPORT/DERIVED；ACTIVE/LOCKED/ARCHIVED | `T/dataset.ts`；展示元数据 `K/dataset.ts` |
| AlgoVersion.status | ACTIVE/DEPRECATED | `T/index.ts` L279 |
| ingestStatus（LogRecord） | SYNCED/SYNCING/FAILED/IMPORTED_FROM_SLICE | `T/index.ts` L24 |

## 6. DTO→视图模型映射（API 层职责）

| 后端 DTO（前端 interface） | 视图模型 | 映射函数 | 关键转换 |
|---|---|---|---|
| `SimTaskDto`/`SimJobListDto`（`A/sim.ts` L19/L134） | SimJob | toSimJob / toSimJobFromList | id number→string；sceneLibIds[0]→scenarioSetId；algoVersionIds→名称（loadAlgoVersionNameMap）；详情补算 progress/passRate |
| `SimCaseDto`（`A/sim.ts` L36） | SimJobCase / SimInstance | toSimJobCase / toSimInstance | bagName→dataId；result==='PASS'→passed |
| `BagDto`（`A/scenario.ts` L5-21） | ScenarioRecord | toScenario / mapBagDtoToScenario | location=bosUrl>url>filePath 首个非空；label 逗号拆 tags |
| `SceneSetDto`（`A/scenarioSet.ts` L7） | ScenarioSet | toScenarioSet | bagIds→scenarioIds(string[])；sceneCount=bagIds.length |
| `DataAssetSetDto`（`A/scenarioLibrary.ts` L19） | ScenarioLibrarySet | toSet | 附带 preheat 进度 |
| `AlgoVersionDto`（`A/algoVersion.ts` L5） | AlgoVersion | toAlgoVersion | commitHash→commit；status 归一 ACTIVE/DEPRECATED |
| `EvaluationDto`（`A/evaluation.ts` L16） | EvaluationConfig | toEvaluation / toPayload | itemCount=items.length；提交时 id:0 占位 |
| model-registry 原始对象 | ModelVersion | normalizeRegistryModel（`A/onnxReplay.ts` L37） | modelType→name；artifacts.artifactType→replayType、bosUri→uri；configPath 空→useContainerDefault |
| `DictTypeDto`/`DictItemDto`/`RecordTypeDto` | DictTypeConfig 等 | toDictType/toDictItem/toRecordType | id→string；空串兜底 |
| `DataLogDto`（`A/dataLog.ts` L5） | LogRecord | toLogRecord | scenarioId→string |
| `EvalReportDto`（`A/evalReport.ts` L6） | EvalReportRecord | toEvalReport | passed 推导：result PASS/FAIL 优先，缺省看 status |
| ADC `DatasetRecord` | 直接消费 | —（`T/dataset.ts` 注释：对应后端 DatasetRespVO，字段保持一致） | 时间字段毫秒时间戳/ISO 双兼容（ScenarioLibraryPage.formatTime） |

## 7. checkerResult 数据结构（`U/checkerResult.ts`）

后端存 msim_bag_checker 的 result.json 字符串；前端解析为：

- `ParsedCheckerBundle`（L21-33）：items[CheckerItemResult{evalName,checkerKey,cnName,passed,msg,data}]、passCount/failCount、resultCode、dockerRuns（编排层 docker 元数据）、dockerOnly。
- 通过判定：`result_code === 0 || '0'`（parseCheckerEntry L104-106）。
- `TaskEvalSummary`（L61-72）：checkerColumns（列）× cases[].perCase（pass/fail/pending 矩阵）+ checkerDetail；由 GET /eval/reports/tasks/{taskId} 下发，`buildTaskEvalSummaryFromCases`（L379）可前端兜底构建。
- 聚合：aggregateCheckerItemsByChecker（L289，任务列表评价结果列）、groupCheckerItemsByEval（L273）、computeEvalScores（L343，safety/compliance/comfort/progress 评分）。

## 8. 本地持久化结构（localStorage）

| key | 结构 | 用途 | 锚点 |
|---|---|---|---|
| ACCESS_TOKEN | string | 登录令牌（宿主注入或手动） | `A/http.ts` resolveAccessToken |
| tenant-id | string | ADC 租户头 | `A/adc/http.ts` resolveTenantId |
| USER_ID / userId | string | 用户身份 | `U/simProjectsStorage.ts` currentUserId |
| logsim.localUserId | `local-xxxxxxxx` | 无登录态时随机本地身份 | 同上 |
| logsim.taskTypeTabOrder | SimTaskType[] | 仿真 tab 顺序 | `H/useTaskTypeTabOrder.ts` |
| logsim.customProjects / logsim.projectMembership | {custom:{[taskType]:[{id,name,description}]}} / {jobs:{[jobId]:projectKey}, sets:{...}} | 历史本地项目，启动时一次性迁移后端后删除 | `U/migrateLocalProjects.ts` |
| logsim.projectMembership.migrated.v1 | '1' | 迁移完成标记 | 同上 |
| logsim.chunkReload（sessionStorage） | '1' | chunk 失效自愈防循环 | `U/lazyWithRetry.ts` |