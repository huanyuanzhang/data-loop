/**
 * 主画面视频数据 API（viewer/camera_video）
 *
 * 职责：
 *   1. viewer_manifest.json 读取（各相机视频可用性，一次请求）
 *   2. frame_map.json 读取 + buildPtsTable 五重校验 → pts 表（秒）
 *   3. 视频文件寻址：bos: → POST /clips/sign-file 预签名 URL（浏览器直连流式）；
 *      本地 → /clips/file URL（由渲染层走 Blob 降级）
 *
 * 帧对齐依据：frame_map.frames[i].anchor_index == 前端帧号 i，
 * anchor_frame_id == datasetIndex.frames[i].timestamp，pts 微秒 → currentTime = pts/1e6。
 * 任一校验不过返回 null → 该相机降级 canvas。
 *
 * @module services/cameraVideoApi
 */

import type { FrameInfo } from '../types'
import { buildFileUrl } from './api'

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api/data/viz`

/** 视频几何（编码尺寸 / 原图尺寸 / 裁剪填充，投影叠加线性映射守卫用） */
export interface VideoGeometry {
  source_size: [number, number]
  content_size: [number, number]
  encoded_size: [number, number]
  padding: { left: number; top: number; right: number; bottom: number }
  scale_x: number
  scale_y: number
}

/** viewer_manifest.json 单相机条目（仅声明消费字段） */
export interface ManifestCameraEntry {
  /** 长名目录名，如 front_long_camera */
  name: string
  status: string
  files?: {
    video_mp4?: { relative_path: string; size_bytes?: number }
    video_frame_map?: { relative_path: string }
  }
  video?: {
    frame_count?: number
    geometry?: VideoGeometry
  }
}

/** viewer_manifest.json（仅声明消费字段） */
export interface ViewerManifest {
  schema_version: string
  cameras: ManifestCameraEntry[]
}

/** frame_map.json 单帧条目（仅声明消费字段） */
export interface FrameMapEntry {
  video_frame_index: number
  anchor_index: number
  anchor_frame_id: string
  /** 微秒 */
  pts: number
  duration: number
  status: string
}

/** frame_map.json（仅声明消费字段） */
export interface FrameMap {
  schema_version: string
  camera: string
  geometry?: VideoGeometry
  frames: FrameMapEntry[]
}

/**
 * 相机短 id → manifest 长名目录匹配（去 _camera 后缀规则）
 *
 * 优先用 CameraInfo.dir（索引给出的真实目录名），兜底 `${id}_camera`。
 */
export function matchManifestCamera(
  manifest: ViewerManifest,
  cameraId: string,
  cameraDir?: string,
): ManifestCameraEntry | null {
  const candidates = [cameraDir, `${cameraId}_camera`].filter(Boolean) as string[]
  for (const name of candidates) {
    const hit = manifest.cameras.find((c) => c.name === name)
    if (hit) return hit
  }
  // 兜底：长名去后缀反查短 id
  return manifest.cameras.find((c) => c.name.replace(/_camera$/, '') === cameraId) ?? null
}

/**
 * manifest files.relative_path 以 viewer/ 目录为基准（如 camera_video/<cam>/video.mp4，
 * 与 calibration/calib.json 对应 viewer/calibration/ 同规则），寻址需补 viewer/ 前缀；
 * 已带前缀时幂等。
 */
export function resolveViewerPath(rel: string): string {
  return rel.startsWith('viewer/') ? rel : `viewer/${rel}`
}

/** manifest 缓存（clipRoot → 成功结果；失败不缓存避免瞬时错误永久降级） */
const manifestCache = new Map<string, ViewerManifest>()

/** 读取 viewer_manifest.json（缓存优先；缺失/格式不符返回 null → 整体降级） */
export async function fetchViewerManifest(
  clipRoot: string,
  signal?: AbortSignal,
): Promise<ViewerManifest | null> {
  const cached = manifestCache.get(clipRoot)
  if (cached) return cached
  try {
    const resp = await fetch(buildFileUrl(clipRoot, 'viewer/viewer_manifest.json'), { signal })
    if (!resp.ok) return null
    const data = (await resp.json()) as ViewerManifest
    if (data?.schema_version !== 'clip-viewer-camera/v1' || !Array.isArray(data.cameras)) return null
    manifestCache.set(clipRoot, data)
    return data
  } catch {
    return null
  }
}

/**
 * 同步窥探 manifest 缓存中的相机条目（渲染层 expected 判定用，避免异步等待期露图片）。
 * 未缓存返回 null（clip 加载时已预拉，正常进入主画面时缓存已热）。
 */
export function peekManifestCamera(
  clipRoot: string,
  cameraId: string,
  cameraDir?: string,
): ManifestCameraEntry | null {
  const manifest = manifestCache.get(clipRoot)
  return manifest ? matchManifestCamera(manifest, cameraId, cameraDir) : null
}

/** 读取单相机 frame_map.json（缺失/格式不符返回 null → 该相机降级） */
export async function fetchFrameMap(
  clipRoot: string,
  relativePath: string,
  signal?: AbortSignal,
): Promise<FrameMap | null> {
  try {
    const resp = await fetch(buildFileUrl(clipRoot, resolveViewerPath(relativePath)), { signal })
    if (!resp.ok) return null
    const data = (await resp.json()) as FrameMap
    if (data?.schema_version !== 'clip-viewer-frame-map/v1' || !Array.isArray(data.frames)) return null
    return data
  } catch {
    return null
  }
}

/**
 * 构建 pts 表（秒）——五重校验，任一不过返回 null（该相机降级 canvas）：
 *   1. schema_version 快筛
 *   2. 帧数与前端索引相等
 *   3. 逐项 anchor_index === i 且 anchor_frame_id === frames[i].timestamp 且 status ∈ {available, missing}
 *      （missing = 采集时源相机帧缺失，但编码器仍产出该时间槽视频帧，pts 有效可 seek，故接受）
 *   4. pts 严格单调递增
 *   5. pts 为非负有限数
 */
export function buildPtsTable(fm: FrameMap, frames: FrameInfo[]): Float64Array | null {
  if (fm.schema_version !== 'clip-viewer-frame-map/v1') return null
  if (fm.frames.length !== frames.length || frames.length === 0) return null
  const pts = new Float64Array(frames.length)
  let prev = -1
  for (let i = 0; i < frames.length; i++) {
    const e = fm.frames[i]
    if (
      e.anchor_index !== i ||
      e.anchor_frame_id !== frames[i].timestamp ||
      (e.status !== 'available' && e.status !== 'missing')
    ) {
      return null
    }
    if (!Number.isFinite(e.pts) || e.pts < 0 || e.pts <= prev) return null
    prev = e.pts
    pts[i] = e.pts / 1e6
  }
  return pts
}

/**
 * 投影叠加几何守卫：仅当「无裁剪填充 + content==encoded + source 为相机原图基准的均匀缩放」
 * 时投影像素 → 视频绘制区才是纯线性映射；否则跳过叠加（防错位）。
 * source 允许均匀缩放（如 4K 原图产出 1080p 视频）：叠加层按 native 坐标构建并绘制到
 * 显示区，均匀缩放下与视频内容仍对齐；宽高比不一致（非均匀拉伸）才拒绝。
 */
export function isGeometryLinear(
  geometry: VideoGeometry | null | undefined,
  nativeWidth: number,
  nativeHeight: number,
): boolean {
  if (!geometry) return false
  if (nativeWidth <= 0 || nativeHeight <= 0) return false
  const p = geometry.padding
  if (p.left !== 0 || p.top !== 0 || p.right !== 0 || p.bottom !== 0) return false
  const [cw, ch] = geometry.content_size
  const [ew, eh] = geometry.encoded_size
  if (cw !== ew || ch !== eh) return false
  const [sw, sh] = geometry.source_size
  const rx = sw / nativeWidth
  const ry = sh / nativeHeight
  return rx > 0 && Math.abs(rx - ry) < 1e-3
}

/** POST /clips/sign-file 响应（CommonResult 解包后） */
interface SignedFileResp {
  expireSeconds: number
  url: string
}

/** 签名有效期安全余量（秒）：提前过期，避免播放中途 URL 失效 */
const SIGN_EXPIRE_MARGIN_S = 60

/** 签名 URL 缓存（clipRoot::relativePath → {url, expireAt}；expireAt 已含安全余量，命中免 POST） */
const signedUrlCache = new Map<string, { url: string; expireAt: number }>()

/**
 * 视频文件预签名（仅 bos: 数据源；本地/失败返回 null → 调用方降级）
 *
 * 返回的预签名 URL 直接交给 <video src>，BOS 原生 Range 支持流式播放与快速 seek。
 * TTL 内命中缓存直接返回（切视图/切回相机不重复签名）；expireAt 为含余量的绝对过期时刻。
 */
export async function signVideoFile(
  clipRoot: string,
  relativePath: string,
  signal?: AbortSignal,
): Promise<{ url: string; expireAt: number } | null> {
  const key = `${clipRoot}::${relativePath}`
  const cached = signedUrlCache.get(key)
  if (cached && cached.expireAt > Date.now()) return cached
  try {
    const resp = await fetch(`${API_BASE}/clips/sign-file`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clipRoot, path: relativePath }),
      signal,
    })
    const body = (await resp.json().catch(() => ({}))) as {
      code?: number
      data?: SignedFileResp
      msg?: string
    }
    if (!resp.ok || body.code !== 0 || !body.data?.url) return null
    const expireAt =
      Date.now() + Math.max(0, body.data.expireSeconds - SIGN_EXPIRE_MARGIN_S) * 1000
    const result = { url: body.data.url, expireAt }
    if (expireAt > Date.now()) signedUrlCache.set(key, result)
    return result
  } catch {
    return null
  }
}