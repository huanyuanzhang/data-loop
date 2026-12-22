/**
 * GtPcdLoader —— GT 逐关键帧点云加载（纯类，入参注入，无 React；设计 §4.7 / M5-6）
 *
 * <p>镜像 GtFrameLoader 范式：deps 注入 / epoch 竞态守卫 / inflight 去重 / AbortController /
 * failedFrames 哨兵 / putLru。键 = realIndex:lidarId（与 GT 标注版本无关：URL 源自标准化
 * datasetIndex.frames[kf].pointClouds[id]，切标注版本天然保留命中，§4.8 选择性失效）。
 *
 * <p>LRU 容量动态 = 预取帧数(5) × 选中 lidar 数（setLidarCount 更新）；PCDLoader.parse → number[] 一次转换 Float32Array 缓存，
 * 命中零解析直接供 Points.updateData（M5-7 IData 放宽）。±2 序数预取（kfIndices 派生域）。
 *
 * <p>URL 推导镜像 useFusionProjection.fetchAndDecodePcd：label → fetchLabelBufferDirect；
 * BOS_DIRECT_MEMBERS && isBosClipRoot → fetchMemberBufferDirect；其余 → buildMemberUrlBySource
 * + fetch arrayBuffer。失败 → failedFrames 哨兵 + null（调用方沿用上一帧 / 空场景，不阻塞播放）。
 *
 * @module pages/GtAnnotationPage/gt/GtPcdLoader
 */

import type { DataSource, FrameInfo } from '../../../types'
import { BOS_DIRECT_MEMBERS, buildMemberUrlBySource } from '../../../services/api'
import { fetchMemberBufferDirect, isBosClipRoot } from '../../../services/bosDirect'
import type { BosPriority } from '../../../services/bosGate'
import { fetchLabelBufferDirect } from '../../../services/labelDirect'
import { PCDLoader } from '../../../engine/PCDLoader'

/** 加载器入参（数据源 + 帧列表；clip 身份决定生命周期）
 *
 * <p>不含 kfIndices：PCD LRU 键 = realIndex:lidarId 与 GT 标注版本无关，切版本须保留命中
 * （§4.8 选择性失效）；序数预取域由 prefetch 逐次传入（版本切换可能偏移域）。 */
export interface GtPcdLoaderDeps {
  source: DataSource
  frames: FrameInfo[]
  /** 帧级失败回调（失败 / 超时哨兵标记后调用；abort / 陈旧结果不调用） */
  onFrameFailed?: (realIndex: number, lidarId: string) => void
}

/** 解析后的点云数据（Float32Array 一次转换缓存；供 Points.updateData 零解析复用） */
export interface GtPcdData {
  position: Float32Array
  color: Float32Array
  intensity: Float32Array
}

/** 预取窗口 ±2 关键帧 */
const PREFETCH_WINDOW = 2
/** 预取覆盖帧数 = ±2 窗口 + 当前帧；LRU 容量 = 此值 × 选中 lidar 数（动态，避免多路互相淘汰） */
const PREFETCH_FRAMES = PREFETCH_WINDOW * 2 + 1
/** 单路加载超时（ms）：MB 级 PCD 传输预算（P0 stopgap 调大；精确传输起点计时留 P1） */
const LOAD_TIMEOUT_MS = 30_000
/** 超时 race 哨兵错误消息（区分网络失败 / 超时） */
const TIMEOUT_MSG = 'GT_PCD_TIMEOUT'
/** 超时可重试预算：首次超时不哨兵，退避重试至多 2 次，耗尽才永久失败（排队超时非真失败） */
const MAX_TIMEOUT_RETRY = 2

/** 镜像 useFramePlayer / GtFrameLoader：abort 不计失败 */
function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}

export class GtPcdLoader {
  private readonly deps: GtPcdLoaderDeps
  /** PCD LRU（键 = realIndex:lidarId；插入序 = 近期序） */
  private readonly lru = new Map<string, GtPcdData>()
  /** LRU 容量（动态 = 预取帧数 × 选中 lidar 数；setLidarCount 更新，默认单路 5） */
  private lruCapacity = PREFETCH_FRAMES
  /** 在途请求去重（键 → promise） */
  private readonly inflight = new Map<string, Promise<GtPcdData | null>>()
  /** 在途 AbortController（fetch 可中断；直连签名链路靠 epoch 丢弃陈旧结果） */
  private readonly controllers = new Map<string, AbortController>()
  /** epoch：dispose 递增，陈旧在途结果丢弃 */
  private epoch = 0
  /** 导航代际：beginNavigation（手动 seek）递增，独立于 epoch；旧代际在途 abort + 丢弃 */
  private navGeneration = 0
  private disposed = false

