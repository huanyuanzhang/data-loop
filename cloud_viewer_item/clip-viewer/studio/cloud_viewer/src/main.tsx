import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { getHostToken, getHostTenantId, isInWujie } from './micro/wujie'
import {
  getAccessTokenFromCookie,
  getTenantIdFromCookie,
  notifyUnauthorized,
  refreshSession,
} from './micro/portalCookie'

// ================= [DEBUG] 闪烁根因追踪（排查完成后删除本段） =================
// 判定子应用 JS 是否被完整重新执行：本文件每次被完整执行都会打印一条。
// 同一沙箱窗口内计数 > 1 说明 wujie 复用窗口重复执行入口（保活/重激活场景）；
// 每次计数都是 1 但日志出现两次，说明沙箱被整体销毁重建（非保活二次 startApp）。
// 注意：需在 DevTools 控制台切换到 wujie 子应用的 iframe 上下文才能看到。
{
  const w = window as Window & { __CHILD_BOOT_COUNT?: number }
  w.__CHILD_BOOT_COUNT = (w.__CHILD_BOOT_COUNT ?? 0) + 1
  console.log(
    `[child-debug][boot] main.tsx 执行 #${w.__CHILD_BOOT_COUNT} t=${performance.now().toFixed(0)} href=${location.href} inWujie=${isInWujie()}`
  )
}

/**
 * 为 /admin-api 请求统一注入鉴权（各 service 分散使用原生 fetch，此处集中拦截）：
 *   - Authorization（token）与 tenant-id（租户）均按运行态取值，业务已带头则不覆盖：
 *   - 嵌入态（wujie）：宿主 props 下发的 token / tenantId（刷新由宿主负责，行为不变）
 *   - 独立运行：主应用登录时写入的父域 Cookie（ACCESS_TOKEN / TENANT_ID，见 micro/portalCookie）
 *
 * 独立态响应侧：/admin-api 返回 401（HTTP 状态或 CommonResult 业务码，与主应用
 * 拦截器同款双判）时，用 REFRESH_TOKEN Cookie 静默刷新并自动重放一次；
 * 刷新失败则广播会话失效，由 App 渲染未登录兜底页。嵌入态不做响应侧处理。
 */
{
  const rawFetch = window.fetch.bind(window)
  const embedded = isInWujie()

  /** 提取请求 URL 字符串 */
  const requestUrl = (input: RequestInfo | URL): string =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

  /** 构造携带 Authorization 与 tenant-id 头的请求参数（业务已带头则不覆盖） */
  const withAuth = (init: RequestInit | undefined, token: string, tenantId: string): RequestInit => {
    const headers = new Headers(init?.headers)
    if (token && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`)
    if (tenantId && !headers.has('tenant-id')) headers.set('tenant-id', tenantId)
    return { ...init, headers }
  }

  /** 检测 JSON 响应体中的业务 401（CommonResult {code}；解析失败视为非 401） */
  const hasBusiness401 = async (resp: Response): Promise<boolean> => {
    const contentType = resp.headers.get('content-type') ?? ''
    if (!contentType.includes('application/json')) return false
    const body = (await resp.clone().json().catch(() => null)) as { code?: number } | null
    return body?.code === 401
  }

  window.fetch = async (input, init) => {
    const url = requestUrl(input)
    if (!url.includes('/admin-api')) return rawFetch(input, init)

    // 请求侧注入：嵌入态取宿主，独立态取父域 Cookie（均取最新值，跟随会话刷新）
    const token = embedded ? getHostToken() : getAccessTokenFromCookie()
    const tenantId = embedded ? getHostTenantId() : getTenantIdFromCookie()
    const finalInit = withAuth(init, token, tenantId)

    if (embedded) return rawFetch(input, finalInit)

    const resp = await rawFetch(input, finalInit)
    if (resp.status !== 401 && !(await hasBusiness401(resp))) return resp

    // 独立态 401：刷新令牌续期后自动重放一次（并发 401 共用同一次刷新）
    try {
      const newToken = await refreshSession()
      return rawFetch(input, withAuth(finalInit, newToken, tenantId))
    } catch (err) {
      notifyUnauthorized(err instanceof Error ? err.message : String(err))
      return resp
    }
  }
}

const rootEl = document.getElementById('root')!

// ================= [DEBUG] 闪烁根因追踪（排查完成后删除本段） =================
// 监控 #root 的插入/移除：监听它的直接父节点（wujie 下 #root 位于 shadow root 内，
// 监听 document.documentElement 捕获不到）。若第二次闪烁时出现 [root-removed]/[root-added]，
// 说明子应用 DOM 被重新挂载；若都不出现，说明闪烁来自宿主容器层或样式层。
const rootParent = rootEl.parentNode
if (rootParent) {
  new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((n) => {
        if (n === rootEl) console.log(`[child-debug][root-added] t=${performance.now().toFixed(0)}`)
      })
      m.removedNodes.forEach((n) => {
        if (n === rootEl) console.log(`[child-debug][root-removed] t=${performance.now().toFixed(0)}`)
      })
    }
  }).observe(rootParent, { childList: true })
}

// 监控 #root 自身内容清空再填充（React 重渲染的典型痕迹）
new MutationObserver(() => {
  const w = window as Window & { __ROOT_CHANGE_COUNT?: number }
  w.__ROOT_CHANGE_COUNT = (w.__ROOT_CHANGE_COUNT ?? 0) + 1
  console.log(
    `[child-debug][root-mutated] #${w.__ROOT_CHANGE_COUNT} t=${performance.now().toFixed(0)} children=${rootEl.childElementCount}`
  )
}).observe(rootEl, { childList: true })

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
