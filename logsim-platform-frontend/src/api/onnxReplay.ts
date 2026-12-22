import type { PageResult } from './types';
import http, { buildApiUrl, getData, postData } from './http';
import type {
  ArtifactNode,
  CreateModelRequest,
  CreateModelArtifactRequest,
  CreateReplayConfigRequest,
  CompareArtifactView,
  CreateTaskRequest,
  CreateReplayEvaluationRequest,
  UpdateModelRequest,
  UpdateReplayConfigRequest,
  DashboardSummary,
  DashboardTrendPoint,
  HbmArtifactPack,
  HbmBoardProgress,
  HbmModel,
  ModelQuery,
  ModelVersion,
  ReplayCase,
  ReplayConfigConstant,
  ReplayModelExecutionDetail,
  ReplayTask,
  ReplayEvaluationTask,
  ReplayEvaluationType,
  TaskStatus,
  TaskQuery,
  UploadedHbmBundle,
  VerdictRequest,
} from '../types/onnxReplay';
import type { ApiResponse } from './types';
import { mergeBoardProgress } from '../utils/hbmReplayDisplay';

const BASE_PATH = '/onnx-replay';
const MODEL_REGISTRY_PATH = `${BASE_PATH}/model-registry`;

function normalizeRegistryModel(model: any): ModelVersion {
  return {
    ...model,
    name: model.modelType,
    configPaths: model.configPaths ?? [],
    artifacts: (model.artifacts ?? []).map((artifact: any) => ({
      id: artifact.id,
      replayType: artifact.artifactType,
      artifactName: artifact.artifactName,
      uri: artifact.bosUri,
      contentMd5: artifact.contentMd5,
      contentSha256: artifact.contentSha256,
      hbmModelId: artifact.hbmModelId,
      configPath: artifact.configPath,
      useContainerDefault: !artifact.configPath,
      createdAt: artifact.createdAt,
    })),
  };
}

export async function uploadReplayModelArtifact(
  file: File,
  artifactType: 'ONNX' | 'BC' | 'HBM',
  overwrite = false,
  onUploadProgress?: (percent: number) => void,
) {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await http.post<ApiResponse<{ artifactType: string; artifactName: string; bosUri: string; contentMd5: string }>>(
    `${MODEL_REGISTRY_PATH}/upload?artifactType=${artifactType}&overwrite=${overwrite}`,
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 10 * 60 * 1000,
      onUploadProgress: (event) => onUploadProgress?.(Math.min(99, Math.round((event.loaded / (event.total ?? file.size)) * 100))),
    },
  );
  onUploadProgress?.(100);
  return data.data;
}

export function checkReplayModelArtifact(fileName: string, artifactType: 'ONNX' | 'BC' | 'HBM') {
  return getData<{ artifactType: string; fileName: string; bosUri: string; exists: boolean; contentMd5?: string }>(
    `${MODEL_REGISTRY_PATH}/upload/check`,
    { fileName, artifactType },
  );
}

export function fetchOnnxReplaySummary() {
  return getData<DashboardSummary>(`${BASE_PATH}/dashboard/summary`);
}

export function fetchOnnxReplayTrends(days = 7) {
  return getData<DashboardTrendPoint[]>(`${BASE_PATH}/dashboard/trends`, { days });
}

export function fetchOnnxReplayModels(params: ModelQuery) {
  return getData<PageResult<any>>(MODEL_REGISTRY_PATH, params).then((page) => ({
    ...page,
    records: page.records.map(normalizeRegistryModel),
  }));
}

export function createOnnxReplayModel(body: CreateModelRequest) {
  return postData<any>(MODEL_REGISTRY_PATH, {
    modelType: body.modelType || body.name,
    version: body.version,
    description: body.description,
    configIds: body.configIds,
  }).then(normalizeRegistryModel);
}

export function updateOnnxReplayModel(modelId: string, body: UpdateModelRequest) {
  return postData<any>(`${MODEL_REGISTRY_PATH}/${modelId}/update`, {
    modelType: body.modelType || body.name,
    version: body.version,
    description: body.description,
    configIds: body.configIds,
  }).then(normalizeRegistryModel);
}

