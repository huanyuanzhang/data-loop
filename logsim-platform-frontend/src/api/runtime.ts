import http, { getData, postData } from './http';
import type { ApiResponse } from './types';
import type {
  Board,
  BoardExecResult,
  BoardExecuteRequest,
  BoardHealthView,
  BoardStatus,
  BoardSysinfo,
  SimCaseSummary,
} from '../types';

export interface BoardProvisionRequest {
  boardId?: string;
  masterIp: string;
  slaveIp?: string;
  rosDomainId?: number;
  agentPort?: number;
  platformUrl?: string;
}

export interface BoardProvisionStep {
  name: string;
  ok: boolean;
  detail: string;
  durationMs: number;
}

export interface BoardProvisionResult {
  ok: boolean;
  reachable: boolean;
  board: Board;
  steps: BoardProvisionStep[];
  message?: string;
}

export async function fetchBoards(): Promise<Board[]> {
  return getData<Board[]>('/runtime/boards');
}

export async function fetchBoard(boardId: string): Promise<Board> {
  return getData<Board>(`/runtime/boards/${encodeURIComponent(boardId)}`);
}

export async function probeBoardHealth(boardId: string): Promise<BoardHealthView> {
  return getData<BoardHealthView>(`/runtime/boards/${encodeURIComponent(boardId)}/health`);
}

export async function setBoardMaintenance(boardId: string): Promise<Board> {
  return postData<Board>(`/runtime/boards/${encodeURIComponent(boardId)}/maintenance`);
}

export async function resumeBoard(boardId: string): Promise<Board> {
  return postData<Board>(`/runtime/boards/${encodeURIComponent(boardId)}/resume`);
}

export async function cancelBoardJob(boardId: string): Promise<Board> {
  return postData<Board>(`/runtime/boards/${encodeURIComponent(boardId)}/cancel`);
}

export async function executeBoardJob(boardId: string, body: BoardExecuteRequest): Promise<Board> {
  return postData<Board>(`/runtime/boards/${encodeURIComponent(boardId)}/execute`, body);
}

export async function fetchBoardCases(boardId: string, limit = 20): Promise<SimCaseSummary[]> {
  return getData<SimCaseSummary[]>(`/runtime/boards/${encodeURIComponent(boardId)}/cases`, { limit });
}

export async function fetchBoardSysinfo(boardId: string): Promise<BoardSysinfo> {
  return getData<BoardSysinfo>(`/runtime/boards/${encodeURIComponent(boardId)}/sysinfo`);
}

export async function fetchBoardAlgoStatus(boardId: string): Promise<{
  active_algo_version_id?: number | null;
  active_name?: string | null;
  active_package_file_name?: string | null;
  active_sha256?: string | null;
  mode?: string;
  is_symlink?: boolean;
  active_path?: string;
  active_resolved?: string;
  versions_root?: string;
  installed?: Array<{
    id?: string | number;
    name?: string;
    sha256?: string;
    package_file_name?: string;
    installed_at?: number;
  }>;
  error?: string;
}> {
  return getData(`/runtime/boards/${encodeURIComponent(boardId)}/algo/status`);
}

export async function provisionBoard(body: BoardProvisionRequest): Promise<BoardProvisionResult> {
  const { data } = await http.post<ApiResponse<BoardProvisionResult>>(
    '/runtime/boards/provision',
    body,
    { timeout: 5 * 60 * 1000 },
  );
  return data.data;
}

export async function bootstrapBoard(boardId: string): Promise<BoardProvisionResult> {
  const { data } = await http.post<ApiResponse<BoardProvisionResult>>(
    `/runtime/boards/${encodeURIComponent(boardId)}/bootstrap`,
    {},
    { timeout: 5 * 60 * 1000 },
  );
  return data.data;
}

export async function deleteBoard(boardId: string): Promise<void> {
  await postData<void>(`/runtime/boards/${encodeURIComponent(boardId)}/delete`);
}

export async function execBoardCommand(
  boardId: string,
  command: string,
  timeoutSec = 15,
): Promise<BoardExecResult> {
  return postData<BoardExecResult>(`/runtime/boards/${encodeURIComponent(boardId)}/exec`, {
    command,
    timeoutSec,
  });
}

export interface SchedulerCaseRef {
  casePk: number;
  taskId: number;
  taskName: string;
  taskType?: string | null;
  caseId: number;
  status: string;
  bagName?: string | null;
  projectKey?: string | null;
}

export interface SchedulerBoardLane {
  boardId: string;
  masterIp: string;
  status: BoardStatus | string;
  currentTaskId?: number | null;
  currentCaseId?: number | null;
  heartbeatAt?: string | null;
  activeCase?: SchedulerCaseRef | null;
  queuedCases: SchedulerCaseRef[];
  recentCases: SchedulerCaseRef[];
}

export interface SchedulerSnapshot {
  boards: SchedulerBoardLane[];
  orchestrator: {
    probed?: boolean;
    reachable: boolean;
    maxParallelBoards?: number | null;
    detail?: string | null;
  };
  generatedAt: string;
}

export async function fetchSchedulerSnapshot(): Promise<SchedulerSnapshot> {
  return getData<SchedulerSnapshot>('/runtime/scheduler');
}

export function summarizeBoardStatuses(boards: Board[]): Record<BoardStatus | 'TOTAL', number> {
  const summary: Record<BoardStatus | 'TOTAL', number> = {
    TOTAL: boards.length,
    IDLE: 0,
    BUSY: 0,
    OFFLINE: 0,
    MAINTENANCE: 0,
  };
  for (const board of boards) {
    if (summary[board.status] !== undefined) {
      summary[board.status] += 1;
    }
  }
  return summary;
}
