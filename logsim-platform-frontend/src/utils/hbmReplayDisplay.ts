import type { HbmBoardProgress, ReplayCase, ReplayTask } from '../types/onnxReplay';

/** Shared-DB saveLocation mkdir noise must not lock the page on FAILED. */
const FALSE_FAIL_HOLD_MS = 45_000;

const IN_FLIGHT_SIM = new Set(['PENDING', 'PREFETCHING', 'RUNNING', 'UPLOADING_SIM']);

export interface HbmFalseFailGate {
  failedSinceMs: number | null;
}

export function createHbmFalseFailGate(): HbmFalseFailGate {
  return { failedSinceMs: null };
}

export function isSaveLocationNoise(...texts: Array<string | null | undefined>): boolean {
  return texts.some((text) => Boolean(text && text.includes('saveLocation')));
}

function caseLooksInFlight(item: ReplayCase): boolean {
  const sim = item.hbmBoard?.simStatus;
  if (sim && IN_FLIGHT_SIM.has(sim)) {
    return true;
  }
  if (item.hbmStatus === 'RUNNING' || item.hbmStatus === 'PENDING' || item.hbmStatus === 'WAITING') {
    return true;
  }
  return false;
}

export function mergeBoardProgress(
  task: ReplayTask,
  boardProgress?: HbmBoardProgress[] | null,
): ReplayTask {
  const byCase = new Map((boardProgress ?? []).map((item) => [item.caseId, item]));
  if (byCase.size === 0) {
    return task;
  }
  return {
    ...task,
    cases: (task.cases ?? []).map((item) => ({
      ...item,
      hbmBoard: byCase.get(item.id) ?? item.hbmBoard,
    })),
  };
}

function compareLaneInFlight(status?: string | null): boolean {
  return status === 'PENDING' || status === 'RUNNING' || status === 'WAITING' || status === 'SUBMITTED';
}

export function shouldKeepPollingCompare(task: ReplayTask | undefined): boolean {
  if (!task) {
    return false;
  }
  if (task.status === 'QUEUED' || task.status === 'RUNNING') {
    return true;
  }
  if (!task.enableCompareEval && task.runMode !== 'COMPARE') {
    return false;
  }
  return (task.cases ?? []).some(
    (item) =>
      compareLaneInFlight(item.onnxNormalizeStatus) ||
      compareLaneInFlight(item.hbmStatus) ||
      compareLaneInFlight(item.evalStatus) ||
      caseLooksInFlight(item),
  );
}

export function shouldKeepPollingHbm(task: ReplayTask | undefined): boolean {
  if (!task) {
    return false;
  }
  if (task.status === 'SUCCEEDED' || task.status === 'CANCELLED') {
    return false;
  }
  if (task.status === 'QUEUED' || task.status === 'RUNNING') {
    return true;
  }
  return (task.cases ?? []).some(caseLooksInFlight);
}

function presentCase(item: ReplayCase): ReplayCase {
  const sim = item.hbmBoard?.simStatus;
  const saveLocationFail =
    item.hbmStatus === 'FAILED' &&
    (sim === 'FAILED' || sim === 'POST_FAILED' || !sim) &&
    !item.hbmBoard?.resultBosUri;
  if (!saveLocationFail && item.status !== 'FAILED') {
    return item;
  }
  const nextSim = IN_FLIGHT_SIM.has(sim ?? '') ? sim : 'PREFETCHING';
  return {
    ...item,
    status: item.status === 'FAILED' ? 'RUNNING' : item.status,
    hbmStatus: item.hbmStatus === 'FAILED' ? 'RUNNING' : item.hbmStatus,
    hbmBoard: item.hbmBoard
      ? {
          ...item.hbmBoard,
          simStatus: nextSim,
          prefetchStep: item.hbmBoard.prefetchStep ?? 'UDF',
          progressPercent:
            item.hbmBoard.progressPercent >= 100 ? 25 : item.hbmBoard.progressPercent,
        }
      : item.hbmBoard,
  };
}

export function boardProgressPercent(record: ReplayCase): number {
  if (typeof record.hbmBoard?.progressPercent === 'number') {
    return record.hbmBoard.progressPercent;
  }
  if (record.hbmStatus === 'READY' || record.hbmStatus === 'SUCCEEDED') {
    return 100;
  }
  return 0;
}

export function deriveHbmTaskCounts(task: ReplayTask) {
  const cases = task.cases ?? [];
  let ready = 0;
  let failed = 0;
  let cancelled = 0;
  let running = 0;
  for (const item of cases) {
    if (item.hbmStatus === 'READY' || item.hbmStatus === 'SUCCEEDED') {
      ready += 1;
    } else if (item.hbmStatus === 'FAILED') {
      failed += 1;
    } else if (item.hbmStatus === 'CANCELLED') {
      cancelled += 1;
    } else if (item.hbmStatus === 'RUNNING' || item.hbmStatus === 'SUBMITTED') {
      running += 1;
    }
  }
  return {
    total: cases.length,
    ready,
    failed,
    cancelled,
    running,
    pending: Math.max(0, cases.length - ready - failed - cancelled - running),
  };
}

export function deriveHbmTaskProgressSplit(task: ReplayTask): {
  percent: number;
  successPercent: number;
  label: string;
} {
  const counts = deriveHbmTaskCounts(task);
  if (counts.total <= 0) {
    return { percent: 0, successPercent: 0, label: '0%' };
  }
  const boardAvg = Math.round(
    (task.cases ?? []).reduce((sum, item) => sum + boardProgressPercent(item), 0) / counts.total,
  );
  const successPercent = Math.round((counts.ready / counts.total) * 100);
  const failPercent = Math.round(((counts.failed + counts.cancelled) / counts.total) * 100);
  const decided = counts.ready + counts.failed + counts.cancelled;
  if (decided > 0) {
    return {
      percent: Math.min(100, Math.max(successPercent + failPercent, boardAvg)),
      successPercent,
      label: `${counts.ready}成/${counts.failed}败`,
    };
  }
  if (task.status === 'QUEUED') {
    return { percent: Math.max(boardAvg, 8), successPercent: 0, label: '排队中' };
  }
  if (task.status === 'RUNNING') {
    return { percent: Math.max(boardAvg, 8), successPercent: 0, label: `${boardAvg}%` };
  }
  return { percent: boardAvg, successPercent: 0, label: `${boardAvg}%` };
}

export function fileNameFromUri(uri?: string | null): string {
  if (!uri) {
    return '';
  }
  const cleaned = uri.split('?')[0].replace(/\/+$/, '');
  const name = cleaned.split('/').pop();
  return name && name.length > 0 ? name : cleaned;
}

export function presentHbmTask(raw: ReplayTask, gate: HbmFalseFailGate): ReplayTask {
  if (raw.status !== 'FAILED' && !(raw.cases ?? []).some((item) => item.hbmStatus === 'FAILED')) {
    gate.failedSinceMs = null;
    return raw;
  }
  if ((raw.cases ?? []).some(caseLooksInFlight)) {
    gate.failedSinceMs = null;
    return {
      ...raw,
      status: raw.status === 'FAILED' ? 'RUNNING' : raw.status,
      cases: (raw.cases ?? []).map(presentCase),
    };
  }
  if (gate.failedSinceMs == null) {
    gate.failedSinceMs = Date.now();
  }
  if (Date.now() - gate.failedSinceMs < FALSE_FAIL_HOLD_MS) {
    return {
      ...raw,
      status: raw.status === 'FAILED' ? 'RUNNING' : raw.status,
      cases: (raw.cases ?? []).map(presentCase),
    };
  }
  return raw;
}
