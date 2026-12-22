import { getData, postData } from './http';
import type { PageResult } from './types';
import type { RecordTypeConfig } from '../types';

interface RecordTypeDto {
  id: number;
  typeCode: string;
  label: string;
  description?: string;
  enabled: boolean;
  sortOrder: number;
  createdAt?: string;
  updatedAt?: string;
}

function toRecordType(d: RecordTypeDto): RecordTypeConfig {
  return {
    id: String(d.id),
    typeCode: d.typeCode,
    label: d.label,
    description: d.description ?? '',
    enabled: d.enabled,
    sortOrder: d.sortOrder,
    createdAt: d.createdAt ?? '',
    updatedAt: d.updatedAt ?? '',
  };
}

export async function fetchRecordTypes(params: {
  page: number;
  pageSize: number;
  enabledOnly?: boolean;
}): Promise<PageResult<RecordTypeConfig>> {
  const data = await getData<PageResult<RecordTypeDto>>('/record-types', params);
  return { ...data, records: data.records.map(toRecordType) };
}

export async function fetchEnabledRecordTypes(): Promise<RecordTypeConfig[]> {
  const data = await getData<RecordTypeDto[]>('/record-types/enabled');
  return data.map(toRecordType);
}

export async function createRecordType(body: {
  typeCode: string;
  label: string;
  description?: string;
  enabled?: boolean;
  sortOrder?: number;
}): Promise<RecordTypeConfig> {
  const d = await postData<RecordTypeDto>('/record-types', {
    typeCode: body.typeCode,
    label: body.label,
    description: body.description,
    enabled: body.enabled ?? true,
    sortOrder: body.sortOrder ?? 0,
  });
  return toRecordType(d);
}

export async function updateRecordType(
  id: string,
  body: {
    typeCode: string;
    label: string;
    description?: string;
    enabled?: boolean;
    sortOrder?: number;
  },
): Promise<RecordTypeConfig> {
  const d = await postData<RecordTypeDto>(`/record-types/${id}`, {
    typeCode: body.typeCode,
    label: body.label,
    description: body.description,
    enabled: body.enabled ?? true,
    sortOrder: body.sortOrder ?? 0,
  });
  return toRecordType(d);
}

export async function deleteRecordType(id: string): Promise<void> {
  await postData<void>(`/record-types/${id}/delete`);
}
