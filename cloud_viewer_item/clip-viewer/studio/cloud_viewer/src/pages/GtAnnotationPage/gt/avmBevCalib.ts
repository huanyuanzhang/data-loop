/**
 * avmBevCalib —— avm BEV 标定（bev_lut.npz fingerprint）加载与解析（v18 P1，设计 §12.4）
 *
 * <p>npz 路径 = gt/avm/{version}/avm/bev_lut.npz（仅部分 clip 随附，实测 E2507）。
 * fflate unzipSync → fingerprint.npy（numpy `<U` 标量，UTF-32LE 编码 JSON）→
 * task.scope_width(mm) / width / height → 米制比例 + 原点像素。
 * 坐标推断：原点 = 后轴 @(width/2, height)，+x 上 / +y 左 / z=0 →
 * x=(originV−v)·mPerPx, y=(originU−u)·mPerPx（G4 目视验证门）。
 * types/offsetw/offseth 为 BEV→around 鱼眼拼接表，左栏六路 pinhole 不消费。
 *
 * <p>版本级缓存（含 null 结果）+ 在途去重；缺失 / 无效 → toast 版本级一次 + 不绘 GT
 * （无默认标定回退，拍板 2）。fetch 复用 GtFrameLoader.fetchAsset 数据源分支
 * （本地 buildFileUrl / BOS STS 直连 / external 后端代理）。
 *
 * @module pages/GtAnnotationPage/gt/avmBevCalib
 */

import { unzipSync } from 'fflate'

import { showToast } from '../../../components/ui/Toast'
import type { GtAssetContext } from './gtPluginRegistry'

/** BEV 像素 → 自车系（米）标定 */
export interface BevCalib {
  /** 米/像素（scope_width_mm / 1000 / width） */
  mPerPx: number
  /** 原点像素列（图像中心 = width / 2） */
  originU: number
  /** 原点像素行（图像底部 = height；后轴锚点） */
  originV: number
}

/** 版本级缓存（键 = type/version；含 null 结果，缺失不重复请求） */
const cache = new Map<string, BevCalib | null>()
/** 在途去重（键 → promise） */
const inflight = new Map<string, Promise<BevCalib | null>>()
/** 缺失 toast 去重（版本级一次） */
const toasted = new Set<string>()

function isPosFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0
}

/**
 * npy `<U` 标量 → UTF-32LE 解码 → JSON.parse。
 * 手动码点解码（DataView getUint32 LE + fromCodePoint），不依赖 ICU utf-32le 支持。
 * 非 npy / 非 `<U` / 非标量 / 数据不足 → null；JSON 非法抛错由调用方捕获。
 */
function decodeNpyUnicodeJson(npy: Uint8Array): unknown {
  if (npy.length < 12 || npy[0] !== 0x93) return null
  for (let i = 0; i < 5; i++) {
    if (npy[i + 1] !== 'NUMPY'.charCodeAt(i)) return null
  }
  const major = npy[6]
  const headerLen =
    major === 1
      ? npy[8] | (npy[9] << 8)
      : (npy[8] | (npy[9] << 8) | (npy[10] << 16) | (npy[11] << 24)) >>> 0
  const headerStart = major === 1 ? 10 : 12
  const header = new TextDecoder('latin1').decode(npy.subarray(headerStart, headerStart + headerLen))
  const descr = /'descr':\s*'<U(\d+)'/.exec(header)
  if (!descr || !/'shape':\s*\(\s*\)/.test(header)) return null
  const n = Number(descr[1])
  const dataStart = headerStart + headerLen
  if (npy.length < dataStart + n * 4) return null
  const dv = new DataView(npy.buffer, npy.byteOffset + dataStart, n * 4)
  let text = ''
  for (let i = 0; i < n; i++) text += String.fromCodePoint(dv.getUint32(i * 4, true))
  return JSON.parse(text)
}

/**
 * npz 字节 → BEV 标定（纯函数，可单测）。
 * 缺 fingerprint.npy / 解压失败 / 解码失败 / task 字段非法 → null（不抛错）。
 */
export function parseBevCalib(npz: Uint8Array): BevCalib | null {
  let npy: Uint8Array | undefined
  try {
    npy = unzipSync(npz)['fingerprint.npy']
  } catch {
    return null
  }
  if (!npy) return null
  let fp: unknown
  try {
    fp = decodeNpyUnicodeJson(npy)
  } catch {
    return null
  }
  if (fp === null || typeof fp !== 'object') return null
  const task = (fp as { task?: unknown }).task
  if (task === null || typeof task !== 'object') return null
  const t = task as Record<string, unknown>
  if (!isPosFinite(t.scope_width) || !isPosFinite(t.width) || !isPosFinite(t.height)) return null
  return { mPerPx: t.scope_width / 1000 / t.width, originU: t.width / 2, originV: t.height }
}

/**
 * 版本级标定供给（缓存含 null；在途去重；缺失 toast 一次）。
 * 永不 reject：网络 / 解析失败一律归一为 null（不绘 GT + toast 归因）。
 */
export function ensureAvmCalib(ctx: GtAssetContext): Promise<BevCalib | null> {
  const key = `${ctx.type}/${ctx.version}`
  if (cache.has(key)) return Promise.resolve(cache.get(key) ?? null)
  const existing = inflight.get(key)
  if (existing) return existing
  const promise = loadAvmCalib(ctx, key).finally(() => {
    if (inflight.get(key) === promise) inflight.delete(key)
  })
  inflight.set(key, promise)
  return promise
}

async function loadAvmCalib(ctx: GtAssetContext, key: string): Promise<BevCalib | null> {
  let calib: BevCalib | null = null
  try {
    const resp = await ctx.fetchAsset(`gt/${ctx.type}/${ctx.version}/avm/bev_lut.npz`)
    if (resp.ok) calib = parseBevCalib(new Uint8Array(await resp.arrayBuffer()))
  } catch {
    calib = null
  }
  cache.set(key, calib)
  if (!calib && !toasted.has(key)) {
    toasted.add(key)
    showToast('avm 标定缺失或无效（bev_lut.npz），不绘制 GT 线带', 6000)
  }
  return calib
}
