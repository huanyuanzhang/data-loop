/**
 * bosGate —— BOS 直连并发闸门（模块级信号量 + 优先队列）
 *
 * <p>浏览器对同一 host 仅 ~6 条并发连接。GT JSON（小）与多路 PCD tar（MB 级）+ 相机
 * 共用同一 BOS host 时，大 tar 会占满连接池，GT 请求排队拿不到响应头 → 墙钟超时 →
 * 永久失败哨兵 → 持续空框（连点下一帧必现）。本闸门在「真正发起 fetch」前限流，
 * 并为当前帧（current）保留专用槽位：预取（prefetch）最多占用 MAX_PREFETCH 条，
 * 避免大 tar 预取饿死当前帧的小 JSON。
 *
 * <p>仅约束直连 BOS 的字节请求；后端代理 host（sign-members / sts/token）不入闸。
 * acquire 返回幂等 release，调用方须在 finally 中释放（含 abort / 异常路径）。
 *
 * @module services/bosGate
 */

/** 请求优先级（严格优先 gt > current > prefetch）：
 * gt = 当前帧 GT JSON（极小、空框关键，插队到所有 current 之前）；
 * current = 当前帧 PCD / 相机 / 单帧 seek；prefetch = 预取 / 背景批量（受限 ≤3） */
export type BosPriority = 'gt' | 'current' | 'prefetch'

/** 优先级秩（越小越优先；用于队列分段插入，同类 FIFO） */
function rank(p: BosPriority): number {
  return p === 'gt' ? 0 : p === 'current' ? 1 : 2
}

/** 同 host 总并发上限（对齐浏览器 ~6 连接） */
const MAX_TOTAL = 6
/** 预取并发上限（为 current 保留 MAX_TOTAL - MAX_PREFETCH 条专用槽） */
const MAX_PREFETCH = 3

interface Waiter {
  priority: BosPriority
  resolve: (release: () => void) => void
  reject: (err: unknown) => void
  signal?: AbortSignal
  onAbort?: () => void
}

/** 已授予（在途 fetch）总数 */
let active = 0
/** 已授予的预取数 */
let prefetchActive = 0
/** 等待队列（gt 段在前、current 段居中、prefetch 段在后；同类 FIFO） */
const queue: Waiter[] = []

/** 是否可放行：总槽未满，且 gt/current 不限 / prefetch 未占满预取槽 */
function eligible(priority: BosPriority): boolean {
  return active < MAX_TOTAL && (priority !== 'prefetch' || prefetchActive < MAX_PREFETCH)
}

/** 构造幂等 release：归还计数 + 唤醒队列 */
function makeRelease(priority: BosPriority): () => void {
  let released = false
  return () => {
    if (released) return
    released = true
    active--
    if (priority === 'prefetch') prefetchActive--
    dispatch()
  }
}

/** 授予一个等待者：移除 abort 监听（fetch 自身靠 signal 中断）+ 计数 + resolve(release) */
function grant(w: Waiter): void {
  if (w.signal && w.onAbort) w.signal.removeEventListener('abort', w.onAbort)
  active++
  if (w.priority === 'prefetch') prefetchActive++
  w.resolve(makeRelease(w.priority))
}

/** 扫描队列放行首个可放行等待者，循环直至无可放行（保证优先级序） */
function dispatch(): void {
  let granted = true
  while (granted) {
    granted = false
    for (let i = 0; i < queue.length; i++) {
      const w = queue[i]
      if (!eligible(w.priority)) continue
      queue.splice(i, 1)
      grant(w)
      granted = true
      break
    }
  }
}

/**
 * 申请一个 BOS 并发槽（在发起 fetch 前调用）。
 *
 * <p>signal 已 aborted → 立即 reject AbortError；无排队且可放行 → 快路径直接授予；
 * 否则入队（gt > current > prefetch 分段）等待 dispatch。授予后返回幂等 release，
 * 调用方须在 finally 释放。等待期间 signal abort → 出队 + reject AbortError。
 */
export function acquireBosSlot(priority: BosPriority, signal?: AbortSignal): Promise<() => void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'))
  }
  // 快路径：无排队且当前可放行 → 直接授予（零微任务延迟）
  if (queue.length === 0 && eligible(priority)) {
    active++
    if (priority === 'prefetch') prefetchActive++
    return Promise.resolve(makeRelease(priority))
  }
  return new Promise<() => void>((resolve, reject) => {
    const w: Waiter = { priority, resolve, reject, signal }
    if (signal) {
      const onAbort = () => {
        const idx = queue.indexOf(w)
        if (idx >= 0) queue.splice(idx, 1)
        reject(new DOMException('Aborted', 'AbortError'))
      }
      w.onAbort = onAbort
      signal.addEventListener('abort', onAbort)
    }
    // 按秩分段插入：插到首个更低优先级（秩更大）等待者之前 → gt 段首 / current 居中 / prefetch 队尾（同类 FIFO）
    const wRank = rank(priority)
    let insertAt = queue.length
    for (let i = 0; i < queue.length; i++) {
      if (rank(queue[i].priority) > wRank) {
        insertAt = i
        break
      }
    }
    queue.splice(insertAt, 0, w)
    dispatch()
  })
}