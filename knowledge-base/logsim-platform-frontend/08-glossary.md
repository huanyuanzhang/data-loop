# 08 — 术语表（logsim-platform-frontend）

> 路径约定见 [AGENT.md](AGENT.md)。每条术语带代码锚点，可跳转验证。

## 数据资产域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| bag / 数据编号 | 一段采集日志数据（rosbag/MCAP 载体），业务键 bagName；前端视图模型 ScenarioRecord.dataId | `T/index.ts` ScenarioRecord；`A/scenario.ts` BagDto/toScenario |
| 场景（Scenario） | bag 的业务展示形态：场景名 sceneDisplayName、标签 label、车型 carId、PingCode 工单号 | `A/scenario.ts` toScenario（location=bosUrl>url>filePath） |
| 场景集（ScenarioSet / scene_set） | bag 的集合，按 taskType 归属仿真项目；创建仿真任务的输入单位 | `T/index.ts` ScenarioSet；`A/scenarioSet.ts` |
| 场景库（ScenarioLibrarySet） | logsim 侧 bag 集合（data_asset_library），支持预热与评价项配置；**注意**「场景库」列表页实际展示 ADC 数据集 | `A/scenarioLibrary.ts`；`P/scenario/ScenarioLibraryPage.tsx`（ADC）vs `ScenarioLibraryDetailPage.tsx`（logsim） |
| 数据集（DatasetRecord） | ADC 数据平台数据集，对应后端 DatasetRespVO；场景库形态固定 usageType=SIMULATION | `T/dataset.ts`；`A/adc/dataset.ts` SCENE_USAGE |
| Clip / SLICE_DATA | 数据集类型：30s 标准化段 / 2min 事件切片 | `T/dataset.ts` DatasetType 注释 |
| 预热（Preheat） | BOS → 仿真 Seaweed 存储的数据拷贝作业，使板卡可经 NFS 读取；状态 PENDING/RUNNING/…/PARTIAL/READY | `A/preheat.ts` PreheatProgress/isPreheatActive；`P/scenario/ScenarioLibraryDetailPage.tsx` handlePreheat |
| BOS | 对象存储，产物/模型/bag 的 URI 前缀 `bos:/` 或 `bos://` | `A/onnxReplay.ts` isBosArtifactUri；`A/sim.ts` isSimBosArtifactUri |
| Seaweed | 仿真存储集群（SeaweedFS），存储服务页展示节点/卷/磁盘 | `A/storage.ts` StorageClusterSnapshot；`P/data/StoragePage.tsx` |
| PingCode | 项目管理工具，工单号形如 L4-20725；bag 可按工单号批量导入 | `U/pingcodeLinks.ts` buildPingCodeItemUrl；`A/scenario.ts` parsePingCodeNos/importScenariosFromPingCode |
| 评价项配置（BagEvalConfig） | bag 级评测命令+时间窗+阈值（上下界 gt/gte/lt/lte、leak 漏检开关、custom 自定义） | `T/index.ts` SceneEvalRow/BagEvalConfig；`U/sceneEval.ts`；`C/eval/BagEvalConfigModal.tsx` |
| 评价项目录（SceneEvalCatalog） | 可选 evalCmd/evalDesc 清单（如 -lateral_shift 需自定义参数） | `A/sceneEvalCatalog.ts`；`U/sceneEval.ts` LATERAL_SHIFT_CMD/requiresCustom |

