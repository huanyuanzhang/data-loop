import { getData } from './http';

export interface StorageConsoleLink {
  name: string;
  url: string;
  description?: string;
}

export interface StorageNodeStatus {
  publicUrl: string;
  internalUrl?: string;
  dataCenter?: string;
  rack?: string;
  volumes: number;
  volumeMax: number;
  diskTotalBytes: number;
  diskUsedBytes: number;
  diskFreeBytes: number;
  objectBytes: number;
  fileCount: number;
}

export interface StorageClusterSnapshot {
  reachable: boolean;
  health: 'HEALTHY' | 'DEGRADED' | 'OFFLINE' | string;
  version?: string | null;
  endpoint?: string | null;
  masterUrl?: string | null;
  diskTotalBytes: number;
  diskUsedBytes: number;
  diskFreeBytes: number;
  objectBytes: number;
  fileCount: number;
  volumeUsed: number;
  volumeMax: number;
  volumeFree: number;
  nodes: StorageNodeStatus[];
  consoles: StorageConsoleLink[];
  error?: string | null;
}

export function fetchStorageStatus(): Promise<StorageClusterSnapshot> {
  return getData<StorageClusterSnapshot>('/storage/status');
}

export function formatStorageBytes(bytes?: number | null): string {
  if (bytes == null || bytes < 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB', 'PB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 1 : 2)} ${units[unit]}`;
}

export function diskUsedPercent(used: number, total: number): number {
  if (!total) return 0;
  return Math.min(100, Math.round((used / total) * 1000) / 10);
}
