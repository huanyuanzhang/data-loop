/**
 * BCE 签名 + Range GET（流式直读核心）
 *
 * 移植自 clip-viewer 已验证的实现，使用原生 fetch + 手动 BCE v1 签名，
 * 不依赖 @baiducloud/sdk（更轻量、Range 请求更可控）。
 *
 * 核心能力：
 *   1. bceAuthorization — BCE v1 HMAC-SHA256 签名
 *   2. bosFetch — 签名全量 GET（读取 JSON 元数据：latest/manifest/calib/aligned）
 *   3. bosRangeBytes — 签名 Range GET（206+Content-Range+长度三重校验+退避重试）
 *   4. bosReadJsonSafe — 安全读取 BOS JSON（不存在/失败返回 null）
 *   5. bosListDirs — 列举 BOS 前缀下的一级子目录
 *   6. bosHead — 签名 HEAD（获取对象大小）
 *
 * @module bos/bosRange
 */

import crypto from 'node:crypto'
import { config } from '../config/index.js'
import { BosNotConfiguredError } from '../types/index.js'

// ---------------------------------------------------------------------------
// 路径解析
// ---------------------------------------------------------------------------

/** 解析 bos:/bucket/some/key → { bucket, key } */
export function parseBosUri(bosPath: string): { bucket: string; key: string } {
  let p = bosPath.trim()
  if (p.startsWith('bos://')) p = p.slice(6)
  else if (p.startsWith('bos:/')) p = p.slice(5)
  p = p.replace(/^\/+/, '')
  const slashIdx = p.indexOf('/')
  if (slashIdx === -1) throw new Error(`无效的 BOS 路径: ${bosPath}`)
  return { bucket: p.slice(0, slashIdx), key: p.slice(slashIdx + 1).replace(/^\/+/, '') }
}

// ---------------------------------------------------------------------------
// BCE v1 签名
// ---------------------------------------------------------------------------

/** RFC3986-ish percent-encoding required by BCE signing. */
function bceEncode(s: string, keepSlash: boolean): string {
  let enc = encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  )
  if (keepSlash) enc = enc.replace(/%2F/g, '/')
  return enc
}

function bceAuthorization(
  method: string,
  host: string,
  uriPath: string,
  query: Record<string, string>,
  timestamp: string,
): string {
  const ak = config.bos.ak
  const sk = config.bos.sk
  if (!ak || !sk) throw new BosNotConfiguredError()

  const expiration = 1800
  const authPrefix = `bce-auth-v1/${ak}/${timestamp}/${expiration}`
  const signingKey = crypto.createHmac('sha256', sk).update(authPrefix).digest('hex')
  const canonicalUri = bceEncode(uriPath.startsWith('/') ? uriPath : `/${uriPath}`, true)
  const canonicalQs = Object.keys(query)
    .filter((k) => k.toLowerCase() !== 'authorization')
    .sort()
    .map((k) => `${bceEncode(k, false)}=${bceEncode(query[k], false)}`)
    .join('&')
  const canonicalHeaders = `host:${host}`
  const canonicalRequest = `${method}\n${canonicalUri}\n${canonicalQs}\n${canonicalHeaders}`
  const signature = crypto.createHmac('sha256', signingKey).update(canonicalRequest).digest('hex')
  return `${authPrefix}/host/${signature}`
}

/** BOS host 基址，如 bj.bcebos.com */
const BOS_HOST_BASE = config.bos.endpoint

// ---------------------------------------------------------------------------
// 签名请求
// ---------------------------------------------------------------------------

/** 签名全量 GET（用于读取 JSON 元数据） */
export async function bosFetch(
  bucket: string,
  key: string,
  opts: { query?: Record<string, string> } = {},
): Promise<Response> {
  const host = `${bucket}.${BOS_HOST_BASE}`
  const uri = key ? `/${key}` : '/'
  const query = opts.query ?? {}
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const authorization = bceAuthorization('GET', host, uri, query, timestamp)
  const qs = Object.entries(query)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
  const url = `https://${host}${bceEncode(uri, true)}${qs ? `?${qs}` : ''}`
  return fetch(url, { headers: { host, authorization, 'x-bce-date': timestamp } })
}

