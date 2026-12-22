/**
 * 标注数据 BOS 直传服务（前端直连百度云对象存储，不经后端接口）
 *
 * 流程：
 *   1. POST {API_BASE}/sts/token 获取 clip 目录的 STS 临时凭证（ACL 限定 bucket/clipKey/*）
 *   2. 前端用 BCE v1 签名（Web Crypto HMAC-SHA256）直连 BOS 读写
 *      `{allowedPrefix}gt/fz_quick_label/fz_annotations.json`（全量 AnnotationDraft[] JSON）
 *   3. 写入策略 = 读-改-写全量覆盖；GET 404 = 该 clip 尚无标注 → 返回 []
 *
 * @module services/annotationBosApi
 */

import type { AnnotationDraft } from '../types/annotation'
import { acquireBosSlot, type BosPriority } from './bosGate'

const API_BASE = `${import.meta.env.VITE_API_BASE ?? ''}/admin-api/data/viz`

/** 标注主文件名（位于 clip 目录下 gt/fz_quick_label/ 子目录，与归档目录 gt/fz_quick_label/v1/ 同级） */
const ANNOTATION_KEY = 'gt/fz_quick_label/fz_annotations.json'

/** STS 凭证提前失效余量（过期前 5 分钟视为失效，避免写入中途 403） */
const EXPIRE_SKEW_MS = 5 * 60 * 1000

/** STS 凭证有效期（秒） */
const STS_DURATION_SECONDS = 3600

interface StsCredentials {
  accessKeyId: string
  secretAccessKey: string
  sessionToken: string
  /** ISO 过期时间 */
  expiration: string
  bucket: string
  endpoint: string
  allowedPrefix: string
}

/** 凭证缓存：clipRoot → 凭证（跨读写复用，过期前 5 分钟刷新） */
const credCache = new Map<string, { cred: StsCredentials; expireAt: number }>()

/** 判断是否为 BOS clip 数据源（本地路径不支持直传） */
export function isBosAnnotationSource(clipRoot: string): boolean {
  return /^bos:\//.test(clipRoot.trim())
}

async function parseCommonResult<T>(resp: Response): Promise<T> {
  const body = (await resp.json().catch(() => ({}))) as { code?: number; msg?: string; data?: T }
  if (!resp.ok || body.code !== 0) {
    throw new Error(body.msg || `请求失败: ${resp.status}`)
  }
  return body.data as T
}

