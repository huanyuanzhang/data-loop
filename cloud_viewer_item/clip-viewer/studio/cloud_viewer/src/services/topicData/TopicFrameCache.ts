/**
 * Topic 帧缓存（LRU + Promise 单飞）
 *
 * <p>解决 10Hz 播放时每秒数十次重复请求 topic 帧的问题。
 *
 * <h3>缓存策略</h3>
 * <ul>
 *   <li>缓存粒度：{@code clipRoot::version::topicPath} → LRU Map（frameId → TopicFrame）</li>
 *   <li>每路 topic 缓存最近 {@link #MAX_FRAMES_PER_TOPIC} 帧（50 帧，与次相机追帧窗口一致）</li>
 *   <li>LRU 淘汰：超出上限时淘汰最久未访问的 frameId</li>
 *   <li>切 clip 时 {@link #clear()} 清空整个缓存</li>
 * </ul>
 *
 * <h3>并发控制</h3>
 * <p>同一 (cacheKey, frameId) 并发请求只发一次 HTTP，其余等待 Promise 单飞。
 * 避免播放过程中快速 seek 导致的请求风暴。
 *
 * <h3>内存预估</h3>
 * <p>4 路 topic × 50 帧 ≈ 2MB（em/lanes 1.5MB + em/obstacles 400KB + localization 30KB + vehicle_config 20KB）。
 *
 * @module services/topicData/TopicFrameCache
 */

import { BOS_DIRECT_TOPICS, bosTopicReader } from './BosTopicReader'
import { fetchTopicFrame, fetchTopicFrames } from './topicApi'
import type { TopicFrame } from './types'

/** 判断是否为 BOS 数据源路径（本地数据源不支持直连，与 bosDirect.isBosClipRoot 同规则） */
function isBosClipRoot(clipRoot: string): boolean {
  return /^bos:\//.test(clipRoot.trim())
}

/**
 * 每路 topic 缓存的最大帧数（与次相机追帧窗口一致）
 *
 * <p>// @vercel-react-best-practices/server-cache-lru: LRU 缓存，超过上限淘汰最久未访问项
 */
const MAX_FRAMES_PER_TOPIC = 50

/** 单 frameId 的 LRU 缓存条目 */
class FrameLruCache<T> {
  private map = new Map<string, TopicFrame<T>>()

  /** 读取（访问即更新顺序，LRU） */
  get(frameId: string): TopicFrame<T> | undefined {
    const value = this.map.get(frameId)
    if (value !== undefined) {
      // 重新插入以更新顺序（Map 保持插入序，最新访问的放最后）
      this.map.delete(frameId)
      this.map.set(frameId, value)
    }
    return value
  }

  /** 写入，超限时淘汰最久未访问的（Map 首项） */
  set(frameId: string, value: TopicFrame<T>): void {
    if (this.map.has(frameId)) {
      this.map.delete(frameId)
    } else if (this.map.size >= MAX_FRAMES_PER_TOPIC) {
      // 删除最久未访问（Map 迭代首项）
      const firstKey = this.map.keys().next().value
      if (firstKey !== undefined) {
        this.map.delete(firstKey)
      }
    }
    this.map.set(frameId, value)
  }

  has(frameId: string): boolean {
    return this.map.has(frameId)
  }

  clear(): void {
    this.map.clear()
  }

  get size(): number {
    return this.map.size
  }
}

/** topic 帧缓存管理器 */
export class TopicFrameCache {
  /** cacheKey (clipRoot::version::topicPath) → FrameLruCache */
  private caches = new Map<string, FrameLruCache<unknown>>()

  /** 进行中的请求（Promise 单飞）：cacheKey + '#' + frameId → Promise */
  private inflight = new Map<string, Promise<TopicFrame | null>>()