export function deleteOnnxReplayModel(modelId: string) {
  return postData<void>(`${MODEL_REGISTRY_PATH}/${modelId}/delete`);
}

export function createOnnxReplayModelArtifact(modelId: string, body: CreateModelArtifactRequest) {
  return postData<any>(`${MODEL_REGISTRY_PATH}/${modelId}/artifacts`, {
    configPath: body.configPath,
    artifactType: body.replayType,
    artifactName: body.artifactName,
    bosUri: body.uri,
    contentMd5: body.contentMd5,
    contentSha256: body.contentSha256,
    hbmModelId: body.hbmModelId,
    hbmConfigUri: body.hbmConfigUri,
    hbmLodAppUri: body.hbmLodAppUri,
    hbmBundlePrefix: body.hbmBundlePrefix,
    hbmBundleSha256: body.hbmBundleSha256,
  }).then((artifact) => ({
    id: artifact.id,
    replayType: artifact.artifactType,
    uri: artifact.bosUri,
    artifactName: artifact.artifactName,
    contentMd5: artifact.contentMd5,
    contentSha256: artifact.contentSha256,
    hbmModelId: artifact.hbmModelId,
    configPath: artifact.configPath,
    useContainerDefault: !artifact.configPath,
    createdAt: artifact.createdAt,
  }));
}

export function deleteOnnxReplayModelArtifact(modelId: string, artifactId: string) {
  return postData<void>(`${MODEL_REGISTRY_PATH}/${modelId}/artifacts/${artifactId}/delete`);
}

export function fetchOnnxReplayConfigs(enabledOnly = false) {
  return getData<ReplayConfigConstant[]>(`${BASE_PATH}/configs`, { enabledOnly });
}

export function createOnnxReplayConfig(body: CreateReplayConfigRequest) {
  return postData<ReplayConfigConstant>(`${BASE_PATH}/configs`, body);
}

export function updateOnnxReplayConfig(id: string, body: UpdateReplayConfigRequest) {
  return postData<ReplayConfigConstant>(`${BASE_PATH}/configs/${id}/update`, body);
}

export function deleteOnnxReplayConfig(id: string) {
  return postData<void>(`${BASE_PATH}/configs/${id}/delete`);
}

export function fetchOnnxReplayTasks(params: TaskQuery) {
  return getData<PageResult<ReplayTask>>(`${BASE_PATH}/tasks`, params);
}

export async function createOnnxReplayTask(body: CreateTaskRequest) {
  // Create persists many cases; keep a longer timeout than the default 30s even though
  // pipeline submission is now async on the server.
  const { data } = await http.post<ApiResponse<ReplayTask>>(`${BASE_PATH}/tasks`, body, {
    timeout: 120_000,
  });
  return data.data;
}

export function fetchReplayEvaluationTasks(params: {
  page: number;
  pageSize: number;
  status?: TaskStatus;
  keyword?: string;
  evaluationType?: ReplayEvaluationType;
}) {
  return getData<PageResult<ReplayEvaluationTask>>(`${BASE_PATH}/evaluation-tasks`, params);
}

export async function createReplayEvaluationTask(body: CreateReplayEvaluationRequest) {
  const { data } = await http.post<ApiResponse<ReplayEvaluationTask>>(
    `${BASE_PATH}/evaluation-tasks`, body, { timeout: 120_000 },
  );
  return data.data;
}

export function fetchReplayEvaluationTask(taskId: string) {
  return getData<ReplayEvaluationTask>(`${BASE_PATH}/evaluation-tasks/${taskId}`);
}

export function fetchReplayEvaluationCaseArtifacts(
  taskId: string,
  caseId: string,
  lane: 'ONNX' | 'TARGET' | 'EVAL',
) {
  return getData<ArtifactNode[]>(
    `${BASE_PATH}/evaluation-tasks/${taskId}/cases/${caseId}/artifacts`,
    { lane },
  );
}

export function retryReplayEvaluationTask(taskId: string) {
  return postData<ReplayEvaluationTask>(`${BASE_PATH}/evaluation-tasks/${taskId}/retry`);
}

