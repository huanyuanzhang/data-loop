import type { SimJobCase, SimJobPassRate, SimJobProgress, SimStatus } from '../types';

const TERMINAL_STATUSES: SimStatus[] = ['SUCCEEDED', 'FAILED', 'POST_FAILED', 'CANCELED'];

export type ParallelLaneStatus = 'pending' | 'active' | 'done' | 'failed' | 'skipped';

export interface CasePipelineView {
  /** 0 排队 / 1 仿真 / 2 并行后处理 / 3 完成 */
  stepIndex: number;
  /** Headline label for the current stage */
  stepLabel: string;
  percent: number;
  /** Parsed failure message (if any) */
  failReason: string | null;
  /** Which main step the failure belongs to (null when not failed) */
  failStepIndex: number | null;
  parallel: {
    eval: ParallelLaneStatus;
    viz: ParallelLaneStatus;
  };
}

export function computeJobProgress(cases: SimJobCase[] = []): SimJobProgress {
  const total = cases.length;
  const succeeded = cases.filter(
    (item) => item.status === 'SUCCEEDED' && (item.result ?? '').toUpperCase() !== 'FAIL',
  ).length;
  const failed = cases.filter(
    (item) =>
      item.status === 'FAILED' ||
      item.status === 'POST_FAILED' ||
      (item.status === 'SUCCEEDED' && (item.result ?? '').toUpperCase() === 'FAIL'),
  ).length;
  const running = cases.filter((item) => item.status === 'RUNNING').length;
  const pending = cases.filter((item) => item.status === 'PENDING').length;
  const finished = cases.filter((item) => TERMINAL_STATUSES.includes(item.status)).length;
  const percent = total === 0 ? 0 : Math.round((finished / total) * 100);

  return { total, finished, succeeded, failed, running, pending, percent };
}

export function computeJobPassRate(cases: SimJobCase[] = []): SimJobPassRate {
  const evaluated = cases.filter((item) => {
    const result = (item.result ?? '').toUpperCase();
    return result === 'PASS' || result === 'FAIL';
  });
  const passed = evaluated.filter((item) => (item.result ?? '').toUpperCase() === 'PASS').length;
  const percent = evaluated.length === 0 ? 0 : Math.round((passed / evaluated.length) * 100);
  return { passed, evaluated: evaluated.length, percent };
}

/**
 * Pipeline: 排队 → 仿真 → (评测 ‖ 转可视化) → 完成
 */
