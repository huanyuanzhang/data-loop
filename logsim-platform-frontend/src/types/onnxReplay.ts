export type TaskStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

export type ReplayRunMode = 'ONNX' | 'BC' | 'HBM' | 'COMPARE';

export type Verdict =
  | 'FIXED'
  | 'NOT_FIXED'
  | 'PARTIALLY_FIXED'
  | 'NEEDS_BOARD_VERIFICATION';

export type ArtifactType = 'directory' | 'mcap' | 'video' | 'image' | 'json' | 'text' | 'other';

export interface ArtifactNode {
  name: string;
  path: string;
  uri?: string | null;
  type: ArtifactType | string;
  children?: ArtifactNode[];
}

export interface ModelVersion {
  id: string;
  name: string;
  version: string;
  /** User-defined top-level model name, for example LOD or VLD. */
  modelType?: string | null;
  modelUri?: string | null;
  bcModelUri?: string | null;
  imageRef?: string | null;
  /** Optional OnnxBagReplay config; empty => platform default */
  configPath?: string | null;
  /** Per-artifact config references; configPath remains the legacy shared value. */
  onnxConfigPath?: string | null;
  bcConfigPath?: string | null;
  hbmConfigPath?: string | null;
  artifacts?: ModelArtifact[];
  /** YAML configurations associated with this model version. */
  configs?: ReplayConfigConstant[];
  /** YAML nodes created in this model version; may exist before any artifact is uploaded. */
  configPaths?: string[];
  configIds?: string[];
  description?: string;
  createdAt?: string;
}

export interface ModelArtifact {
  id: string;
  replayType: 'ONNX' | 'BC' | 'HBM';
  uri: string;
  artifactName?: string;
  contentMd5?: string;
  contentSha256?: string;
  hbmModelId?: string;
  hbmConfigUri?: string;
  hbmLodAppUri?: string;
  hbmBundlePrefix?: string;
  hbmBundleSha256?: string;
  configPath?: string | null;
  /** Empty when the artifact only uses the container default. */
  configIds?: string[];
  useContainerDefault?: boolean;
  createdAt?: string;
}

export interface ReplayCaseInput {
  issueId: string;
  issueTitle: string;
  dataAssetId: string;
  dataUri: string;
}

export interface ReplayCase extends ReplayCaseInput {
  id: string;
  taskId: string;
  /** DB id passed to ONNX pipeline as task_id; correlates instance + product_bos */
  pipelineTaskId?: number | null;
  /** Per-bag pipeline instance id */
  pipelineInstanceId?: string | null;
  /** Synced from pipeline-instance; omit/null = Pending (not submitted) */
  status?: TaskStatus | null;
  executionId?: string;
  mcapUri?: string;
  videoUri?: string;
  metricsUri?: string;
  artifacts?: ArtifactNode[];
  verdict?: Verdict;
  verdictComment?: string;
  verdictAt?: string;
  /** Set when product artifacts were cleaned by retention archive */
  artifactsArchivedAt?: string | null;
  compareOnnxPrefix?: string | null;
  compareHbmPrefix?: string | null;
  compareEvalPrefix?: string | null;
  onnxNormalizeStatus?: CompareLaneStatus | null;
  hbmStatus?: CompareLaneStatus | null;
  hbmSimTaskId?: number | null;
  hbmSimCaseId?: number | null;
  /** Merged on HBM task detail from shadow lod_app SimCase. */
  hbmBoard?: HbmBoardProgress | null;
  evalStatus?: CompareLaneStatus | null;
  evalPipelineInstanceId?: string | null;
  evalMetricsUri?: string | null;
  normalizePipelineInstanceId?: string | null;
  evalOnnxCaseId?: string | null;
  evalOnnxTaskId?: string | null;
  evalOnnxPrefix?: string | null;
  compareUdfPrefix?: string | null;
  udfStatus?: CompareLaneStatus | null;
  /** Pipeline instance for HBM UDF pack (切包流水线). */
  udfPipelineInstanceId?: string | null;
  createdAt?: string;
}

export type CompareLaneStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'READY'
  | 'WAITING'
  | 'SUBMITTED'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'SKIPPED'
  | 'CANCELLED';

