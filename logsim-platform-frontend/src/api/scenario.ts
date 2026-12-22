import { getData, postData } from './http';
import type { PageResult } from './types';
import type { BagEvalConfig, ScenarioRecord, SceneEvalRow } from '../types';

export interface BagDto {
  id: number;
  bagName: string;
  sceneDisplayName?: string;
  carId?: string;
  label?: string;
  scene?: string;
  masterIp?: string;
  bugDetail?: string;
  filePath?: string;
  bosUrl?: string;
  url?: string;
  pingcodeNumber?: string;
  preheatStatus?: string | null;
  preheatBytes?: number | null;
  preheatedAt?: string | null;
}

function firstNonBlank(...values: Array<string | null | undefined>): string {
  for (const value of values) {
    if (value && value.trim()) return value.trim();
  }
  return '';
}

export function mapBagDtoToScenario(b: BagDto): ScenarioRecord {
  return toScenario(b);
}

function toScenario(b: BagDto): ScenarioRecord {
  const dataId = b.bagName;
  const displayName = b.sceneDisplayName?.trim() || b.bagName;
  const bosUrl = firstNonBlank(b.bosUrl);
  const url = firstNonBlank(b.url);
  const filePath = firstNonBlank(b.filePath);
  const location = firstNonBlank(bosUrl, url, filePath);
  return {
    id: String(b.id),
    dataId,
    name: displayName,
    source: location,
    tags: b.label ? b.label.split(',').map((t) => t.trim()).filter(Boolean) : [],
    difficulty: '-',
    relatedLog: location,
    sceneType: b.scene ?? '',
    carId: b.carId,
    masterIp: b.masterIp,
    bosUrl: bosUrl || undefined,
    url: url || undefined,
    filePath: filePath || undefined,
    pingcodeNumber: b.pingcodeNumber,
    preheatStatus: b.preheatStatus ?? undefined,
    preheatBytes: b.preheatBytes ?? undefined,
    preheatedAt: b.preheatedAt ?? undefined,
  };
}

export async function fetchScenarios(params: {
  page: number;
  pageSize: number;
  name?: string;
  label?: string;
}): Promise<PageResult<ScenarioRecord>> {
  const data = await getData<PageResult<BagDto>>('/scenarios', {
    page: params.page,
    pageSize: params.pageSize,
    name: params.name,
    label: params.label,
  });
  return {
    ...data,
    records: data.records.map(toScenario),
  };
}

/** All bag ids matching filters (for select-all-filtered). */
export async function fetchScenarioIds(params?: {
  name?: string;
  label?: string;
}): Promise<{ ids: string[]; total: number }> {
  const data = await getData<{ ids: Array<string | number>; total: number }>('/scenarios/ids', {
    name: params?.name,
    label: params?.label,
  });
  return {
    ids: (data.ids ?? []).map(String),
    total: data.total ?? 0,
  };
}

export async function fetchScenario(id: string): Promise<ScenarioRecord> {
  const b = await getData<BagDto>(`/scenarios/${id}`);
  return toScenario(b);
}

export async function createScenario(body: {
  bagName: string;
  sceneDisplayName?: string;
  carId?: string;
  label?: string;
  scene?: string;
  filePath?: string;
  bosUrl?: string;
  url?: string;
  masterIp?: string;
  ingestStatus?: string;
}): Promise<ScenarioRecord> {
  const b = await postData<BagDto>('/scenarios', body);
  return toScenario(b);
}

export async function updateScenario(
  id: string,
  body: {
    bagName: string;
    sceneDisplayName?: string;
    carId?: string;
    label?: string;
    scene?: string;
    filePath?: string;
    bosUrl?: string;
    url?: string;
    masterIp?: string;
    ingestStatus?: string;
  },
): Promise<ScenarioRecord> {
  const b = await postData<BagDto>(`/scenarios/${id}`, body);
  return toScenario(b);
}

export async function deleteScenario(id: string): Promise<void> {
  await postData<void>(`/scenarios/${id}/delete`);
}

export async function batchDeleteScenarios(
  scenarioIds: Array<string | number>,
): Promise<{ deleted: number; requested: number }> {
  return postData('/scenarios/batch-delete', {
    scenarioIds: scenarioIds.map(Number),
  });
}

export async function exportScenariosToSet(body: {
  scenarioIds: number[];
  sceneSetId?: number;
  sceneSetName?: string;
  taskType: string;
}): Promise<SceneSetDto> {
  return postData('/scenario-sets/export-from-scenarios', body);
}

interface SceneSetDto {
  id: number;
  taskType: string;
  sceneName: string;
  description?: string;
  bagIds: number[];
}

export interface PingCodeImportBagSummary {
  id: number;
  bagName: string;
  sceneDisplayName?: string;
  bosUrl?: string;
  pingcodeNumber?: string;
  carId?: string;
  action: string;
}

export interface PingCodeImportResult {
  pingCodeNos: string[];
  sceneSetId?: number | null;
  librarySetId?: number | null;
  sliceCount: number;
  created: number;
  updated: number;
  skipped: number;
  linkedToSceneSet: number;
  linkedToLibrarySet?: number;
  bags: PingCodeImportBagSummary[];
  failures: string[];
  preheatJobId?: number | null;
}

/** Split textarea / comma-separated PingCode ticket numbers. */
export function parsePingCodeNos(raw: string): string[] {
  return raw
    .split(/[\n\r\t,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function importScenariosFromPingCode(body: {
  pingCodeNos: string[];
  sceneSetId?: number;
  librarySetId?: number;
}): Promise<PingCodeImportResult> {
  return postData<PingCodeImportResult>('/scenarios/import-from-pingcode', body);
}

export interface DataPlatformDataset {
  id: number;
  datasetName: string;
  sourceType?: string;
  dataCount?: number;
  creator?: string;
}

export async function searchDataPlatformDatasets(params: {
  keyword?: string;
  page?: number;
  pageSize?: number;
}): Promise<PageResult<DataPlatformDataset>> {
  return getData<PageResult<DataPlatformDataset>>('/scenarios/data-platform/datasets', {
    keyword: params.keyword,
    page: params.page ?? 1,
    pageSize: params.pageSize ?? 20,
  });
}

export function importScenariosFromDataset(datasetId: number): Promise<PingCodeImportResult> {
  return postData<PingCodeImportResult>('/scenarios/import-from-dataset', { datasetId });
}

export async function fetchBagEvalConfig(bagId: string | number): Promise<BagEvalConfig> {
  return getData<BagEvalConfig>(`/scenarios/${bagId}/eval-config`);
}

export async function saveBagEvalConfig(
  bagId: string | number,
  rows: SceneEvalRow[],
): Promise<BagEvalConfig> {
  return postData<BagEvalConfig>(`/scenarios/${bagId}/eval-config`, { rows });
}
