import { buildApiUrl, getData, postData } from './http';
import { fetchAlgoVersions } from './algoVersion';
import type { PageResult } from './types';
import type {
  SimCaseArtifactSummary,
  SimCaseViewerLink,
  SimJob,
  SimJobCase,
  SimJobEvalItem,
  SimJobPassRate,
  SimJobProgress,
  SimInstance,
  SimStatus,
  SimTaskType,
} from '../types';
import type { ArtifactNode } from '../types/onnxReplay';
import { computeJobPassRate, computeJobProgress } from '../utils/simJobProgress';

interface SimTaskDto {
  id: number;
  taskName: string;
  taskType: SimTaskType;
  sceneLibIds: number[];
  status: SimStatus;
  recordType?: string;
  algoVersionIds?: number[];
  creator?: string;
  createdAt?: string;
  startTime?: string;
  endTime?: string;
  cases?: SimCaseDto[];
  projectId?: number;
  projectKey?: string;
}

interface SimCaseDto {
  id: number;
  taskId: number;
  caseId: number;
  bagName: string;
  dataAssetId?: number | null;
  pingcodeNumber?: string | null;
  status: SimStatus;
  saveLocation?: string;
  result?: string;
  checkerResult?: string;
  resultBosUri?: string;
  resultUploadedAt?: string;
  artifactsArchivedAt?: string;
  pipelineInstanceId?: string;
  createdAt?: string;
}

function toSimJobCase(d: SimCaseDto): SimJobCase {
  return {
    id: String(d.id),
    caseId: d.caseId,
    dataId: d.bagName,
    bagName: d.bagName,
    dataAssetId: d.dataAssetId == null ? null : String(d.dataAssetId),
    pingcodeNumber: d.pingcodeNumber ?? null,
    status: d.status,
    result: d.result ?? null,
    checkerResult: d.checkerResult ?? null,
    resultBosUri: d.resultBosUri ?? null,
    resultUploadedAt: d.resultUploadedAt ?? null,
    artifactsArchivedAt: d.artifactsArchivedAt ?? null,
    pipelineInstanceId: d.pipelineInstanceId ?? null,
    createdAt: d.createdAt ?? '',
  };
}

function resolveAlgoVersionLabel(
  ids: number[] | undefined,
  nameMap: Record<string, string>,
) {
  if (!ids?.length) return '-';
  return ids.map((id) => nameMap[String(id)] ?? String(id)).join(' · ');
}

function toSimJob(
  d: SimTaskDto,
  scenarioSetName = '',
  algoVersionNameMap: Record<string, string> = {},
): SimJob {
  const cases = d.cases?.map(toSimJobCase) ?? [];
  return {
    id: String(d.id),
    name: d.taskName,
    taskType: d.taskType,
    mode: '开环',
    scenarioSetId: d.sceneLibIds?.[0] ? String(d.sceneLibIds[0]) : '',
    scenarioSet: scenarioSetName,
    algoVersion: resolveAlgoVersionLabel(d.algoVersionIds, algoVersionNameMap),
    cluster: '-',
    status: d.status,
    creator: d.creator,
    startTime: d.startTime,
    endTime: d.endTime,
    createdAt: d.createdAt ?? '',
    cases,
    progress: computeJobProgress(cases),
    passRate: computeJobPassRate(cases),
    projectId: d.projectId != null ? String(d.projectId) : undefined,
    projectKey: d.projectKey ?? undefined,
  };
}

function toSimInstance(d: SimCaseDto, jobName = '', taskType: SimTaskType = 'control'): SimInstance {
  return {
    id: String(d.id),
    jobId: String(d.taskId),
    jobName,
    taskType,
    status: d.status,
    duration: '-',
    scenarioCount: 1,
    passed: d.result === 'PASS' ? 1 : 0,
    failed: d.result === 'FAIL' || d.status === 'FAILED' ? 1 : 0,
    startedAt: d.createdAt ?? '',
    bagName: d.bagName,
  };
}

