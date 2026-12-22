/**
 * BOS topic 直连读取器（浏览器直连 BOS 下载 parquet 整文件，本地解析做帧对齐）
 *
 * <p>「BOS 直连数据流改造」阶段 2：topic 数据不再经 Java 后端 /topic-frame(s)
 * 逐帧代理（该路径对低频 topic 精确匹配不中返回 null，曾导致 strict-wait 死锁），
 * 改为：
 * <ol>
 *   <li>POST /clips/sign-topics 批量换取各路 topic data.parquet 的预签名 URL</li>
 *   <li>整文件下载（每路约 2~10MB）→ hyparquet 解析 frame_id + payload_json</li>
 *   <li>本地建 frame_id 排序索引，最近邻二分查询（复刻后端帧对齐语义）</li>
 *   <li>文件级 LRU 缓存 + Promise 单飞，上层（TopicFrameCache）按开关透明路由</li>
 * </ol>
 *
 * <p>与后端语义严格对齐（TopicParquetReader.buildIndex + TopicFrameCache.getPayload）：
 * 非数字 frame_id / 空 payload 跳过；同一 frame_id 多行取最后一行；
 * 精确匹配优先，未中取双向最近邻（|diff| 更小者，相等时取 floor）。
 *
 * <p>开关：VITE_BOS_DIRECT_TOPICS === 'true' 且 clipRoot 为 bos:/ 路径。
 *
 * @module services/topicData/BosTopicReader
 */

import { decompress } from 'fzstd'
import { parquetReadObjects } from 'hyparquet'

import type { TopicFrame } from './types'

