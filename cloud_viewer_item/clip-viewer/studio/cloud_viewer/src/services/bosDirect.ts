/**
 * BOS 直连数据通道（浏览器直连百度云对象存储，Java 不经手字节流）
 *
 * 流程：
 *   1. POST /clips/sign-members 批量寻址 —— 后端查 index.parquet 偏移并返回
 *      预签名 URL + 字节区间（同一 tar 共享签名，预签名不覆盖 Range 头）
 *   2. 前端按「同 tar 相邻帧合并」归并成少量 Range GET，直连 BOS 拉字节
 *   3. 客户端切片分发，失败帧为 0 长度（与 BIMG 语义一致，供追帧循环标记）
 *
 * 开关：VITE_BOS_DIRECT_MEMBERS === 'true' 且 clipRoot 为 bos:/ 路径时启用。
 */

import { acquireBosSlot, type BosPriority } from './bosGate'

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api/data/viz`

/** 同 tar 相邻帧合并的最大间隙（tar 块 512 字节对齐，留足余量；过大间隙不合并避免浪费带宽） */
const MAX_MERGE_GAP = 256 * 1024

/** 签名 URL 提前失效余量（过期前 5 分钟视为失效，避免播放中途 403） */
const EXPIRE_SKEW_MS = 5 * 60 * 1000

export interface MemberRef {
  tar: string
  frame: string
}

interface SignedMemberItem {
  tarKey: string
  signedUrl: string
  start: number
  end: number
}

interface SignedMembersResp {
  expireSeconds: number
  members: (SignedMemberItem | null)[]
}

/** 预签名 URL 缓存：tarKey → { url, expireAt }（同 tar 跨批次复用，服务端签名零成本但省一次序列化） */
const signedUrlCache = new Map<string, { url: string; expireAt: number }>()

/** 拆分成员句柄（后端约定为 `${tarRelPath}#${frameId}`，与 api.ts 的 splitMemberRef 保持一致） */
function splitMemberRef(ref: string): { tar: string; frame: string } {
  const idx = ref.lastIndexOf('#')
  if (idx < 0) return { tar: ref, frame: '' }
  return { tar: ref.slice(0, idx), frame: ref.slice(idx + 1) }
}

/** 判断是否为 BOS 数据源路径（本地数据源不支持直连签名） */
export function isBosClipRoot(clipRoot: string): boolean {
  return /^bos:\//.test(clipRoot.trim())
}

async function parseCommonResult<T>(resp: Response): Promise<T> {
  const body = (await resp.json().catch(() => ({}))) as { code?: number; msg?: string; data?: T }
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `请求失败: ${resp.status}`)
  }
  return body.data as T
}

/**
 * 批量成员寻址 + 预签名（一次请求拿到全部帧的签名 URL 与字节区间）
 */
async function signMembers(
  clipRoot: string,
  version: string,
  refs: MemberRef[],
  signal?: AbortSignal,
): Promise<SignedMembersResp> {
  const resp = await fetch(`${API_BASE}/clips/sign-members`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clipRoot, version, refs }),
    signal,
  })
  const data = await parseCommonResult<SignedMembersResp>(resp)
  // 回填签名缓存（服务端已按 tar 去重，这里只做客户端跨批次复用）
  const expireAt = Date.now() + data.expireSeconds * 1000 - EXPIRE_SKEW_MS
  for (const m of data.members) {
    if (m?.signedUrl) {
      signedUrlCache.set(m.tarKey, { url: m.signedUrl, expireAt })
    }
  }
  return data
}

/** 取某 tar 当前有效的签名 URL（缓存优先，失效用本次寻址结果） */
function pickSignedUrl(tarKey: string, fresh: SignedMemberItem): string {
  const cached = signedUrlCache.get(tarKey)
  if (cached && cached.expireAt > Date.now()) return cached.url
  return fresh.signedUrl
}

/** Range GET 直连 BOS；403 视为签名过期（调用方重签后重试） */
async function rangeFetch(
  url: string,
  start: number,
  end: number,
  signal?: AbortSignal,
  priority: BosPriority = 'prefetch',
): Promise<ArrayBuffer> {
  // 并发闸门：真正发起 fetch 前申请槽位（current 保留槽，避免大 tar 预取饿死当前帧）
  const release = await acquireBosSlot(priority, signal)
  try {
    const resp = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal })
    if (!resp.ok && resp.status !== 206) {
      throw new RangeFetchError(resp.status, `Range GET 失败: ${resp.status}`)
    }
    return await resp.arrayBuffer()
  } finally {
    release()
  }
}

class RangeFetchError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * 批量成员字节直连拉取（与 fetchMemberBytes 同构：与 refs 同序，失败帧为 0 长度）
 *
 * 同 tar 相邻帧归并为少量大 Range（对齐后端 SegmentedFetcher 的段归并思路），
 * 各段并发请求（规则：vercel-react-best-practices/rules/async-parallel）。
 */
