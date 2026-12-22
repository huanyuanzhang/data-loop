import type { SimStatus } from '../types';

const EVAL_IN_PROGRESS: ReadonlySet<SimStatus> = new Set([
  'PENDING',
  'PREFETCHING',
  'RUNNING',
  'UPLOADING_SIM',
  'VIZ_CONVERT',
  'EVALUATING',
  'UPLOADING_EVAL',
]);

export function canViewEvalReport(
  status: SimStatus,
  result?: string | null,
  checkerResult?: string | null,
): boolean {
  if (EVAL_IN_PROGRESS.has(status)) {
    return false;
  }
  if (status === 'SUCCEEDED' || status === 'FAILED' || status === 'POST_FAILED') {
    return true;
  }
  return Boolean(result && result !== '-') || Boolean(checkerResult?.trim());
}

export function parseCheckerResult(raw?: string | null): unknown {
  if (!raw?.trim()) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function formatCheckerPreview(raw?: string | null, maxLen = 80): string {
  if (!raw?.trim()) return '-';
  const text = raw.trim();
  return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text;
}