/** topic 直连开关（与成员的 VITE_BOS_DIRECT_MEMBERS 独立，可单独回滚） */
export const BOS_DIRECT_TOPICS = import.meta.env.VITE_BOS_DIRECT_TOPICS === 'true'

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api/data/viz`

/** 签名 URL 提前失效余量（过期前 5 分钟视为失效，避免播放中途 403） */
const EXPIRE_SKEW_MS = 5 * 60 * 1000

/** topic 索引缓存总权重上限（与后端 Caffeine MAX_WEIGHT_BYTES 对齐，近似按 UTF-16 字符计） */
const MAX_INDEX_WEIGHT = 100 * 1024 * 1024

interface SignedTopicItem {
  topicPath: string
  signedUrl: string
  size: number
}

interface SignedTopicsResp {
  expireSeconds: number
  topics: (SignedTopicItem | null)[]
}

/** 签名缓存条目（url 为 null 表示对象不存在 → 整路 missing） */
interface SignCacheEntry {
  url: string | null
  size: number
  expireAt: number
}

/**
 * 单路 topic 的解析索引
 *
 * <p>三个数组同序：frameIds 升序（bigint 纳秒，超出 Number 安全范围必须用 bigint），
 * payloads / matchedIds 为对应行的 payload 与原始 frame_id 字符串。
 */
interface TopicIndex {
  frameIds: bigint[]
  matchedIds: string[]
  payloads: unknown[]
  /** 近似权重（用于 LRU 淘汰，口径与后端 estimateWeight 一致） */
  weight: number
}

/** 空索引哨兵：对象不存在 / 解析后无有效行 → 整路按 missing 处理 */
const EMPTY_INDEX: TopicIndex = { frameIds: [], matchedIds: [], payloads: [], weight: 0 }

async function parseCommonResult<T>(resp: Response): Promise<T> {
  const body = (await resp.json().catch(() => ({}))) as { code?: number; msg?: string; data?: T }
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `请求失败: ${resp.status}`)
  }
  return body.data as T
}

/** 升序 bigint 数组最近邻：返回下标（-1 = 空数组），相等时取 floor（与后端 chooseNearest 一致） */
function nearestIndex(ids: bigint[], target: bigint): number {
  if (ids.length === 0) return -1
  // lower_bound：第一个 >= target 的位置
  let lo = 0
  let hi = ids.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ids[mid] < target) lo = mid + 1
    else hi = mid
  }
  if (lo < ids.length && ids[lo] === target) return lo
  const ceilIdx = lo < ids.length ? lo : -1
  const floorIdx = lo - 1
  if (floorIdx < 0) return ceilIdx
  if (ceilIdx < 0) return floorIdx
  const floorDiff = target - ids[floorIdx]
  const ceilDiff = ids[ceilIdx] - target
  return floorDiff <= ceilDiff ? floorIdx : ceilIdx
}

/** BOS topic 直连读取器（全局单例，见文件末尾导出） */
export class BosTopicReader {
  /** cacheKey (clipRoot::version::topicPath) → 签名缓存 */
  private signedCache = new Map<string, SignCacheEntry>()

  /** cacheKey → 解析后的整文件索引（LRU：Map 插入序 = 访问序） */
  private indexCache = new Map<string, TopicIndex>()

  /** cacheKey → 进行中的加载任务（Promise 单飞，同路并发只下载一次） */
  private inflight = new Map<string, Promise<TopicIndex>>()

  /** 当前索引总权重（与 indexCache 同步维护） */
  private currentWeight = 0

  /**
   * 批量确保多路 topic 索引就绪（签名 → 并发下载 → 解析入库）
   *
   * <p>// @vercel-react-best-practices/async-parallel: 各路文件独立，Promise.all 并发
   */
  async ensureIndexes(
    clipRoot: string,
    version: string,
    topicPaths: readonly string[],
    signal?: AbortSignal,
  ): Promise<void> {
    // 1. 批量签名（跳过缓存仍有效的路）
    const toSign = topicPaths.filter((tp) => {
      const entry = this.signedCache.get(this.cacheKeyOf(clipRoot, version, tp))
      return !entry || entry.expireAt <= Date.now()
    })
    if (toSign.length > 0) {
      await this.signTopics(clipRoot, version, toSign, signal)
    }
    // 2. 并发下载 + 解析（缓存命中的路内部直接返回）
    await Promise.all(
      topicPaths.map((tp) => this.ensureIndex(clipRoot, version, tp, signal)),
    )
  }

  /**
   * 单帧查询（同步最近邻；要求索引已由 ensureIndex/getFrame 加载）
   *
   * @returns 最近邻帧；索引未加载 / 为空 / frameId 非数字返回 null
   */
  lookupNearest(cacheKey: string, frameId: string): TopicFrame<unknown> | null {
    const index = this.indexCache.get(cacheKey)
    if (!index || index.frameIds.length === 0) return null
    let target: bigint
    try {
      target = BigInt(frameId)
    } catch {
      return null
    }
    const idx = nearestIndex(index.frameIds, target)
    if (idx < 0) return null
    // LRU touch（权重不变，仅刷新访问序）
    this.indexCache.delete(cacheKey)
    this.indexCache.set(cacheKey, index)
    return {
      frameId,
      matchedFrameId: index.matchedIds[idx],
      messageType: null,
      payload: index.payloads[idx],
    }
  }

  /**
   * 单帧异步查询（未加载则先下载整文件），供 TopicFrameCache.get 直连分支使用
   */
  async getFrame<T>(
    clipRoot: string,
    version: string,
    topicPath: string,
    frameId: string,
    signal?: AbortSignal,
  ): Promise<TopicFrame<T> | null> {
    const cacheKey = this.cacheKeyOf(clipRoot, version, topicPath)
    await this.ensureIndex(clipRoot, version, topicPath, signal)
    return this.lookupNearest(cacheKey, frameId) as TopicFrame<T> | null
  }

  /** 整路是否确认无数据（签名返回对象不存在，或解析后无有效行） */
  isMissing(cacheKey: string): boolean {
    return this.indexCache.get(cacheKey) === EMPTY_INDEX
  }

  /** 整路索引是否已就绪（已下载解析，或确认 missing） */
  isIndexReady(cacheKey: string): boolean {
    return this.indexCache.has(cacheKey)
  }

  /** [诊断] 整路索引是否正在下载中（用于区分「下载慢」与「下载失败」） */
  hasInflight(cacheKey: string): boolean {
    return this.inflight.has(cacheKey)
  }

  /** 清空所有缓存（切 clip / 卸载时） */
  clear(): void {
    this.signedCache.clear()
    this.indexCache.clear()
    this.inflight.clear()
    this.currentWeight = 0
  }

  /** 清空某 clip 的缓存（与 TopicFrameCache.clearClip 对齐） */
  clearClip(clipRoot: string, version: string): void {
    const prefix = `${clipRoot}::${version}::`
    for (const key of [...this.signedCache.keys()]) {
      if (key.startsWith(prefix)) this.signedCache.delete(key)
    }
    for (const key of [...this.indexCache.keys()]) {
      if (key.startsWith(prefix)) {
        this.currentWeight -= this.indexCache.get(key)!.weight
        this.indexCache.delete(key)
      }
    }
    for (const key of [...this.inflight.keys()]) {
      if (key.startsWith(prefix)) this.inflight.delete(key)
    }
  }

  // ==================== 内部 ====================

  private cacheKeyOf(clipRoot: string, version: string, topicPath: string): string {
    return `${clipRoot}::${version}::${topicPath}`
  }

  /** 批量签名（一次请求多路；对象不存在的路缓存 url=null 哨兵避免反复签名） */
  private async signTopics(
    clipRoot: string,
    version: string,
    topicPaths: readonly string[],
    signal?: AbortSignal,
  ): Promise<void> {
    const resp = await fetch(`${API_BASE}/clips/sign-topics`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clipRoot, version, topicPaths }),
      signal,
    })
    const data = await parseCommonResult<SignedTopicsResp>(resp)
    const expireAt = Date.now() + data.expireSeconds * 1000 - EXPIRE_SKEW_MS
    topicPaths.forEach((tp, i) => {
      const item = data.topics[i]
      const key = this.cacheKeyOf(clipRoot, version, tp)
      if (item) {
        this.signedCache.set(key, { url: item.signedUrl, size: item.size, expireAt })
      } else {
        // 对象不存在：记录哨兵，下载阶段直接按 missing 处理
        this.signedCache.set(key, { url: null, size: 0, expireAt })
      }
    })
  }

  /**
   * 单路索引加载（缓存 → 单飞 → 签名 → 下载 → 解析）
   *
   * <p>公开供播放门控自愈：发现索引缺失（被淘汰/加载中断）时 fire-and-forget
   * 触发重载，inflight 单飞保证并发去重。
   */
  async ensureIndex(
    clipRoot: string,
    version: string,
    topicPath: string,
    signal?: AbortSignal,
  ): Promise<TopicIndex> {
    const cacheKey = this.cacheKeyOf(clipRoot, version, topicPath)
    const cached = this.indexCache.get(cacheKey)
    if (cached) {
      // LRU touch
      this.indexCache.delete(cacheKey)
      this.indexCache.set(cacheKey, cached)
      return cached
    }
    let task = this.inflight.get(cacheKey)
    if (!task) {
      task = (async () => {
        try {
          return await this.loadIndex(clipRoot, version, topicPath, cacheKey, signal)
        } catch (e) {
          // 主动取消（切相机/切 clip/seek）不缓存失败态，下次重新加载
          if (signal?.aborted) throw e
          // 下载/解析失败 → 整路标记 missing，避免播放门控永久阻塞
          // （topic 为装饰性数据，单路失败不应卡死播放，与后端缺失帧跳过语义一致）
          this.putIndex(cacheKey, EMPTY_INDEX)
          return EMPTY_INDEX
        } finally {
          this.inflight.delete(cacheKey)
        }
      })()
      this.inflight.set(cacheKey, task)
    }
    return task
  }

  private async loadIndex(
    clipRoot: string,
    version: string,
    topicPath: string,
    cacheKey: string,
    signal?: AbortSignal,
  ): Promise<TopicIndex> {
    // 签名（缓存优先）
    let entry = this.signedCache.get(cacheKey)
    if (!entry || entry.expireAt <= Date.now()) {
      await this.signTopics(clipRoot, version, [topicPath], signal)
      entry = this.signedCache.get(cacheKey)
    }
    if (!entry || entry.url === null) {
      // topic 对象不存在 → 整路 missing（前端据此放行播放门控）
      this.putIndex(cacheKey, EMPTY_INDEX)
      return EMPTY_INDEX
    }

    const buf = await this.fetchParquetWithResign(
      cacheKey, entry.url, entry.size, clipRoot, version, topicPath, signal,
    )
    const index = await this.parseParquet(buf)
    const finalIndex = index.frameIds.length === 0 ? EMPTY_INDEX : index
    this.putIndex(cacheKey, finalIndex)
    return finalIndex
  }

  /** 整文件下载；403 视为签名过期，重签一次重试（与 bosDirect 策略一致） */
  private async fetchParquetWithResign(
    cacheKey: string,
    url: string,
    size: number,
    clipRoot: string,
    version: string,
    topicPath: string,
    signal?: AbortSignal,
  ): Promise<ArrayBuffer> {
    let resp = await fetch(url, { signal })
    if (resp.status === 403) {
      await this.signTopics(clipRoot, version, [topicPath], signal)
      const fresh = this.signedCache.get(cacheKey)
      if (!fresh?.url) throw new Error(`topic 重签失败: ${topicPath}`)
      resp = await fetch(fresh.url, { signal })
    }
    if (!resp.ok) {
      throw new Error(`topic parquet 下载失败 (${resp.status}): ${topicPath}`)
    }
    const buf = await resp.arrayBuffer()
    if (size > 0 && buf.byteLength !== size) {
      console.log(`[bosTopic] 大小不一致 topic=${topicPath} expect=${size} got=${buf.byteLength}`)
    }
    return buf
  }

  /**
   * hyparquet 解析 frame_id + payload_json 两列，建排序索引
   *
   * <p>跳过规则与后端 buildIndex 一致：空/非数字 frame_id、空 payload。
   * 同一 frame_id 多行以最后一行为准（Map.set 覆盖）。
   */
  private async parseParquet(buf: ArrayBuffer): Promise<TopicIndex> {
    const rows = await parquetReadObjects({
      file: {
        byteLength: buf.byteLength,
        slice: (start: number, end?: number) => buf.slice(start, end),
      },
      columns: ['frame_id', 'payload_json'],
      // hyparquet 内置仅支持 UNCOMPRESSED/SNAPPY，数据管道产出的 parquet 多为 ZSTD 压缩，
      // 需注入纯 JS 解压器，否则整路解析失败被误判为 missing
      compressors: {
        ZSTD: (data: Uint8Array, outputLength: number) => {
          const out = decompress(data)
          if (out.length !== outputLength) {
            throw new Error(`zstd 解压长度不符: ${out.length} != ${outputLength}`)
          }
          return out
        },
      },
    })

    const map = new Map<bigint, { fid: string; payload: unknown; len: number }>()
    for (const row of rows) {
      const fidRaw: unknown = row['frame_id']
      const fid = fidRaw == null ? '' : String(fidRaw)
      if (!fid) continue
      let fidNum: bigint
      try {
        fidNum = BigInt(fid)
      } catch {
        continue // 非数字 frame_id 跳过（对齐后端 skippedNonNumericFid）
      }
      const payloadRaw: unknown = row['payload_json']
      if (payloadRaw == null) continue
      const payloadStr = typeof payloadRaw === 'string' ? payloadRaw : JSON.stringify(payloadRaw)
      if (!payloadStr) continue
      let payload: unknown
      try {
        payload = JSON.parse(payloadStr)
      } catch {
        continue // payload 非法 JSON 跳过（对齐后端反序列化失败返回 null）
      }
      map.set(fidNum, { fid, payload, len: payloadStr.length })
    }

    const frameIds = [...map.keys()].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    const matchedIds: string[] = new Array(frameIds.length)
    const payloads: unknown[] = new Array(frameIds.length)
    let weight = 0
    frameIds.forEach((k, i) => {
      const entry = map.get(k)!
      matchedIds[i] = entry.fid
      payloads[i] = entry.payload
      weight += entry.len * 2 + 48 // UTF-16 近似 + 节点开销（对齐后端 estimateWeight）
    })
    return { frameIds, matchedIds, payloads, weight }
  }

  /** 写入索引并按总权重上限做 LRU 淘汰 */
  private putIndex(cacheKey: string, index: TopicIndex): void {
    const existing = this.indexCache.get(cacheKey)
    if (existing) {
      this.currentWeight -= existing.weight
      this.indexCache.delete(cacheKey)
    }
    // 同 clip（clipRoot::version::）的所有 topic 索引被播放门控共同依赖，
    // 禁止互相淘汰：总权重超限时 5 路索引会 LRU 轮转（A 入库挤掉 B、B 重载又挤掉 A），
    // 门控看到索引未就绪即阻塞，播放指针停滞后不再追帧重载，形成永久死锁
    const clipPrefix = cacheKey.slice(0, cacheKey.lastIndexOf('::') + 2)
    // 超限时仅淘汰「其他 clip」的最久未访问条目；若只剩同 clip 条目则容忍暂时超限
    while (this.indexCache.size > 0 && this.currentWeight + index.weight > MAX_INDEX_WEIGHT) {
      let victim: string | undefined
      for (const key of this.indexCache.keys()) {
        if (!key.startsWith(clipPrefix)) {
          victim = key
          break
        }
      }
      if (victim === undefined) break
      this.currentWeight -= this.indexCache.get(victim)!.weight
      this.indexCache.delete(victim)
    }
    this.indexCache.set(cacheKey, index)
    this.currentWeight += index.weight
  }
}

/** 全局单例（与 topicFrameCache 生命周期一致） */
export const bosTopicReader = new BosTopicReader()