## 仿真域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| 仿真任务（SimJob / sim_task） | 一个场景集创建的回归任务；多集创建=多任务；mode 恒「开环」 | `T/index.ts` SimJob；`A/sim.ts` SimTaskDto/toSimJob |
| Case（SimJobCase / sim_case） | 任务内单 bag 执行实例；caseId 业务号、id 主键（casePk） | `T/index.ts` SimJobCase；`A/sim.ts` SimCaseDto |
| SimStatus | 11 态：PENDING/PREFETCHING/RUNNING/UPLOADING_SIM/VIZ_CONVERT/EVALUATING/UPLOADING_EVAL/SUCCEEDED/FAILED/POST_FAILED/CANCELED | `T/index.ts` L1-12；`C/StatusTag.tsx` renderSimStatus |
| 任务类型（SimTaskType） | perception 感知 / control 功能级(规控) / prediction 预测 / e2e 端到端 / onnx 回灌；侧边栏仅前三 | `K/simulation.ts` TASK_TYPE_META/SIM_SIDEBAR_TYPES |
| 仿真项目（SimProject / projectKey） | 任务与场景集的组织单元；default=默认项目（unassigned 归一为 default） | `A/simProject.ts` DEFAULT_PROJECT_KEY；`K/simulation.ts` parseProjectId/isDefaultProject |
| 算法版本（AlgoVersion） | 被测算法包：镜像 image/分支/commit/useSimTime；整包上传后 packageBosUri+sha256，执行前自动下发切换板卡算法 | `T/index.ts` AlgoVersion；`A/algoVersion.ts` uploadAlgoPackage；CreateSimJobModal extra 文案 |
| 录制类型（RecordType） | 板卡仿真录制消息类型配置（typeCode/label），创建任务必选 | `A/recordType.ts`；`P/platform/RecordTypesPage.tsx` |
| check_image_dict | 选中评测项合并成的 JSON（evalName→{image,cmd,dockerRunTemplate}），下发评测服务器 | `U/evalConfig.ts` buildCheckImageDict/mergeCheckerCmds |
| 评测模板（EvaluationConfig） | docker 评测镜像+命令模板+评测项列表；workspace 区分任务类型 | `A/evaluation.ts` DEFAULT_DOCKER_RUN_TEMPLATE（msim_bag_checker/case_checker.py） |
| checkerResult | msim_bag_checker result.json 字符串：checkers_result 各 checker 的 result_code（0=通过）/cn_name/msg/data | `U/checkerResult.ts` parseCheckerBundle/parseCheckerEntry |
| 评测汇总矩阵（TaskEvalSummary） | 任务级 checkerColumns × cases.perCase（pass/fail/pending）+ checkerPassRate | `U/checkerResult.ts` TaskEvalSummary；`A/evalReport.ts` fetchTaskEvalSummary |
| 转可视化（VIZ_CONVERT） | 仿真结果经 pipeline-platform 流水线 viz-convert-result 转 MCAP；pipelineInstanceId=mcap_convert_sim 实例 | `K/simulation.ts`；`U/pipelineLinks.ts` SIM_VIZ_PIPELINE_ID；`T/index.ts` SimJobCase.pipelineInstanceId 注释 |
| traffic-viewer / MCAP | MCAP 可视化工具；viewer 接口返回签名 MCAP 的 viewerUrl，window.open 打开 | `A/sim.ts` openSimCaseViewer/fetchSimCaseViewer；`K/simulation.ts` getFoxgloveUrl(deprecated) |
| 调度视图（SchedulerSnapshot） | 板卡泳道：activeCase/queuedCases/recentCases + orchestrator（maxParallelBoards） | `A/runtime.ts` SchedulerSnapshot；`P/runtime/SchedulerPage.tsx` |
| 域控板卡（Board） | 自动驾驶域控制器：masterIp/slaveIp/rosDomainId/agentPort；状态 IDLE/BUSY/OFFLINE/MAINTENANCE；OTA 算法 symlink 切换 | `T/index.ts` Board/BoardSysinfo；`A/runtime.ts` fetchBoardAlgoStatus |
| 评测服务器（EvalServer） | 跑 docker 评测镜像的服务器：agent 部署状态/心跳/SSH（密码恒掩码）；provision/bootstrap 一键装 agent | `A/evalServer.ts`；`P/runtime/EvalServersPage.tsx` |
| 产物（Artifact） | 仿真/回灌输出文件树（ArtifactNode：mcap/video/image/json/text）；归档 artifactsArchivedAt 后清理 | `T/onnxReplay.ts` ArtifactNode；`C/ReplayArtifactBrowser.tsx`；`C/sim/SimCaseArtifactsDrawer.tsx` |

