import http, { getData, postData } from './http';
import type { PageResult } from './types';
import type { ApiResponse } from './types';
import { mergeBoardProgress } from '../utils/hbmReplayDisplay';
import type {
  CompareArtifactView,
  CreateHbmTaskRequest,
  HbmArtifactPack,
  HbmReplayTaskDetail,
  OnnxEvalCandidate,
  ReplayCase,
  ReplayTask,
  SelectOnnxEvalResult,
  TaskQuery,
} from '../types/onnxReplay';

const BASE_PATH = '/hbm-replay';

export function fetchHbmReplayTasks(params: TaskQuery) {
  return getData<PageResult<ReplayTask>>(`${BASE_PATH}/tasks`, params);
}

export async function createHbmReplayTask(body: CreateHbmTaskRequest) {
  const { data } = await http.post<ApiResponse<ReplayTask>>(`${BASE_PATH}/tasks`, body, {
    timeout: 120_000,
  });
  return data.data;
}

export async function fetchHbmReplayTask(taskId: string) {
  const detail = await getData<HbmReplayTaskDetail>(`${BASE_PATH}/tasks/${taskId}`);
  return mergeBoardProgress(detail.task, detail.boardProgress);
}

export async function cancelHbmReplayTask(taskId: string) {
  const { data } = await http.post<ApiResponse<ReplayTask>>(
    `${BASE_PATH}/tasks/${taskId}/cancel`,
    undefined,
    { timeout: 120_000 },
  );
  return data.data;
}

export function retryHbmReplayTask(taskId: string) {
  return postData<ReplayTask>(`${BASE_PATH}/tasks/${taskId}/retry`);
}

export function refreshHbmReplayTask(taskId: string) {
  return postData<ReplayTask>(`${BASE_PATH}/tasks/${taskId}/refresh`);
}

export function retryHbmReplayCase(caseId: string) {
  return postData<ReplayCase>(`${BASE_PATH}/cases/${caseId}/retry`);
}

export function refreshHbmReplayCase(caseId: string) {
  return postData<ReplayCase>(`${BASE_PATH}/cases/${caseId}/refresh`);
}

export function fetchHbmEvalCandidates(taskId: string, caseId: string, onnxTaskId: string) {
  return getData<OnnxEvalCandidate[]>(
    `${BASE_PATH}/tasks/${taskId}/cases/${caseId}/eval-candidates`,
    { onnxTaskId },
  );
}

export function selectHbmOnnxEval(taskId: string, caseId: string, onnxCaseId: string) {
  return postData<SelectOnnxEvalResult>(`${BASE_PATH}/tasks/${taskId}/cases/${caseId}/eval`, {
    onnxCaseId,
  });
}

export function fetchHbmCompareArtifacts(caseId: string) {
  return getData<CompareArtifactView>(`${BASE_PATH}/cases/${caseId}/compare-artifacts`);
}

const PACK_TIMEOUT_MS = 10 * 60 * 1000;

export async function packHbmCaseArtifacts(caseId: string) {
  const { data } = await http.post<ApiResponse<HbmArtifactPack>>(
    `${BASE_PATH}/cases/${caseId}/artifacts/pack`,
    undefined,
    { timeout: PACK_TIMEOUT_MS },
  );
  return data.data;
}

export async function packHbmTaskArtifacts(taskId: string) {
  const { data } = await http.post<ApiResponse<HbmArtifactPack>>(
    `${BASE_PATH}/tasks/${taskId}/artifacts/pack`,
    undefined,
    { timeout: PACK_TIMEOUT_MS },
  );
  return data.data;
}

export function triggerHbmPackDownload(pack: HbmArtifactPack) {
  const link = document.createElement('a');
  link.href = pack.downloadUrl;
  link.download = pack.fileName;
  link.rel = 'noopener';
  link.target = '_blank';
  document.body.appendChild(link);
  link.click();
  link.remove();
}
