import type { SceneEvalRow } from '../types';

export const LATERAL_SHIFT_CMD = '-lateral_shift';

export function requiresCustom(evalCmd?: string) {
  return evalCmd === LATERAL_SHIFT_CMD;
}

export function formatSceneEvalThreshold(row: SceneEvalRow): string {
  if (row.lowerInfinite && row.upperInfinite) {
    throw new Error('阈值上下限不能同时为无穷');
  }
  let left: string;
  if (row.lowerInfinite) {
    left = '[,';
  } else {
    if (!row.lowerOp || (row.lowerOp !== 'gt' && row.lowerOp !== 'gte')) {
      throw new Error('下限比较符必须是 > 或 >=');
    }
    if (!row.lowerValue?.trim() || Number.isNaN(Number(row.lowerValue))) {
      throw new Error('下限需要填写数值');
    }
    left = `${row.lowerOp === 'gt' ? '(' : '['}${row.lowerValue.trim()},`;
  }
  let right: string;
  if (row.upperInfinite) {
    right = ')';
  } else {
    if (!row.upperOp || (row.upperOp !== 'lt' && row.upperOp !== 'lte')) {
      throw new Error('上限比较符必须是 < 或 <=');
    }
    if (!row.upperValue?.trim() || Number.isNaN(Number(row.upperValue))) {
      throw new Error('上限需要填写数值');
    }
    right = `${row.upperValue.trim()}${row.upperOp === 'lt' ? ')' : ']'}`;
  }
  return left + right;
}

/** Live preview only: incomplete bounds become empty sides, both empty → (). */
export function formatSceneEvalThresholdPreview(row: SceneEvalRow): string {
  const lowerEmpty = Boolean(row.lowerInfinite) || !row.lowerValue?.trim();
  const upperEmpty = Boolean(row.upperInfinite) || !row.upperValue?.trim();
  if (lowerEmpty && upperEmpty) {
    return '()';
  }
  const left = lowerEmpty
    ? '['
    : `${row.lowerOp === 'gt' ? '(' : '['}${row.lowerValue!.trim()}`;
  const right = upperEmpty
    ? ')'
    : `${row.upperValue!.trim()}${row.upperOp === 'lte' ? ']' : ')'}`;
  return `${left},${right}`;
}

export function previewSceneEval(row: SceneEvalRow): string {
  if (!row.evalCmd) {
    return '';
  }
  const parts = [row.evalCmd, 'all_params'];
  if (row.startTime?.trim()) {
    parts.push(row.startTime.trim());
  }
  if (row.endTime?.trim()) {
    parts.push(row.endTime.trim());
  }
  if (requiresCustom(row.evalCmd) && row.custom?.trim()) {
    parts.push(row.custom.trim());
  }
  parts.push(formatSceneEvalThresholdPreview(row));
  parts.push(row.leak === false ? 'false' : 'true');
  return parts.join(' ');
}

const TIME_RE = /^(\d{14})(\d{1,3})?$/;

export function validateSceneEvalTime(raw: string, label: string): Date {
  const match = TIME_RE.exec(raw.trim());
  if (!match) {
    throw new Error(`${label}必须是 yyyyMMddHHmmss，可带毫秒`);
  }
  const seconds = match[1];
  const year = Number(seconds.slice(0, 4));
  if (year < 2000 || year > 2050) {
    throw new Error(`${label}年份必须在 2000-2050`);
  }
  const month = Number(seconds.slice(4, 6));
  const day = Number(seconds.slice(6, 8));
  const hour = Number(seconds.slice(8, 10));
  const minute = Number(seconds.slice(10, 12));
  const second = Number(seconds.slice(12, 14));
  const date = new Date(year, month - 1, day, hour, minute, second);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute ||
    date.getSeconds() !== second
  ) {
    throw new Error(`${label}不是有效的年月日时分秒`);
  }
  const millis = match[2] ? Number((match[2] + '000').slice(0, 3)) : 0;
  date.setMilliseconds(millis);
  return date;
}

export function validateSceneEvalRow(row: SceneEvalRow) {
  if (!row.evalCmd) {
    throw new Error('请选择评价项');
  }
  const start = validateSceneEvalTime(row.startTime ?? '', '开始时间');
  const end = validateSceneEvalTime(row.endTime ?? '', '结束时间');
  if (!(start.getTime() < end.getTime())) {
    throw new Error('开始时间必须小于结束时间');
  }
  if (end.getTime() - start.getTime() > 2 * 60 * 1000) {
    throw new Error('开始结束时间间隔必须在 2 分钟以内');
  }
  if (requiresCustom(row.evalCmd) && !/^-?\d+$/.test(row.custom?.trim() ?? '')) {
    throw new Error('-lateral_shift 的自定义必须填写整数 expect_dir');
  }
  formatSceneEvalThreshold(row);
}
