/**
 * useFramePlayer - 多相机分区缓存播放器（v2 性能重构）
 *
 * 职责：
 *   1. 维护 cameraId → CameraCache 的多相机分区缓存：
 *      主相机（front_wide/front_long）LRU 300 帧、其他相机 LRU 100 帧（滑动窗口）
 *   2. 批量预取：POST /v2/clips/members 按批拉取（主相机每批 7 帧 / 其他每批 6 帧），
 *      替代旧「逐帧 GET /member」的高延迟方案
 *   3. 主相机后台预下载链：数据加载后为每个主相机启动独立任务，
 *      从帧 0 每批 7 帧顺序下到 300 帧，不阻塞首屏渲染
 *   4. 其他相机预热链：切到非主相机时启动，从当前帧每批 6 帧持续下到视频末尾；
 *      已播放帧靠 LRU 自然剔除，内存维持 100 帧滑动窗口
 *   5. 水位线续传：播放中缓存剩余连续就绪 < 4 帧时自动补拉下一批（兜底）
 *   6. 起播缓冲原语：ensureFrames（主 50 帧 / 其他 10 帧，阈值由 playBuffer 暴露）
 *   7. 竞态防护：切 clip/version/索引时清空全部分区；切相机不清缓存（常驻）
 *
 * 数据流（与设计文档 playback-optimization-design.md 对齐）：
 *   加载 → 主相机后台链 0→300 帧（不阻塞渲染）+ 选中相机首帧
 *   切到其他相机 → 预热链从当前帧下到末尾（不阻塞渲染）
 *   点播放 → ensureFrames（主 50 / 其他 10）→ 起播
 *   播放中 → 预热链 + 水位线续传，持续领先播放指针
 *
 * 遵循 React best practices:
 *   - rerender-split-combined-hooks: 缓存存储与两类下载调度（预热链/续传）分离
 *   - rerender-functional-setstate: setIsLoading 仅同步布尔，计数用 ref 维护
 *   - js-index-maps / js-set-map-lookups: 分区缓存与在途去重用 Map/Set O(1)
 *   - async-cheap-condition-before-await: fetch 前先同步过滤缓存/在途/无图帧
 *   - js-combine-iterations: 单次遍历同时收集 refs 与帧号
 *   - js-early-exit: 空批/越界/无图帧提前返回
 *
 * @module hooks/useFramePlayer
 */

import { useCallback, useEffect, useRef, useState } from 'react'

import type { DataSource, DatasetIndex } from '../types'
import { fetchMembersBySource } from '../services/api'
import { topicFrameCache } from '@/services/topicData'
import { collectDefaultTopicChannels } from '@/pages/ViewerPage/components/views/QuickAnnotateView/layers/TopicLayerRegistry'

// ── 主相机 vs 其他相机的差异化下载策略参数 ─────────────────────────

/** 主相机白名单（前视广角 + 前视长焦；其余含 front_short 均为「其他」） */
export const PRIMARY_CAMERA_IDS: ReadonlySet<string> = new Set(['front_wide', 'front_long'])
/** 主相机：预下载链单批帧数 */
const MAIN_SLICE_SIZE = 7
/** 主相机：预下载目标 / 缓存 LRU 上限 */
const MAIN_CACHE_SIZE = 300
/** 主相机：起播门槛（连续就绪帧数） */
const MAIN_PLAY_BUFFER = 50
/** 其他相机：缓存 LRU 上限（安全上限；实际窗口由已播释放 + 领先 40 控制） */
const SECONDARY_CACHE_SIZE = 100
/** 主/次相机播放帧的压缩目标高度（480p：平衡清晰度与内存/带宽；缩略图仍走默认 150p） */
const PLAYBACK_COMPRESS_HEIGHT = 480
/** 次相机：起播阻塞加载的帧数（loading 等待） */
const SECONDARY_START_FRAMES = 30
/** 次相机：串行追帧领先上限（已下载未播放帧数） */
const SECONDARY_LEAD_LIMIT = 50
/** 次相机：卡顿恢复门槛（连续就绪帧数，低于起播门槛以快速恢复） */
const SECONDARY_RESUME_FRAMES = 10
/** 次相机：追帧批量大小（每批 POST 帧数，与主相机一致，摊薄 HTTP round-trip） */
const SECONDARY_BATCH_SIZE = 7
/** 次相机：追帧器领先已满时的轮询间隔（ms） */
const SECONDARY_LOOP_POLL_MS = 50
/** 水位线：主相机缓存剩余连续就绪帧低于此值即补拉下一批 */
const LOW_WATERLINE = 4
/** ensureFrames 等待在途请求的轮询间隔（ms） */
const INFLIGHT_POLL_MS = 50
/** ensureFrames 兜底超时（ms）：网络异常持续失败时放弃阻塞，避免起播 loading 卡死 */
const ENSURE_TIMEOUT_MS = 10000

/**
 * 预取/门控的 topic 通道集合（单一事实来源：默认 Layer 订阅的并集）
 *
 * <p>双重预取：/index 加载后预取第 0 帧（触发后端 parquet 全量缓存）+ 起播时预取 30 帧。
 * 同 1 路串行避免并发触发多次 parquet 全量加载；不同路并行。
 */
const DEFAULT_TOPIC_PATHS = collectDefaultTopicChannels()

/**
 * 收集帧区间内的 topic 句柄 frameId（去重）
 *
 * <p>句柄模式下（/clips/index 传 topics 白名单）从 {@code frames[i].topics}
 * 的 '路径#frameId' 句柄取精确对齐的 frameId（与同帧图片/点云天然对齐）；
 * 句柄为空的帧跳过（该帧该路无对齐数据，无需预取）。
 *
 * <p>兜底：索引无 topics 字段（旧后端）时退化为帧时间戳（由后端做最近邻匹配）。
 */
function collectTopicHandleFrameIds(
  datasetIndex: DatasetIndex | null,
  from: number,
  to: number,
): string[] {
  if (!datasetIndex) return []
  const ids = new Set<string>()
  for (let i = from; i < to; i++) {
    const frame = datasetIndex.frames[i]
    if (!frame) continue
    const topicsMap = frame.topics
    if (topicsMap == null) {
      if (frame.timestamp) ids.add(frame.timestamp)
      continue
    }
    for (const tp of DEFAULT_TOPIC_PATHS) {
      const handle = topicsMap[tp]
      if (!handle) continue
      const fid = handle.slice(handle.lastIndexOf('#') + 1)
      if (fid) ids.add(fid)
    }
  }
  return Array.from(ids)
}

