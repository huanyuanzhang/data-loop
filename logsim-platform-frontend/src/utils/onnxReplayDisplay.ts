import type { ReplayCase, ReplayTask, TaskStatus, Verdict } from '../types/onnxReplay';

export type OnnxTone = 'queued' | 'running' | 'success' | 'danger' | 'muted' | 'warning';

export const ONNX_TASK_STATUS_META: Record<
  TaskStatus,
  { text: string; color: string; tone: OnnxTone }
> = {
  QUEUED: { text: '排队中', color: 'default', tone: 'queued' },
  RUNNING: { text: '运行中', color: 'processing', tone: 'running' },
  SUCCEEDED: { text: '执行成功', color: 'success', tone: 'success' },
  FAILED: { text: '执行失败', color: 'error', tone: 'danger' },
  CANCELLED: { text: '已取消', color: 'default', tone: 'muted' },
};

export const ONNX_VERDICT_META: Record<Verdict, { text: string; color: string; tone: OnnxTone }> = {
  FIXED: { text: '已修复', color: 'success', tone: 'success' },
  NOT_FIXED: { text: '未修复', color: 'error', tone: 'danger' },
  PARTIALLY_FIXED: { text: '部分修复', color: 'warning', tone: 'warning' },
  NEEDS_BOARD_VERIFICATION: { text: '需实车验证', color: 'processing', tone: 'running' },
};

export const ONNX_TERMINAL_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set([
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
]);

/** Task is fully archived when every case has been artifact-cleaned. */
export function isOnnxTaskArtifactsArchived(task: ReplayTask): boolean {
  const cases = task.cases ?? [];
  return cases.length > 0 && cases.every((item) => Boolean(item.artifactsArchivedAt));
}

export const ONNX_ARTIFACT_TYPE_META: Record<string, { label: string; tone: OnnxTone }> = {
  directory: { label: '目录', tone: 'muted' },
  mcap: { label: 'MCAP', tone: 'running' },
  video: { label: '视频', tone: 'warning' },
  image: { label: '图片', tone: 'success' },
  json: { label: 'JSON', tone: 'queued' },
  text: { label: '文本', tone: 'muted' },
  other: { label: '其他', tone: 'muted' },
};

function caseHasArtifacts(replayCase: ReplayCase): boolean {
  return (
    (replayCase.artifacts?.length ?? 0) > 0 ||
    Boolean(replayCase.mcapUri || replayCase.videoUri || replayCase.metricsUri)
  );
}

function caseIsSubmitted(replayCase: ReplayCase, hbmOnly = false): boolean {
  return hbmOnly
    ? Boolean(replayCase.hbmSimTaskId || replayCase.hbmStatus)
    : Boolean(replayCase.pipelineInstanceId || replayCase.executionId);
}

function caseIsTerminal(replayCase: ReplayCase, hbmOnly = false): boolean {
  if (hbmOnly) {
    return ['READY', 'SUCCEEDED', 'FAILED', 'CANCELLED'].includes(replayCase.hbmStatus || '');
  }
  const status = replayCase.status;
  return status === 'SUCCEEDED' || status === 'FAILED' || status === 'CANCELLED';
}

