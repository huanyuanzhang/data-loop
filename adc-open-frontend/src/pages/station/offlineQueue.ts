/**
 * 离线操作队列 — 纯函数管理
 * 断网期间的 start/stop 操作暂存到 sessionStorage，网络恢复后逐条重放
 * 与 stationToken 同生命周期（sessionStorage），刷新不丢、关闭即清
 */

const QUEUE_KEY = 'station_offline_queue';

/** 队列条目 */
export interface QueuedOp {
  /** 队列条目唯一 ID */
  id: string;
  type: 'start' | 'stop';
  planItemId: number;
  stationToken: string;
  /** stop 幂等键 */
  clientRequestId: string;
  /** start 时的客户端时间 */
  clientStartMillis?: number;
  /** stop 时的客户端时间 */
  clientEndMillis?: number;
  /** stop 时的时钟偏差 */
  clockOffsetMillis?: number;
  /** 入队时间戳 */
  queuedAt: number;
}

/** 从 sessionStorage 读取队列 */
export function loadQueue(): QueuedOp[] {
  try {
    const raw = sessionStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as QueuedOp[]) : [];
  } catch {
    return [];
  }
}

/** 写入 sessionStorage */
export function saveQueue(ops: QueuedOp[]): void {
  sessionStorage.setItem(QUEUE_KEY, JSON.stringify(ops));
}

/** 追加一条操作到队列末尾 */
export function addToQueue(op: QueuedOp): void {
  const queue = loadQueue();
  queue.push(op);
  saveQueue(queue);
}

/** 按 ID 移除一条 */
export function removeFromQueue(id: string): void {
  const queue = loadQueue().filter((op) => op.id !== id);
  saveQueue(queue);
}

/** 清空队列 */
export function clearQueue(): void {
  sessionStorage.removeItem(QUEUE_KEY);
}

/** 判断是否网络错误（axios Network Error 或浏览器离线） */
export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const msg = e instanceof Error ? e.message : String(e);
  return msg === 'Network Error' || msg.includes('Network') || msg.includes('ERR_NETWORK');
}

/** 生成唯一 ID */
export function genOpId(): string {
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