  /**
   * 按当前播放帧获取 topic 数据（缓存优先，未命中时请求后端）
   *
   * @param clipRoot clip 根路径
   * @param version 版本目录名
   * @param topicPath topic 通道路径，如 perception/em/obstacles
   * @param frameId 当前帧的 lidar 时间戳字符串
   * @param signal AbortSignal（切 clip / seek 时取消请求）
   */
  async get<T = unknown>(
    clipRoot: string,
    version: string,
    topicPath: string,
    frameId: string,
    signal?: AbortSignal,
  ): Promise<TopicFrame<T> | null> {
    const cacheKey = `${clipRoot}::${version}::${topicPath}`
    let cache = this.caches.get(cacheKey) as FrameLruCache<T> | undefined
    if (!cache) {
      cache = new FrameLruCache<T>()
      this.caches.set(cacheKey, cache as FrameLruCache<unknown>)
    }

    // 1. 缓存命中
    const cached = cache.get(frameId)
    if (cached !== undefined) {
      return cached
    }

    // 2. BOS 直连分支：整文件索引 + 本地最近邻查询，不经后端逐帧代理
    if (BOS_DIRECT_TOPICS && isBosClipRoot(clipRoot)) {
      const frame = await bosTopicReader.getFrame<T>(clipRoot, version, topicPath, frameId, signal)
      if (frame) {
        cache.set(frameId, frame)
      }
      return frame
    }

    // 3. Promise 单飞：同 (cacheKey, frameId) 并发只发一次 HTTP
    const inflightKey = `${cacheKey}#${frameId}`
    let promise = this.inflight.get(inflightKey) as Promise<TopicFrame<T> | null> | undefined
    if (!promise) {
      promise = (async () => {
        try {
          const frame = await fetchTopicFrame<T>(
            clipRoot, version, topicPath, frameId, signal,
          )
          if (frame) {
            cache!.set(frameId, frame)
          }
          return frame
        } finally {
          this.inflight.delete(inflightKey)
        }
      })()
      this.inflight.set(inflightKey, promise as Promise<TopicFrame | null>)
    }

    return promise
  }

  /**
   * 批量预取多路 topic × 多帧（一次请求，写入缓存）
   *
   * <p>替代逐帧 {@link #get} 的 N×M 次单条请求，把 topic 请求次数降到 O(1) 批量。
   * 已命中缓存的 (topicPath, frameId) 自动跳过，仅请求未缓存项；按后端上限分批发起。
   *
   * @param topicPaths 各路 topic 通道（如 DEFAULT_TOPIC_CHANNELS）
   * @param frameIds 需预取的帧 frameId（lidar 时间戳字符串）列表
   */
  async getBatch(
    clipRoot: string,
    version: string,
    topicPaths: readonly string[],
    frameIds: string[],
    signal?: AbortSignal,
  ): Promise<void> {
    // BOS 直连分支：一次签名 + 整文件下载建索引，本地最近邻查询填充帧级缓存
    if (BOS_DIRECT_TOPICS && isBosClipRoot(clipRoot)) {
      await bosTopicReader.ensureIndexes(clipRoot, version, topicPaths, signal)
      // 索引就绪后按最近邻填充各 (topic, frameId) 帧缓存（供 Layer 消费，减少重复最近邻查询）
      for (const topicPath of topicPaths) {
        const cacheKey = `${clipRoot}::${version}::${topicPath}`
        // 整路确认无数据（对象不存在/空文件）：不填帧缓存，门控由 hasOrMissing 放行
        if (bosTopicReader.isMissing(cacheKey)) continue
        let cache = this.caches.get(cacheKey) as FrameLruCache<unknown> | undefined
        if (!cache) {
          cache = new FrameLruCache<unknown>()
          this.caches.set(cacheKey, cache)
        }
        for (const frameId of frameIds) {
          if (signal?.aborted) return
          if (cache.has(frameId)) continue
          const frame = bosTopicReader.lookupNearest(cacheKey, frameId)
          if (frame) {
            cache.set(frameId, frame)
          }
        }
      }
      return
    }

    // 1. 收集未命中缓存的 refs（跳过已缓存项，避免重复请求）
    const refs: { topicPath: string; frameId: string }[] = []
    for (const topicPath of topicPaths) {
      const cacheKey = `${clipRoot}::${version}::${topicPath}`
      const cache = this.caches.get(cacheKey)
      for (const frameId of frameIds) {
        if (cache?.has(frameId)) continue
        refs.push({ topicPath, frameId })
      }
    }
    if (refs.length === 0) return

    // 2. 按后端上限分批，逐批请求并写入缓存
    const MAX_TOPIC_REFS = 512
    for (let start = 0; start < refs.length; start += MAX_TOPIC_REFS) {
      if (signal?.aborted) return
      const slice = refs.slice(start, start + MAX_TOPIC_REFS)
      const items = await fetchTopicFrames(clipRoot, version, slice, signal)
      for (const item of items) {
        const frame = item.frame
        if (!frame) continue
        const cacheKey = `${clipRoot}::${version}::${item.topicPath}`
        let cache = this.caches.get(cacheKey) as FrameLruCache<unknown> | undefined
        if (!cache) {
          cache = new FrameLruCache<unknown>()
          this.caches.set(cacheKey, cache)
        }
        cache.set(frame.frameId, frame)
      }
    }
  }

