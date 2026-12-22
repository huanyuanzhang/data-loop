import { getData, postData } from './http';
import type { PreheatProgress } from './preheat';
import { mapBagDtoToScenario, type BagDto } from './scenario';
import type { PageResult } from './types';
import type { ScenarioRecord } from '../types';

export interface ScenarioLibrarySet {
  id: string;
  name: string;
  description?: string;
  sourceDatasetId?: number | null;
  bagIds: string[];
  sceneCount: number;
  createdAt?: string;
  updatedAt?: string;
  preheat?: PreheatProgress | null;
}

interface DataAssetSetDto {
  id: number;
  name: string;
  description?: string;
  sourceDatasetId?: number | null;
  bagIds?: number[];
  createdAt?: string;
  updatedAt?: string;
  preheat?: PreheatProgress | null;
}

function toSet(d: DataAssetSetDto): ScenarioLibrarySet {
  const bagIds = (d.bagIds ?? []).map(String);
  return {
    id: String(d.id),
    name: d.name,
    description: d.description,
    sourceDatasetId: d.sourceDatasetId,
    bagIds,
    sceneCount: bagIds.length,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    preheat: d.preheat ?? null,
  };
}

export async function fetchScenarioLibraries(params: {
  page: number;
  pageSize: number;
  name?: string;
}): Promise<PageResult<ScenarioLibrarySet>> {
  const data = await getData<PageResult<DataAssetSetDto>>('/scenario-libraries', params);
  return { ...data, records: data.records.map(toSet) };
}

export async function fetchScenarioLibrary(id: string): Promise<ScenarioLibrarySet> {
  const d = await getData<DataAssetSetDto>(`/scenario-libraries/${id}`);
  return toSet(d);
}

export async function createScenarioLibrary(body: {
  name: string;
  description?: string;
}): Promise<ScenarioLibrarySet> {
  const d = await postData<DataAssetSetDto>('/scenario-libraries', {
    name: body.name,
    description: body.description,
    bagIds: [],
  });
  return toSet(d);
}

export async function deleteScenarioLibrary(id: string): Promise<void> {
  await postData<void>(`/scenario-libraries/${id}/delete`);
}

export async function addBagToScenarioLibrary(setId: string, bagId: string): Promise<void> {
  await postData<void>(`/scenario-libraries/${setId}/bags/${bagId}`);
}

export async function removeBagFromScenarioLibrary(setId: string, bagId: string): Promise<void> {
  await postData<void>(`/scenario-libraries/${setId}/bags/${bagId}/delete`);
}

export async function fetchScenarioLibraryBags(
  setId: string,
  params: {
    page: number;
    pageSize: number;
    title?: string;
    label?: string;
    pingcode?: string;
    carId?: string;
    preheatStatus?: string;
    evalCmd?: string;
  },
): Promise<PageResult<ScenarioRecord>> {
  const data = await getData<PageResult<BagDto>>(`/scenario-libraries/${setId}/bags`, params);
  return {
    ...data,
    records: data.records.map(mapBagDtoToScenario),
  };
}

export async function removeBagsFromScenarioLibrary(
  setId: string,
  bagIds: Array<string | number>,
): Promise<void> {
  await postData<void>(`/scenario-libraries/${setId}/batch-remove-bags`, {
    bagIds: bagIds.map(Number),
  });
}