export async function fetchMemberBytesDirect(
  clipRoot: string,
  version: string,
  refs: string[],
  signal?: AbortSignal,
  priority: BosPriority = 'prefetch',
): Promise<Uint8Array<ArrayBuffer>[]> {
  const parsed = refs.map(splitMemberRef)
  const result: Uint8Array<ArrayBuffer>[] = refs.map(() => new Uint8Array(0))

  const signed = await signMembers(clipRoot, version, parsed, signal)

  // 按 tar 分组有效帧（寻址失败 / 帧不存在的项保持 0 长度失败语义）
  interface FrameSlot { index: number; start: number; end: number }
  const groups = new Map<string, { sample: SignedMemberItem; slots: FrameSlot[] }>()
  signed.members.forEach((m, i) => {
    if (!m) return
    const g = groups.get(m.tarKey) ?? { sample: m, slots: [] }
    g.slots.push({ index: i, start: m.start, end: m.end })
    if (!groups.has(m.tarKey)) groups.set(m.tarKey, g)
  })

  // 各 tar 段并发拉取，段内按间隙归并（规则：async-parallel，独立段无依赖）
  await Promise.all(
    Array.from(groups.entries()).map(async ([tarKey, group]) => {
      const url = pickSignedUrl(tarKey, group.sample)
      const slots = group.slots.toSorted((a, b) => a.start - b.start)

      // 相邻帧归并：间隙 ≤ MAX_MERGE_GAP 合并为同一段
      const segments: { start: number; end: number; members: FrameSlot[] }[] = []
      for (const slot of slots) {
        const last = segments[segments.length - 1]
        if (last && slot.start - last.end <= MAX_MERGE_GAP) {
          last.end = Math.max(last.end, slot.end)
          last.members.push(slot)
        } else {
          segments.push({ start: slot.start, end: slot.end, members: [slot] })
        }
      }

      for (const seg of segments) {
        let buf: ArrayBuffer
        try {
          buf = await fetchSegmentWithResign(url, seg.start, seg.end, signal, async () => {
            // 403 重签：用组内任意一帧重新寻址拿新签名（走后端 host，不入 BOS 闸门）
            const frame = parsed[group.slots[0].index]
            const fresh = await signMembers(clipRoot, version, [frame], signal)
            const m = fresh.members[0]
            if (!m) throw new Error(`重签失败：帧不存在 (${frame.tar}#${frame.frame})`)
            return pickSignedUrl(tarKey, m)
          }, priority)
        } catch (e) {
          // 段失败 → 段内所有帧保持 0 长度失败语义（追帧循环据此标记跳过）
          // 诊断日志：CORS 未配置时此处会打出 "Failed to fetch"（TypeError），是播放卡死头号嫌疑
          console.warn(`[bosDirect][range-fail] frames=${seg.members.length} range=[${seg.start},${seg.end}] err=${e instanceof Error ? e.message : String(e)}`)
          continue
        }
        // 客户端按偏移切片分发（视图，无拷贝）
        for (const slot of seg.members) {
          const off = slot.start - seg.start
          const len = slot.end - slot.start + 1
          if (off + len <= buf.byteLength) {
            result[slot.index] = new Uint8Array(buf, off, len)
          }
        }
      }
    }),
  )

  return result
}

/** Range GET + 403 重签重试一次（签名 60 分钟有效，长会话播放中途过期的兜底） */
async function fetchSegmentWithResign(
  url: string,
  start: number,
  end: number,
  signal: AbortSignal | undefined,
  resign: () => Promise<string>,
  priority: BosPriority = 'prefetch',
): Promise<ArrayBuffer> {
  try {
    return await rangeFetch(url, start, end, signal, priority)
  } catch (e) {
    if (e instanceof RangeFetchError && e.status === 403) {
      const freshUrl = await resign()
      return rangeFetch(freshUrl, start, end, signal, priority)
    }
    throw e
  }
}

/** 清空签名缓存（切 clip / 切版本时调用，防止跨数据集复用错误签名） */
export function clearSignedUrlCache(): void {
  signedUrlCache.clear()
}

/**
 * 单成员字节直连拉取（点云 PCD / 投影用；返回完整 ArrayBuffer，失败/不存在返回 null）
 */
export async function fetchMemberBufferDirect(
  clipRoot: string,
  version: string,
  handle: string,
  signal?: AbortSignal,
  priority: BosPriority = 'prefetch',
): Promise<ArrayBuffer | null> {
  const frames = await fetchMemberBytesDirect(clipRoot, version, [handle], signal, priority)
  const bytes = frames[0]
  if (!bytes || bytes.byteLength === 0) {
    return null
  }
  // 单帧段内无偏移，直接取底层 buffer 对应区段
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}
