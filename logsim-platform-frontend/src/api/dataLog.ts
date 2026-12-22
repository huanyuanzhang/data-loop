import { getData } from './http';
import type { PageResult } from './types';
import type { LogRecord } from '../types';

interface DataLogDto {
  id: number;
  scenarioId: number;
  name: string;
  size: string;
  duration: string;
  sensors: string;
  collectedAt: string;
  ingestStatus: string;
  carId?: string;
  filePath?: string;
  bosUrl?: string;
  url?: string;
  pingcodeNumber?: string;
  bugDetail?: string;
}

function toLogRecord(d: DataLogDto): LogRecord {
  return {
    id: String(d.id),
    name: d.name,
    size: d.size,
    duration: d.duration,
    sensors: d.sensors,
    collectedAt: d.collectedAt,
    ingestStatus: d.ingestStatus,
    scenarioId: String(d.scenarioId),
    carId: d.carId,
    filePath: d.filePath,
    bosUrl: d.bosUrl,
    url: d.url,
    pingcodeNumber: d.pingcodeNumber,
    bugDetail: d.bugDetail,
  };
}

export async function fetchDataLogs(params: {
  page: number;
  pageSize: number;
  name?: string;
  sensor?: string;
  scenarioId?: string;
}): Promise<PageResult<LogRecord>> {
  const data = await getData<PageResult<DataLogDto>>('/data/logs', {
    page: params.page,
    pageSize: params.pageSize,
    name: params.name,
    sensor: params.sensor,
    scenarioId: params.scenarioId,
  });
  return {
    ...data,
    records: data.records.map(toLogRecord),
  };
}

export async function fetchDataLog(id: string): Promise<LogRecord> {
  const d = await getData<DataLogDto>(`/data/logs/${id}`);
  return toLogRecord(d);
}