async function loadAlgoVersionNameMap() {
  try {
    const versions = await fetchAlgoVersions();
    return Object.fromEntries(versions.map((item) => [item.id, item.name]));
  } catch {
    return {};
  }
}

interface SimJobListDto {
  id: number;
  taskName: string;
  taskType: SimTaskType;
  sceneLibIds?: number[];
  scenarioSetName?: string;
  recordType?: string;
  algoVersionIds?: number[];
  creator?: string;
  status: SimStatus;
  startTime?: string;
  endTime?: string;
  createdAt?: string;
  progress?: SimJobProgress;
  passRate?: SimJobPassRate;
  evalItems?: SimJobEvalItem[];
  projectId?: number;
  projectKey?: string;
}

function toSimJobFromList(d: SimJobListDto): SimJob {
  return {
    id: String(d.id),
    name: d.taskName,
    taskType: d.taskType,
    mode: '开环',
    scenarioSetId: d.sceneLibIds?.[0] ? String(d.sceneLibIds[0]) : '',
    scenarioSet: d.scenarioSetName ?? '',
    algoVersion: d.algoVersionIds?.length ? d.algoVersionIds.join(' · ') : '-',
    cluster: '-',
    status: d.status,
    creator: d.creator,
    startTime: d.startTime,
    endTime: d.endTime,
    createdAt: d.createdAt ?? '',
    cases: [],
    progress: d.progress,
    passRate: d.passRate,
    evalItems: d.evalItems ?? [],
    projectId: d.projectId != null ? String(d.projectId) : undefined,
    projectKey: d.projectKey ?? undefined,
  };
}

function compactQuery(params: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && value !== ''),
  );
}

export async function fetchSimJobIds(params: {
  taskType?: SimTaskType;
  status?: SimStatus;
  id?: number;
  name?: string;
  timeFrom?: string;
  timeTo?: string;
  projectKey?: string;
  unassigned?: boolean;
}): Promise<number[]> {
  const data = await getData<number[]>('/sim/jobs/ids', compactQuery(params));
  return data ?? [];
}

export async function fetchSimJobs(params: {
  page: number;
  pageSize: number;
  taskType?: SimTaskType;
  status?: SimStatus;
  id?: number;
  name?: string;
  timeFrom?: string;
  timeTo?: string;
  ids?: Array<string | number>;
  projectKey?: string;
  unassigned?: boolean;
}): Promise<PageResult<SimJob>> {
  const query = compactQuery({
    page: params.page,
    pageSize: params.pageSize,
    taskType: params.taskType,
    status: params.status,
    id: params.id,
    name: params.name,
    timeFrom: params.timeFrom,
    timeTo: params.timeTo,
    ids: params.ids?.length ? params.ids.join(',') : undefined,
    projectKey: params.projectKey,
    unassigned: params.unassigned ? true : undefined,
  });
  const data = await getData<PageResult<SimJobListDto>>('/sim/jobs', query);
  return {
    ...data,
    records: (data.records ?? []).map(toSimJobFromList),
  };
}

export async function fetchSimJob(id: string): Promise<SimJob> {
  const [data, algoVersionNameMap] = await Promise.all([
    getData<SimTaskDto>(`/sim/jobs/${id}`),
    loadAlgoVersionNameMap(),
  ]);
  return toSimJob(data, '', algoVersionNameMap);
}

export async function createSimJob(body: {
  taskName: string;
  taskType: SimTaskType;
  sceneLibIds: number[];
  recordType?: string;
  algoVersionIds?: number[];
  creator?: string;
  checkImageDict?: string;
  msgType?: string;
  msgPath?: string;
  projectKey?: string;
  projectId?: number;
}): Promise<SimJob> {
  const [data, algoVersionNameMap] = await Promise.all([
    postData<SimTaskDto>('/sim/jobs', body),
    loadAlgoVersionNameMap(),
  ]);
  return toSimJob(data, '', algoVersionNameMap);
}

export async function runSimJob(id: string): Promise<SimJob> {
  const d = await postData<SimTaskDto>(`/sim/jobs/${id}/run`);
  return toSimJob(d);
}

