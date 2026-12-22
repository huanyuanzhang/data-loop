/**
 * useCameraVideo - 主画面视频可用性探测 + 按相机懒加载（与视图解耦，常驻探测）
 *
 * 职责：
 *   1. clipRoot 变化即预拉 viewer_manifest.json（结果缓存，切相机/切视图不重拉）
 *   2. 按当前相机懒加载 frame_map.json → buildPtsTable 校验 → pts 表（缓存）
 *   3. 视频寻址：bos: → sign-file 预签名 URL（流式）；本地 → /clips/file URL（渲染层 Blob）
 *   4. 任一环节失败 → 该相机标记 unavailable（降级 canvas），不 toast 打扰
 *
 * 无闪切换：探测不再受视图开关（enabled）门控，就绪结果入 readyCache（含签名 TTL）。
 * 切视图/切回相机时同步命中缓存恢复 ready，<video> 节点常驻不卸载；expected 供渲染层
 * 在异步等待期显示中性占位而非图片，杜绝「先图片→闪→视频」。
 *
 * 竞态防护：每轮 effect 一个 AbortController + cancelled 标志，
 * 切相机/切 clip 时旧请求作废，不会把旧相机视频挂到新相机上。
 *
 * @module hooks/useCameraVideo
 */

import { useCallback, useEffect, useRef, useState } from 'react'

import type { CameraInfo, FrameInfo } from '../types'
import {
  buildPtsTable,
  fetchFrameMap,
  fetchViewerManifest,
  matchManifestCamera,
  peekManifestCamera,
  resolveViewerPath,
  signVideoFile,
  type FrameMap,
  type VideoGeometry,
} from '../services/cameraVideoApi'
import { buildFileUrl } from '../services/api'
import { isBosClipRoot } from '../services/bosDirect'

export type CameraVideoStatus = 'idle' | 'loading' | 'ready' | 'unavailable'

export interface CameraVideoResult {
  status: CameraVideoStatus
  /** 视频 src：bos 预签名 URL（http(s)）或本地 /clips/file URL（渲染层据此分流） */
  videoUrl: string | null
  /** pts 表（秒），与前端帧号一一对应 */
  pts: Float64Array | null
  /** 视频几何（投影叠加守卫用） */
  geometry: VideoGeometry | null
  /** 预期有视频（ready / 就绪缓存命中 / manifest 声明视频文件）：渲染层据此显示中性占位而非图片 */
  expected: boolean
  /** 渲染层加载失败（重签后仍失败）时调用：该相机降级 canvas */
  markFailed: () => void
  /** 签名过期重签（仅 bos；返回新 URL，失败 null） */
  resign: () => Promise<string | null>
}

interface UseCameraVideoOptions {
  /** clip 根路径（仅 clip 数据源；label/无数据传 null） */
  clipRoot: string | null
  /** 当前选中相机 */
  camera: CameraInfo | undefined
  /** 数据集帧列表（pts 校验基准） */
  frames: FrameInfo[] | undefined
}

interface ReadyState {
  status: CameraVideoStatus
  videoUrl: string | null
  pts: Float64Array | null
  geometry: VideoGeometry | null
}

const IDLE_STATE: ReadyState = { status: 'idle', videoUrl: null, pts: null, geometry: null }
const UNAVAILABLE_STATE: ReadyState = { status: 'unavailable', videoUrl: null, pts: null, geometry: null }

/** frame_map 缓存（clipRoot::relativePath → 结果；pts 校验每次重跑，成本可忽略） */
const frameMapCache = new Map<string, FrameMap>()

/** 就绪缓存条目（已验证 pts + 视频 URL；bos 用签名 TTL，本地 Infinity） */
interface ReadyCacheEntry {
  videoUrl: string
  pts: Float64Array
  geometry: VideoGeometry | null
  expireAt: number
  /** 视频相对路径（resign 用） */
  rel: string
}

