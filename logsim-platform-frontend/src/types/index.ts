export type SimStatus =
  | 'PENDING'
  | 'PREFETCHING'
  | 'RUNNING'
  | 'UPLOADING_SIM'
  | 'VIZ_CONVERT'
  | 'EVALUATING'
  | 'UPLOADING_EVAL'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'POST_FAILED'
  | 'CANCELED';

/** 仿真任务类型：对应被测算法模块 */
export type SimTaskType = 'perception' | 'control' | 'prediction' | 'e2e' | 'onnx';

export interface LogRecord {
  id: string;
  name: string;
  size: string;
  duration: string;
  sensors: string;
  collectedAt: string;
  ingestStatus: 'SYNCED' | 'SYNCING' | 'FAILED' | 'IMPORTED_FROM_SLICE' | string;
  scenarioId?: string;
  carId?: string;
  filePath?: string;
  bosUrl?: string;
  url?: string;
  pingcodeNumber?: string;
  bugDetail?: string;
}

export interface ScenarioRecord {
  id: string;
  /** 数据平台导入的 bag 名称（数据编号） */
  dataId: string;
  /** 场景展示名称，可与数据编号独立 */
  name: string;
  source: string;
  tags: string[];
  difficulty: string;
  relatedLog: string;
  sceneType: string;
  carId?: string;
  masterIp?: string;
  /** BOS 路径，ONNX 回灌入参 bag_bos */
  bosUrl?: string;
  url?: string;
  filePath?: string;
  pingcodeNumber?: string;
  preheatStatus?: string;
  preheatBytes?: number;
  preheatedAt?: string;
}

export interface ScenarioSet {
  id: string;
  name: string;
  taskType: SimTaskType;
  sceneCount: number;
  scenarioIds: string[];
  updatedAt: string;
  description?: string;
  projectId?: string;
  projectKey?: string;
}

export interface SimJobCase {
  id: string;
  caseId: number;
  /** 数据编号（bag 名称） */
  dataId: string;
  bagName: string;
  /** 场景展示名称 */
  sceneName?: string;
  /** data_asset_library bag_id，用于跳转数据管理 */
  dataAssetId?: string | null;
  pingcodeNumber?: string | null;
  status: SimStatus;
  result?: string | null;
  checkerResult?: string | null;
  resultBosUri?: string | null;
  resultUploadedAt?: string | null;
  artifactsArchivedAt?: string | null;
  /** mcap_convert_sim pipeline instance id */
  pipelineInstanceId?: string | null;
  createdAt: string;
}

export interface SimCaseLogFile {
  name: string;
  uri: string;
}

export interface SimCaseArtifactSummary {
  casePk: number;
  caseId: number;
  status?: string | null;
  resultBosUri?: string | null;
  archived: boolean;
  bagUri?: string | null;
  mcapUri?: string | null;
  viewerUrl?: string | null;
  /** pipeline-platform instance id for mcap_convert_sim */
  pipelineInstanceId?: string | null;
  logUris: SimCaseLogFile[];
}

export interface SimCaseViewerLink {
  casePk: number;
  caseId: number;
  mcapUri?: string | null;
  signedMcapUrl?: string | null;
  viewerUrl?: string | null;
  available: boolean;
  message?: string | null;
}

export interface SimJobProgress {
  total: number;
  finished: number;
  succeeded: number;
  failed: number;
  running: number;
  pending: number;
  percent: number;
}

export interface SimJobPassRate {
  passed: number;
  evaluated: number;
  percent: number;
}

export interface SimJobEvalItem {
  evalName: string;
  checkerKey: string;
  cnName: string;
  passed: boolean;
  msg?: string;
}

export interface SimJob {
  id: string;
  name: string;
  taskType: SimTaskType;
  mode: '开环' | '闭环';
  scenarioSetId: string;
  scenarioSet: string;
  algoVersion: string;
  cluster: string;
  status: SimStatus;
  creator?: string;
  startTime?: string;
  endTime?: string;
  createdAt: string;
  cases?: SimJobCase[];
  progress?: SimJobProgress;
  passRate?: SimJobPassRate;
  evalItems?: SimJobEvalItem[];
  projectId?: string;
  projectKey?: string;
}

export interface SimInstance {
  id: string;
  jobId: string;
  jobName: string;
  taskType: SimTaskType;
  status: SimStatus;
  duration: string;
  scenarioCount: number;
  passed: number;
  failed: number;
  startedAt: string;
  bagName?: string;
}

export interface EvalReport {
  id: string;
  scenarioName: string;
  jobName: string;
  totalScore: number;
  safety: number;
  compliance: number;
  comfort: number;
  progress: number;
  passed: boolean;
  baselineDiff?: number;
}

export interface EvaluationItemInput {
  evalCmd: string;
  evalDesc?: string;
}

export interface EvaluationItem extends EvaluationItemInput {
  id?: string;
}

export interface EvaluationConfig {
  id: string;
  name: string;
  imageUrl: string;
  dockerRunTemplate: string;
  label: string;
  creator: string;
  workspace: string;
  itemCount: number;
  items: EvaluationItem[];
  createdAt: string;
}

export interface SceneEvalCatalogItem {
  id?: number;
  evalCmd: string;
  evalDesc: string;
  sortOrder?: number;
}