/** 安全读取 BOS JSON（不存在/失败返回 null） */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function bosReadJsonSafe(bucket: string, key: string): Promise<any | null> {
  try {
    const res = await bosFetch(bucket, key)
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

/** 列举 BOS 前缀下的一级"子目录"（通过 delimiter=/） */
export async function bosListDirs(bucket: string, prefix: string): Promise<string[]> {
  const res = await bosFetch(bucket, '', { query: { prefix, delimiter: '/' } })
  if (!res.ok) return []
  const text = await res.text()
  try {
    const j = JSON.parse(text)
    if (Array.isArray(j?.commonPrefixes)) {
      return j.commonPrefixes
        .map((c: { prefix?: string }) => String(c?.prefix ?? ''))
        .filter(Boolean)
    }
  } catch {
    // ignore parse error
  }
  return []
}

/** 签名 HEAD（获取对象元信息/大小） */
export async function bosHead(bucket: string, key: string): Promise<Response> {
  const host = `${bucket}.${BOS_HOST_BASE}`
  const uri = key ? `/${key}` : '/'
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  const authorization = bceAuthorization('HEAD', host, uri, {}, timestamp)
  return fetch(`https://${host}${bceEncode(uri, true)}`, {
    method: 'HEAD',
    headers: { host, authorization, 'x-bce-date': timestamp },
  })
}

// ---------------------------------------------------------------------------
// Range GET（流式直读核心）
// ---------------------------------------------------------------------------

/** Range GET 统计（可选，用于性能观测） */
export interface BosRangeStats {
  requests: number
  retries: number
  bytes: number
}

/** 判断 HTTP 状态码是否应退避重试 */
function shouldRetryStatus(status: number): boolean {
  return status === 429 || status >= 500
}

// ---------------------------------------------------------------------------
// 诊断：分段带宽测量（仅大请求启用，用于定位传输瓶颈模式）
// ---------------------------------------------------------------------------

/** 启用分段诊断的最小请求体积（1MB），小于此值的请求走原路径不产生日志 */
const DIAG_MIN_BYTES = 1024 * 1024
/** 分段日志粒度（每读满 2MB 输出一段带宽） */
const DIAG_SEGMENT_BYTES = 2 * 1024 * 1024

/**
 * 分段读取 body 并输出段带宽（诊断专用，读取结果与 arrayBuffer() 等价）
 *
 * 用于区分四种瓶颈模式：
 *   1. ttfb 高                → 连接建立/服务端延迟（Keep-Alive 有效）
 *   2. 段带宽前快后慢          → BOS 大请求节流（需减小单次请求体积）
 *   3. 段带宽均匀偏低          → 单连接 TCP 吞吐上限（需并行连接）
 *   4. 中途长时间停顿          → 网络拥塞/丢包
 */
async function readBodyWithDiagnostics(res: Response, expected: number): Promise<Buffer> {
  const reader = res.body?.getReader()
  if (!reader) return Buffer.from(await res.arrayBuffer())

  const t0 = performance.now()
  const chunks: Uint8Array[] = []
  let received = 0
  let markT = t0
  let markBytes = 0

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.byteLength
    if (received - markBytes >= DIAG_SEGMENT_BYTES) {
      const now = performance.now()
      const segMs = now - markT
      const segMB = (received - markBytes) / (1024 * 1024)
      console.log(
        `[bos-range] 传输中 ${received}/${expected}B ` +
          `段带宽 ${segMB.toFixed(1)}MB/${(segMs / 1000).toFixed(2)}s = ${(segMB / (segMs / 1000)).toFixed(2)}MB/s`,
      )
      markT = now
      markBytes = received
    }
  }

  const totalMs = performance.now() - t0
  const totalMB = received / (1024 * 1024)
  console.log(
    `[bos-range] body 完成 ${received}B 耗时=${Math.round(totalMs)}ms ` +
      `平均=${(totalMB / (totalMs / 1000)).toFixed(2)}MB/s`,
  )
  return Buffer.concat(chunks, received)
}

/**
 * 签名 Range GET — 只取 [start, end] 字节
 *
 * 三重校验：
 *   1. HTTP 206 Partial Content
 *   2. Content-Range 头匹配 start-end/total
 *   3. 响应字节长度 === end - start + 1
 *
 * 退避重试：429/5xx 重试 3 次，指数退避 200ms/400ms/600ms
 */
export async function bosRangeBytes(
  bucket: string,
  key: string,
  start: number,
  end: number,
  stats?: BosRangeStats,
): Promise<Buffer> {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
    throw new Error('非法 BOS Range')
  }

  const host = `${bucket}.${BOS_HOST_BASE}`
  const uri = key ? `/${key}` : '/'
  const expected = end - start + 1
  let lastError: Error | null = null

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
      const authorization = bceAuthorization('GET', host, uri, {}, timestamp)
      if (stats) stats.requests += 1

      // === 诊断：测量 ttfb（连接建立 + 服务端首字节响应）===
      const tFetchStart = performance.now()
      const res = await fetch(`https://${host}${bceEncode(uri, true)}`, {
        headers: {
          host,
          authorization,
          'x-bce-date': timestamp,
          Range: `bytes=${start}-${end}`,
        },
      })
      const tHeaders = performance.now()

      if (res.status !== 206) {
        const error = new Error(`BOS Range GET 失败 (${res.status})`)
        if (!shouldRetryStatus(res.status) || attempt === 2) throw error
        lastError = error
      } else {
        // 校验 Content-Range
        const contentRange = res.headers.get('content-range') || ''
        if (!new RegExp(`^bytes\\s+${start}-${end}/\\d+$`, 'i').test(contentRange)) {
          throw new Error('BOS Range 响应 Content-Range 不匹配')
        }

        // === 诊断：大请求（≥1MB）走分段读取并输出 ttfb/平均带宽，小请求保持原路径 ===
        let buf: Buffer
        if (expected >= DIAG_MIN_BYTES) {
          buf = await readBodyWithDiagnostics(res, expected)
          const sizeMB = expected / (1024 * 1024)
          const totalSec = (performance.now() - tFetchStart) / 1000
          console.log(
            `[bos-range] range=${start}-${end} (${sizeMB.toFixed(1)}MB) ` +
              `ttfb=${Math.round(tHeaders - tFetchStart)}ms 平均带宽=${(sizeMB / totalSec).toFixed(2)}MB/s`,
          )
        } else {
          buf = Buffer.from(await res.arrayBuffer())
        }
        if (buf.byteLength !== expected) {
          throw new Error(`BOS Range 响应长度不匹配：期望 ${expected}，实际 ${buf.byteLength}`)
        }

        if (stats) stats.bytes += buf.byteLength
        return buf
      }
    } catch (e) {
      const error = e instanceof Error ? e : new Error(String(e))
      lastError = error
      // 仅 429/5xx 与网络异常应退避重试；4xx 等确定性失败与校验失败直接跳出
      const m = /^BOS Range GET 失败 \((\d+)\)$/.exec(error.message)
      const httpStatus = m ? Number(m[1]) : null
      const nonRetryable =
        (httpStatus != null && !shouldRetryStatus(httpStatus)) ||
        /Range 响应|Content-Range|长度不匹配|凭据未配置/.test(error.message)
      if (attempt === 2 || nonRetryable) break
    }
    if (stats) stats.retries += 1
    await new Promise<void>((resolve) => setTimeout(resolve, 200 * (attempt + 1)))
  }

  throw lastError ?? new Error('BOS Range GET 失败')
}