export function cancelReplayEvaluationTask(taskId: string) {
  return postData<ReplayEvaluationTask>(`${BASE_PATH}/evaluation-tasks/${taskId}/cancel`);
}

export async function fetchOnnxReplayTask(taskId: string) {
  const task = await getData<ReplayTask>(`${BASE_PATH}/tasks/${taskId}`);
  if (!task.enableCompareEval && task.runMode !== 'COMPARE') {
    return task;
  }
  try {
    const boardProgress = await getData<HbmBoardProgress[]>(
      `${BASE_PATH}/tasks/${taskId}/board-progress`,
    );
    return mergeBoardProgress(task, boardProgress);
  } catch {
    return task;
  }
}

export function fetchReplayModelExecutionDetail(taskId: string) {
  return getData<ReplayModelExecutionDetail>(`${BASE_PATH}/tasks/${taskId}/model-execution-detail`);
}

export function fetchOnnxReplayCaseArtifacts(caseId: string, refresh = false) {
  return getData<ReplayCase>(
    `${BASE_PATH}/cases/${caseId}/artifacts`,
    refresh ? { refresh: true } : undefined,
  );
}

export async function cancelOnnxReplayTask(taskId: string) {
  // Server marks CANCELLED in DB and stops pipelines asynchronously.
  const { data } = await http.post<ApiResponse<ReplayTask>>(
    `${BASE_PATH}/tasks/${taskId}/cancel`,
    undefined,
    { timeout: 120_000 },
  );
  return data.data;
}

/** Reset FAILED/CANCELLED cases and re-queue a replay task. */
export function retryOnnxReplayTask(taskId: string) {
  return postData<ReplayTask>(`${BASE_PATH}/tasks/${taskId}/retry`);
}

/** Re-run every case, including successful cases, without deleting historical executions. */
export function refreshOnnxReplayTask(taskId: string) {
  return postData<ReplayTask>(`${BASE_PATH}/tasks/${taskId}/refresh`);
}

/** Reset one FAILED or CANCELLED case to Pending (joins next wave if task was terminal). */
export function retryOnnxReplayCase(caseId: string) {
  return postData<ReplayCase>(`${BASE_PATH}/cases/${caseId}/retry`);
}

/** Re-run one terminal case and regenerate its products. */
export function refreshOnnxReplayCase(caseId: string) {
  return postData<ReplayCase>(`${BASE_PATH}/cases/${caseId}/refresh`);
}

/** Re-submit NN-Eval only; does not re-run ONNX or HBM. */
export function retryOnnxCompareEval(caseId: string) {
  return postData<ReplayCase>(`${BASE_PATH}/cases/${caseId}/eval/retry`);
}

export interface CancelBatchResult {
  batchId: string;
  cancelledCount: number;
  skippedTerminalCount: number;
  cancelledTaskIds: string[];
}

export async function cancelOnnxReplayBatch(batchId: string) {
  const { data } = await http.post<ApiResponse<CancelBatchResult>>(
    `${BASE_PATH}/batches/${encodeURIComponent(batchId)}/cancel`,
    undefined,
    { timeout: 120_000 },
  );
  return data.data;
}

export function submitOnnxReplayVerdict(caseId: string, body: VerdictRequest) {
  return postData<ReplayCase>(`${BASE_PATH}/results/${caseId}/verdict`, body);
}

export function buildArtifactPreviewUrl(uri: string) {
  const params = new URLSearchParams({ uri });
  return buildApiUrl(`${BASE_PATH}/artifacts/preview?${params.toString()}`);
}

export function buildArtifactDownloadUrl(uri: string) {
  const params = new URLSearchParams({ uri });
  return buildApiUrl(`${BASE_PATH}/artifacts/download?${params.toString()}`);
}

/** Temporary HTTPS URL generated from bos URI (BOS presigned download). */
export function fetchArtifactSignedDownloadUrl(uri: string) {
  return getData<{
    uri: string;
    fileName: string;
    expiresInSeconds: number;
    downloadUrl: string;
  }>(`${BASE_PATH}/artifacts/signed-download-url`, { uri });
}

