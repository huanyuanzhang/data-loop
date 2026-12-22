/**
 * GtFrameAligner —— GT 文件名 ↔ clip 帧精确对齐（纯函数，可单测；设计 §1.3 / M1-9）
 *
 * <p>对齐主依据：GT 文件名时间戳 == frames[].timestamp（主时间轴 front_long_lidar）精确匹配；
 * 文件名序号（0-based 索引值）交叉校验，不一致即排除（框点同帧零错位不变量）。
 * 双文件名格式：`{序号}_{时间戳ns}.json`（three_d_fusion）/ `{时间戳ns}.json`（autolabel_od 等，
 * 无序号则跳过交叉校验，ts 精确匹配为唯一依据）。
 * clip 首尾无关键帧覆盖的帧天然不在域内。序数 ↔ 真实索引双向映射供帧条 / Pager / 吸附复用。
 *
 * @module pages/GtAnnotationPage/gt/GtFrameAligner
 */

import type { FrameInfo } from '../../../types'

/** 帧对齐策略（v18）：exact=ts 精确+seq 交叉（现状）；nearest=最近 ts 容差（avm 相机钟） */
export type AlignPolicy =
  | { mode: 'exact' }
  | { mode: 'nearest'; toleranceMs: number; crossSeq: boolean }

/** GT 关键帧域（对齐产物） */
export interface GtDomain {
  /** 关键帧真实索引升序清单（0-based） */
  kfIndices: number[]
  /** GT 文件名时间戳 → 真实索引（仅命中帧） */
  tsToIndex: Map<string, number>
  /** 真实索引 → 关键帧序数（0-based；非关键帧无条目） */
  indexToOrdinal: Map<number, number>
}

/** GT 文件名格式：{序号:06d}_{时间戳ns}.json 或 {时间戳ns}.json（序号可选） */
const GT_FILE_RE = /^(?:(\d+)_)?(\d+)\.json$/

/** 解析 GT 文件名（非法格式 → null；seq = null 表示无序号格式） */
export function parseGtFileName(name: string): { seq: number | null; ts: string } | null {
  const m = GT_FILE_RE.exec(name)
  if (!m) return null
  return { seq: m[1] !== undefined ? Number(m[1]) : null, ts: m[2] }
}

/**
 * 对齐 GT 文件清单与 clip 帧列表，生成关键帧域。
 *
 * <p>tsNs 精确匹配为主，序号交叉校验为辅（仅文件名含序号时执行）；
 * 不匹配 / 序号不一致 / 重复索引的文件排除并 warn。
 * 任意数量 / 间隔 / 位置均适用（不假设间隔 5）。
 *
 * @param fileNames GT 文件名清单（含扩展名，无需路径）
 * @param frames clip 帧列表（主时间轴）
 */
export function alignGtDomain(
  fileNames: string[],
  frames: FrameInfo[],
  policy: AlignPolicy = { mode: 'exact' },
): GtDomain {
  const frameTsToIndex = new Map<string, number>()
  for (const f of frames) {
    if (!frameTsToIndex.has(f.timestamp)) frameTsToIndex.set(f.timestamp, f.index)
  }

  // nearest 模式：帧 ts 升序表（BigInt ns 精度，Number 超 2^53 丢精度）+ 容差 ns；exact 模式不用
  const sorted =
    policy.mode === 'nearest'
      ? frames
          .map((f) => ({ ts: BigInt(f.timestamp), index: f.index }))
          .sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0))
      : []
  const tolNs = policy.mode === 'nearest' ? BigInt(policy.toleranceMs) * 1000000n : 0n
  /** 最近 ts 命中（|Δ|≤容差；等距取较早帧）；未命中 undefined */
  const nearestIndex = (ts: string): number | undefined => {
    let target: bigint
    try {
      target = BigInt(ts)
    } catch {
      return undefined
    }
    let lo = 0
    let hi = sorted.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (sorted[mid].ts < target) lo = mid + 1
      else hi = mid
    }
    let best: { ts: bigint; index: number } | null = null
    let bestD = 0n
    for (const cand of [sorted[lo - 1], sorted[lo]]) {
      if (!cand) continue
      const d = cand.ts > target ? cand.ts - target : target - cand.ts
      if (d > tolNs) continue
      if (!best || d < bestD || (d === bestD && cand.index < best.index)) {
        best = cand
        bestD = d
      }
    }
    return best?.index
  }

  const tsToIndex = new Map<string, number>()
  const indexSet = new Set<number>()
  for (const name of fileNames) {
    const parsed = parseGtFileName(name)
    if (!parsed) {
      console.warn('[GtFrameAligner] 文件名格式不符，跳过:', name)
      continue
    }
    const { seq, ts } = parsed
    const index = policy.mode === 'exact' ? frameTsToIndex.get(ts) : nearestIndex(ts)
    if (index === undefined) {
      // 时间戳无对应帧（clip 域外 / nearest 容差外）→ 排除
      continue
    }
    if (seq !== null && seq !== index && (policy.mode === 'exact' || policy.crossSeq)) {
      console.warn('[GtFrameAligner] 序号与帧索引不一致，排除:', name, 'seq=', seq, 'index=', index)
      continue
    }
    if (indexSet.has(index)) {
      console.warn('[GtFrameAligner] 重复关键帧索引，跳过:', name)
      continue
    }
    indexSet.add(index)
    tsToIndex.set(ts, index)
  }

  const kfIndices = [...indexSet].sort((a, b) => a - b)
  const indexToOrdinal = new Map<number, number>()
  kfIndices.forEach((idx, ord) => indexToOrdinal.set(idx, ord))
  return { kfIndices, tsToIndex, indexToOrdinal }
}

/**
 * 吸附到最近关键帧（进入 GT / 切版本重吸附；设计 §4.7 / §4.8）。
 *
 * <p>等距（偶数间隔）确定性取较早索引，不依赖间隔奇偶。空域返回原索引（恒等）。
 * 越界钳到首 / 尾关键帧。
 */
export function nearestKeyframe(domain: GtDomain, realIndex: number): number {
  const kf = domain.kfIndices
  if (kf.length === 0) return realIndex
  // 二分查找首个 >= realIndex 的位置
  let lo = 0
  let hi = kf.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (kf[mid] < realIndex) lo = mid + 1
    else hi = mid
  }
  const after = lo < kf.length ? kf[lo] : null
  const before = lo > 0 ? kf[lo - 1] : null
  if (after === null) return before as number
  if (before === null) return after
  // 等距取较早（before）；严格更近才取 after
  return after - realIndex < realIndex - before ? after : before
}

/** 关键帧序数 → 真实索引（钳到有效范围；空域返回 -1） */
export function ordinalToReal(domain: GtDomain, k: number): number {
  const kf = domain.kfIndices
  if (kf.length === 0) return -1
  const clamped = Math.max(0, Math.min(k, kf.length - 1))
  return kf[clamped]
}

/** 真实索引 → 关键帧序数（非关键帧返回 -1） */
export function realToOrdinal(domain: GtDomain, realIndex: number): number {
  return domain.indexToOrdinal.get(realIndex) ?? -1
}