  /** 失败键哨兵（realIndex:lidarId；标记不循环重试、不阻塞；dispose 清空） */
  readonly failedFrames = new Set<string>()
  /** 失败归因（键 → fail/timeout；与 failedFrames 同生命周期） */
  readonly failReasons = new Map<string, 'fail' | 'timeout'>()
  /** 超时重试计数（键 → 已重试次数；可重试超时不进 failedFrames，预算耗尽才哨兵） */
  private readonly timeoutRetries = new Map<string, number>()

  constructor(deps: GtPcdLoaderDeps) {
    this.deps = deps
  }

  /**
   * 加载单路单帧点云（LRU 命中零解析；失败哨兵不循环重试；无 handle → null）。
   *
   * <p>失败 → failedFrames + null（不抛、不阻塞）；epoch 变更 / dispose → 陈旧结果丢弃返回 null。
   */
  async load(realIndex: number, lidarId: string, priority: BosPriority = 'current'): Promise<GtPcdData | null> {
    if (this.disposed) return null
    const key = `${realIndex}:${lidarId}`
    const cached = this.lru.get(key)
    if (cached) {
      this.putLru(key, cached)
      return cached
    }
    if (this.failedFrames.has(key)) return null
    const existing = this.inflight.get(key)
    if (existing) return existing

    const handle = this.deps.frames[realIndex]?.pointClouds[lidarId]
    if (!handle) return null

    const epoch = this.epoch
    const navGen = this.navGeneration
    const controller = new AbortController()
    this.controllers.set(key, controller)
    const promise = this.fetchPcd(key, handle, controller.signal, epoch, navGen, priority).finally(() => {
      // 条件清理：beginNavigation 已清表并可能启动同键新请求，旧 promise 不得误删新条目
      if (this.inflight.get(key) === promise) this.inflight.delete(key)
      if (this.controllers.get(key) === controller) this.controllers.delete(key)
    })
    this.inflight.set(key, promise)
    return promise
  }

  /** ±2 序数预取（fire-and-forget；命中 / 失败 / 在途跳过；边缘钳位）
   *
   * @param kfIndices 当前 GT 域关键帧真实索引升序（逐次传入；版本切换偏移域不影响 LRU 命中） */
  prefetch(
    centerOrdinal: number,
    kfIndices: number[],
    lidarIds: Iterable<string>,
    window: number = PREFETCH_WINDOW,
  ): void {
    if (this.disposed) return
    const len = kfIndices.length
    const ids = Array.from(lidarIds)
    for (let d = -window; d <= window; d++) {
      const ord = centerOrdinal + d
      if (ord < 0 || ord >= len) continue
      const realIndex = kfIndices[ord]
      for (const lidarId of ids) {
        const key = `${realIndex}:${lidarId}`
        if (this.lru.has(key) || this.failedFrames.has(key) || this.inflight.has(key)) continue
        void this.load(realIndex, lidarId, 'prefetch')
      }
    }
  }

  /** 设置选中 lidar 路数 → LRU 容量 = 预取帧数 × 路数（多路预取不互相淘汰；调用方帧变化时更新） */
  setLidarCount(count: number): void {
    this.lruCapacity = PREFETCH_FRAMES * Math.max(1, count)
  }

  /**
   * 导航代际推进（手动 seek 调用；播放态不调用，门控语义不变）：
   * abort 全部旧代际在途请求释放连接 + 清在途表；随后当前帧 load 属新代际。
   * LRU / 哨兵保留（导航非 clip 切换，命中仍有效）。
   */
  beginNavigation(): void {
    this.navGeneration++
    for (const controller of this.controllers.values()) controller.abort()
    this.controllers.clear()
    this.inflight.clear()
  }

  /**
   * 同步就绪谓词（播放门控用，零网络）：每路 LRU 命中 / 失败哨兵 / 无句柄 → 就绪；
   * 有句柄但未命中且未失败（在途 / 未启动）→ 未就绪。
   */
  isReady(realIndex: number, lidarIds: Iterable<string>): boolean {
    for (const lidarId of lidarIds) {
      const key = `${realIndex}:${lidarId}`
      if (this.lru.has(key) || this.failedFrames.has(key)) continue
      if (!this.deps.frames[realIndex]?.pointClouds[lidarId]) continue
      return false
    }
    return true
  }

  /** 同步失败谓词（跳帧用）：任一选中 lidar 命中失败哨兵 → 该帧不可播 */
  isFailed(realIndex: number, lidarIds: Iterable<string>): boolean {
    for (const lidarId of lidarIds) {
      if (this.failedFrames.has(`${realIndex}:${lidarId}`)) return true
    }
    return false
  }