export async function cancelSimJob(id: string): Promise<SimJob> {
  const d = await postData<SimTaskDto>(`/sim/jobs/${id}/cancel`);
  return toSimJob(d);
}

export async function rerunSimJob(id: string): Promise<SimJob> {
  const d = await postData<SimTaskDto>(`/sim/jobs/${id}/rerun`);
  return toSimJob(d);
}

export async function retrySimJob(id: string, caseIds?: string[]): Promise<SimJob> {
  const body =
    caseIds && caseIds.length > 0
      ? { caseIds: caseIds.map((item) => Number(item)).filter((n) => Number.isFinite(n)) }
      : {};
  const d = await postData<SimTaskDto>(`/sim/jobs/${id}/retry`, body);
  return toSimJob(d);
}

export async function retrySimCase(id: string): Promise<SimJobCase> {
  const d = await postData<SimCaseDto>(`/sim/instances/${id}/retry`);
  return toSimJobCase(d);
}

export async function fetchSimInstances(params: {
  page: number;
  pageSize: number;
  taskId?: number;
  status?: SimStatus;
}): Promise<PageResult<SimInstance>> {
  const data = await getData<PageResult<SimCaseDto>>('/sim/instances', params);
  return { ...data, records: data.records.map((r) => toSimInstance(r)) };
}

export async function fetchJobArtifacts(jobId: string): Promise<SimCaseArtifactSummary[]> {
  const data = await getData<SimCaseArtifactSummary[]>(`/sim/jobs/${jobId}/artifacts`);
  return (data ?? []).map((item) => ({
    ...item,
    logUris: item.logUris ?? [],
  }));
}

export async function fetchSimCaseArtifactTree(casePk: string | number): Promise<ArtifactNode[]> {
  const data = await getData<ArtifactNode[]>(`/sim/cases/${casePk}/artifacts/tree`);
  return data ?? [];
}

export async function fetchSimCaseViewer(casePk: string | number): Promise<SimCaseViewerLink> {
  return getData<SimCaseViewerLink>(`/sim/cases/${casePk}/viewer`);
}

/** Open traffic-viewer with presigned MCAP; returns false when unavailable. */
export async function openSimCaseViewer(casePk: string | number): Promise<{ ok: boolean; message?: string }> {
  const link = await fetchSimCaseViewer(casePk);
  if (link.available && link.viewerUrl) {
    window.open(link.viewerUrl, '_blank', 'noopener,noreferrer');
    return { ok: true };
  }
  return { ok: false, message: link.message || '暂无可视化 MCAP' };
}

export function buildSimArtifactDownloadUrl(uri: string) {
  const params = new URLSearchParams({ uri });
  return buildApiUrl(`/sim/artifacts/download?${params.toString()}`);
}

export function buildSimArtifactPreviewUrl(uri: string) {
  const params = new URLSearchParams({ uri });
  return buildApiUrl(`/sim/artifacts/preview?${params.toString()}`);
}

export function fetchSimArtifactSignedDownloadUrl(uri: string) {
  return getData<{
    uri: string;
    fileName: string;
    expiresInSeconds: number;
    downloadUrl: string;
  }>('/sim/artifacts/signed-download-url', { uri });
}

export function isSimBosArtifactUri(uri?: string | null) {
  if (!uri) return false;
  return uri.startsWith('bos:/') || uri.startsWith('bos://');
}

export interface SimCaseDispatchLogEvent {
  eventKey: string;
  title: string;
  status: string;
  summary?: string | null;
  detail?: string | null;
  occurredAt?: string | null;
  source?: string | null;
}

export interface SimCaseDispatchLog {
  casePk: number;
  taskId?: number | null;
  caseId?: number | null;
  bagName?: string | null;
  caseStatus?: string | null;
  reconstructed?: boolean;
  events: SimCaseDispatchLogEvent[];
}

export function fetchSimCaseDispatchLog(casePk: string | number): Promise<SimCaseDispatchLog> {
  return getData<SimCaseDispatchLog>(`/sim/instances/${casePk}/dispatch-log`);
}