## 模型回灌域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| 回灌（Replay） | 把模型产物在 bag 上重放验证；runMode ONNX/BC/HBM/COMPARE | `T/onnxReplay.ts` ReplayRunMode/ReplayTask |
| ONNX / BC | 模型推理格式回灌链路（ONNX  runtime / BC 二进制）；单回灌任务二选一 | `P/onnxReplay/OnnxReplayTasksPage.tsx` REPLAY_MODE_OPTIONS |
| HBM | 板卡异构模型（Horizon Bundle Model）：模型+配置+lod_app 三件套 bundle，走板卡 lod_app 执行，不跑 ONNX | `T/onnxReplay.ts` HbmModel；`A/onnxReplay.ts` uploadHbmBundle；HbmReplayTasksPage 副标题 |
| lod_app | 板卡端 HBM 执行应用（bundle 第三件）；HBM 任务=调度板卡 lod_app | `T/onnxReplay.ts` HbmModel.lodAppUri；HbmReplayTasksPage 重试文案 |
| 模型注册表（model-registry） | 模型版本 ModelVersion（modelType 如 LOD/VLD/FUMT）+ 产物 ModelArtifact（ONNX/BC/HBM）+ YAML 配置关联 | `A/onnxReplay.ts` MODEL_REGISTRY_PATH/normalizeRegistryModel；`U/modelCategory.ts` MODEL_CATEGORY_OPTIONS |
| YAML 配置库（ReplayConfigConstant） | OnnxBagReplay 流水线 config 路径常量（config/lod360.yaml、config/fumt_3l6v.yaml），可被多模型复用；空=容器默认 | `T/onnxReplay.ts` ReplayConfigConstant/ONNX_REPLAY_CONFIG_OPTIONS(deprecated)；`H/useOnnxReplayConfigs.ts` |
| 评测回灌（ReplayEvaluationTask） | ONNX + 目标（BC/HBM）+ 统一评测三链路任务组；evaluationType ONNX_BC/ONNX_HBM | `T/onnxReplay.ts` ReplayEvaluationTask/ReplayEvaluationCase；`P/onnxReplay/ReplayEvaluationTaskDetailPage.tsx` |
| 对比评测（COMPARE / enableCompareEval） | ONNX 产物作真值 vs HBM/BC 产物对比；lanes：onnxNormalize/hbm/eval/udf 各有 CompareLaneStatus（9 态） | `T/onnxReplay.ts` ReplayCase compare* 字段/CompareLaneStatus；OnnxReplayTaskDetailPage COMPARE_LANE_TEXT |
| 真值整理（onnxNormalize） | ONNX 产物整理为 GT；normalizePipelineInstanceId='local-skip' 表示未配置流水线，直接用 ONNX 产物作 GT | `P/onnxReplay/OnnxReplayTaskDetailPage.tsx` normalizeLaneBadge(L113) |
| NN-Eval / nn_eval.json | 神经网络评测报告：micro/macro（precision/recall/f1/mAP）+ classes（gt/det/tp/fp/fn/ate2d_m…） | `U/nnEvalReport.ts` NnEvalReport/findNnEvalJsonUri/fetchNnEvalReport |
| 人工判定（Verdict） | FIXED/NOT_FIXED/PARTIALLY_FIXED/NEEDS_BOARD_VERIFICATION + comment | `T/onnxReplay.ts` Verdict/VerdictRequest；`A/onnxReplay.ts` submitOnnxReplayVerdict |
| 板卡进度（HbmBoardProgress） | HBM case 关联的影子 sim_case 进度（masterIp/simStatus/prefetchStep/progressPercent），mergeBoardProgress 合入 | `T/onnxReplay.ts` HbmBoardProgress；`U/hbmReplayDisplay.ts` mergeBoardProgress |
| 假失败门（FalseFailGate） | 抑制 saveLocation 噪声文本导致的 HBM 假失败展示 | `U/hbmReplayDisplay.ts` createHbmFalseFailGate/isSaveLocationNoise/presentHbmTask |
| UDF / 切包 | 板卡用户自定义算子包；udfPipelineInstanceId=切包流水线；clearBoardUdfCache 先清板卡缓存再下发 | `T/onnxReplay.ts` ReplayCase.udfStatus/ReplayTask.clearBoardUdfCache；HbmReplayTasksPage 开关 extra |
| 批次（batchId） | 一次创建多任务共享的批次号（前端 crypto.randomUUID），支持整批取消/过滤 | `P/onnxReplay/OnnxReplayTasksPage.tsx` submit(L601)；`A/onnxReplay.ts` cancelOnnxReplayBatch |
| 串行执行（serialExecution） | 任务内逐 case 提交流水线（默认 true），避免板卡/流水线拥塞 | `T/onnxReplay.ts` CreateTaskRequest.serialExecution 注释 |
| 打包下载（HbmArtifactPack） | 后端把 case/任务产物打 zip 传 BOS，返回签名 downloadUrl；前端 a.click | `A/hbmReplay.ts` packHbmCaseArtifacts/packHbmTaskArtifacts/triggerHbmPackDownload；`C/hbmReplay/HbmPackDownloadButton.tsx` |
| 同步视频对比 | ONNX vs HBM 双视频同步播放比对 | `C/hbmReplay/CompareSyncedVideoModal.tsx`；`U/compareVideos.ts` resolveArtifactPlayUrl |
| 归档（artifactsArchived） | 产物被保留期清理归档；列表可按已归档过滤 | `T/onnxReplay.ts` TaskQuery.artifactsArchived；`U/onnxReplayDisplay.ts` isOnnxTaskArtifactsArchived |

