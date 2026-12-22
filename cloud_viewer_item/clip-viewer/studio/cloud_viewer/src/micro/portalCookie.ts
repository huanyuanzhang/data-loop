/**
 * 主应用门户凭证适配（独立运行态）
 *
 * 职责：
 *   独立运行（未被 wujie 嵌入）时，从主应用登录时写入的父域 Cookie 读取凭证；
 *   accessToken 服务端过期时，用 refreshToken Cookie 调网关刷新接口静默续期。
 *
 * 背景：
 *   主应用（adc-portal-admin）登录时 setToken() 会同步把
 *   ACCESS_TOKEN / REFRESH_TOKEN / TENANT_ID 写入 domain=.deepway-inc.com 的 Cookie
 *   （见主应用 src/utils/auth.ts，注释：供可视化等同域子应用读取），
 *   本项目测试/生产部署域名均为 .deepway-inc.com 子域，document.cookie 可直接读取。
 *   嵌入态凭证由 wujie props 下发（见 micro/wujie.ts），不使用本模块，
 *   避免与宿主的刷新逻辑产生双端竞态。
 *
 * @module micro/portalCookie
 */

// ── 常量（与主应用 src/utils/auth.ts 保持一致，改动需两端同步） ──

const ACCESS_TOKEN_COOKIE = 'ACCESS_TOKEN'
const REFRESH_TOKEN_COOKIE = 'REFRESH_TOKEN'
const TENANT_ID_COOKIE = 'TENANT_ID'
const COOKIE_DOMAIN = '.deepway-inc.com'
const COOKIE_TTL_MS = 7 * 24 * 60 * 60 * 1000

/** 服务端明确判定刷新令牌失效的业务消息（与主应用 service.ts ignoreMsgs 一致） */
const EXPIRED_REFRESH_MSGS = ['无效的刷新令牌', '刷新令牌已过期']

// 捕获原始 fetch：本模块在 main.tsx 打补丁之前完成求值（ESM 导入先于宿主模块体执行），
// 保证刷新请求绝不经过补丁层，杜绝 401 处理递归。
const rawFetch = window.fetch.bind(window)

// ── Cookie 读取 ──

