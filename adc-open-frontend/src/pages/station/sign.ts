/**
 * /open 接口签名工具
 * 算法：HMAC-SHA256(appSecret, appKey\nmethod\npathWithQuery\ntimestamp\nnonce\nMD5(body))
 */
import CryptoJS from 'crypto-js';

/** 应用凭证（开发环境直接写前端，生产环境应改为从环境变量注入或由网关代理） */
const APP_KEY = process.env.STATION_APP_KEY || 'adc-open-frontend';
const APP_SECRET = process.env.STATION_APP_SECRET || 'adc-open-frontend-secret';

/** 空 body 的 MD5（固定值） */
const EMPTY_BODY_MD5 = 'd41d8cd98f00b204e9800998ecf8427e';

/** 生成随机 nonce（32 位十六进制） */
function genNonce(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export interface SignHeaders {
  'X-App-Key': string;
  'X-Timestamp': string;
  'X-Nonce': string;
  'X-Signature': string;
  'X-Tenant-Id'?: string;
}

/**
 * 计算签名头
 * @param method HTTP 方法（大写）
 * @param pathWithQuery 请求路径 + 原始查询串（不含域名），如 /open/rpc-api/collection/tagging-station/panel?stationToken=xxx
 * @param body 请求体字符串（GET 传空串）
 */
export function signRequest(
  method: string,
  pathWithQuery: string,
  body: string,
): SignHeaders {
  const timestamp = Date.now().toString();
  const nonce = genNonce();
  const bodyMd5 = body ? CryptoJS.MD5(body).toString() : EMPTY_BODY_MD5;

  // 拼接待签名串：appKey\nmethod\npathWithQuery\ntimestamp\nnonce\nbodyMd5
  const stringToSign = [APP_KEY, method.toUpperCase(), pathWithQuery, timestamp, nonce, bodyMd5].join('\n');

  // HMAC-SHA256 → Base64
  const signature = CryptoJS.HmacSHA256(stringToSign, APP_SECRET).toString(CryptoJS.enc.Base64);

  return {
    'X-App-Key': APP_KEY,
    'X-Timestamp': timestamp,
    'X-Nonce': nonce,
    'X-Signature': signature,
  };
}

/**
 * 构建 pathWithQuery
 * @param path 请求路径，如 /open/rpc-api/collection/tagging-station/panel
 * @param params 查询参数对象
 */
export function buildPathWithQuery(path: string, params?: Record<string, string>): string {
  if (!params || Object.keys(params).length === 0) return path;
  const query = Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return query ? `${path}?${query}` : path;
}
