import { getData } from './http';
import type { PageResult } from './types';
import type { EvalReportRecord, SimStatus } from '../types';
import type { TaskEvalSummary } from '../utils/checkerResult';

interface EvalReportDto {
  id: number;
  taskId: number;
  caseId: number;
  bagName: string;
  status: SimStatus;
  result?: string;
  checkerResult?: string;
  saveLocation?: string;
  createdAt?: string;
}

function toEvalReport(d: EvalReportDto, sceneName?: string): EvalReportRecord {
  let passed = d.result === 'PASS';
  if (!d.result && d.status === 'SUCCEEDED') {
    passed = true;
  }
  if (d.result === 'FAIL' || d.status === 'FAILED') {
    passed = false;
  }
  return {
    id: String(d.id),
    taskId: String(d.taskId),
    caseId: d.caseId,
    dataId: d.bagName,
    bagName: d.bagName,
    sceneName,
    jobName: `任务 #${d.taskId}`,
    status: d.status,
    result: d.result ?? '-',
    passed,
    checkerResult: d.checkerResult ?? '',
    createdAt: d.createdAt ?? '',
  };
}

export interface EvalRegressionSummary {
  caseId: number;
  taskId: number;
  status: SimStatus;
  result?: string;
  checkerResult?: string;
  saveLocation?: string;
}

export async function fetchEvalReports(params: {
  page: number;
  pageSize: number;
}): Promise<PageResult<EvalReportRecord>> {
  const data = await getData<PageResult<EvalReportDto>>('/eval/reports', params);
  return { ...data, records: data.records.map((item) => toEvalReport(item)) };
}

export async function fetchEvalReport(id: string): Promise<EvalReportRecord> {
  const data = await getData<EvalReportDto>(`/eval/reports/${id}`);
  return toEvalReport(data);
}

export async function fetchEvalRegression(id: string): Promise<EvalRegressionSummary> {
  return getData<EvalRegressionSummary>(`/eval/reports/${id}/regression`);
}

export async function fetchTaskEvalSummary(taskId: string): Promise<TaskEvalSummary> {
  const data = await getData<{
    taskId: number;
    taskName: string;
    taskType: string;
    totalCases: number;
    evaluatedCases: number;
    passedCases: number;
    failedCases: number;
    checkerPassRate: number;
    checkerColumns: TaskEvalSummary['checkerColumns'];
    cases: Array<{
      instanceId: number;
      caseId: number;
      dataId?: string;
      bagName: string;
      status: string;
      result?: string | null;
      perCase: Record<string, 'pass' | 'fail' | 'pending'>;
      checkerDetail: Record<string, { msg: string; data: unknown }>;
    }>;
  }>(`/eval/reports/tasks/${taskId}`);

  return {
    taskId: String(data.taskId),
    taskName: data.taskName,
    taskType: data.taskType,
    totalCases: data.totalCases,
    evaluatedCases: data.evaluatedCases,
    passedCases: data.passedCases,
    failedCases: data.failedCases,
    checkerPassRate: data.checkerPassRate,
    checkerColumns: data.checkerColumns ?? [],
    cases: (data.cases ?? []).map((row) => ({
      instanceId: String(row.instanceId),
      caseId: row.caseId,
      dataId: row.dataId ?? row.bagName,
      status: row.status,
      result: row.result,
      perCase: row.perCase ?? {},
      checkerDetail: row.checkerDetail ?? {},
    })),
  };
}