/** 按名称读取单个 Cookie（不存在返回空串） */
function readCookie(name: string): string {
  const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`))
  if (!match) return ''
  try {
    return decodeURIComponent(match[1])
  } catch {
    return match[1]
  }
}

/** 主应用登录时写入的 accessToken（父域 Cookie） */
export function getAccessTokenFromCookie(): string {
  return readCookie(ACCESS_TOKEN_COOKIE)
}

/** 主应用登录时写入的租户编号（父域 Cookie；请求 tenant-id 头与刷新接口用） */
export function getTenantIdFromCookie(): string {
  return readCookie(TENANT_ID_COOKIE)
}

/** 独立态是否存在可用凭证 */
export function hasPortalCredential(): boolean {
  return getAccessTokenFromCookie() !== ''
}

// ── Cookie 回写（属性与主应用 setSharedCookie/getCookieAttributes 逐字段对齐） ──

function cookieAttributes(): string {
  const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname)
  return isLocal ? 'path=/' : `domain=${COOKIE_DOMAIN}; path=/; secure`
}

function writeSharedCookie(name: string, value: string): void {
  const expires = new Date(Date.now() + COOKIE_TTL_MS).toUTCString()
  document.cookie = `${name}=${encodeURIComponent(value)}; ${cookieAttributes()}; expires=${expires}; SameSite=Lax`
}

function removeSharedCookie(name: string): void {
  document.cookie = `${name}=; ${cookieAttributes()}; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`
}

/** 会话终结时清除 token Cookie（仅服务端明确判定刷新令牌失效时调用） */
function clearSessionCookies(): void {
  removeSharedCookie(ACCESS_TOKEN_COOKIE)
  removeSharedCookie(REFRESH_TOKEN_COOKIE)
}

// ── 会话刷新（并发单例，与主应用 refreshTokenPromise 同款模式） ──

let refreshPromise: Promise<string> | undefined
/** 最近一次刷新失败的刷新令牌：同一失效令牌不重复尝试（同主应用 failedRefreshToken） */
let failedRefreshToken: string | undefined

/**
 * 用 refreshToken 换取新 accessToken（并发单例：同一时刻只发一次刷新请求）。
 *
 * 与主应用刷新同一接口同一规则（主应用 src/config/axios/service.ts refreshToken，
 * 其 axios baseURL 含 /admin-api 前缀，完整路径为 /admin-api/system/auth/refresh-token）：
 *   POST {网关}/admin-api/system/auth/refresh-token?refreshToken=xxx，tenant-id 头，
 *   code=0/200 且 data 含 accessToken/refreshToken 视为成功。
 * 网关 base 即项目既有 VITE_API_BASE，无需额外配置。
 *
 * 成功后将新凭证回写父域 Cookie，保持与主应用两端一致。
 *
 * @returns 新 accessToken
 * @throws 无可用刷新令牌，或服务端拒绝（无效/过期刷新令牌、网络异常等）
 */
export function refreshSession(): Promise<string> {
  const refreshTokenValue = readCookie(REFRESH_TOKEN_COOKIE)
  if (!refreshTokenValue || failedRefreshToken === refreshTokenValue) {
    return Promise.reject(new Error('无可用刷新令牌'))
  }

  if (!refreshPromise) {
    const base = import.meta.env.VITE_API_BASE ?? ''
    const url = `${base}/admin-api/system/auth/refresh-token?refreshToken=${encodeURIComponent(refreshTokenValue)}`
    const headers: Record<string, string> = {}
    const tenantId = getTenantIdFromCookie()
    if (tenantId) headers['tenant-id'] = tenantId

    refreshPromise = rawFetch(url, { method: 'POST', headers })
      .then(async (resp) => {
        const body = (await resp.json().catch(() => null)) as
          | { code?: number; data?: { accessToken?: string; refreshToken?: string }; msg?: string }
          | null
        const token = body?.data
        if (
          !resp.ok ||
          (body?.code !== 0 && body?.code !== 200) ||
          !token?.accessToken ||
          !token.refreshToken
        ) {
          throw new Error(body?.msg || `刷新令牌失败: ${resp.status}`)
        }
        // 回写父域 Cookie，与主应用保持凭证一致
        writeSharedCookie(ACCESS_TOKEN_COOKIE, token.accessToken)
        writeSharedCookie(REFRESH_TOKEN_COOKIE, token.refreshToken)
        failedRefreshToken = undefined
        return token.accessToken
      })
      .catch((error: unknown) => {
        failedRefreshToken = refreshTokenValue
        // 服务端明确判定刷新令牌失效：清除残留 Cookie，避免页面重载后反复尝试
        const msg = error instanceof Error ? error.message : ''
        if (EXPIRED_REFRESH_MSGS.some((m) => msg.includes(m))) clearSessionCookies()
        throw error instanceof Error ? error : new Error(String(error))
      })
      .finally(() => {
        refreshPromise = undefined
      })
  }
  return refreshPromise
}

// ── 会话失效广播（供 App 切换未登录兜底页） ──

type AuthStateListener = () => void
const authStateListeners = new Set<AuthStateListener>()

/** 订阅会话失效事件，返回取消订阅函数 */
export function subscribeAuthState(listener: AuthStateListener): () => void {
  authStateListeners.add(listener)
  return () => {
    authStateListeners.delete(listener)
  }
}

/** 广播会话失效（fetch 补丁在刷新失败后调用） */
export function notifyUnauthorized(reason?: string): void {
  console.warn(`[auth] 会话失效：${reason ?? '未知原因'}`)
  authStateListeners.forEach((listener) => listener())
}
