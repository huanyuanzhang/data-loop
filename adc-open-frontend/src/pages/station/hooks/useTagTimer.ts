/**
 * 标签计时 Hook — 对齐后端 planItemId / stationToken 模型
 * 集成离线队列：断网时本地优先操作，恢复后自动重放
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { stationStart, stationStop } from '../service';
import {
  addToQueue,
  clearQueue,
  genOpId,
  isNetworkError,
  loadQueue,
  removeFromQueue,
  type QueuedOp,
} from '../offlineQueue';
import type { RecordStatus, RunningItem, StationRecord } from '../types';

interface TimerEntry {
  startTime: number;
}

export interface UseTagTimerOptions {
  /** 队列重放完成后回调（panel 用于刷新记录列表） */
  onSyncComplete?: () => void;
}

export function useTagTimer(
  stationToken: string,
  serverTimeMs: number,
  options?: UseTagTimerOptions,
) {
  const [timers, setTimers] = useState<Record<number, TimerEntry>>({});
  const [pending, setPending] = useState<Set<number>>(new Set());
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [pendingCount, setPendingCount] = useState(() => loadQueue().length);
  const [, forceUpdate] = useState(0);
  const serverTimeRef = useRef(serverTimeMs);
  const wallRef = useRef(Date.now());

  useEffect(() => {
    serverTimeRef.current = serverTimeMs;
    wallRef.current = Date.now();
  }, [serverTimeMs]);

  // 每秒 tick，驱动实时计时显示
  useEffect(() => {
    const id = window.setInterval(() => forceUpdate((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);

  /** 获取当前服务器时间（估算） */
  const getServerNow = useCallback(() => {
    return serverTimeRef.current + (Date.now() - wallRef.current);
  }, []);

  /** 从 open-task 的 runningItems 初始化计时器 */
  const initTimers = useCallback((runningItems: RunningItem[]) => {
    const t: Record<number, TimerEntry> = {};
    for (const item of runningItems) {
      t[item.planItemId] = { startTime: item.startMillis };
    }
    setTimers(t);
  }, []);

  /** 队列重放后用服务端盖章值更新计时器（仅当计时器仍在运行时） */
  const syncStart = useCallback((planItemId: number, startMillis: number) => {
    setTimers((prev) => {
      if (!prev[planItemId]) return prev; // 已停止，不重新添加
      return { ...prev, [planItemId]: { startTime: startMillis } };
    });
  }, []);

  /** 刷新 pendingCount */
  const refreshPendingCount = useCallback(() => {
    setPendingCount(loadQueue().length);
  }, []);

  /** 重放队列中的待同步操作 */
  const flushQueue = useCallback(async () => {
    const queue = loadQueue();
    if (queue.length === 0) return;

    let syncedAny = false;
    for (const op of queue) {
      // token 不一致则跳过（不同 session 的残留）
      if (op.stationToken !== stationToken) {
        removeFromQueue(op.id);
        continue;
      }
      try {
        if (op.type === 'start') {
          const res = await stationStart({
            stationToken: op.stationToken,
            planItemId: op.planItemId,
            clientStartMillis: op.clientStartMillis,
          });
          syncStart(op.planItemId, res.startMillis);
        } else {
          await stationStop({
            stationToken: op.stationToken,
            planItemId: op.planItemId,
            clientRequestId: op.clientRequestId,
            clientEndMillis: op.clientEndMillis,
            clockOffsetMillis: op.clockOffsetMillis,
          });
          syncedAny = true;
        }
        removeFromQueue(op.id);
      } catch (e) {
        if (isNetworkError(e)) {
          // 网络仍不可用，中断重放，等下次 online 事件
          break;
        }
        // 业务错误（如标签已不存在），移除该条继续
        removeFromQueue(op.id);
      }
    }
    refreshPendingCount();
    if (syncedAny) {
      options?.onSyncComplete?.();
    }
  }, [stationToken, syncStart, refreshPendingCount, options]);

  // 用 ref 持有最新 flushQueue，避免 online 事件监听器闭包过期
  const flushQueueRef = useRef(flushQueue);
  useEffect(() => {
    flushQueueRef.current = flushQueue;
  }, [flushQueue]);

  // online/offline 事件监听
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      flushQueueRef.current();
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // 初始化时如果队列非空且在线，自动重放
  useEffect(() => {
    if (navigator.onLine && loadQueue().length > 0) {
      flushQueueRef.current();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 开始计时（乐观更新：立即启动本地计时器，API 失败则入队） */
  const startTimer = useCallback(async (planItemId: number): Promise<boolean> => {
    if (pending.has(planItemId)) return false;
    setPending((prev) => new Set(prev).add(planItemId));

    // 乐观启动：先用客户端时间
    const clientStart = Date.now();
    setTimers((prev) => ({ ...prev, [planItemId]: { startTime: clientStart } }));

    try {
      const res = await stationStart({
        stationToken,
        planItemId,
        clientStartMillis: clientStart,
      });
      // 用服务端盖章时间替换
      setTimers((prev) => ({ ...prev, [planItemId]: { startTime: res.startMillis } }));
    } catch (e) {
      if (isNetworkError(e)) {
        // 断网：入队，计时器保持本地运行
        const op: QueuedOp = {
          id: genOpId(),
          type: 'start',
          planItemId,
          stationToken,
          clientRequestId: `cli-${clientStart}-${planItemId}`,
          clientStartMillis: clientStart,
          queuedAt: clientStart,
        };
        addToQueue(op);
        refreshPendingCount();
      } else {
        // 业务错误：撤销本地计时器
        setTimers((prev) => {
          const next = { ...prev };
          delete next[planItemId];
          return next;
        });
        return false;
      }
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(planItemId);
        return next;
      });
    }
    return true;
  }, [stationToken, pending, refreshPendingCount]);

  /** 停止计时（乐观更新：立即停止本地计时器，API 失败则入队） */
  const stopTimer = useCallback(async (planItemId: number): Promise<StationRecord | null> => {
    if (pending.has(planItemId)) return null;
    setPending((prev) => new Set(prev).add(planItemId));

    // 读取本地 startTime 并计算 duration
    const timerEntry = timers[planItemId];
    const localStart = timerEntry?.startTime ?? Date.now();
    const clientEnd = Date.now();
    const durationMs = Math.max(0, clientEnd - localStart);
    const clientRequestId = `cli-${clientEnd}-${planItemId}`;
    const clockOffset = Date.now() - getServerNow();

    // 乐观停止：立即移除本地计时器
    setTimers((prev) => {
      const next = { ...prev };
      delete next[planItemId];
      return next;
    });

    try {
      const record = await stationStop({
        stationToken,
        planItemId,
        clientRequestId,
        clientEndMillis: clientEnd,
        clockOffsetMillis: clockOffset,
      });
      return record;
    } catch (e) {
      if (isNetworkError(e)) {
        // 断网：入队，返回合成记录（让 panel 显示时长）
        const op: QueuedOp = {
          id: genOpId(),
          type: 'stop',
          planItemId,
          stationToken,
          clientRequestId,
          clientEndMillis: clientEnd,
          clockOffsetMillis: clockOffset,
          queuedAt: clientEnd,
        };
        addToQueue(op);
        refreshPendingCount();
        const synthetic: StationRecord = {
          recordId: 0,
          planItemId,
          tagCode: '',
          tagName: '',
          tagValue: '',
          startTime: localStart,
          endTime: clientEnd,
          durationMs,
          recordStatus: 1 as RecordStatus,
          inputMode: 1,
          duplicate: false,
        };
        return synthetic;
      }
      // 业务错误：返回 null
      return null;
    } finally {
      setPending((prev) => {
        const next = new Set(prev);
        next.delete(planItemId);
        return next;
      });
    }
  }, [stationToken, pending, timers, getServerNow, refreshPendingCount]);

  /** 获取某个标签的实时计时（毫秒） */
  const getElapsed = useCallback((planItemId: number): number => {
    const timer = timers[planItemId];
    if (!timer) return 0;
    return Math.max(0, getServerNow() - timer.startTime);
  }, [timers, getServerNow]);

  /** 批量停止所有正在运行的计时器（用于提交作业前） */
  const stopAll = useCallback(async (): Promise<void> => {
    const runningIds = Object.keys(timers).map(Number);
    if (runningIds.length === 0) return;
    await Promise.allSettled(runningIds.map((id) => stopTimer(id)));
  }, [timers, stopTimer]);

  /** 获取所有正在运行的 planItemId 列表 */
  const getRunningPlanItemIds = useCallback((): number[] => {
    return Object.keys(timers).map(Number);
  }, [timers]);

  const runningCount = Object.keys(timers).length;
  const isRunning = (planItemId: number) => !!timers[planItemId];
  const isPending = (planItemId: number) => pending.has(planItemId);

  return {
    timers,
    initTimers,
    startTimer,
    stopTimer,
    stopAll,
    getRunningPlanItemIds,
    getElapsed,
    getServerNow,
    isRunning,
    isPending,
    runningCount,
    isOnline,
    pendingCount,
    flushQueue,
    clearOfflineQueue: clearQueue,
  };
}

/** 格式化时长（毫秒 -> HH:MM:SS） */
export function fmtDuration(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${p(h)}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
}

/** 格式化时间戳（毫秒 -> YYYY-MM-DD HH:mm:ss） */
export function fmtTime(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** 格式化时间戳（毫秒 -> HH:mm:ss） */
export function fmtHms(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
