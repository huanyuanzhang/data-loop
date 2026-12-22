import { useCallback, useMemo, useState } from 'react';
import {
  DEFAULT_TASK_TYPE,
  SIM_SIDEBAR_TYPES,
  isSimTaskType,
} from '../constants/simulation';
import type { SimTaskType } from '../types';

const STORAGE_KEY = 'logsim.taskTypeTabOrder';

const DEFAULT_ORDER: SimTaskType[] = [...SIM_SIDEBAR_TYPES];

function readStoredOrder(): SimTaskType[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_ORDER;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_ORDER;
    const valid = parsed.filter((t): t is SimTaskType => isSimTaskType(t));
    const missing = DEFAULT_ORDER.filter((t) => !valid.includes(t));
    return [...valid, ...missing];
  } catch {
    return DEFAULT_ORDER;
  }
}

function writeStoredOrder(order: SimTaskType[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(order));
}

export function useTaskTypeTabOrder() {
  const [order, setOrder] = useState<SimTaskType[]>(readStoredOrder);

  const move = useCallback((taskType: SimTaskType, direction: 'up' | 'down') => {
    setOrder((prev) => {
      const idx = prev.indexOf(taskType);
      if (idx < 0) return prev;
      const next = [...prev];
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= next.length) return prev;
      [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
      writeStoredOrder(next);
      return next;
    });
  }, []);

  const reset = useCallback(() => {
    writeStoredOrder(DEFAULT_ORDER);
    setOrder(DEFAULT_ORDER);
  }, []);

  const primaryType = useMemo(() => order[0] ?? DEFAULT_TASK_TYPE, [order]);

  return { order, move, reset, primaryType };
}