## 平台/集成域

| 术语 | 含义 | 代码锚点 |
|---|---|---|
| ADC 统一网关 | 测试 adc-gw-test / 生产 adc-gw；/logsim→logsim-platform，/admin-api→yudao 后端 | `.env.dev/.env.test/.env.prod`；`A/adc/types.ts` 注释 |
| yudao（芋道） | ADC 后端框架：CommonResult{code:0}/PageResult{list,total}/pageNo 分页/tenant-id 头 | `A/adc/types.ts`；`A/adc/http.ts` |
| logsim-platform | 本前端唯一业务后端（Nacos 服务名），本地 7100，Controller 前缀 /logsim | adc-data-management `SimPreheatFeignClient.java` L14；`.env` 注释 |
| Wujie | 微前端容器；子应用检测 __POWERED_BY_WUJIE__/$wujie.props.embedded 隐藏侧边栏；宿主传 token/userId；bus 事件 micro:navigate 跳主应用 | `S/layout/MainLayout.tsx`；`U/portalLinks.ts`；docs §5-7 |
| embedded-app | 嵌入模式 body 类：解除最小宽度、透明背景，防横向滚动 | `S/styles/global.css`；MainLayout useEffect |
| pipeline-platform | 流水线平台；designer 设计器 / instances 实例页（instanceId 数字或 instanceCode） | `U/pipelineLinks.ts` |
| adc-portal-admin | 主应用门户（Wujie 宿主）；场景库新建数据集/详情跳其 /dataset 页 | `U/portalLinks.ts` PORTAL_DATASET_PATH |
| quiet reload | 静默刷新：不置 loading spinner，轮询专用 | `H/usePageQuery.ts` ReloadOptions.quiet |
| lazyWithRetry | 懒加载 chunk 失效自愈：自动 reload 一次（sessionStorage 防循环） | `U/lazyWithRetry.ts` |
| skipErrorToast | axios 请求级退出全局错误 toast 的开关 | `A/http.ts` shouldAutoToast |
| USE_MOCK | 场景库列表临时 mock 开关（当前 false）；ReplayPage/BIReportPage 仍用 src/mock/data.ts 占位 | `P/scenario/mockData.ts` L11；`S/mock/data.ts` |