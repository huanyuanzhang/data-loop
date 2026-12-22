/**
 * 开放平台签名请求模块（/open 接口统一入口）
 *
 * 签名规范（API 开放平台）：
 *   1. 待签名串（6 段，\n 分隔）：
 *      appKey\nMETHOD(大写)\npathWithQuery\ntimestamp\nnonce\nMD5(body)
 *      - pathWithQuery：路径 + 原始查询串，不含协议/域名/端口，原样入签
 *        （不做 URL 解码、不按字典序重排、不去空值参数）；无查询串时只写路径
 *      - MD5(body)：十六进制小写（js-md5 计算）；无 body 请求按空字节数组计算，
 *        固定为 d41d8cd98f00b204e9800998ecf8427e
 *   2. X-Signature = Base64(HMAC-SHA256(appSecret, stringToSign))
 *
 * 必填请求头：X-App-Key / X-Timestamp（毫秒时间戳，偏差 ≤ 300s）/
 *   X-Nonce（防重放，600s 内不重复）/ X-Signature；验签失败返回 401。
 *   X-Tenant-Id 条件必填（API 要求租户校验时），X-Request-Id 可选。
 *
 * 环境凭证（按构建 mode 区分，见 .env / .env.test / .env.prod）：
 *   - VITE_OPEN_API_BASE：开放平台域名（测试 adc-open-test / 生产 adc-open）
 *   - VITE_OPEN_APP_KEY / VITE_OPEN_APP_SECRET：应用凭证（密钥仅用于签名，不出现在请求中）
 *
 * @module services/openApi
 */

import { md5 } from 'js-md5'

/** 开放平台域名（如 https://adc-open-test.deepway.com） */
export const OPEN_API_BASE = import.meta.env.VITE_OPEN_API_BASE

const APP_KEY = import.meta.env.VITE_OPEN_APP_KEY
const APP_SECRET = import.meta.env.VITE_OPEN_APP_SECRET

// ===== 签名计算 =====

/** 随机串（32 位十六进制；防重放，600s 内不重复） */
function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** HMAC-SHA256 + Base64（Web Crypto，与 annotationBosApi 的 BCE 签名同一方案） */
async function hmacSha256Base64(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message))
  let bin = ''
  for (const b of new Uint8Array(sig)) bin += String.fromCharCode(b)
  return btoa(bin)
}

export interface OpenApiSignInput {
  /** HTTP 方法（签名时统一转大写） */
  method: string
  /** 路径 + 原始查询串，如 /open/order/list?pageNo=1（原样入签，勿重排/编码） */
  pathWithQuery: string
  /** 请求体字符串（须与实际发送字节完全一致）；GET 等无 body 请求不传 */
  body?: string
}

/**
 * 生成开放平台请求的全套签名头
 *
 * @param options.tenantId 租户 ID（API 要求租户校验时必传）
 * @param options.requestId 链路追踪 ID（可选，不传由平台生成）
 */
export async function buildOpenApiHeaders(
  input: OpenApiSignInput,
  options: { tenantId?: string; requestId?: string } = {},
): Promise<Record<string, string>> {
  const timestamp = String(Date.now())
  const nonce = randomNonce()
  const bodyBytes = input.body != null ? new TextEncoder().encode(input.body) : new Uint8Array(0)
  // MD5(body) 十六进制小写；js-md5 原生支持 Uint8Array，空数组即无 body 请求的固定值
  const bodyMd5 = md5(bodyBytes)
  const stringToSign = [
    APP_KEY,
    input.method.toUpperCase(),
    input.pathWithQuery,
    timestamp,
    nonce,
    bodyMd5,
  ].join('\n')

  const headers: Record<string, string> = {
    'X-App-Key': APP_KEY,
    'X-Timestamp': timestamp,
    'X-Nonce': nonce,
    'X-Signature': await hmacSha256Base64(APP_SECRET, stringToSign),
  }
  if (options.tenantId != null) headers['X-Tenant-Id'] = options.tenantId
  if (options.requestId != null) headers['X-Request-Id'] = options.requestId
  return headers
}

export interface OpenApiRequestInit {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  /** 请求体字符串（原样参与签名与发送；JSON 请先由调用方 stringify，保证字节一致） */
  body?: string
  /** 额外请求头（如 Content-Type；body 非空时缺省补 application/json） */
  headers?: Record<string, string>
  tenantId?: string
  requestId?: string
  signal?: AbortSignal
}

/**
 * 开放平台接口签名请求
 *
 * pathWithQuery 原样同时进入签名与请求 URL，天然保证签名串与实际请求行一致。
 * 返回原始 Response，业务响应结构由调用方按具体接口文档解析。
 */
export async function openApiFetch(
  pathWithQuery: string,
  init: OpenApiRequestInit = {},
): Promise<Response> {
  const method = init.method ?? 'GET'
  const signed = await buildOpenApiHeaders(
    { method, pathWithQuery, body: init.body },
    { tenantId: init.tenantId, requestId: init.requestId },
  )
  const headers: Record<string, string> = { ...signed, ...init.headers }
  if (init.body != null && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
  }
  return fetch(`${OPEN_API_BASE}${pathWithQuery}`, {
    method,
    headers,
    body: init.body,
    signal: init.signal,
  })
}
