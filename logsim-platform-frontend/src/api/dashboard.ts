import { getData } from './http';
import type { DashboardRun, SimStatus } from '../types';
import { fetchSimJobs } from './sim';

export interface DashboardSummary {
  totalJobs: number;
  pendingJobs: number;
  runningJobs: number;
  evaluatingJobs: number;
  succeededJobs: number;
  failedJobs: number;
  totalCases: number;
  succeededCases: number;
  failedCases: number;
  totalBoards: number;
  idleBoards: number;
  busyBoards: number;
  offlineBoards: number;
  maintenanceBoards: number;
  algoVersions: number;
  totalDistanceKm: number;
  totalDurationHours: number;
  totalScenes: number;
}

export interface DashboardTrendPoint {
  date: string;
  perception: number;
  control: number;
  prediction: number;
}

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  const data = await getData<Partial<DashboardSummary>>('/dashboard/summary');
  return {
    totalJobs: data.totalJobs ?? 0,
    pendingJobs: data.pendingJobs ?? 0,
    runningJobs: data.runningJobs ?? 0,
    evaluatingJobs: data.evaluatingJobs ?? 0,
    succeededJobs: data.succeededJobs ?? 0,
    failedJobs: data.failedJobs ?? 0,
    totalCases: data.totalCases ?? 0,
    succeededCases: data.succeededCases ?? 0,
    failedCases: data.failedCases ?? 0,
    totalBoards: data.totalBoards ?? 0,
    idleBoards: data.idleBoards ?? 0,
    busyBoards: data.busyBoards ?? 0,
    offlineBoards: data.offlineBoards ?? 0,
    maintenanceBoards: data.maintenanceBoards ?? 0,
    algoVersions: data.algoVersions ?? 0,
    totalDistanceKm: data.totalDistanceKm ?? 0,
    totalDurationHours: data.totalDurationHours ?? 0,
    totalScenes: data.totalScenes ?? data.totalCases ?? 0,
  };
}

export async function fetchDashboardTrends(params?: {
  startDate?: string;
  endDate?: string;
  days?: number;
}): Promise<DashboardTrendPoint[]> {
  const raw = await getData<Array<Partial<DashboardTrendPoint>>>('/dashboard/trends', params);
  return (raw ?? []).map((point) => ({
    date: point.date ?? '',
    perception: Number(point.perception ?? 0),
    control: Number(point.control ?? 0),
    prediction: Number(point.prediction ?? 0),
  }));
}

export async function fetchRecentRuns(): Promise<DashboardRun[]> {
  const page = await fetchSimJobs({ page: 1, pageSize: 8 });
  return page.records.map((r) => ({
    id: r.id,
    jobName: r.name,
    status: r.status as SimStatus,
    startedAt: r.createdAt,
    taskType: r.taskType,
    projectKey: r.projectKey,
  }));
}
