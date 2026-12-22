import { getData, postData } from './http';

export type PreheatJobStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'SKIPPED'
  | 'CANCELLED'
  | 'PARTIAL'
  | 'READY';

export interface PreheatProgress {
  jobId: number;
  trigger?: string;
  scopeType?: string;
  scopeRef?: string;
  status: PreheatJobStatus | string;
  total: number;
  done: number;
  failed: number;
  skipped: number;
  bytesCopied: number;
  percent: number;
  error?: string | null;
  createdAt?: string;
  updatedAt?: string;
  finishedAt?: string | null;
}

export function isPreheatActive(status?: string | null): boolean {
  return status === 'PENDING' || status === 'RUNNING';
}

export function formatPreheatBytes(bytes?: number | null): string {
  if (bytes == null || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

export async function fetchLatestPreheat(params: {
  librarySetId?: number;
  datasetId?: number;
}): Promise<PreheatProgress | null> {
  return getData<PreheatProgress | null>('/preheat/jobs/latest', params);
}

export async function submitLibraryPreheat(librarySetId: number): Promise<{ jobId: number }> {
  return postData<{ jobId: number }>('/preheat', { librarySetId });
}