export async function downloadArtifactArchive(
  caseId: string,
  archiveName: string,
  paths: string[],
) {
  const response = await http.post<Blob>(
    `${BASE_PATH}/artifacts/batch-download`,
    { caseId, archiveName, paths },
    { responseType: 'blob', timeout: 0 },
  );
  const url = URL.createObjectURL(response.data);
  const link = document.createElement('a');
  link.href = url;
  link.download = archiveName.toLowerCase().endsWith('.zip') ? archiveName : `${archiveName}.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function fetchCompareArtifacts(caseId: string) {
  return getData<CompareArtifactView>(`${BASE_PATH}/cases/${caseId}/compare-artifacts`);
}

export async function packCompareHbmCaseArtifacts(caseId: string) {
  const { data } = await http.post<ApiResponse<HbmArtifactPack>>(
    `${BASE_PATH}/cases/${caseId}/hbm-artifacts/pack`,
    undefined,
    { timeout: 10 * 60 * 1000 },
  );
  return data.data;
}

export function fetchHbmModels(params: ModelQuery) {
  return getData<PageResult<HbmModel>>('/hbm-models', params);
}

export function fetchHbmModel(id: string) {
  return getData<HbmModel>(`/hbm-models/${id}`);
}

export function createHbmModel(body: {
  name: string;
  version: string;
  modelUri: string;
  configUri: string;
  calibNote?: string;
  lodAppVersion?: string;
  lodAppUri: string;
  bundlePrefix?: string;
  bundleSha256?: string;
  description?: string;
}) {
  return postData<HbmModel>('/hbm-models', body);
}

export function updateHbmModel(
  id: string,
  body: {
    name: string;
    version: string;
    modelUri: string;
    configUri?: string;
    calibNote?: string;
    lodAppVersion?: string;
    lodAppUri?: string;
    bundlePrefix?: string;
    bundleSha256?: string;
    description?: string;
  },
) {
  return postData<HbmModel>(`/hbm-models/${id}/update`, body);
}

export function deleteHbmModel(id: string) {
  return postData<void>(`/hbm-models/${id}/delete`);
}

export async function replaceHbmBundle(
  id: string,
  hbmFile: File,
  configFile: File,
  lodAppFile: File,
  onUploadProgress?: (percent: number) => void,
) {
  const formData = new FormData();
  formData.append('file', hbmFile);
  formData.append('config', configFile);
  formData.append('lodApp', lodAppFile);
  const totalSize = hbmFile.size + configFile.size + lodAppFile.size;
  const { data } = await http.post<ApiResponse<HbmModel>>(
    `/hbm-models/${id}/upload-bundle`,
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 30 * 60 * 1000,
      onUploadProgress: (event) => {
        if (!onUploadProgress) return;
        const total = event.total ?? totalSize;
        if (!total) {
          onUploadProgress(0);
          return;
        }
        onUploadProgress(Math.min(99, Math.round((event.loaded / total) * 100)));
      },
    },
  );
  onUploadProgress?.(100);
  return data.data;
}

export async function uploadHbmBundle(
  hbmFile: File,
  configFile: File,
  lodAppFile: File,
  onUploadProgress?: (percent: number) => void,
) {
  const formData = new FormData();
  formData.append('file', hbmFile);
  formData.append('config', configFile);
  formData.append('lodApp', lodAppFile);
  const totalSize = hbmFile.size + configFile.size + lodAppFile.size;
  const { data } = await http.post<ApiResponse<UploadedHbmBundle>>(
    '/hbm-models/upload',
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 30 * 60 * 1000,
      onUploadProgress: (event) => {
        if (!onUploadProgress) return;
        const total = event.total ?? totalSize;
        if (!total) {
          onUploadProgress(0);
          return;
        }
        onUploadProgress(Math.min(99, Math.round((event.loaded / total) * 100)));
      },
    },
  );
  onUploadProgress?.(100);
  return data.data;
}

export function isBosArtifactUri(uri?: string | null) {
  if (!uri) return false;
  return uri.startsWith('bos:/') || uri.startsWith('bos://');
}