/** 获取 STS 凭证（缓存优先，过期前 5 分钟刷新） */
async function getCredentials(clipRoot: string, signal?: AbortSignal): Promise<StsCredentials> {
  const cached = credCache.get(clipRoot)
  if (cached && cached.expireAt > Date.now()) return cached.cred

  const resp = await fetch(`${API_BASE}/sts/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clipRoot, durationSeconds: STS_DURATION_SECONDS }),
    signal,
  })
  const cred = await parseCommonResult<StsCredentials>(resp)
  const expireAt = Date.parse(cred.expiration) - EXPIRE_SKEW_MS
  credCache.set(clipRoot, { cred, expireAt })
  return cred
}

/** 401/403 时清掉缓存凭证，下次强制重新获取 */
function invalidateCredentials(clipRoot: string): void {
  credCache.delete(clipRoot)
}

// ===== BCE v1 签名（Web Crypto 实现，无需额外依赖） =====

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

async function hmacSha256Hex(key: string, message: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message))
  return toHex(sig)
}

/** BCE uriEncode：除 A-Za-z0-9-_.~ 外全部百分号编码（斜杠可选保留） */
function bceUriEncode(value: string, encodeSlash = true): string {
  let out = ''
  for (const ch of value) {
    if (/[A-Za-z0-9\-_.~]/.test(ch)) {
      out += ch
    } else if (ch === '/' && !encodeSlash) {
      out += ch
    } else {
      out += encodeURIComponent(ch)
    }
  }
  return out
}

/** ISO8601 UTC 时间戳（yyyy-MM-dd'T'HH:mm:ss'Z'） */
function bceTimestamp(date = new Date()): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z')
}

/** 生成 BOS 对象 URL（bucket.host 风格） */
function objectUrl(cred: StsCredentials, key: string): string {
  const host = cred.endpoint.replace(/^https?:\/\//, '')
  return `https://${cred.bucket}.${host}/${bceUriEncode(key, false)}`
}

/**
 * 带 BCE v1 签名的 BOS 请求
 *
 * 签名头固定为 host + x-bce-security-token（STS 会话必须参与签名）。
 */
async function signedFetch(
  clipRoot: string,
  method: 'GET' | 'PUT' | 'DELETE',
  key: string,
  body?: string,
  signal?: AbortSignal,
  priority: BosPriority = 'prefetch',
): Promise<Response> {
  const cred = await getCredentials(clipRoot, signal)
  const timestamp = bceTimestamp()
  const expirationPeriods = 1800

  const authStringPrefix = `bce-auth-v1/${cred.accessKeyId}/${timestamp}/${expirationPeriods}`
  const signingKey = await hmacSha256Hex(cred.secretAccessKey, authStringPrefix)

  const canonicalUri = `/${bceUriEncode(key, false)}`
  const canonicalQueryString = ''
  const headers: Record<string, string> = {
    host: `${cred.bucket}.${cred.endpoint.replace(/^https?:\/\//, '')}`,
    'x-bce-security-token': cred.sessionToken,
  }
  if (method === 'PUT' && body != null) {
    headers['content-type'] = 'application/json; charset=utf-8'
  }

  const signedHeaderKeys = Object.keys(headers).toSorted()
  const canonicalHeaders = signedHeaderKeys
    .map((k) => `${bceUriEncode(k)}:${bceUriEncode(headers[k])}`)
    .join('\n')

  const canonicalRequest = [method, canonicalUri, canonicalQueryString, canonicalHeaders].join('\n')
  const signature = await hmacSha256Hex(signingKey, canonicalRequest)
  const authorization = `${authStringPrefix}/${signedHeaderKeys.join(';')}/${signature}`

  // 并发闸门：直连 BOS 字节请求前申请槽位（GT JSON 小，响应头到达即 release 可接受）
  const release = await acquireBosSlot(priority, signal)
  try {
    return await fetch(objectUrl(cred, key), {
      method,
      headers: {
        ...headers,
        'x-bce-date': timestamp,
        Authorization: authorization,
      },
      body,
      signal,
    })
  } finally {
    release()
  }
}

/** 带一次 403 重试的签名请求（凭证过期兜底：清缓存重新取 STS 后重试） */
async function signedFetchWithRetry(
  clipRoot: string,
  method: 'GET' | 'PUT' | 'DELETE',
  key: string,
  body?: string,
  signal?: AbortSignal,
  priority: BosPriority = 'prefetch',
): Promise<Response> {
  const resp = await signedFetch(clipRoot, method, key, body, signal, priority)
  if (resp.status === 403 || resp.status === 401) {
    invalidateCredentials(clipRoot)
    return signedFetch(clipRoot, method, key, body, signal, priority)
  }
  return resp
}

/**
 * 对 clip 目录下任意相对 key 的签名请求（含一次凭证过期重试）
 *
 * GT 归档文件（{allowedPrefix}gt/fz_quick_label/...）等非主文件读写走这里。
 */
export async function bosRequest(
  clipRoot: string,
  method: 'GET' | 'PUT' | 'DELETE',
  relativeKey: string,
  body?: string,
  signal?: AbortSignal,
  priority: BosPriority = 'prefetch',
): Promise<Response> {
  const cred = await getCredentials(clipRoot, signal)
  return signedFetchWithRetry(clipRoot, method, cred.allowedPrefix + relativeKey, body, signal, priority)
}

/**
 * 归档目录同步（走后端代理接口，不走前端签名）
 *
 * <p>前端直连 BOS 的 DELETE 受桶 CORS 限制（预检不放行 DELETE → 浏览器 net::ERR_FAILED），
 * 且 STS 凭证无桶级 LIST 权限，故「列举现有文件 + 按期望集批量删除孤儿」统一由
 * 后端全权限凭证代办（POST /data/viz/clips/archive/sync），与既有 clips/list 代理同构。
 *
 * @param expectedKeys 期望保留的对象 key（相对 clipRoot）；其余现有文件视为孤儿被删除
 * @returns 实际删除的孤儿对象 key（相对 clipRoot）
 */
export async function bosSyncArchive(
  clipRoot: string,
  relativePrefix: string,
  expectedKeys: string[],
): Promise<string[]> {
  const resp = await fetch(`${API_BASE}/clips/archive/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ clipRoot, prefix: relativePrefix, expectedKeys }),
  })
  return parseCommonResult<string[]>(resp)
}

/** 主文件完整 key（历史读写入口沿用，内部拼接后走通用签名请求） */
async function mainKey(clipRoot: string): Promise<string> {
  const cred = await getCredentials(clipRoot)
  return cred.allowedPrefix + ANNOTATION_KEY
}

/**
 * 加载 clip 的标注结果列表（404 = 无标注文件 → 空列表）
 */
export async function loadBosAnnotations(clipRoot: string): Promise<AnnotationDraft[]> {
  const resp = await signedFetchWithRetry(clipRoot, 'GET', await mainKey(clipRoot))
  if (resp.status === 404) return []
  if (!resp.ok) throw new Error(`读取标注失败: ${resp.status}`)
  try {
    const data = (await resp.json()) as AnnotationDraft[]
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}

/**
 * 保存标注列表（读-改-写：远端为基底，本地条目按 gid 覆盖，全量回写）
 *
 * @returns 写回远端的完整合并列表（供归档全量重建直接消费，避免重复 GET）
 */
export async function saveBosAnnotations(
  clipRoot: string,
  drafts: AnnotationDraft[],
): Promise<AnnotationDraft[]> {
  const remote = await loadBosAnnotations(clipRoot)
  const localByGid = new Map(drafts.map((d) => [d.gid, d]))
  const merged: AnnotationDraft[] = [
    ...remote.filter((d) => !localByGid.has(d.gid)),
    ...drafts,
  ].toSorted((a, b) => a.gid - b.gid)

  const resp = await signedFetchWithRetry(clipRoot, 'PUT', await mainKey(clipRoot), JSON.stringify(merged))
  if (!resp.ok) throw new Error(`上传标注失败: ${resp.status}`)
  return merged
}

/**
 * 删除单条标注结果（读-改-写：从远端列表移除该 gid 后全量回写）
 *
 * @returns 写回远端的完整合并列表（供归档全量重建直接消费，避免重复 GET）
 */
export async function deleteBosAnnotation(
  clipRoot: string,
  gid: number,
): Promise<AnnotationDraft[]> {
  const remote = await loadBosAnnotations(clipRoot)
  const merged = remote.filter((d) => d.gid !== gid)

  const resp = await signedFetchWithRetry(clipRoot, 'PUT', await mainKey(clipRoot), JSON.stringify(merged))
  if (!resp.ok) throw new Error(`删除标注失败: ${resp.status}`)
  return merged
}