  /** 卸载：取消在途 + 清 LRU / 哨兵 */
  dispose(): void {
    this.disposed = true
    this.epoch++
    for (const controller of this.controllers.values()) controller.abort()
    this.controllers.clear()
    this.inflight.clear()
    this.lru.clear()
    this.failedFrames.clear()
    this.failReasons.clear()
    this.timeoutRetries.clear()
  }

  // -----------------------------------------------------------------------
  // 内部
  // -----------------------------------------------------------------------

  /** 单路 fetch + 解析 + 一次转换缓存（epoch 守卫；10s 超时 race；失败 / 超时标记哨兵 + 归因） */
  private async fetchPcd(
    key: string,
    handle: string,
    signal: AbortSignal,
    epoch: number,
    navGen: number,
    priority: BosPriority,
  ): Promise<GtPcdData | null> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const fetchPromise = this.fetchBuffer(handle, signal, priority)
      // 超时 race 后落败分支的 rejection 需吞掉，避免 unhandledrejection
      fetchPromise.catch(() => {})
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(TIMEOUT_MSG)), LOAD_TIMEOUT_MS)
      })
      const buffer = await Promise.race([fetchPromise, timeoutPromise])
      // 陈旧 / 已哨兵（超时后慢请求迟到）→ 丢弃，不回填缓存
      if (
        this.epoch !== epoch ||
        this.navGeneration !== navGen ||
        this.disposed ||
        this.failedFrames.has(key)
      ) {
        return null
      }
      const result = new PCDLoader().parse(buffer, '')
      const data: GtPcdData = {
        position: Float32Array.from(result.position),
        color: Float32Array.from(result.color),
        intensity: Float32Array.from(result.intensity),
      }
      // 成功 → 清超时重试预算 + 归因（此前可重试超时残留）
      this.timeoutRetries.delete(key)
      this.failReasons.delete(key)
      this.putLru(key, data)
      return data
    } catch (err) {
      if (
        isAbortError(err) ||
        this.epoch !== epoch ||
        this.navGeneration !== navGen ||
        this.disposed
      ) {
        return null
      }
      const timedOut = err instanceof Error && err.message === TIMEOUT_MSG
      // 超时中断在途请求释放带宽 + 闸门槽位（fetchBuffer 的 AbortError 已被上方 catch 吞掉）
      if (timedOut) this.controllers.get(key)?.abort()
      const sep = key.indexOf(':')
      if (timedOut) {
        // 排队超时非真失败：退避重试至预算耗尽才永久哨兵
        const retries = (this.timeoutRetries.get(key) ?? 0) + 1
        if (retries > MAX_TIMEOUT_RETRY) {
          this.timeoutRetries.delete(key)
          this.failedFrames.add(key)
          this.failReasons.set(key, 'timeout')
          console.warn('[GtPcdLoader] 点云加载失败(超时重试耗尽):', key, err)
          this.deps.onFrameFailed?.(Number(key.slice(0, sep)), key.slice(sep + 1))
        } else {
          // 可重试：不进 failedFrames，保留 timeout 归因（调用方沿用上一帧）
          this.timeoutRetries.set(key, retries)
          this.failReasons.set(key, 'timeout')
        }
        return null
      }
      // 非超时（网络失败 / 损坏）→ 永久失败哨兵（原语义）
      this.failedFrames.add(key)
      this.failReasons.set(key, 'fail')
      console.warn('[GtPcdLoader] 点云加载失败:', key, err)
      this.deps.onFrameFailed?.(Number(key.slice(0, sep)), key.slice(sep + 1))
      return null
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  /** 数据源分支（镜像 useFusionProjection.fetchAndDecodePcd） */
  private async fetchBuffer(handle: string, signal: AbortSignal, priority: BosPriority): Promise<ArrayBuffer> {
    const source = this.deps.source
    if (source.kind === 'label') {
      const buf = await fetchLabelBufferDirect(handle, signal)
      if (!buf) throw new Error('点云加载失败: 直连获取失败')
      return buf
    }
    if (BOS_DIRECT_MEMBERS && isBosClipRoot(source.clipRoot)) {
      const buf = await fetchMemberBufferDirect(source.clipRoot, source.version, handle, signal, priority)
      if (!buf) throw new Error('点云加载失败: 成员不存在')
      return buf
    }
    const resp = await fetch(buildMemberUrlBySource(source, handle), { signal })
    if (!resp.ok) throw new Error(`点云加载失败: ${resp.status}`)
    return resp.arrayBuffer()
  }

  /** LRU 写入 + 近期序提升 + 容量淘汰 */
  private putLru(key: string, data: GtPcdData): void {
    this.lru.delete(key)
    this.lru.set(key, data)
    while (this.lru.size > this.lruCapacity) {
      const oldest = this.lru.keys().next().value
      if (oldest === undefined) break
      this.lru.delete(oldest)
    }
  }
}