/** 单个相机的缓存分区 */
interface CameraCache {
  /** frameIndex → ImageBitmap（Map 插入序 = LRU 序） */
  frames: Map<number, ImageBitmap>
  /** 批量在途帧（去重） */
  inflight: Set<number>
  /** 单帧在途请求（去重），键为 frameIndex */
  singleLoading: Map<number, Promise<ImageBitmap | null>>
  /** 已标记下载失败的帧（永久缺失，播放时直接跳过） */
  failedFrames: Set<number>
}

interface FramePlayerOptions {
  /** 数据源（clip 或 label），决定成员寻址与读取方式 */
  source: DataSource | null
  /** 数据集索引 */
  datasetIndex: DatasetIndex | null
  /** 当前选中相机 ID */
  cameraId: string
  /** 当前帧索引（驱动水位线续传） */
  currentFrameIndex: number
}

/** 单帧播放器接口 */
export interface FramePlayer {
  /** 同步获取当前相机已缓存的帧位图（未就绪返回 null） */
  getFrame: (frameIndex: number) => ImageBitmap | null
  /** 同步获取指定相机已缓存的帧位图（多路播放用） */
  getFrameOf: (cameraId: string, frameIndex: number) => ImageBitmap | null
  /** 异步加载当前相机单帧（seek 降级路径，走 GET /member 480p；命中缓存立即返回） */
  loadFrame: (frameIndex: number) => Promise<ImageBitmap | null>
  /** 从 fromIndex 起连续就绪的帧数（含无图帧，用于起播门控与水线判断） */
  getConsecutiveReady: (fromIndex: number) => number
  /** 多路：从 fromIndex 起所有指定相机都连续就绪的帧数 */
  getConsecutiveReadyAll: (fromIndex: number, cameraIds: string[]) => number
  /** 异步确保当前相机 [fromIndex, fromIndex+count) 连续就绪；到末尾或超时返回 */
  ensureFrames: (fromIndex: number, count: number) => Promise<void>
  /** 是否有帧正在后台加载 */
  isLoading: boolean
  /** 当前相机是否为主相机 */
  isPrimaryCamera: boolean
  /** 当前相机起播门槛帧数（主 50 / 其他 30） */
  playBuffer: number
  /** 次相机卡顿恢复门槛帧数（连续就绪帧数，低于起播门槛以快速恢复） */
  resumeThreshold: number
  /** seek 目标是否允许（主相机限制在已缓存窗口内，其他相机允许并走单帧降级） */
  canSeek: (frameIndex: number) => boolean
  /** 次相机：起播加载 18 帧 480p 并启动串行追帧；返回是否成功（false=取消/失败） */
  startSecondaryPlayback: (fromIndex: number) => Promise<boolean>
  /** 次相机：取消串行追帧并可选清空缓存（seek/切相机/切 clip 时调用） */
  resetSecondaryPlayback: (clearCache: boolean) => void
  /** 多路次相机：合并起播 + 合并追帧循环（1 个 POST 含所有次相机的下一批帧） */
  startSecondaryPlaybackMulti: (cameraIds: string[], fromIndex: number) => Promise<boolean>
  /** 多路次相机：取消合并追帧并可选清空所有指定相机缓存 */
  resetSecondaryPlaybackMulti: (clearCache: boolean, cameraIds: string[]) => void
  /** 次相机预加载（Clip 加载完成时后台静默拉取 30 帧，不等用户点播放） */
  preloadSecondaryCameras: (cameraIds: string[]) => Promise<void>
  /** 多路：指定帧所有指定相机是否就绪（无图帧/失败帧视为就绪跳过） */
  isAllCamerasReady: (frameIndex: number, cameraIds: string[]) => boolean
  /** 次相机起播是否进行中（loading 态） */
  isStarting: boolean
  /** 该帧是否已标记为下载失败（播放时跳过） */
  isFrameFailed: (frameIndex: number) => boolean
  /** 指定相机该帧是否已标记为下载失败（多路用） */
  isFrameFailedOf: (cameraId: string, frameIndex: number) => boolean
  /** 暂停/恢复背景图片预取（主相机预下载链/次相机预加载/水位线续传；次相机起播与主画面视频模式期间暂停） */
  setPrefetchPaused: (paused: boolean) => void
}

/** 尝试关闭位图，忽略异常（ImageBitmap.close 幂等） */
function closeBitmap(bitmap: ImageBitmap | null | undefined): void {
  if (!bitmap) return
  try {
    bitmap.close()
  } catch {
    /* ignore */
  }
}

/** 请求被主动中断（切换数据源 / 播放停止）属预期行为，不作为失败告警 */
function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError'
}

/**
 * 多相机分区缓存播放器 Hook
 */