/**
 * 就绪缓存（clipRoot::cameraId::frames指纹 → 条目）。
 * 含 frames 指纹：版本/Profile 切换帧列表变化时 pts 校验基准变了，旧缓存自动失效。
 */
const readyCache = new Map<string, ReadyCacheEntry>()

/** frames 指纹（帧数 + 首尾帧时间戳）：区分不同版本/Profile 的帧列表 */
function framesFingerprint(frames: FrameInfo[]): string {
  return `${frames.length}:${frames[0]?.timestamp ?? ''}:${frames[frames.length - 1]?.timestamp ?? ''}`
}

export function useCameraVideo({
  clipRoot,
  camera,
  frames,
}: UseCameraVideoOptions): CameraVideoResult {
  const [state, setState] = useState<ReadyState>(IDLE_STATE)

  /** 本 clip 内加载失败的相机集合（切回不再重试；换 clip 重置） */
  const failedRef = useRef<Set<string>>(new Set())
  const lastClipRootRef = useRef<string | null>(clipRoot)
  /** 最新寻址信息（resign 用） */
  const signInfoRef = useRef<{ clipRoot: string; rel: string } | null>(null)
  /** 当前相机 id 镜像（markFailed 用） */
  const cameraIdRef = useRef<string>('')
  cameraIdRef.current = camera?.id ?? ''

  const cameraId = camera?.id
  const cameraDir = camera?.dir
  const cacheKey =
    clipRoot && cameraId && frames && frames.length > 0
      ? `${clipRoot}::${cameraId}::${framesFingerprint(frames)}`
      : null

  // manifest 预拉：clip 加载即缓存，进入主画面时 expected 可同步判定（避免先露图片）
  useEffect(() => {
    if (!clipRoot) return
    const controller = new AbortController()
    void fetchViewerManifest(clipRoot, controller.signal)
    return () => controller.abort()
  }, [clipRoot])

  useEffect(() => {
    // 换 clip：重置失败清单与寻址信息
    if (lastClipRootRef.current !== clipRoot) {
      lastClipRootRef.current = clipRoot
      failedRef.current = new Set()
      signInfoRef.current = null
    }

    if (!clipRoot || !cameraId || !frames || frames.length === 0 || !cacheKey) {
      setState(IDLE_STATE)
      return
    }
    if (failedRef.current.has(cameraId)) {
      setState(UNAVAILABLE_STATE)
      return
    }

    // 就绪缓存命中：同步恢复 ready（切视图/切回相机零等待、无闪图）
    const cached = readyCache.get(cacheKey)
    if (cached && cached.expireAt > Date.now()) {
      signInfoRef.current = { clipRoot, rel: cached.rel }
      setState({ status: 'ready', videoUrl: cached.videoUrl, pts: cached.pts, geometry: cached.geometry })
      return
    }

    let cancelled = false
    const controller = new AbortController()
    setState({ status: 'loading', videoUrl: null, pts: null, geometry: null })

    void (async () => {
      // 1. manifest（API 层缓存优先）
      const manifest = await fetchViewerManifest(clipRoot, controller.signal)
      if (cancelled) return
      const entry = manifest ? matchManifestCamera(manifest, cameraId, cameraDir) : null
      let videoRel = entry?.files?.video_mp4?.relative_path
      let fmRel = entry?.files?.video_frame_map?.relative_path
      // 兜底：manifest 无视频声明（旧管线 manifest）时探测约定路径 camera_video/<dir>/；
      // frame_map 命中即说明视频已产出，补全路径走正常 pts/sign 链；有声明时行为不变
      if (!videoRel || !fmRel) {
        const dir = cameraDir ?? `${cameraId}_camera`
        const probeRel = `camera_video/${dir}/frame_map.json`
        const probeFm = await fetchFrameMap(clipRoot, probeRel, controller.signal)
        if (cancelled) return
        if (probeFm) {
          videoRel = `camera_video/${dir}/video.mp4`
          fmRel = probeRel
          frameMapCache.set(`${clipRoot}::${fmRel}`, probeFm)
        }
      }
      if (!videoRel || !fmRel) {
        setState(UNAVAILABLE_STATE)
        return
      }

      // 2. frame_map（缓存优先）+ pts 五重校验
      const fmKey = `${clipRoot}::${fmRel}`
      let fm = frameMapCache.get(fmKey) ?? null
      if (!fm) {
        fm = await fetchFrameMap(clipRoot, fmRel, controller.signal)
        if (cancelled) return
        if (fm) frameMapCache.set(fmKey, fm)
      }
      const pts = fm ? buildPtsTable(fm, frames) : null
      if (!pts) {
        setState(UNAVAILABLE_STATE)
        return
      }
      const geometry = fm?.geometry ?? entry?.video?.geometry ?? null

      // 3. 视频寻址：bos → 预签名流式；本地 → /clips/file（渲染层 Blob）
      // manifest relative_path 以 viewer/ 为基准，寻址前归一（sign-file 也要求 viewer/ 前缀）
      const videoPath = resolveViewerPath(videoRel)
      let url: string | null
      let expireAt = Infinity
      if (isBosClipRoot(clipRoot)) {
        const signed = await signVideoFile(clipRoot, videoPath, controller.signal)
        if (cancelled) return
        url = signed?.url ?? null
        expireAt = signed?.expireAt ?? 0
      } else {
        url = buildFileUrl(clipRoot, videoPath)
      }
      if (!url) {
        // 签名失败（如 sign-file 未部署）：该相机降级，功能不崩
        failedRef.current.add(cameraId)
        setState(UNAVAILABLE_STATE)
        return
      }
      signInfoRef.current = { clipRoot, rel: videoPath }
      readyCache.set(cacheKey, { videoUrl: url, pts, geometry, expireAt, rel: videoPath })
      setState({ status: 'ready', videoUrl: url, pts, geometry })
    })()

    return () => {
      cancelled = true
      controller.abort()
    }
  }, [clipRoot, cameraId, cameraDir, frames, cacheKey])

  const markFailed = useCallback(() => {
    const id = cameraIdRef.current
    if (id) {
      failedRef.current.add(id)
      const root = lastClipRootRef.current
      if (root) {
        for (const key of readyCache.keys()) {
          if (key.startsWith(`${root}::${id}::`)) readyCache.delete(key)
        }
      }
    }
    setState(UNAVAILABLE_STATE)
  }, [])

  const resign = useCallback(async (): Promise<string | null> => {
    const info = signInfoRef.current
    if (!info || !isBosClipRoot(info.clipRoot)) return null
    const signed = await signVideoFile(info.clipRoot, info.rel)
    if (!signed) return null
    const id = cameraIdRef.current
    for (const [key, entry] of readyCache) {
      if (key.startsWith(`${info.clipRoot}::${id}::`)) {
        readyCache.set(key, { ...entry, videoUrl: signed.url, expireAt: signed.expireAt })
      }
    }
    return signed.url
  }, [])

  // expected：ready / 就绪缓存命中 / manifest 声明视频文件（loading 期占位依据，避免露图片）
  const cachedReady = cacheKey ? readyCache.get(cacheKey) : undefined
  const cacheValid = Boolean(cachedReady && cachedReady.expireAt > Date.now())
  const manifestEntry =
    clipRoot && cameraId ? peekManifestCamera(clipRoot, cameraId, cameraDir) : null
  const manifestHasVideo = Boolean(
    manifestEntry?.files?.video_mp4 && manifestEntry?.files?.video_frame_map,
  )
  const expected =
    state.status === 'ready' ||
    (state.status !== 'unavailable' &&
      !failedRef.current.has(cameraId ?? '') &&
      (cacheValid || manifestHasVideo))

  return { ...state, expected, markFailed, resign }
}