export interface HbmModel {
  id: string;
  name: string;
  version: string;
  modelUri: string;
  configUri?: string | null;
  calibNote?: string | null;
  lodAppVersion?: string | null;
  lodAppUri?: string | null;
  bundlePrefix?: string | null;
  bundleSha256?: string | null;
  description?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface HbmBoardProgress {
  caseId: string;
  simTaskId?: number | null;
  simCaseId?: number | null;
  masterIp?: string | null;
  simStatus?: string | null;
  prefetchStep?: string | null;
  saveLocation?: string | null;
  resultBosUri?: string | null;
  resultUploadedAt?: string | null;
  progressPercent: number;
}

export interface HbmReplayTaskDetail {
  task: ReplayTask;
  boardProgress: HbmBoardProgress[];
}

export interface CompareArtifactView {
  caseId: string;
  compareOnnxPrefix?: string | null;
  compareHbmPrefix?: string | null;
  compareEvalPrefix?: string | null;
  onnx: ArtifactNode[];
  hbm: ArtifactNode[];
  eval: ArtifactNode[];
  evalMetricsUri?: string | null;
}

export interface HbmArtifactPack {
  taskId: string;
  caseId?: string | null;
  fileName: string;
  uri: string;
  downloadUrl: string;
  expiresInSeconds: number;
  fileCount: number;
  bytes: number;
  caseCount: number;
}

export interface ReplayTask {
  id: string;
  name: string;
  modelVersionId?: string | null;
  /** Resolved from model asset; preferred for list/detail display */
  modelName?: string | null;
  status: TaskStatus;
  pipelineInstanceId?: string;
  idempotencyKey?: string;
  batchId?: string | null;
  /** When true, pipeline cases are submitted one-by-one */
  serialExecution?: boolean;
  /** Pipeline OnnxBagReplay config, e.g. config/lod360.yaml / config/fumt_3l6v.yaml */
  configPath?: string | null;
  runMode?: ReplayRunMode;
  enableCompareEval?: boolean;
  hbmModelId?: string | null;
  /** When true, wipe shared board UDF dest before syncing this task's tar. */
  clearBoardUdfCache?: boolean;
  cases: ReplayCase[];
  createdAt: string;
  updatedAt: string;
}

export type ReplayEvaluationType = 'ONNX_BC' | 'ONNX_HBM';

export interface ReplayEvaluationCase {
  id: string;
  evaluationTaskId: string;
  bagId: string;
  bagName: string;
  onnxCaseId: string;
  targetCaseId: string;
  onnxStatus: TaskStatus;
  targetStatus: TaskStatus;
  evalStatus: TaskStatus;
  onnxResultBosUri?: string | null;
  targetResultBosUri?: string | null;
  evalPipelineInstanceId?: string | null;
  evalResultBosUri?: string | null;
  errorMessage?: string | null;
  createdAt: string;
  finishedAt?: string | null;
  updatedAt: string;
}

export interface ReplayEvaluationTask {
  id: string;
  name: string;
  evaluationType: ReplayEvaluationType;
  onnxTaskId: string;
  targetTaskId: string;
  status: TaskStatus;
  onnxModel?: ReplayEvaluationModel | null;
  targetModel?: ReplayEvaluationModel | null;
  cases: ReplayEvaluationCase[];
  createdAt: string;
  finishedAt?: string | null;
  updatedAt: string;
}

export interface ReplayEvaluationModel {
  replayType: 'ONNX' | 'BC' | 'HBM';
  modelType: string;
  modelVersion: string;
  configPath?: string | null;
  artifactName: string;
  artifactUri: string;
  contentMd5?: string | null;
}

export interface CreateReplayEvaluationRequest {
  name: string;
  sceneSetId: number;
  bagIds?: number[];
  serialExecution?: boolean;
  evaluationType: ReplayEvaluationType;
  onnx: { modelVersionId: string; modelArtifactId: string; configPath?: string };
  target: { modelVersionId: string; modelArtifactId: string; configPath?: string };
}

export interface ReplayModelExecutionDetail {
  modelType: string;
  modelVersion: string;
  configPath?: string | null;
  modelArtifactName: string;
  modelArtifactUri: string;
  modelContentMd5?: string | null;
}

export interface DashboardSummary {
  modelVersions: number;
  replayTasks: number;
  queued: number;
  running: number;
  succeeded: number;
  failed: number;
  cancelled: number;
  replayCases: number;
  pendingVerdicts: number;
  taskTypes: DashboardTaskTypeSummary[];
}

export interface DashboardTaskTypeSummary {
  type: 'ONNX' | 'BC' | 'HBM' | 'ONNX_BC' | 'ONNX_HBM';
  total: number;
  queued: number;
  running: number;
  succeeded: number;
  failed: number;
  cancelled: number;
}

export interface DashboardTrendPoint {
  date: string;
  createdTasks: number;
  succeeded: number;
  failed: number;
}

export interface ModelQuery extends Record<string, unknown> {
  page: number;
  pageSize: number;
  keyword?: string;
  modelType?: ModelVersion['modelType'] | 'UNCLASSIFIED';
  artifactType?: ModelArtifact['replayType'];
}

export interface TaskQuery extends ModelQuery {
  status?: TaskStatus;
  batchId?: string;
  /** Separates persisted ONNX/BC single tasks from COMPARE evaluation tasks. */
  taskCategory?: 'single' | 'evaluation';
  runMode?: ReplayRunMode;
  /** true=fully archived; false=still has unarchived cases */
  artifactsArchived?: boolean;
}

export type CreateModelRequest = Pick<
  ModelVersion,
  'name' | 'version' | 'modelType' | 'modelUri' | 'bcModelUri' | 'description' | 'configPath' | 'onnxConfigPath' | 'bcConfigPath'
> & { configIds?: string[] };

export type UpdateModelRequest = Pick<
  ModelVersion,
  'name' | 'version' | 'modelType' | 'modelUri' | 'bcModelUri' | 'description' | 'configPath' | 'onnxConfigPath' | 'bcConfigPath'
> & { configIds?: string[] };

export interface UploadedModelArtifact {
  fileName: string;
  name: string;
  version: string;
  modelUri: string;
}

export interface UploadedHbmBundle extends UploadedModelArtifact {
  configUri: string;
  lodAppUri: string;
  bundlePrefix: string;
  bundleSha256: string;
}
export interface CreateTaskRequest {
  name: string;
  modelVersionId?: string;
  /** Exact artifact selected under the model version and runtime config. */
  modelArtifactId?: string;
  sceneSetId: number;
  /** Optional subset of bags in the scene set; omit = all bags */
  bagIds?: number[];
  batchId?: string;
  /** Default true: submit one pipeline job at a time within the task */
  serialExecution?: boolean;
  /** OnnxBagReplay config yaml: config/lod360.yaml or config/fumt_3l6v.yaml */
  configPath?: string;
  runMode?: ReplayRunMode;
  enableCompareEval?: boolean;
  hbmModelId?: string;
  clearBoardUdfCache?: boolean;
}

export interface CreateHbmTaskRequest {
  name: string;
  sceneSetId: number;
  bagIds?: number[];
  hbmModelId: string;
  clearBoardUdfCache?: boolean;
}

export interface OnnxEvalCandidate {
  caseId: string;
  taskId: string;
  taskName: string;
  status: TaskStatus;
  issueId?: string | null;
  productPrefix?: string | null;
  compareOnnxPrefix?: string | null;
  mcapUri?: string | null;
  createdAt?: string | null;
}

export interface SelectOnnxEvalResult {
  replayCase: ReplayCase;
  message: string;
}

/** @deprecated Prefer {@link ReplayConfigConstant} from API `/onnx-replay/configs`. */
export const ONNX_REPLAY_CONFIG_OPTIONS = [
  { value: 'config/lod360.yaml', label: 'LOD（config/lod360.yaml）' },
  { value: 'config/fumt_3l6v.yaml', label: 'FUMT 3L6V（config/fumt_3l6v.yaml）' },
] as const;

/** Managed pipeline config path constant (OnnxBagReplay `config`). */
export interface ReplayConfigConstant {
  id: string;
  name: string;
  configPath: string;
  description?: string | null;
  enabled: boolean;
  sortOrder: number;
  /** A YAML can be reused by multiple model versions. */
  modelVersionIds?: string[];
  linkedModelVersionCount?: number;
  linkedArtifactCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export type CreateReplayConfigRequest = {
  name: string;
  configPath: string;
  description?: string;
  enabled?: boolean;
  sortOrder?: number;
  modelVersionIds?: string[];
};

export type CreateModelArtifactRequest = Pick<
  ModelArtifact,
  'replayType' | 'uri' | 'configPath' | 'artifactName' | 'contentMd5' | 'contentSha256' | 'hbmModelId'
  | 'hbmConfigUri' | 'hbmLodAppUri' | 'hbmBundlePrefix' | 'hbmBundleSha256'
>;

export type UpdateReplayConfigRequest = CreateReplayConfigRequest;

export interface VerdictRequest {
  verdict: Verdict;
  comment: string;
}

export interface ArtifactPreviewExternal {
  kind: 'external' | 'unsupported';
  type: string;
  uri: string;
  foxgloveUrl?: string;
  message?: string;
}