export function useFramePlayer({
  source,
  datasetIndex,
  cameraId,
  currentFrameIndex,
}: FramePlayerOptions): FramePlayer {
  // 多相机分区缓存：cameraId → CameraCache
  const cachesRef = useRef<Map<string, CameraCache>>(new Map())
  // 进行中的 I/O 计数（批量/单帧各记 1），ref 避免高频 setState
  const pendingCountRef = useRef(0)
  const [isLoading, setIsLoading] = useState(false)

  // 次相机合并追帧器状态（非响应式，供后台循环读取）
  const secondaryStateRef = useRef<{
    /** 作废令牌：变化即丢弃旧起播/追帧结果 */
    generation: number
    /** 追帧器是否激活 */
    active: boolean
    /** 多路光标：cameraId → 下一个要下载的帧 */
    cursors: Map<string, number>
  }>({ generation: 0, active: false, cursors: new Map() })
  // 次相机起播 loading 态（起播 18 帧阻塞期间为 true）
  const [isStarting, setIsStarting] = useState(false)

  // 竞态防护 generation：数据源/索引变化时递增，旧请求结果作废
  const generationRef = useRef(0)
  // 每代一个 AbortController：数据源/索引变化时 abort，真正中断在途网络请求，
  // 释放浏览器同域并发连接，避免旧请求阻塞新数据源的加载
  const abortRef = useRef<AbortController | null>(null)
  // 句柄级位图打捞缓存：`${cameraId}|${handle}` → bitmap。
  // 同 clip 切换 profile/索引时，成员句柄（tar#frameId）对应的图像字节完全一致，
  // 按句柄打捞复用，避免全量重新下载（切换 profile 加载慢的根治手段）
  const salvageRef = useRef<Map<string, ImageBitmap>>(new Map())
  // 背景预取暂停标志：次相机起播期间 / 主画面视频模式（视频优先）置 true，
  // 主相机预下载链、次相机预加载、水位线续传均让出 BOS 带宽
  const prefetchPausedRef = useRef(false)

  // 帧总数镜像（稳定读取，避免回调依赖 datasetIndex 对象）
  const totalFramesRef = useRef(0)
  totalFramesRef.current = datasetIndex?.frames.length ?? 0

  // 当前帧镜像（其他相机预热链启动时读取，避免依赖 currentFrameIndex 导致链重启）
  const currentFrameIndexRef = useRef(currentFrameIndex)
  currentFrameIndexRef.current = currentFrameIndex

  // ── 清空全部分区（仅数据源/索引变化；切相机不清缓存）─────
  // 在 render 阶段同步执行，避免与后续 effect 的下载竞争导致黑屏
  const dataKey =
    source === null
      ? ''
      : source.kind === 'clip'
        ? `clip|${source.clipRoot}|${source.version}`
        : `label|${source.rawUrl}`
  const lastDataKeyRef = useRef(dataKey)
  const lastIndexRef = useRef<DatasetIndex | null>(datasetIndex)
  if (lastDataKeyRef.current !== dataKey || lastIndexRef.current !== datasetIndex) {
    const prevDataKey = lastDataKeyRef.current
    const prevIndex = lastIndexRef.current
    // clip 切换（dataKey 变化）：上一轮未消费的打捞出位图释放
    if (prevDataKey !== dataKey) {
      for (const bmp of salvageRef.current.values()) closeBitmap(bmp)
      salvageRef.current.clear()
    }
    lastDataKeyRef.current = dataKey
    lastIndexRef.current = datasetIndex
    generationRef.current++
    // 真正中断旧代在途请求（仅丢弃结果不足以释放浏览器同域连接）
    abortRef.current?.abort()
    abortRef.current = new AbortController()
    for (const [camId, cache] of cachesRef.current) {
      for (const [frameIdx, bmp] of cache.frames) {
        // 同 clip（dataKey 不变）仅索引/profile 变化：同一成员句柄的图像字节完全一致，
        // 按句柄打捞供新索引复用，避免全量重新下载
        const handle = prevIndex?.frames[frameIdx]?.images[camId]
        if (prevDataKey === dataKey && prevDataKey !== '' && handle) {
          salvageRef.current.set(`${camId}|${handle}`, bmp)
          continue
        }
        closeBitmap(bmp)
      }
    }
    cachesRef.current.clear()
    pendingCountRef.current = 0
    setIsLoading(false)
    secondaryStateRef.current = {
      generation: secondaryStateRef.current.generation + 1,
      active: false,
      cursors: new Map(),
    }
    setIsStarting(false)
  }

  // 获取或创建相机分区（纯内存操作，稳定引用）
  const ensureCache = useCallback((id: string): CameraCache => {
    let c = cachesRef.current.get(id)
    if (!c) {
      c = { frames: new Map(), inflight: new Set(), singleLoading: new Map(), failedFrames: new Set() }
      cachesRef.current.set(id, c)
    }
    return c
  }, [])

  // 取某相机某帧的图片成员句柄（无图/越界返回 null；句柄为原始字符串，寻址由数据源决定）
  const getImageHandle = useCallback(
    (id: string, frameIndex: number): string | null => {
      const frame = datasetIndex?.frames[frameIndex]
      if (!frame) return null
      return frame.images[id] ?? null
    },
    [datasetIndex],
  )

  // 单相机 LRU 淘汰：超过该相机上限时删除最早条目（跳过刚插入的新键）
  const evictFor = useCallback((id: string, keepKey: number) => {
    const cache = cachesRef.current.get(id)
    if (!cache) return
    const limit = PRIMARY_CAMERA_IDS.has(id) ? MAIN_CACHE_SIZE : SECONDARY_CACHE_SIZE
    while (cache.frames.size > limit) {
      const firstKey = cache.frames.keys().next().value as number | undefined
      if (firstKey === undefined || firstKey === keepKey) break
      closeBitmap(cache.frames.get(firstKey))
      cache.frames.delete(firstKey)
    }
  }, [])

  // 批量拉取某相机一批帧（过滤已缓存/在途/无图帧）
  const fetchBatchFor = useCallback(
    async (id: string, frameIndexes: number[]): Promise<void> => {
      const cache = ensureCache(id)
      // async-cheap-condition-before-await: 先同步过滤，避免无效请求
      const targets = frameIndexes.filter(
        (i) => !cache.frames.has(i) && !cache.inflight.has(i),
      )
      if (targets.length === 0) return

      if (!source) return

      // js-combine-iterations: 单次遍历同时收集句柄与帧号
      // 打捞复用：同 clip 切 profile 后同一句柄的位图直接复用，不发请求
      const handles: string[] = []
      const indexes: number[] = []
      for (const i of targets) {
        const handle = getImageHandle(id, i)
        if (!handle) continue
        const salvaged = salvageRef.current.get(`${id}|${handle}`)
        if (salvaged) {
          salvageRef.current.delete(`${id}|${handle}`)
          cache.frames.set(i, salvaged)
          evictFor(id, i)
          continue
        }
        handles.push(handle)
        indexes.push(i)
      }
      if (indexes.length === 0) return

      const gen = generationRef.current
      indexes.forEach((i) => cache.inflight.add(i))
      pendingCountRef.current++
      setIsLoading(true)

      try {
        const bitmaps = await fetchMembersBySource(source, handles, abortRef.current?.signal, false, PLAYBACK_COMPRESS_HEIGHT)
        // 竞态防护：加载完成时数据源已切换，丢弃结果
        if (generationRef.current !== gen) {
          for (const b of bitmaps.values()) closeBitmap(b)
          return
        }
        for (let k = 0; k < indexes.length; k++) {
          const bitmap = bitmaps.get(k)
          if (!bitmap) continue
          cache.frames.set(indexes[k], bitmap)
          evictFor(id, indexes[k])
        }
      } catch (err) {
        if (!isAbortError(err)) console.warn('[useFramePlayer] 批量预取失败:', err)
      } finally {
        indexes.forEach((i) => cache.inflight.delete(i))
        pendingCountRef.current--
        if (pendingCountRef.current === 0) setIsLoading(false)
      }
    },
    [source, getImageHandle, ensureCache, evictFor],
  )

  // 多路合并批量拉取：收集多路相机的帧，合并为 1 个 POST 请求，解码后分发到各路缓存分区
  const fetchMergedBatch = useCallback(
    async (items: { cameraId: string; frameIndex: number }[]): Promise<void> => {
      if (items.length === 0 || !source) return

      // 过滤已缓存/在途帧，收集句柄与映射；打捞缓存命中直接复用，不发请求
      const handles: string[] = []
      const mapping: { cameraId: string; frameIndex: number }[] = []
      for (const item of items) {
        const cache = ensureCache(item.cameraId)
        if (cache.frames.has(item.frameIndex) || cache.inflight.has(item.frameIndex)) continue
        const handle = getImageHandle(item.cameraId, item.frameIndex)
        if (!handle) continue
        const salvaged = salvageRef.current.get(`${item.cameraId}|${handle}`)
        if (salvaged) {
          salvageRef.current.delete(`${item.cameraId}|${handle}`)
          cache.frames.set(item.frameIndex, salvaged)
          evictFor(item.cameraId, item.frameIndex)
          continue
        }
        handles.push(handle)
        mapping.push(item)
      }
      if (handles.length === 0) return

      const gen = generationRef.current
      for (const m of mapping) {
        ensureCache(m.cameraId).inflight.add(m.frameIndex)
      }
      pendingCountRef.current++
      setIsLoading(true)

      try {
        const bitmaps = await fetchMembersBySource(source, handles, abortRef.current?.signal, false, PLAYBACK_COMPRESS_HEIGHT)
        if (generationRef.current !== gen) {
          for (const b of bitmaps.values()) closeBitmap(b)
          return
        }
        for (let k = 0; k < mapping.length; k++) {
          const bitmap = bitmaps.get(k)
          const { cameraId, frameIndex } = mapping[k]
          const cache = ensureCache(cameraId)
          if (bitmap) {
            cache.frames.set(frameIndex, bitmap)
            evictFor(cameraId, frameIndex)
          } else {
            cache.failedFrames.add(frameIndex)
          }
        }
      } catch (err) {
        if (!isAbortError(err)) console.warn('[useFramePlayer] 合并批量预取失败:', err)
      } finally {
        for (const m of mapping) {
          ensureCache(m.cameraId).inflight.delete(m.frameIndex)
        }
        pendingCountRef.current--
        if (pendingCountRef.current === 0) setIsLoading(false)
      }
    },
    [source, getImageHandle, ensureCache, evictFor],
  )

  // 单帧加载（seek 降级 / 次相机串行追帧：GET /member，压 480p）
  const loadFrameFor = useCallback(
    (id: string, frameIndex: number): Promise<ImageBitmap | null> => {
      const cache = ensureCache(id)
      const cached = cache.frames.get(frameIndex)
      if (cached) return Promise.resolve(cached)
      if (!source) return Promise.resolve(null)
      const handle = getImageHandle(id, frameIndex)
      if (!handle) return Promise.resolve(null)
      // 打捞复用：同 clip 切 profile 后同一句柄的位图直接复用，不发请求
      const salvaged = salvageRef.current.get(`${id}|${handle}`)
      if (salvaged) {
        salvageRef.current.delete(`${id}|${handle}`)
        cache.frames.set(frameIndex, salvaged)
        evictFor(id, frameIndex)
        return Promise.resolve(salvaged)
      }

      const existing = cache.singleLoading.get(frameIndex)
      if (existing) return existing

      const gen = generationRef.current
      pendingCountRef.current++
      setIsLoading(true)
      const promise = (async (): Promise<ImageBitmap | null> => {
        try {
          // BOS 直连模式下签名是异步的，走统一的批量路径（内部按开关分流，
          // 直连时解码按 PLAYBACK_COMPRESS_HEIGHT 降采样，与后端代理路径效果一致）
          const bitmaps = await fetchMembersBySource(source, [handle], abortRef.current?.signal, false, PLAYBACK_COMPRESS_HEIGHT, 'current')
          const bitmap = bitmaps.get(0)
          if (!bitmap) return null
          if (generationRef.current !== gen) {
            closeBitmap(bitmap)
            return null
          }
          cache.frames.set(frameIndex, bitmap)
          evictFor(id, frameIndex)
          return bitmap
        } catch {
          return null
        } finally {
          cache.singleLoading.delete(frameIndex)
          pendingCountRef.current--
          if (pendingCountRef.current === 0) setIsLoading(false)
        }
      })()
      cache.singleLoading.set(frameIndex, promise)
      return promise
    },
    [source, getImageHandle, ensureCache, evictFor],
  )

  // 卸载时释放打捞缓存的位图
  useEffect(() => {
    return () => {
      for (const bmp of salvageRef.current.values()) closeBitmap(bmp)
      salvageRef.current.clear()
    }
  }, [])

  // ── 次相机追帧（单路向后兼容 + 多路合并）──

  // 取消次相机追帧并可选清空缓存（单路向后兼容）
  const resetSecondaryPlayback = useCallback(
    (clearCache: boolean) => {
      secondaryStateRef.current = {
        generation: secondaryStateRef.current.generation + 1,
        active: false,
        cursors: new Map(),
      }
      if (clearCache) {
        const cache = cachesRef.current.get(cameraId)
        if (cache) {
          for (const b of cache.frames.values()) closeBitmap(b)
          cache.frames.clear()
          cache.failedFrames.clear()
        }
      }
    },
    [cameraId],
  )

  // 单路批量追帧循环（后台，向后兼容）
  const runSecondaryFetchLoop = useCallback(
    async (gen: number, id: string): Promise<void> => {
      for (;;) {
        const state = secondaryStateRef.current
        if (state.generation !== gen || !state.active) return
        const cursor = state.cursors.get(id) ?? 0
        if (cursor >= totalFramesRef.current) return

        // 领先已达上限：休眠等待播放消耗腾位
        if (cursor - currentFrameIndexRef.current >= SECONDARY_LEAD_LIMIT) {
          await new Promise((r) => setTimeout(r, SECONDARY_LOOP_POLL_MS))
          continue
        }

        // 收集下一批帧索引（跳过无图帧）
        const batchEnd = Math.min(totalFramesRef.current, cursor + SECONDARY_BATCH_SIZE)
        const targets: number[] = []
        for (let i = cursor; i < batchEnd; i++) {
          if (getImageHandle(id, i)) targets.push(i)
        }

        if (targets.length > 0) {
          await fetchBatchFor(id, targets)
          if (secondaryStateRef.current.generation !== gen || !secondaryStateRef.current.active) return

          const cache = cachesRef.current.get(id)
          if (cache) {
            for (const idx of targets) {
              if (!cache.frames.has(idx)) cache.failedFrames.add(idx)
            }
          }
        }

        secondaryStateRef.current.cursors.set(id, batchEnd)
      }
    },
    [getImageHandle, fetchBatchFor],
  )

  // 单路起播（向后兼容）
  const startSecondaryPlayback = useCallback(
    async (fromIndex: number): Promise<boolean> => {
      const cache = ensureCache(cameraId)
      if (cache.frames.has(fromIndex)) {
        resetSecondaryPlayback(false)
        const gen = secondaryStateRef.current.generation
        let cursor = fromIndex
        while (cache.frames.has(cursor)) cursor++
        secondaryStateRef.current.cursors.set(cameraId, cursor)
        secondaryStateRef.current.active = true
        void runSecondaryFetchLoop(gen, cameraId)
        return true
      }
      resetSecondaryPlayback(true)
      const gen = secondaryStateRef.current.generation
      const startEnd = Math.min(totalFramesRef.current, fromIndex + SECONDARY_START_FRAMES)

      const handles: string[] = []
      const indexes: number[] = []
      for (let i = fromIndex; i < startEnd; i++) {
        const handle = getImageHandle(cameraId, i)
        if (!handle) continue
        handles.push(handle)
        indexes.push(i)
      }

      setIsStarting(true)
      try {
        if (handles.length > 0 && source) {
          const bitmaps = await fetchMembersBySource(source, handles, abortRef.current?.signal, false, PLAYBACK_COMPRESS_HEIGHT)
          if (secondaryStateRef.current.generation !== gen) {
            for (const b of bitmaps.values()) closeBitmap(b)
            return false
          }
          for (let k = 0; k < indexes.length; k++) {
            const b = bitmaps.get(k)
            if (b) cache.frames.set(indexes[k], b)
          }
        }
        secondaryStateRef.current.cursors.set(cameraId, startEnd)
        secondaryStateRef.current.active = true
        void runSecondaryFetchLoop(gen, cameraId)
        return true
      } catch (err) {
        if (!isAbortError(err)) console.warn('[useFramePlayer] 次相机起播失败:', err)
        return false
      } finally {
        if (secondaryStateRef.current.generation === gen) setIsStarting(false)
      }
    },
    [source, cameraId, resetSecondaryPlayback, runSecondaryFetchLoop, ensureCache, getImageHandle],
  )

  // ── 多路合并追帧（新增多路 API）──

  // 多路合并追帧循环：每次循环收集所有领先不足的次相机下一批帧，合并为 1 个 POST 请求
  /**
   * 预取 topic 数据（多路 × N 帧一次批量请求）
   *
   * <p>每路 topic 首次请求触发后端 parquet 全量下载 + Caffeine 缓存，
   * 后续帧命中后端 Caffeine 缓存微秒级，前端 LRU 缓存命中零网络开销。
   * 一次 POST /clips/topic-frames 拉取多路 × 多帧，替代逐帧单条请求。
   *
   * <p>// @vercel-react-best-practices/server-cache-lru: 复用 TopicFrameCache LRU + 单飞
   */
  const prefetchTopics = useCallback(
    async (frameIds: string[], signal: AbortSignal): Promise<void> => {
      if (!source || source.kind !== 'clip' || frameIds.length === 0) {
        return
      }
      const { clipRoot, version } = source
      try {
        // 批量预取：一次 POST /clips/topic-frames 拉取多路 × 多帧，替代 N×M 次单条请求
        await topicFrameCache.getBatch(clipRoot, version, DEFAULT_TOPIC_PATHS, frameIds, signal)
      } catch (e) {
        // topic 预取失败不应中断图片追帧循环/起播流程，吞掉异常仅告警
        if (signal.aborted) return
        console.warn(`[prefetchTopics] 批量 topic 预取失败（图片追帧不受影响）: ${e}`)
      }
    },
    [source],
  )

  const runMergedSecondaryFetchLoop = useCallback(
    async (gen: number, cameraIds: string[]): Promise<void> => {
      let loopCount = 0
      for (;;) {
        const state = secondaryStateRef.current
        if (state.generation !== gen || !state.active) {
          return
        }

        const items: { cameraId: string; frameIndex: number }[] = []
        const cursorUpdates: Array<{ id: string; end: number }> = []
        let allSatisfied = true

        for (const camId of cameraIds) {
          const cursor = state.cursors.get(camId) ?? 0
          if (cursor >= totalFramesRef.current) continue
          if (cursor - currentFrameIndexRef.current >= SECONDARY_LEAD_LIMIT) continue

          allSatisfied = false
          const batchEnd = Math.min(totalFramesRef.current, cursor + SECONDARY_BATCH_SIZE)
          for (let i = cursor; i < batchEnd; i++) {
            if (getImageHandle(camId, i)) {
              items.push({ cameraId: camId, frameIndex: i })
            }
          }
          cursorUpdates.push({ id: camId, end: batchEnd })
        }

        if (items.length > 0) {
          loopCount++
          // 收集本批次的 frameIds（用于 topic 预取）：从 /clips/index 对齐句柄收集（去重）
          const minCursor = Math.min(...cursorUpdates.map((c) => c.end - SECONDARY_BATCH_SIZE))
          const maxCursor = Math.max(...cursorUpdates.map((c) => c.end))
          const batchFrameIds = collectTopicHandleFrameIds(datasetIndex, Math.max(0, minCursor), maxCursor)

          // 图片 + topic 并发预取（topic 走 Caffeine 缓存，微秒级，不阻塞图片追帧）
          const topicController = new AbortController()
          await Promise.all([
            fetchMergedBatch(items),
            prefetchTopics(batchFrameIds, topicController.signal),
          ])
          if (secondaryStateRef.current.generation !== gen || !secondaryStateRef.current.active) {
            topicController.abort()
            return
          }
          for (const cu of cursorUpdates) {
            secondaryStateRef.current.cursors.set(cu.id, cu.end)
          }
        }

        if (allSatisfied) {
          await new Promise((r) => setTimeout(r, SECONDARY_LOOP_POLL_MS))
        }
      }
    },
    [getImageHandle, fetchMergedBatch, datasetIndex, prefetchTopics],
  )

  // 多路起播：合并阻塞加载 30 帧 + 启动合并追帧循环
  const startSecondaryPlaybackMulti = useCallback(
    async (cameraIds: string[], fromIndex: number): Promise<boolean> => {
      // 续播：所有相机当前帧已就绪
      const allReady = cameraIds.every((id) => ensureCache(id).frames.has(fromIndex))
      if (allReady) {
        const gen = secondaryStateRef.current.generation + 1
        const cursors = new Map<string, number>()
        for (const id of cameraIds) {
          const cache = ensureCache(id)
          let cursor = fromIndex
          while (cache.frames.has(cursor) && cursor < totalFramesRef.current) cursor++
          cursors.set(id, cursor)
        }
        secondaryStateRef.current = { generation: gen, active: true, cursors }
        // 续播分支：非阻塞预取 topic（fire-and-forget，和播放并行）
        // 前端 LRU 缓存命中时零网络开销，未命中时逐帧请求，播放 strict-wait 会等 topic 就绪
        if (source && source.kind === 'clip' && datasetIndex) {
          // 关键：图片已缓存到 cursor（可能远超 30 帧），topic 预取必须覆盖到图片领先位置，
          // 否则 [fromIndex+30, cursor) 区间 topic 空白，播放到该区间 strict-wait 卡死且追帧循环不回头补
          const maxCursor =
            cursors.size > 0 ? Math.max(...cursors.values()) : fromIndex + SECONDARY_START_FRAMES
          const resumeEnd = Math.min(totalFramesRef.current, maxCursor)
          const topicFrameIds = collectTopicHandleFrameIds(datasetIndex, fromIndex, resumeEnd)
          if (topicFrameIds.length > 0) {
            const topicController = new AbortController()
            await prefetchTopics(topicFrameIds, topicController.signal)
          }
        }
        void runMergedSecondaryFetchLoop(gen, cameraIds)
        return true
      }

      // 起播：按相机分流 —— 当前帧已缓存的相机保留缓存续播（视图切换重启时不回退），
      // 未缓存的相机清缓存并从 fromIndex 阻塞加载起播帧
      const gen = secondaryStateRef.current.generation + 1
      secondaryStateRef.current = { generation: gen, active: false, cursors: new Map() }
      const startEnd = Math.min(totalFramesRef.current, fromIndex + SECONDARY_START_FRAMES)

      const freshIds: string[] = []
      const cursors = new Map<string, number>()
      for (const id of cameraIds) {
        const cache = ensureCache(id)
        if (cache.frames.has(fromIndex)) {
          // 已有当前帧：保留缓存，光标从缓存连续段尾部续追
          let cursor = fromIndex
          while (cache.frames.has(cursor) && cursor < totalFramesRef.current) cursor++
          cursors.set(id, cursor)
          continue
        }
        freshIds.push(id)
        for (const b of cache.frames.values()) closeBitmap(b)
        cache.frames.clear()
        cache.failedFrames.clear()
      }

      const items: { cameraId: string; frameIndex: number }[] = []
      for (const id of freshIds) {
        for (let i = fromIndex; i < startEnd; i++) {
          if (getImageHandle(id, i)) items.push({ cameraId: id, frameIndex: i })
        }
      }
      setIsStarting(true)
      try {
        // 双重预取：图片 + topic 并发预取（topic 首次触发后端 parquet 全量缓存，后续命中微秒级）
        const topicController = new AbortController()
        const topicFrameIds =
          source && source.kind === 'clip'
            ? collectTopicHandleFrameIds(datasetIndex, fromIndex, startEnd)
            : []

        await Promise.all([
          // 图片批量预取（已有，分批 196+14）
          (async () => {
            if (items.length > 0 && source) {
              const MAX_MEMBER_REFS = 200
              const maxBatch = Math.max(
                freshIds.length,
                Math.floor(MAX_MEMBER_REFS / freshIds.length) * freshIds.length,
              )
              const totalItems = items.length
              for (let start = 0; start < totalItems; start += maxBatch) {
                const slice = items.slice(start, start + maxBatch)
                await fetchMergedBatch(slice)
                if (secondaryStateRef.current.generation !== gen) {
                  topicController.abort()
                  return
                }
              }
            }
          })(),
          // topic 预取（新增）：30 帧 × 4 路
          (async () => {
            if (topicFrameIds.length > 0) {
              await prefetchTopics(topicFrameIds, topicController.signal)
            }
          })(),
        ])
        if (secondaryStateRef.current.generation !== gen) {
          console.warn(`[startMulti] gen mismatch after prefetch`)
          return false
        }
        for (const id of freshIds) cursors.set(id, startEnd)
        secondaryStateRef.current = { generation: gen, active: true, cursors }
        void runMergedSecondaryFetchLoop(gen, cameraIds)
        return true
      } catch (err) {
        console.warn('[startMulti] failed:', err)
        return false
      } finally {
        if (secondaryStateRef.current.generation === gen) setIsStarting(false)
      }
    },
    [source, datasetIndex, ensureCache, getImageHandle, fetchMergedBatch, runMergedSecondaryFetchLoop, prefetchTopics],
  )

  // 多路取消追帧并可选清空所有指定相机缓存
  const resetSecondaryPlaybackMulti = useCallback(
    (clearCache: boolean, cameraIds: string[]) => {
      secondaryStateRef.current = {
        generation: secondaryStateRef.current.generation + 1,
        active: false,
        cursors: new Map(),
      }
      if (clearCache) {
        for (const id of cameraIds) {
          const cache = cachesRef.current.get(id)
          if (cache) {
            for (const b of cache.frames.values()) closeBitmap(b)
            cache.frames.clear()
            cache.failedFrames.clear()
          }
        }
      }
    },
    [],
  )

  // 次相机预加载（Clip 加载完成时后台静默拉取 30 帧，不等用户点播放）
  const preloadSecondaryCameras = useCallback(
    async (cameraIds: string[]): Promise<void> => {
      if (!source || cameraIds.length === 0) return
      const startEnd = Math.min(totalFramesRef.current, SECONDARY_START_FRAMES)
      const items: { cameraId: string; frameIndex: number }[] = []
      for (const id of cameraIds) {
        for (let i = 0; i < startEnd; i++) {
          if (getImageHandle(id, i)) items.push({ cameraId: id, frameIndex: i })
        }
      }
      // Bug fix: 动态分批避免超过后端 MAX_MEMBER_REFS=200 上限
      // 7 路 × 30 帧 = 210 > 200 会触发 400；
      // 按 maxBatch = floor(200/camCount) * camCount 分批（每批是完整帧组，所有相机同帧）
      // 7 路时 maxBatch = 28*7 = 196，210 拆成 2 批（196 + 14）
      if (items.length > 0) {
        const MAX_MEMBER_REFS = 200
        const maxBatch = Math.max(
          cameraIds.length,
          Math.floor(MAX_MEMBER_REFS / cameraIds.length) * cameraIds.length,
        )
        const gen = generationRef.current
        for (let start = 0; start < items.length; start += maxBatch) {
          // 视频优先/起播暂停：批间等待让出 BOS 带宽；数据源切换（generation 变化）即退出
          while (prefetchPausedRef.current && generationRef.current === gen) {
            await new Promise<void>((r) => setTimeout(r, 50))
          }
          if (generationRef.current !== gen) return
          const slice = items.slice(start, start + maxBatch)
          await fetchMergedBatch(slice)
        }
      }
    },
    [source, getImageHandle, fetchMergedBatch],
  )

  // 某相机从 fromIndex 起连续就绪的帧数（无图帧视为可跳过，计入就绪）
  const getConsecutiveReadyOf = useCallback(
    (id: string, fromIndex: number): number => {
      const cache = cachesRef.current.get(id)
      let n = 0
      for (let i = fromIndex; i < totalFramesRef.current; i++) {
        if (
          !getImageHandle(id, i) ||
          (cache?.frames.has(i) ?? false) ||
          (cache?.failedFrames.has(i) ?? false)
        ) n++
        else break
      }
      return n
    },
    [getImageHandle],
  )

  // 多路：指定帧所有指定相机是否就绪（无图帧/失败帧视为就绪跳过）
  const isAllCamerasReady = useCallback(
    (frameIndex: number, cameraIds: string[]): boolean => {
      for (const id of cameraIds) {
        if (!getImageHandle(id, frameIndex)) continue
        const cache = cachesRef.current.get(id)
        if (cache?.failedFrames.has(frameIndex)) continue
        if (!cache?.frames.has(frameIndex)) return false
      }
      return true
    },
    [getImageHandle],
  )

  // 多路：从 fromIndex 起所有指定相机都连续就绪的帧数
  const getConsecutiveReadyAll = useCallback(
    (fromIndex: number, cameraIds: string[]): number => {
      let n = 0
      for (let i = fromIndex; i < totalFramesRef.current; i++) {
        let allReady = true
        for (const id of cameraIds) {
          if (!getImageHandle(id, i)) continue
          const cache = cachesRef.current.get(id)
          if (cache?.failedFrames.has(i)) continue
          if (!cache?.frames.has(i)) {
            allReady = false
            break
          }
        }
        if (allReady) n++
        else break
      }
      return n
    },
    [getImageHandle],
  )

  // ── 对外：当前相机视图 ─────────────────────────────────────────

  const getFrame = useCallback(
    (frameIndex: number): ImageBitmap | null =>
      cachesRef.current.get(cameraId)?.frames.get(frameIndex) ?? null,
    [cameraId],
  )

  const getFrameOf = useCallback(
    (camId: string, frameIndex: number): ImageBitmap | null =>
      cachesRef.current.get(camId)?.frames.get(frameIndex) ?? null,
    [],
  )

  const isFrameFailed = useCallback(
    (frameIndex: number): boolean =>
      cachesRef.current.get(cameraId)?.failedFrames.has(frameIndex) ?? false,
    [cameraId],
  )

  const isFrameFailedOf = useCallback(
    (camId: string, frameIndex: number): boolean =>
      cachesRef.current.get(camId)?.failedFrames.has(frameIndex) ?? false,
    [],
  )

  const loadFrame = useCallback(
    (frameIndex: number): Promise<ImageBitmap | null> => loadFrameFor(cameraId, frameIndex),
    [cameraId, loadFrameFor],
  )

  const getConsecutiveReady = useCallback(
    (fromIndex: number): number => getConsecutiveReadyOf(cameraId, fromIndex),
    [cameraId, getConsecutiveReadyOf],
  )

  // 确保当前相机 [fromIndex, fromIndex+count) 连续就绪（供起播阻塞等待）
  const ensureFrames = useCallback(
    async (fromIndex: number, count: number): Promise<void> => {
      const targetEnd = Math.min(totalFramesRef.current, fromIndex + count)
      const slice = MAIN_SLICE_SIZE
      // 兜底超时：批量请求持续失败时放弃阻塞，交由上层降级
      const deadline = performance.now() + ENSURE_TIMEOUT_MS
      for (;;) {
        const ready = getConsecutiveReadyOf(cameraId, fromIndex)
        if (ready >= count || fromIndex + ready >= totalFramesRef.current) return
        if (performance.now() >= deadline) return

        const cache = cachesRef.current.get(cameraId)
        const missing: number[] = []
        for (let i = fromIndex; i < targetEnd; i++) {
          if (!cache?.frames.has(i) && !cache?.inflight.has(i)) missing.push(i)
        }
        if (missing.length > 0) {
          await fetchBatchFor(cameraId, missing.slice(0, slice))
        } else if (cache && cache.inflight.size > 0) {
          // 帧正在加载：短暂等待后重新检查
          await new Promise<void>((resolve) => setTimeout(resolve, INFLIGHT_POLL_MS))
        } else {
          return // 无可加载项（如整体失败），避免死循环
        }
      }
    },
    [cameraId, getConsecutiveReadyOf, fetchBatchFor],
  )

  // seek 目标是否允许（主相机限制在已缓存窗口内，其他相机允许并走单帧降级）
  const canSeek = useCallback(
    (frameIndex: number): boolean => {
      if (frameIndex < 0 || frameIndex >= totalFramesRef.current) return false
      if (!PRIMARY_CAMERA_IDS.has(cameraId)) return true
      // 主相机：无图帧（可跳过）或已缓存帧才允许拖入
      if (!getImageHandle(cameraId, frameIndex)) return true
      return cachesRef.current.get(cameraId)?.frames.has(frameIndex) ?? false
    },
    [cameraId, getImageHandle],
  )

  const isPrimaryCamera = PRIMARY_CAMERA_IDS.has(cameraId)
  const playBuffer = isPrimaryCamera ? MAIN_PLAY_BUFFER : SECONDARY_START_FRAMES
  // resumeThreshold 只用于次相机 strict-wait 的恢复判定（ViewerPage resumeReady）。
  // 必须固定为次相机恢复门槛 10 帧，不能用主相机 50 帧：否则主相机 + 次相机混合播放时，
  // 一旦进入 waiting 需要连续 50 帧（图片+topic）就绪才恢复，而追帧领先上限恰为 50，
  // 门槛顶到天花板永远恢复不了，表现为「播几帧就停、必须手动暂停再播放」。
  const resumeThreshold = SECONDARY_RESUME_FRAMES

  // ── 主相机后台预下载链（数据加载后启动，独立异步，不阻塞渲染）──
  // rerender-split-combined-hooks: 预热链依赖索引，与续传 effect 解耦
  useEffect(() => {
    if (!datasetIndex) return
    const primaryIds = [...PRIMARY_CAMERA_IDS].filter((id) =>
      datasetIndex.cameras.some((c) => c.id === id),
    )
    let cancelled = false
    for (const id of primaryIds) {
      void (async () => {
        const total = datasetIndex.frames.length
        const target = Math.min(MAIN_CACHE_SIZE, total)
        for (let cursor = 0; cursor < target && !cancelled; ) {
          // 起播期间暂停，等待 50ms 后重试
          while (prefetchPausedRef.current && !cancelled) {
            await new Promise<void>((r) => setTimeout(r, 50))
          }
          if (cancelled) break
          const to = Math.min(cursor + MAIN_SLICE_SIZE, target)
          const indexes: number[] = []
          for (let i = cursor; i < to; i++) indexes.push(i)
          await fetchBatchFor(id, indexes)
          cursor = to
        }
      })()
    }
    return () => {
      cancelled = true
    }
  }, [datasetIndex, fetchBatchFor])

  // 暂停/恢复主相机预下载链（供外部调用控制）
  const setPrefetchPaused = useCallback((paused: boolean) => {
    prefetchPausedRef.current = paused
  }, [])

  // ── 次相机预加载（Clip 加载完成时后台静默拉取 30 帧，不等用户点播放）──
  useEffect(() => {
    if (!datasetIndex || !source) return
    const secondaryIds = datasetIndex.cameras
      .filter((c) => !PRIMARY_CAMERA_IDS.has(c.id))
      .map((c) => c.id)
      .filter((id) => getImageHandle(id, 0) !== null)
    if (secondaryIds.length === 0) return
    void preloadSecondaryCameras(secondaryIds)
  }, [datasetIndex, source, getImageHandle, preloadSecondaryCameras])

  // ── topic 首次预加载（/index 加载后触发第 0 帧，让后端提前下载 parquet + Caffeine 缓存）──
  // 双重预取第 1 重：用户无感知阶段触发后端 parquet 全量加载，用户点播放时已是缓存命中状态
  useEffect(() => {
    if (!datasetIndex || !source || source.kind !== 'clip') return
    const frameIds = collectTopicHandleFrameIds(datasetIndex, 0, 1)
    if (frameIds.length === 0) return
    const controller = new AbortController()
    void (async () => {
      await prefetchTopics(frameIds, controller.signal)
    })()
    return () => controller.abort()
  }, [datasetIndex, source, prefetchTopics])

  // ── 切相机：作废旧次相机串行追帧（新相机由 startSecondaryPlayback 重新启动）──
  useEffect(() => {
    const oldGen = secondaryStateRef.current.generation
    secondaryStateRef.current = {
      generation: oldGen + 1,
      active: false,
      cursors: new Map(),
    }
  }, [cameraId])

  // ── 次相机已播帧释放：只保留 [当前帧, 当前帧+领先) 窗口 ──────────
  useEffect(() => {
    if (PRIMARY_CAMERA_IDS.has(cameraId)) return
    const cache = cachesRef.current.get(cameraId)
    if (!cache) return
    for (const [idx, bmp] of [...cache.frames.entries()]) {
      if (idx < currentFrameIndex) {
        closeBitmap(bmp)
        cache.frames.delete(idx)
      }
    }
  }, [currentFrameIndex, cameraId])

  // ── 主相机水位线续传（当前帧驱动）────────────────────
  useEffect(() => {
    if (!datasetIndex) return
    if (!PRIMARY_CAMERA_IDS.has(cameraId)) return
    // 视频模式/起播暂停：视频播放期间不补拉图片（canvas 被 video 覆盖，无消费方）
    if (prefetchPausedRef.current) return
    if (currentFrameIndex >= totalFramesRef.current - 1) return
    const ready = getConsecutiveReadyOf(cameraId, currentFrameIndex + 1)
    if (ready < LOW_WATERLINE) {
      const from = currentFrameIndex + 1 + ready
      const to = Math.min(totalFramesRef.current, from + MAIN_SLICE_SIZE)
      const indexes: number[] = []
      for (let i = from; i < to; i++) indexes.push(i)
      void fetchBatchFor(cameraId, indexes)
    }
  }, [currentFrameIndex, datasetIndex, cameraId, getConsecutiveReadyOf, fetchBatchFor])

  return {
    getFrame,
    getFrameOf,
    loadFrame,
    isFrameFailed,
    isFrameFailedOf,
    getConsecutiveReady,
    getConsecutiveReadyAll,
    ensureFrames,
    isLoading,
    isPrimaryCamera,
    playBuffer,
    resumeThreshold,
    canSeek,
    startSecondaryPlayback,
    resetSecondaryPlayback,
    startSecondaryPlaybackMulti,
    resetSecondaryPlaybackMulti,
    preloadSecondaryCameras,
    isAllCamerasReady,
    isStarting,
    setPrefetchPaused,
  }
}