/** Completed / submitted / pending counts for serial-aware progress UI. */
export function deriveOnnxTaskCaseCounts(task: ReplayTask): {
  total: number;
  pending: number;
  submitted: number;
  completed: number;
  active: number;
  succeeded: number;
  failed: number;
  cancelled: number;
} {
  const cases = task.cases ?? [];
  const hbmOnly = task.runMode === 'HBM';
  let pending = 0;
  let submitted = 0;
  let completed = 0;
  let succeeded = 0;
  let failed = 0;
  let cancelled = 0;
  for (let index = 0; index < cases.length; index += 1) {
    const item = cases[index];
    if (!caseIsSubmitted(item, hbmOnly)) {
      pending += 1;
      continue;
    }
    submitted += 1;
    // Execution completion comes from the backend state machine only.
    if (caseIsTerminal(item, hbmOnly)) {
      completed += 1;
    }
    if (hbmOnly && item.hbmStatus === 'FAILED' || !hbmOnly && item.status === 'FAILED') {
      failed += 1;
    } else if (hbmOnly && item.hbmStatus === 'CANCELLED' || !hbmOnly && item.status === 'CANCELLED') {
      cancelled += 1;
    } else if (
      hbmOnly
        ? item.hbmStatus === 'READY' || item.hbmStatus === 'SUCCEEDED'
        : item.status === 'SUCCEEDED'
    ) {
      succeeded += 1;
    }
  }
  return {
    total: cases.length,
    pending,
    submitted,
    completed,
    active: Math.max(0, submitted - completed),
    succeeded,
    failed,
    cancelled,
  };
}

/**
 * Dual-tone bar for Ant Design Progress:
 * - {@code successPercent} = green (succeeded / total)
 * - {@code percent - successPercent} = strokeColor (failed+cancelled / total)
 * - remainder of the track = unfinished (pending/running) — must stay empty
 *
 * Do not reuse soft-running {@link deriveOnnxTaskProgress} as {@code percent} when
 * painting fail red: that inflated fill was previously shown as a long red bar
 * (e.g. "7成/1败" with ~95% red).
 */
export function deriveOnnxTaskProgressSplit(task: ReplayTask): {
  percent: number;
  successPercent: number;
  label: string;
} {
  const counts = deriveOnnxTaskCaseCounts(task);
  const softPercent = deriveOnnxTaskProgress(task);
  if (counts.total <= 0) {
    return { percent: softPercent, successPercent: 0, label: `${softPercent}%` };
  }
  const successPercent = Math.round((counts.succeeded / counts.total) * 100);
  const failPercent = Math.round(
    ((counts.failed + counts.cancelled) / counts.total) * 100,
  );
  const decided = counts.succeeded + counts.failed + counts.cancelled;
  if (decided > 0) {
    // Filled width = decided outcomes only; unfinished cases stay on the trail.
    const percent = Math.min(100, successPercent + failPercent);
    return {
      percent: Math.max(percent, successPercent),
      successPercent,
      label: `${counts.succeeded}成/${counts.failed}败`,
    };
  }
  const running = task.status === 'RUNNING' || task.status === 'QUEUED';
  if (task.serialExecution !== false && running) {
    return { percent: softPercent, successPercent: 0, label: `${counts.completed}/${counts.total}` };
  }
  if (task.status === 'RUNNING') return { percent: softPercent, successPercent: 0, label: '处理中' };
  if (task.status === 'QUEUED') return { percent: softPercent, successPercent: 0, label: '排队中' };
  return { percent: softPercent, successPercent: 0, label: `${softPercent}%` };
}

export function deriveOnnxTaskProgress(task: ReplayTask): number {
  if (task.status === 'SUCCEEDED') return 100;
  if (task.status === 'FAILED' || task.status === 'CANCELLED') return 100;

  const cases = task.cases ?? [];
  const hbmOnly = task.runMode === 'HBM';
  if (cases.length === 0) {
    if (task.status === 'QUEUED') return 8;
    return task.status === 'RUNNING' ? softRunningProgress(task.createdAt, 20) : 0;
  }

  // Serial (default): progress = finished cases + partial credit for the active one.
  if (task.serialExecution !== false) {
    let score = 0;
    for (const item of cases) {
      if (!caseIsSubmitted(item, hbmOnly)) {
        continue;
      }
      if (caseIsTerminal(item, hbmOnly)) {
        score += 1;
      } else {
        score += softRunningProgress(item.createdAt, 35) / 100;
      }
    }
    const pct = Math.round((score / cases.length) * 100);
    if (task.status === 'QUEUED' && pct === 0) return 5;
    return Math.min(task.status === 'RUNNING' ? 95 : 99, Math.max(pct, pct === 0 ? 5 : pct));
  }

  if (task.status === 'QUEUED') return 8;

  const submittedRatio =
    cases.filter((item) => caseIsSubmitted(item)).length / cases.length;
  const artifactRatio =
    cases.reduce((total, item) => {
      if (caseHasArtifacts(item)) return total + 1;
      const known = [item.mcapUri, item.videoUri, item.metricsUri].filter(Boolean).length;
      return total + known / 3;
    }, 0) / cases.length;

  const structural = Math.round(15 + submittedRatio * 35 + artifactRatio * 40);
  if (task.status === 'RUNNING') {
    return Math.min(95, Math.max(structural, softRunningProgress(task.createdAt, structural)));
  }
  return Math.min(100, structural);
}