export function getCasePipelineView(
  record: Pick<
    SimJobCase,
    'status' | 'result' | 'checkerResult' | 'pipelineInstanceId' | 'resultBosUri'
  >,
  opts?: { hasMcap?: boolean; hasPipeline?: boolean },
): CasePipelineView {
  const hasChecker = hasMeaningfulChecker(record.checkerResult);
  const hasErrorChecker = hasErrorOnlyChecker(record.checkerResult);
  const hasMcap = Boolean(opts?.hasMcap);
  const hasPipeline = Boolean(opts?.hasPipeline ?? record.pipelineInstanceId);
  const hasBos = Boolean(record.resultBosUri);
  const failReason = extractFailReason(record.checkerResult);
  const failStepIndex =
    record.status === 'FAILED' || record.status === 'POST_FAILED' || record.status === 'CANCELED'
      ? inferFailStepIndex(failReason, {
          hasBos,
          hasChecker,
          hasPipeline,
          hasErrorChecker,
        })
      : null;

  const evalLane = resolveEvalLane(record, { hasChecker, hasErrorChecker, hasBos });
  const vizLane = resolveVizLane(record, { hasBos, hasPipeline, hasMcap });

  if (record.status === 'PENDING') {
    return baseView(0, '排队', null, null, evalLane, vizLane);
  }

  if (record.status === 'PREFETCHING') {
    return baseView(0, '预取中', null, null, evalLane, vizLane);
  }

  if (record.status === 'RUNNING') {
    // Still on board / waiting report — not yet in parallel post stage.
    return baseView(1, '仿真', null, null, evalLane, vizLane);
  }

  if (record.status === 'UPLOADING_SIM') {
    return baseView(1, '上传仿真结果', null, null, evalLane, vizLane);
  }

  if (record.status === 'VIZ_CONVERT' || record.status === 'UPLOADING_EVAL') {
    return baseView(2, record.status === 'VIZ_CONVERT' ? '转可视化' : '上传评测结果', null, null, evalLane, vizLane);
  }

  if (record.status === 'FAILED' || record.status === 'POST_FAILED' || record.status === 'CANCELED') {
    const step = failStepIndex ?? 1;
    const label =
      step <= 0
        ? '排队失败'
        : step === 1
          ? '仿真失败'
          : step === 2
            ? postProcessFailLabel(evalLane, vizLane)
            : '失败';
    return baseView(step, label, failReason, step, evalLane, vizLane);
  }

  if (record.status === 'EVALUATING') {
    return baseView(2, '评测 ‖ 转可视化', null, null, evalLane, vizLane);
  }

  // SUCCEEDED is "post-sim finished". Eval/viz lanes may still be failed or in flight.
  if (record.status === 'SUCCEEDED') {
    if (evalLane === 'failed' || vizLane === 'failed') {
      return baseView(2, postProcessFailLabel(evalLane, vizLane), failReason, 2, evalLane, vizLane);
    }
    if (evalLane === 'active' || vizLane === 'active') {
      return baseView(2, parallelHeadline(evalLane, vizLane), null, null, evalLane, vizLane);
    }
    return baseView(3, '完成', null, null, evalLane, vizLane);
  }

  if (evalLane === 'done' && (vizLane === 'done' || vizLane === 'skipped')) {
    return baseView(3, '完成', null, null, evalLane, vizLane);
  }

  if (evalLane === 'skipped' && vizLane === 'skipped') {
    return baseView(3, '完成', null, null, evalLane, vizLane);
  }

  if (hasBos || hasPipeline || hasChecker) {
    return baseView(2, parallelHeadline(evalLane, vizLane), null, null, evalLane, vizLane);
  }

  return baseView(3, '完成', null, null, evalLane, vizLane);
}

/** @deprecated prefer getCasePipelineView */
export function getCaseStepIndex(
  record: Pick<SimJobCase, 'status' | 'checkerResult' | 'pipelineInstanceId' | 'resultBosUri'>,
  opts?: { hasMcap?: boolean },
): number {
  return getCasePipelineView(record, opts).stepIndex;
}

export const CASE_PIPELINE_STEPS = ['排队', '仿真', '评测/转可视化', '完成'];

export function parallelLaneLabel(status: ParallelLaneStatus): string {
  switch (status) {
    case 'pending':
      return '等待';
    case 'active':
      return '进行中';
    case 'done':
      return '完成';
    case 'failed':
      return '失败';
    case 'skipped':
      return '跳过';
    default:
      return status;
  }
}

function baseView(
  stepIndex: number,
  stepLabel: string,
  failReason: string | null,
  failStepIndex: number | null,
  evalLane: ParallelLaneStatus,
  vizLane: ParallelLaneStatus,
): CasePipelineView {
  const percent = Math.round(((stepIndex + 1) / CASE_PIPELINE_STEPS.length) * 100);
  return {
    stepIndex,
    stepLabel,
    percent,
    failReason,
    failStepIndex,
    parallel: { eval: evalLane, viz: vizLane },
  };
}

function postProcessFailLabel(evalLane: ParallelLaneStatus, vizLane: ParallelLaneStatus): string {
  if (vizLane === 'done' && evalLane !== 'done') {
    return '评测失败';
  }
  if (evalLane === 'done' && vizLane !== 'done') {
    return '转可视化失败';
  }
  return '评测/转可视化失败';
}

function parallelHeadline(evalLane: ParallelLaneStatus, vizLane: ParallelLaneStatus): string {
  const evalText = `评测${parallelLaneLabel(evalLane)}`;
  const vizText = `转可视化${parallelLaneLabel(vizLane)}`;
  return `${evalText} ‖ ${vizText}`;
}

