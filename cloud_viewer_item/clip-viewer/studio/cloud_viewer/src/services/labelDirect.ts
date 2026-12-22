/**
 * label 数据 BOS 直连通道（浏览器直连百度云对象存储，Java 不经手字节流）
 *
 * 背景：/label/members 批量字节代理在 2 万用户规模下单批峰值可达 ~300MB，
 * 极易造成 Java OOM，故前端拿到索引后改由签名 URL 直连 BOS 拉取。
 *
 * 与 bosDirect.ts（standard clip）的差异：
 *   - label 成员是独立对象（非 tar 内偏移）：只需签名 URL，无字节区间
 *   - 整对象 GET（无 Range 头）：无预检请求，CORS 只需允许来源 + GET
 *   - 字节为 4K 原图，解码侧必须按高度降采样（否则单帧位图 ~33MB 撑爆浏览器）
 *
 * 失败语义：失败帧为 0 长度（与 BIMG/standard 直连一致），严禁回退 Java 代理。
 * 签名接口整体失败会抛出，由上层统一 Toast 提示。
 */

import { showToast } from '../components/ui/Toast'

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api/data/viz`

/** 签名 URL 提前失效余量（过期前 5 分钟视为失效，避免播放中途 403） */
const EXPIRE_SKEW_MS = 5 * 60 * 1000

/** 整对象 GET 并发池上限（9 相机 × 7 帧峰值下控制浏览器连接与内存占用） */
const MAX_CONCURRENCY = 6

interface SignedLabelMembersResp {
  expireSeconds: number
  signedUrls: (string | null)[]
}

/** 预签名 URL 缓存：bos:/ 路径 → { url, expireAt }（同一对象跨批次复用签名） */
const signedUrlCache = new Map<string, { url: string; expireAt: number }>()

/** label 直连 Toast 去重：追帧循环批量失败时避免连续触发重复提示 */
let lastToastMsg = ''
let lastToastAt = 0

function toastOnce(msg: string): void {
  const now = Date.now()
  if (msg === lastToastMsg && now - lastToastAt < 10_000) return
  lastToastMsg = msg
  lastToastAt = now
  showToast(msg, 6000)
}

async function parseCommonResult<T>(resp: Response): Promise<T> {
  const body = (await resp.json().catch(() => ({}))) as { code?: number; msg?: string; data?: T }
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `请求失败: ${resp.status}`)
  }
  return body.data as T
}

/**
 * 批量 label 成员预签名（一次请求拿到全部对象的签名 URL）
 *
 * 后端白名单校验（桶名 + key 前缀），越权项返回 null；整体失败（网络/后端异常）抛出。
 */
export async function signLabelMembers(paths: string[]): Promise<SignedLabelMembersResp> {
  const resp = await fetch(`${API_BASE}/label/sign-members`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paths }),
  })
  const data = await parseCommonResult<SignedLabelMembersResp>(resp)
  // 回填签名缓存（同一对象跨批次复用，减少签名接口往返）
  const expireAt = Date.now() + data.expireSeconds * 1000 - EXPIRE_SKEW_MS
  data.signedUrls.forEach((url, i) => {
    if (url) signedUrlCache.set(paths[i], { url, expireAt })
  })
  return data
}

/** 取某路径当前有效的签名（缓存优先，失效用本次签名结果） */
function pickSignedUrl(path: string, freshUrl: string): string {
  const cached = signedUrlCache.get(path)
  if (cached && cached.expireAt > Date.now()) return cached.url
  return freshUrl
}

/** 整对象 GET 直连 BOS；403 视为签名过期（调用方重签一次后重试） */
async function objectFetch(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const resp = await fetch(url, { signal })
  if (!resp.ok) {
    throw new ObjectFetchError(resp.status, `GET 失败: ${resp.status}`)
  }
  return resp.arrayBuffer()
}

class ObjectFetchError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** 并发池：限制同时进行的整对象 GET 数（4K 原图单对象数 MB，无限制会挤爆连接与内存） */
async function runPool(count: number, limit: number, worker: (i: number) => Promise<void>): Promise<void> {
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, count) }, async () => {
    for (;;) {
      const i = cursor++
      if (i >= count) return
      await worker(i)
    }
  })
  await Promise.all(runners)
}

/**
 * 批量 label 成员字节直连拉取（与 fetchLabelMemberBytes 同构：与 paths 同序，失败帧为 0 长度）
 *
 * 流程：签名（缓存优先）→ 整对象 GET 并发池 → 403 重签一次 → 失败帧 0 长度 + Toast 提示。
 * 签名接口整体失败（后端不可用）时抛出，由上层 Toast，绝不回退 Java 代理。
 */
export async function fetchLabelMemberBytesDirect(
  paths: string[],
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer>[]> {
  const result: Uint8Array<ArrayBuffer>[] = paths.map(() => new Uint8Array(0))
  if (paths.length === 0) return result

  let signed: SignedLabelMembersResp
  try {
    signed = await signLabelMembers(paths)
  } catch (e) {
    // AbortError：切换数据源主动中断，静默；其余为签名接口整体失败，
    // Toast 报错后向上抛出（失败帧语义不足以表达整批不可用），严禁回退 Java 代理
    if (!(e instanceof DOMException && e.name === 'AbortError')) {
      toastOnce(`图片直连存储失败：${e instanceof Error ? e.message : '未知错误'}`)
    }
    throw e
  }

  // 归集有效签名项（越权 / 格式非法的项保持 0 长度失败语义）
  interface ObjectSlot { index: number; path: string }
  const slots: ObjectSlot[] = []
  signed.signedUrls.forEach((url, i) => {
    if (url) slots.push({ index: i, path: paths[i] })
  })

  let failCount = 0
  await runPool(slots.length, MAX_CONCURRENCY, async (k) => {
    const slot = slots[k]
    try {
      const url = pickSignedUrl(slot.path, signed.signedUrls[slot.index]!)
      const buf = await fetchObjectWithResign(url, signal, async () => {
        // 403 重签：单对象重签拿新签名（签名 60 分钟有效，长会话播放的兜底）
        const fresh = await signLabelMembers([slot.path])
        const freshUrl = fresh.signedUrls[0]
        if (!freshUrl) throw new Error('重签失败：对象越权或不存在')
        return pickSignedUrl(slot.path, freshUrl)
      })
      result[slot.index] = new Uint8Array(buf)
    } catch (e) {
      // 诊断日志：CORS 未配置时此处会打出 "Failed to fetch"（TypeError），是直连失败的头号嫌疑
      console.warn(`[labelDirect][object-fail] path=${slot.path} err=${e instanceof Error ? e.message : String(e)}`)
      failCount++
    }
  })

  if (failCount > 0) {
    toastOnce(`图片直连存储失败（${failCount} 帧），请检查网络或联系管理员`)
  }
  return result
}

/** 整对象 GET + 403 重签重试一次 */
async function fetchObjectWithResign(
  url: string,
  signal: AbortSignal | undefined,
  resign: () => Promise<string>,
): Promise<ArrayBuffer> {
  try {
    return await objectFetch(url, signal)
  } catch (e) {
    if (e instanceof ObjectFetchError && e.status === 403) {
      const freshUrl = await resign()
      return objectFetch(freshUrl, signal)
    }
    throw e
  }
}

/**
 * 单成员字节直连拉取（点云 / 投影用；失败返回 null，不抛异常）
 */
export async function fetchLabelBufferDirect(
  path: string,
  signal?: AbortSignal,
): Promise<ArrayBuffer | null> {
  try {
    const frames = await fetchLabelMemberBytesDirect([path], signal)
    const bytes = frames[0]
    if (!bytes || bytes.byteLength === 0) return null
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  } catch (e) {
    // 签名接口失败：Toast 已在签名层提示过的由去重兜底，这里仅告警并返回缺失
    if (!(e instanceof DOMException && e.name === 'AbortError')) {
      toastOnce(`数据直连存储失败：${e instanceof Error ? e.message : '未知错误'}`)
    }
    return null
  }
}

/** 清空签名缓存（切数据源时调用，防止跨数据集复用错误签名） */
export function clearLabelSignedUrlCache(): void {
  signedUrlCache.clear()
}