/** Keep the bar moving while pipeline is still running and artifacts are sparse. */
function softRunningProgress(createdAt?: string, floor = 15): number {
  if (!createdAt) return floor;
  const start = Date.parse(createdAt);
  if (Number.isNaN(start)) return floor;
  const elapsedSec = Math.max(0, (Date.now() - start) / 1000);
  // ~1% / 12s, capped so it never looks finished before SUCCEEDED.
  const bumped = floor + Math.floor(elapsedSec / 12);
  return Math.min(90, Math.max(floor, bumped));
}

export function deriveOnnxCaseDisplay(
  taskStatus: TaskStatus,
  replayCase: ReplayCase,
): { text: string; color: string; tone: OnnxTone; progress: number; active: boolean } {
  const hasPipeline = caseIsSubmitted(replayCase);
  const hasArtifacts = caseHasArtifacts(replayCase);
  // Prefer per-case pipeline status synced from the instance.
  const caseStatus = replayCase.status ?? null;

  // Not submitted yet (serial queue / not started) — keep distinct from queued/running.
  if (!hasPipeline) {
    if (taskStatus === 'CANCELLED') {
      return { text: '已取消', color: 'default', tone: 'muted', progress: 0, active: false };
    }
    return { text: 'Pending', color: 'default', tone: 'muted', progress: 0, active: false };
  }

  if (caseStatus === 'FAILED') {
    return { text: '执行失败', color: 'error', tone: 'danger', progress: 100, active: false };
  }
  if (caseStatus === 'CANCELLED') {
    return { text: '已取消', color: 'default', tone: 'muted', progress: 100, active: false };
  }
  if (caseStatus === 'SUCCEEDED') {
    return { text: '执行成功', color: 'success', tone: 'success', progress: 100, active: false };
  }
  if (caseStatus === 'QUEUED') {
    return { text: '排队中', color: 'default', tone: 'queued', progress: 12, active: true };
  }
  if (caseStatus === 'RUNNING') {
    if (hasArtifacts) {
      return {
        text: '状态同步中',
        color: 'processing',
        tone: 'running',
        progress: 95,
        active: true,
      };
    }
    return {
      text: '执行中',
      color: 'processing',
      tone: 'running',
      progress: softRunningProgress(replayCase.createdAt, 40),
      active: true,
    };
  }

  // Fallback when case.status not yet synced: infer from task + artifacts.
  if (taskStatus === 'CANCELLED') {
    return { text: '已取消', color: 'default', tone: 'muted', progress: 100, active: false };
  }
  if (hasArtifacts) {
    return {
      text: '状态同步中',
      color: 'processing',
      tone: 'running',
      progress: 95,
      active: true,
    };
  }
  if (taskStatus === 'QUEUED') {
    return { text: '排队中', color: 'default', tone: 'queued', progress: 12, active: true };
  }
  return {
    text: '执行中',
    color: 'processing',
    tone: 'running',
    progress: softRunningProgress(replayCase.createdAt, 40),
    active: true,
  };
}

export function formatOnnxDuration(from?: string, to?: string): string {
  if (!from) return '-';
  const start = Date.parse(from);
  const end = to ? Date.parse(to) : Date.now();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return '-';
  const seconds = Math.floor((end - start) / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}
