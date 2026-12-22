import { getData, postData } from './http';
import type { PageResult } from './types';
import type { ScenarioRecord, ScenarioSet, SimTaskType } from '../types';
import type { PingCodeImportResult } from './scenario';
import { mapBagDtoToScenario, type BagDto } from './scenario';

interface SceneSetDto {
  id: number;
  taskType: SimTaskType;
  sceneName: string;
  description?: string;
  bagIds: number[];
  createdAt?: string;
  updatedAt?: string;
  projectId?: number;
  projectKey?: string;
}

function toScenarioSet(d: SceneSetDto): ScenarioSet {
  return {
    id: String(d.id),
    name: d.sceneName,
    taskType: d.taskType,
    sceneCount: d.bagIds?.length ?? 0,
    scenarioIds: (d.bagIds ?? []).map(String),
    updatedAt: d.updatedAt ?? '',
    description: d.description,
    projectId: d.projectId != null ? String(d.projectId) : undefined,
    projectKey: d.projectKey ?? undefined,
  };
}

export async function fetchScenarioSetIds(params: {
  taskType?: SimTaskType;
  name?: string;
  projectKey?: string;
  unassigned?: boolean;
}): Promise<number[]> {
  const data = await getData<number[]>('/scenario-sets/ids', {
    ...params,
    unassigned: params.unassigned ? true : undefined,
  });
  return data ?? [];
}

export async function fetchScenarioSets(params: {
  page: number;
  pageSize: number;
  taskType?: SimTaskType;
  name?: string;
  ids?: Array<string | number>;
  projectKey?: string;
  unassigned?: boolean;
}): Promise<PageResult<ScenarioSet>> {
  const data = await getData<PageResult<SceneSetDto>>('/scenario-sets', {
    page: params.page,
    pageSize: params.pageSize,
    taskType: params.taskType,
    name: params.name,
    ids: params.ids?.length ? params.ids.join(',') : undefined,
    projectKey: params.projectKey,
    unassigned: params.unassigned ? true : undefined,
  });
  return { ...data, records: data.records.map(toScenarioSet) };
}

export async function fetchScenarioSet(id: string): Promise<ScenarioSet> {
  const d = await getData<SceneSetDto>(`/scenario-sets/${id}`);
  return toScenarioSet(d);
}

export async function createScenarioSet(body: {
  taskType: SimTaskType;
  sceneName: string;
  description?: string;
  projectKey?: string;
}): Promise<ScenarioSet> {
  const d = await postData<SceneSetDto>('/scenario-sets', {
    taskType: body.taskType,
    sceneName: body.sceneName,
    description: body.description,
    bagIds: [],
    projectKey: body.projectKey,
  });
  return toScenarioSet(d);
}

export async function updateScenarioSet(
  id: string,
  body: {
    taskType: SimTaskType;
    sceneName: string;
    description?: string;
    bagIds: string[];
  },
): Promise<ScenarioSet> {
  const d = await postData<SceneSetDto>(`/scenario-sets/${id}`, {
    taskType: body.taskType,
    sceneName: body.sceneName,
    description: body.description,
    bagIds: body.bagIds.map(Number),
  });
  return toScenarioSet(d);
}

export async function deleteScenarioSet(id: string): Promise<void> {
  await postData<void>(`/scenario-sets/${id}/delete`);
}

export async function fetchScenarioSetBags(setId: string): Promise<ScenarioRecord[]> {
  const rows = await getData<BagDto[]>(`/scenario-sets/${setId}/bags`);
  return (rows ?? []).map(mapBagDtoToScenario);
}

export async function addBagToScenarioSet(setId: string, bagId: string): Promise<void> {
  await postData<void>(`/scenario-sets/${setId}/bags/${bagId}`);
}

/** Batch-add data_asset_library scenarios: sync into bag_library then link. */
export async function batchAddScenariosToSet(
  setId: string,
  scenarioIds: Array<string | number>,
): Promise<ScenarioSet> {
  const d = await postData<SceneSetDto>(`/scenario-sets/${setId}/batch-add-from-scenarios`, {
    scenarioIds: scenarioIds.map(Number),
  });
  return toScenarioSet(d);
}

export async function removeBagFromScenarioSet(setId: string, bagId: string): Promise<void> {
  await postData<void>(`/scenario-sets/${setId}/bags/${bagId}/delete`);
}

export async function removeBagsFromScenarioSet(setId: string, bagIds: string[]): Promise<void> {
  await postData<void>(`/scenario-sets/${setId}/batch-remove-bags`, {
    bagIds: bagIds.map(Number),
  });
}

export function importPingCodeBagsIntoScenarioSet(
  setId: string,
  pingCodeNos: string[],
): Promise<PingCodeImportResult> {
  return postData<PingCodeImportResult>(`/scenario-sets/${setId}/import-from-pingcode`, {
    pingCodeNos,
  });
}
