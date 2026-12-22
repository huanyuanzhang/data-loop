import { useCache, CACHE_KEY } from '@/hooks/web/useCache'
import { TokenType } from '@/api/login/types'
import { decrypt, encrypt } from '@/utils/jsencrypt'

const { wsCache } = useCache()

const AccessTokenKey = 'ACCESS_TOKEN'
const RefreshTokenKey = 'REFRESH_TOKEN'

// 获取token
export const getAccessToken = () => {
  // 此处与TokenKey相同，此写法解决初始化时Cookies中不存在TokenKey报错
  const accessToken = wsCache.get(AccessTokenKey)
  return accessToken ? accessToken : wsCache.get('ACCESS_TOKEN')
}

// 刷新token
export const getRefreshToken = () => {
  return wsCache.get(RefreshTokenKey)
}

// 设置token
export const setToken = (token: TokenType) => {
  wsCache.set(RefreshTokenKey, token.refreshToken)
  wsCache.set(AccessTokenKey, token.accessToken)
  // 同时写入 cookie（domain=.deepway-inc.com），供可视化等同域子应用读取
  setTokenToCookie(token.accessToken, token.refreshToken)
}

// 删除token
export const removeToken = () => {
  wsCache.delete(AccessTokenKey)
  wsCache.delete(RefreshTokenKey)
  // 同时清除 cookie
  removeTokenFromCookie()
}

// ── Cookie 辅助（跨子域名共享给可视化） ──

const COOKIE_DOMAIN = '.deepway-inc.com'

function getCookieAttributes(): string {
  const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname)
  return isLocal ? 'path=/' : `domain=${COOKIE_DOMAIN}; path=/; secure`
}

function setSharedCookie(name: string, value: string): void {
  const expires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toUTCString()
  document.cookie = `${name}=${encodeURIComponent(value)}; ${getCookieAttributes()}; expires=${expires}; SameSite=Lax`
}

function removeSharedCookie(name: string): void {
  document.cookie = `${name}=; ${getCookieAttributes()}; expires=Thu, 01 Jan 1970 00:00:00 GMT; SameSite=Lax`
}

/** 将 token 写入 cookie */
export function setTokenToCookie(accessToken: string, refreshToken: string): void {
  setSharedCookie('ACCESS_TOKEN', accessToken)
  setSharedCookie('REFRESH_TOKEN', refreshToken)
}

/**
 * 会话存在时同步共享 Cookie（消除「localStorage 有会话但 Cookie 缺失」空窗）。
 * 供路由守卫每次导航调用；无会话时不写，避免登出后复活 Cookie。
 * 读取本源 localStorage（真源）写回父域共享 Cookie，故各环境主应用导航时
 * 会用自身会话重新认领 Cookie（不解决同父域多环境互相覆盖问题）。
 */
export function syncSharedCookies(): void {
  const accessToken = getAccessToken()
  const refreshToken = getRefreshToken()
  if (accessToken && refreshToken) {
    setTokenToCookie(accessToken, refreshToken)
  }
  const tenantId = getTenantId()
  if (tenantId !== null && tenantId !== undefined && tenantId !== '') {
    setSharedCookie('TENANT_ID', String(tenantId))
  }
}

/** 清除 cookie 中的 token */
function removeTokenFromCookie(): void {
  removeSharedCookie('ACCESS_TOKEN')
  removeSharedCookie('REFRESH_TOKEN')
  removeSharedCookie('TENANT_ID')
  removeSharedCookie('VISIT_TENANT_ID')
}

/** 格式化token（jwt格式） */
export const formatToken = (token: string): string => {
  return 'Bearer ' + token
}
// ========== 账号相关 ==========

/** 获取当前登录用户编号 */
export const getCurrentUserId = (): number => {
  const user = wsCache.get(CACHE_KEY.USER)?.user
  return Number(user?.id) || 0
}

export type LoginFormType = {
  tenantName: string
  username: string
  password: string
  rememberMe: boolean
}

export const getLoginForm = () => {
  const loginForm: LoginFormType = wsCache.get(CACHE_KEY.LoginForm)
  if (loginForm) {
    loginForm.password = decrypt(loginForm.password) as string
  }
  return loginForm
}

export const setLoginForm = (loginForm: LoginFormType) => {
  loginForm.password = encrypt(loginForm.password) as string
  wsCache.set(CACHE_KEY.LoginForm, loginForm, { exp: 30 * 24 * 60 * 60 })
}

export const removeLoginForm = () => {
  wsCache.delete(CACHE_KEY.LoginForm)
}

// ========== 租户相关 ==========

export const getTenantId = () => {
  const cached = wsCache.get(CACHE_KEY.TenantId)
  if (cached !== null && cached !== undefined && cached !== '') {
    return cached
  }
  // 兜底自愈：子应用共用同源 localStorage，可能用裸 setItem 覆盖本条目，
  // 缺 {c,e,v} 包装会被 wsCache 判为非法读出 null，导致业务/刷新请求丢失租户头。
  // 识别裸值并修复回包装格式。
  try {
    const raw = localStorage.getItem(CACHE_KEY.TenantId)
    if (!raw) {
      return cached
    }
    const parsed = JSON.parse(raw)
    const value = parsed && typeof parsed === 'object' ? (parsed as any).v : parsed
    const numeric = Number(value)
    if (Number.isFinite(numeric) && String(numeric) === String(value) && numeric > 0) {
      setTenantId(numeric)
      return numeric
    }
  } catch {
    // 非 JSON 内容，忽略走原返回
  }
  return cached
}

export const setTenantId = (tenantId: number) => {
  wsCache.set(CACHE_KEY.TenantId, tenantId)
  setSharedCookie('TENANT_ID', String(tenantId))
}

export const removeTenantId = () => {
  wsCache.delete(CACHE_KEY.TenantId)
  removeSharedCookie('TENANT_ID')
}

export const getUnifiedLoginTenantId = () => {
  return wsCache.get(CACHE_KEY.UnifiedLoginTenantId)
}

export const setUnifiedLoginTenantId = (tenantId: number) => {
  wsCache.set(CACHE_KEY.UnifiedLoginTenantId, tenantId)
}

export const getVisitTenantId = () => {
  return wsCache.get(CACHE_KEY.VisitTenantId)
}

export const setVisitTenantId = (visitTenantId: number) => {
  wsCache.set(CACHE_KEY.VisitTenantId, visitTenantId)
  setSharedCookie('VISIT_TENANT_ID', String(visitTenantId))
}
