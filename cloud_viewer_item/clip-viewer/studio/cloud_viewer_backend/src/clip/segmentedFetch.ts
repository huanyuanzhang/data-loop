/**
 * 分段拉取（通用纯逻辑）
 *
 * 把离散字节区间按连续性贪心归并为若干"段"，段内一次 Range 读取、
 * 段间并发拉取，用于降低"逐成员拉取"带来的往返开销（尤其 BOS 高延迟）。
 *
 * 与旧 /api/data 链路的 fetchBatchSegments 同构，但解耦了 BOS 依赖：
 * 通过注入 fetchRange 回调，使本地/BOS/未来数据源都能复用同一套
 * 归并与并发策略（关注点分离：本模块只管"如何高效拉取"，不关心成员语义）。
 *
 * @module clip/segmentedFetch
 */

import { ValidationError } from '../types/index.js'

/** 一个待拉取的字节区间（成功后 bytes 会被原地填充为子视图） */
export interface RangePiece {
  /** 起始字节偏移 */
  start: number
  /** 字节长度 */
  size: number
  /** 拉取后的字节（零拷贝 subarray 视图） */
  bytes: Buffer | null
}

export interface SegmentedFetchOptions {
  /** 相邻区间间隙 ≤ 此值时并入同段（默认 512KB） */
  gapBytes?: number
  /** 单次总拉取量硬上限（默认 128MB，防 OOM） */
  maxBytes?: number
  /** 段间并发数（默认 4） */
  concurrency?: number
}

export interface SegmentedFetchStats {
  /** 归并出的段数 */
  segments: number
  /** 实际拉取字节（含间隙浪费） */
  fetchedBytes: number
  /** 成员净字节 */
  memberBytes: number
}

const DEFAULT_GAP_BYTES = 512 * 1024
const DEFAULT_MAX_BYTES = 128 * 1024 * 1024
const DEFAULT_CONCURRENCY = 4

/**
 * 分段拉取：按连续性归并 + 段间并发
 *
 * @param pieces     待拉取区间（本函数会原地填充 pieces[i].bytes）
 * @param fetchRange 区间读取器，(start, endExclusive) => Buffer
 * @returns 分段数 / 实际拉取字节 / 成员净字节
 * @throws ValidationError 总拉取量超出上限
 */
export async function fetchInSegments(
  pieces: RangePiece[],
  fetchRange: (start: number, endExclusive: number) => Promise<Buffer>,
  opts: SegmentedFetchOptions = {},
): Promise<SegmentedFetchStats> {
  const gapBytes = opts.gapBytes ?? DEFAULT_GAP_BYTES
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES
  const concurrency = opts.concurrency ?? DEFAULT_CONCURRENCY

  // 1. 贪心归并连续段（end 为开区间；重复/重叠区间也安全归入同段）
  const segments: Array<{ start: number; end: number; pieces: RangePiece[] }> = []
  for (const p of [...pieces].sort((a, b) => a.start - b.start)) {
    const last = segments[segments.length - 1]
    if (last && p.start - last.end <= gapBytes) {
      last.end = Math.max(last.end, p.start + p.size)
      last.pieces.push(p)
    } else {
      segments.push({ start: p.start, end: p.start + p.size, pieces: [p] })
    }
  }

  // 2. 总量硬上限（先算后拉，超限直接拒绝，避免拉到一半才发现）
  const fetchedBytes = segments.reduce((s, seg) => s + (seg.end - seg.start), 0)
  if (fetchedBytes > maxBytes) {
    throw new ValidationError(
      `批量拉取总量超出上限：${segments.length} 段共 ${Math.round(fetchedBytes / 1048576)}MB` +
        `（上限 ${Math.round(maxBytes / 1048576)}MB），请减少单次成员数`,
    )
  }

  // 3. 段间并发拉取；任一段失败即快速终止（后续段不再发起，省带宽）
  const queue = [...segments]
  let firstError: unknown = null
  const worker = async (): Promise<void> => {
    while (queue.length > 0 && firstError === null) {
      const seg = queue.shift()!
      try {
        const buf = await fetchRange(seg.start, seg.end)
        for (const p of seg.pieces) {
          p.bytes = buf.subarray(p.start - seg.start, p.start - seg.start + p.size)
        }
      } catch (err) {
        firstError ??= err
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, segments.length) }, worker))
  if (firstError !== null) throw firstError

  const memberBytes = pieces.reduce((s, p) => s + p.size, 0)
  return { segments: segments.length, fetchedBytes, memberBytes }
}