export interface SceneEvalRow {
  evalCmd?: string;
  startTime?: string;
  endTime?: string;
  custom?: string;
  lowerInfinite?: boolean;
  lowerOp?: 'gt' | 'gte';
  lowerValue?: string;
  upperInfinite?: boolean;
  upperOp?: 'lt' | 'lte';
  upperValue?: string;
  leak?: boolean;
}

export interface BagEvalConfig {
  bagId: number;
  bagName?: string;
  pingcodeNumber?: string;
  rows: SceneEvalRow[];
  commands: Record<string, string[]>;
  catalog: SceneEvalCatalogItem[];
}

export interface SelectedEvalItem {
  key: string;
  evalId: string;
  evalName: string;
  evalCmd: string;
  evalDesc: string;
  imageUrl: string;
  dockerRunTemplate?: string;
}

export interface EvalReportRecord {
  id: string;
  taskId: string;
  caseId: number;
  dataId: string;
  bagName: string;
  sceneName?: string;
  jobName: string;
  status: SimStatus;
  result: string;
  passed: boolean;
  checkerResult: string;
  createdAt: string;
}

export interface AlgoVersion {
  id: string;
  name: string;
  /** perception | control | prediction | e2e（平台配置暂不含 onnx） */
  algoType?: SimTaskType | string;
  image: string;
  branch: string;
  commit: string;
  useSimTime: boolean;
  status: 'ACTIVE' | 'DEPRECATED';
  updatedAt: string;
  packageBosUri?: string;
  packageSha256?: string;
  packageSizeBytes?: number;
  packageFileName?: string;
  packageUploadedAt?: string;
}

export interface BoardInstalledAlgoVersion {
  id?: string | number;
  name?: string;
  sha256?: string;
  package_file_name?: string;
  packageFileName?: string;
  installed_at?: number;
}

export interface DictTypeConfig {
  id: string;
  typeCode: string;
  name: string;
  description: string;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface DictItemConfig {
  id: string;
  typeCode: string;
  itemCode: string;
  label: string;
  description: string;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface RecordTypeConfig {
  id: string;
  typeCode: string;
  label: string;
  description: string;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type BoardStatus = 'IDLE' | 'BUSY' | 'OFFLINE' | 'MAINTENANCE';

export interface Board {
  boardId: string;
  masterIp: string;
  slaveIp: string;
  rosDomainId: number;
  status: BoardStatus;
  agentVersion?: string;
  agentPort: number;
  lastHeartbeat?: string | null;
  currentTaskId?: number | null;
  currentCaseId?: number | null;
  totalCasesRun: number;
  createdAt?: string;
  updatedAt?: string;
  activeAlgoVersionId?: number | null;
  installedAlgoVersions?: string | null;
}

export interface BoardHealthView {
  board: Board;
  reachable: boolean;
  agentPayload?: Record<string, unknown>;
  probedAt: string;
  error?: string | null;
}

export interface BoardExecuteRequest {
  taskId: number;
  caseId: number;
  fullBagPath: string;
  saveIp: string;
  saveLocation: string;
  recordType?: string;
}

export interface SimCaseSummary {
  id: number;
  taskId: number;
  caseId: number;
  bagName?: string;
  bagPath?: string;
  fullBagPath?: string;
  masterIp?: string;
  saveLocation?: string;
  status: SimStatus;
  result?: string;
  checkerResult?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface BoardDiskMount {
  mount: string;
  label?: string;
  device?: string;
  fstype?: string;
  totalBytes: number;
  usedBytes: number;
  usedPercent: number;
}

export interface BoardStoragePool {
  mount: string;
  label?: string;
  device?: string;
  totalBytes: number;
  usedBytes: number;
  usedPercent: number;
}

export interface BoardSysinfo {
  host?: { hostname?: string; uptimeSec?: number; kernel?: string };
  cpu?: { percent?: number; cores?: number; load1?: number };
  memory?: { totalBytes?: number; usedBytes?: number; availableBytes?: number };
  disks?: BoardDiskMount[];
  storage?: {
    domainStorage?: BoardStoragePool | null;
    diskStorage?: BoardStoragePool | null;
  };
  accelerator?: { type?: string; detail?: string };
  processes?: Array<{ pid: number; cpu?: number; rss?: number; cmd?: string }>;
  directories?: Array<{
    path: string;
    exists: boolean;
    fileCount: number;
    totalBytes: number;
    truncated?: boolean;
    shallow?: boolean;
    error?: string | null;
  }>;
  agent?: { scriptPresent?: boolean; scriptPath?: string; pid?: number; logTail?: string };
  algo?: {
    active_algo_version_id?: number | null;
    active_name?: string | null;
    active_package_file_name?: string | null;
    active_sha256?: string | null;
    mode?: 'ota' | 'legacy_preinstall' | string;
    is_symlink?: boolean;
    active_path?: string;
    active_resolved?: string;
    versions_root?: string;
    installed?: BoardInstalledAlgoVersion[];
    error?: string;
  };
  collectedAt?: string;
}

export interface BoardExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  truncated?: boolean;
}

export interface ClusterRecord {
  id: string;
  name: string;
  cpu: string;
  gpu: string;
  slots: number;
  usedSlots: number;
  health: 'HEALTHY' | 'DEGRADED' | 'OFFLINE';
}

export interface DashboardRun {
  id: string;
  jobName: string;
  status: SimStatus;
  startedAt: string;
  taskType?: SimTaskType;
  projectKey?: string;
}
