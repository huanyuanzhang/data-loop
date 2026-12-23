import { getWujieProps, isEmbedded } from '../runtime'
import { refreshAccessTokenOnce } from './http'

/**
 * 帧图 blob 鉴权取图：<img src> 不能带 Authorization 头（门户门禁下必 401），
 * 统一走 fetch → blob → objectURL。
 * - LRU 128，超限 revoke 最旧 objectURL
 * - 同 key 并发去重，全局并发限 6（FIFO）
 * - 缓存键含 token 尾 8 位：token 刷新后旧缓存自然失效
 */

const MAX_CACHE = 128
const MAX_CONCURRENCY = 6

interface CacheEntry {
  sourceUrl: string
  objectUrl: string
}

const cache = new Map<string, CacheEntry>()
const inflight = new Map<string, Promise<string>>()
let running = 0
const queue: Array<() => void> = []

function tokenSuffix(): string {
  const token = getWujieProps().getAccessToken?.() || ''
  return token.slice(-8)
}

function cacheKey(url: string): string {
  return `${tokenSuffix()}::${url}`
}

async function acquireSlot(): Promise<void> {
  if (running < MAX_CONCURRENCY) {
    running += 1
    return
  }
  // 交接模型：releaseSlot 把槽位直接转让给队首（running 不变），
  // 这里恢复后不再 +1——否则「递减→微任务恢复」的空隙会被新请求抢占突破限 6
  await new Promise<void>((resolve) => queue.push(resolve))
}

function releaseSlot(): void {
  const next = queue.shift()
  if (next) {
    next()
  } else {
    running -= 1
  }
}

function evictIfNeeded(): void {
  while (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next()
    if (oldest.done) break
    const entry = cache.get(oldest.value)
    if (entry) URL.revokeObjectURL(entry.objectUrl)
    cache.delete(oldest.value)
  }
}

function buildAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {}
  const token = getWujieProps().getAccessToken?.() || ''
  if (isEmbedded() && token) headers.Authorization = `Bearer ${token}`
  return headers
}

export async function loadFrameImage(url: string): Promise<string> {
  if (!url) throw new Error('帧图地址为空')
  const key = cacheKey(url)
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key)
    cache.set(key, hit)
    return hit.objectUrl
  }
  const pending = inflight.get(key)
  if (pending) return pending

  const task = (async () => {
    await acquireSlot()
    try {
      let response = await fetch(url, { headers: buildAuthHeaders() })
      if (response.status === 401 && isEmbedded()) {
        // token 过期：复用 http.ts 的单飞刷新，成功后用新 token 重试一次。
        // 刷新失败会抛错，走下方统一失败路径（不落缓存、可重试）
        await refreshAccessTokenOnce()
        response = await fetch(url, { headers: buildAuthHeaders() })
      }
      if (!response.ok) throw new Error(`取图失败（HTTP ${response.status}）`)
      const blob = await response.blob()
      const objectUrl = URL.createObjectURL(blob)
      evictIfNeeded()
      // 注意：key 是进队时按旧 token 尾缀算的；刷新后新调用会按新尾缀另建条目，
      // 旧条目由 LRU 自然淘汰，不影响正确性
      cache.set(key, { sourceUrl: url, objectUrl })
      return objectUrl
    } finally {
      inflight.delete(key)
      releaseSlot()
    }
  })()
  inflight.set(key, task)
  return task
}

export function clearFrameImageCache(): void {
  cache.forEach((entry) => URL.revokeObjectURL(entry.objectUrl))
  cache.clear()
}

export const frameImageInternals = {
  cache,
  inflight,
  cacheKey,
  MAX_CACHE,
  MAX_CONCURRENCY,
  runningCount: () => running,
}
