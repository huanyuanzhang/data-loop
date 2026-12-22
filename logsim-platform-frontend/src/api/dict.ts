import { getData, postData } from './http';
import type { PageResult } from './types';
import type { DictItemConfig, DictTypeConfig } from '../types';

interface DictTypeDto {
  id: number;
  typeCode: string;
  name: string;
  description?: string;
  enabled: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

interface DictItemDto {
  id: number;
  typeCode: string;
  itemCode: string;
  label: string;
  description?: string;
  enabled: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

function toDictType(d: DictTypeDto): DictTypeConfig {
  return {
    id: String(d.id),
    typeCode: d.typeCode,
    name: d.name,
    description: d.description ?? '',
    enabled: d.enabled,
    sortOrder: d.sortOrder,
    createdAt: d.createdAt ?? '',
    updatedAt: d.updatedAt ?? '',
  };
}

function toDictItem(d: DictItemDto): DictItemConfig {
  return {
    id: String(d.id),
    typeCode: d.typeCode,
    itemCode: d.itemCode,
    label: d.label,
    description: d.description ?? '',
    enabled: d.enabled,
    sortOrder: d.sortOrder,
    createdAt: d.createdAt ?? '',
    updatedAt: d.updatedAt ?? '',
  };
}

export async function fetchDictTypes(params: {
  page: number;
  pageSize: number;
  keyword?: string;
  enabledOnly?: boolean;
}): Promise<PageResult<DictTypeConfig>> {
  const data = await getData<PageResult<DictTypeDto>>('/dicts', params);
  return { ...data, records: data.records.map(toDictType) };
}

export async function fetchEnabledDictTypes(): Promise<DictTypeConfig[]> {
  const data = await getData<DictTypeDto[]>('/dicts/enabled');
  return (data ?? []).map(toDictType);
}

export async function createDictType(body: {
  typeCode: string;
  name: string;
  description?: string;
  enabled?: boolean;
  sortOrder?: number;
}): Promise<DictTypeConfig> {
  const d = await postData<DictTypeDto>('/dicts', {
    typeCode: body.typeCode,
    name: body.name,
    description: body.description,
    enabled: body.enabled ?? true,
    sortOrder: body.sortOrder ?? 0,
  });
  return toDictType(d);
}

export async function updateDictType(
  id: string,
  body: {
    name: string;
    description?: string;
    enabled?: boolean;
    sortOrder?: number;
  },
): Promise<DictTypeConfig> {
  const d = await postData<DictTypeDto>(`/dicts/${id}`, {
    name: body.name,
    description: body.description,
    enabled: body.enabled ?? true,
    sortOrder: body.sortOrder ?? 0,
  });
  return toDictType(d);
}

export async function deleteDictType(id: string): Promise<void> {
  await postData<void>(`/dicts/${id}/delete`);
}

export async function fetchDictItems(params: {
  typeCode: string;
  page: number;
  pageSize: number;
  keyword?: string;
  enabledOnly?: boolean;
}): Promise<PageResult<DictItemConfig>> {
  const data = await getData<PageResult<DictItemDto>>(`/dicts/${params.typeCode}/items`, {
    page: params.page,
    pageSize: params.pageSize,
    keyword: params.keyword,
    enabledOnly: params.enabledOnly,
  });
  return { ...data, records: data.records.map(toDictItem) };
}

export async function fetchEnabledDictItems(typeCode: string): Promise<DictItemConfig[]> {
  const data = await getData<DictItemDto[]>(`/dicts/${typeCode}/items/enabled`);
  return (data ?? []).map(toDictItem);
}

export async function createDictItem(
  typeCode: string,
  body: {
    itemCode: string;
    label: string;
    description?: string;
    enabled?: boolean;
    sortOrder?: number;
  },
): Promise<DictItemConfig> {
  const d = await postData<DictItemDto>(`/dicts/${typeCode}/items`, {
    itemCode: body.itemCode,
    label: body.label,
    description: body.description,
    enabled: body.enabled ?? true,
    sortOrder: body.sortOrder ?? 0,
  });
  return toDictItem(d);
}

export async function updateDictItem(
  id: string,
  body: {
    itemCode: string;
    label: string;
    description?: string;
    enabled?: boolean;
    sortOrder?: number;
  },
): Promise<DictItemConfig> {
  const d = await postData<DictItemDto>(`/dicts/items/${id}`, {
    itemCode: body.itemCode,
    label: body.label,
    description: body.description,
    enabled: body.enabled ?? true,
    sortOrder: body.sortOrder ?? 0,
  });
  return toDictItem(d);
}

export async function deleteDictItem(id: string): Promise<void> {
  await postData<void>(`/dicts/items/${id}/delete`);
}