  /** 清空所有缓存（切 clip 时调用） */
  clear(): void {
    this.caches.clear()
    this.inflight.clear()
    bosTopicReader.clear()
  }

  /**
   * 检查缓存是否命中（不触发请求，用于 isFrameReady 就绪检查）
   *
   * <p>// @vercel-react-best-practices/derived-state-cache: 派生状态缓存，
   * 只查缓存不发请求，避免就绪检查触发额外 HTTP 请求
   */
  has(clipRoot: string, version: string, topicPath: string, frameId: string): boolean {
    const cacheKey = `${clipRoot}::${version}::${topicPath}`
    const cache = this.caches.get(cacheKey) as FrameLruCache<unknown> | undefined
    return cache?.has(frameId) ?? false
  }

  /**
   * 播放门控就绪判定
   *
   * <p>直连模式：该路 topic 的整文件索引已就绪（下载解析完成，或确认整路无数据）即就绪——
   * 索引就绪后任意播放帧均可同步最近邻命中，无需逐帧查帧级 LRU。
   * 旧路径（后端代理）：无整路信号，退化为逐帧 has 判定。
   *
   * <p>// @vercel-react-best-practices/derived-state-cache: 纯派生查询，不触发请求
   */
  hasOrMissing(clipRoot: string, version: string, topicPath: string, frameId: string): boolean {
    if (this.has(clipRoot, version, topicPath, frameId)) return true
    if (BOS_DIRECT_TOPICS && isBosClipRoot(clipRoot)) {
      // 直连模式：整文件索引加载后任意帧均可同步最近邻命中（或整路 missing），
      // 门控按「索引就绪」判定而非逐帧查 LRU —— 帧级 LRU 会被追帧填充持续淘汰，
      // 若门控依赖逐帧命中，播放指针等待的帧可能被淘汰导致永久死锁（不追帧）
      const logKey = `${clipRoot}::${version}::${topicPath}`
      const ready = bosTopicReader.isIndexReady(logKey)
      if (!ready) {
        // 自愈：索引缺失（被其他 clip 淘汰 / 首次加载中断）且无进行中任务时，
        // fire-and-forget 触发重载；inflight 单飞去重，轮询重入不会重复下载。
        // 下载失败会在 loadIndex 内标记 EMPTY_INDEX（missing），门控随后放行，不会死锁。
        if (!bosTopicReader.hasInflight(logKey)) {
          void bosTopicReader.ensureIndex(clipRoot, version, topicPath).catch(() => {})
        }
      }
      return ready
    }
    return false
  }

  /** 清空某 clip 的所有 topic 缓存（clip 数据更新时） */
  clearClip(clipRoot: string, version: string): void {
    const prefix = `${clipRoot}::${version}::`
    for (const key of this.caches.keys()) {
      if (key.startsWith(prefix)) {
        this.caches.delete(key)
      }
    }
    for (const key of this.inflight.keys()) {
      if (key.startsWith(prefix)) {
        this.inflight.delete(key)
      }
    }
    bosTopicReader.clearClip(clipRoot, version)
  }

  /** 当前缓存的路数（监控用） */
  get topicCount(): number {
    return this.caches.size
  }

  /** 进行中的请求数（监控用） */
  get inflightCount(): number {
    return this.inflight.size
  }
}

/** 全局单例（整个应用共享一个缓存实例） */
export const topicFrameCache = new TopicFrameCache()