function resolveEvalLane(
  record: Pick<SimJobCase, 'status' | 'checkerResult' | 'resultBosUri'>,
  ctx: { hasChecker: boolean; hasErrorChecker: boolean; hasBos: boolean },
): ParallelLaneStatus {
  if (ctx.hasErrorChecker) {
    if (isSimTransportError(extractFailReason(record.checkerResult))) return 'skipped';
    return 'failed';
  }
  if (ctx.hasChecker) return 'done';
  if (record.status === 'EVALUATING') return 'active';
  if (record.status === 'SUCCEEDED' && ctx.hasBos && !ctx.hasChecker) return 'active';
  if (record.status === 'PENDING' || record.status === 'PREFETCHING' || record.status === 'RUNNING') return 'pending';
  if (record.status === 'CANCELED') return 'skipped';
  if (record.status === 'SUCCEEDED' && !ctx.hasBos) return 'pending';
  return 'pending';
}

function resolveVizLane(
  record: Pick<SimJobCase, 'status' | 'pipelineInstanceId' | 'resultBosUri'>,
  ctx: { hasBos: boolean; hasPipeline: boolean; hasMcap: boolean },
): ParallelLaneStatus {
  if (ctx.hasMcap) return 'done';
  if (record.status === 'FAILED' || record.status === 'POST_FAILED' || record.status === 'CANCELED') {
    if (!ctx.hasBos) return 'skipped';
    if (ctx.hasPipeline) return 'failed';
    return 'skipped';
  }
  if (ctx.hasPipeline && !ctx.hasMcap) return 'active';
  if (ctx.hasBos && !ctx.hasPipeline) return 'active';
  if (record.status === 'PENDING' || record.status === 'PREFETCHING' || record.status === 'RUNNING') return 'pending';
  if (record.status === 'VIZ_CONVERT') return 'active';
  if (record.status === 'EVALUATING' && ctx.hasBos) return 'active';
  return 'pending';
}

function inferFailStepIndex(
  failReason: string | null,
  ctx: {
    hasBos: boolean;
    hasChecker: boolean;
    hasPipeline: boolean;
    hasErrorChecker: boolean;
  },
): number {
  if (isSimTransportError(failReason)) return 1;
  if (ctx.hasBos || ctx.hasPipeline || (ctx.hasErrorChecker && !isSimTransportError(failReason))) {
    // Reached or attempted post-sim work.
    if (ctx.hasBos || ctx.hasPipeline) return 2;
  }
  // Default: failed during simulation / before product upload.
  return 1;
}

function isSimTransportError(reason: string | null): boolean {
  if (!reason) return false;
  const t = reason.toLowerCase();
  return (
    t.includes('scp') ||
    t.includes('ssh') ||
    t.includes('connection refused') ||
    t.includes('connection closed') ||
    t.includes('save_location') ||
    t.includes('save-ip') ||
    t.includes('prefetch') ||
    t.includes('disk_insufficient') ||
    t.includes('timeout after')
  );
}

function hasMeaningfulChecker(checkerResult?: string | null): boolean {
  if (!checkerResult || !checkerResult.trim()) return false;
  const t = checkerResult.trim();
  if (t === '{"stub":true}') return false;
  if (hasErrorOnlyChecker(t)) return false;
  return (
    t.includes('checkers_result') ||
    t.includes('"docker"') ||
    t.includes('"runs"')
  );
}

function hasErrorOnlyChecker(checkerResult?: string | null): boolean {
  if (!checkerResult || !checkerResult.trim()) return false;
  const t = checkerResult.trim();
  if (t.includes('eval_error') || t.includes('pull failed')) return true;
  return t.startsWith('{"error"') || (t.includes('"error"') && !t.includes('checkers_result'));
}

function extractFailReason(checkerResult?: string | null): string | null {
  if (!checkerResult || !checkerResult.trim()) return null;
  try {
    const parsed = JSON.parse(checkerResult) as { error?: unknown; detail?: unknown };
    if (parsed?.error != null) return String(parsed.error).trim() || null;
    if (parsed?.detail != null) return String(parsed.detail).trim() || null;
  } catch {
    // fall through
  }
  const t = checkerResult.trim();
  return t.length > 240 ? `${t.slice(0, 240)}…` : t;
}
