/**
 * 嵌入态（wujie 微前端）运行时判定与寻址。
 * 独立调试台（无 $wujie）下所有函数保持改造前行为，零影响。
 */

export interface WujieProps {
  embedded?: boolean
  getAccessToken?: () => string
  getAccessTokenExpiresAt?: () => number
  refreshAccessToken?: () => Promise<unknown>
  innerPath?: string
  basePath?: string
  [key: string]: unknown
}

declare global {
  interface Window {
    __POWERED_BY_WUJIE__?: boolean
    $wujie?: { props?: WujieProps; location?: Location }
  }
}

export function isEmbedded(): boolean {
  return Boolean(window.__POWERED_BY_WUJIE__ || window.$wujie)
}

export function getWujieProps(): WujieProps {
  return window.$wujie?.props ?? {}
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

/**
 * 接口基址：嵌入态一律绝对网关地址（脚本 origin 可能是门户域，相对 /api 会打错）。
 * 优先 env VITE_EMBED_API_BASE；缺省回落 wujie 代理 location 的 origin + /api。
 */
export function resolveApiBase(): string {
  const embedBase = import.meta.env.VITE_EMBED_API_BASE as string | undefined
  if (isEmbedded()) {
    if (embedBase) return stripTrailingSlash(embedBase)
    // wujie 代理 location 的 origin 是门户主应用域而非网关域，此回落大概率打错域；
    // 响亮报错便于定位构建时漏注入 VITE_EMBED_API_BASE，不静默打错
    console.error(
      '[knn-search] 嵌入态缺 VITE_EMBED_API_BASE，回落 wujie origin + /api（门户域，大概率 404）：请检查构建流水线环境变量注入',
    )
    const origin = window.$wujie?.location?.origin || window.location.origin
    return `${stripTrailingSlash(origin)}/api`
  }
  return stripTrailingSlash((import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api')
}

/**
 * BrowserRouter basename：嵌入态按 iframe 实际 pathname 剥掉宿主传入的 innerPath
 * 前缀自适应（MicroAppHost 用 entryUrl + innerPath 拼 iframe 地址）；
 * env VITE_EMBED_BASENAME 可纠偏；独立态为 ''。
 */
export function resolveBasename(): string {
  const configured = import.meta.env.VITE_EMBED_BASENAME as string | undefined
  if (configured !== undefined && configured !== '') return stripTrailingSlash(configured)
  if (!isEmbedded()) return ''
  // 归一化：去 query/hash 与尾斜杠；innerPath 为 '/'（点顶级菜单进入）时归一为空
  const innerPath = stripTrailingSlash(String(getWujieProps().innerPath || '').split(/[?#]/)[0])
  const pathname = window.location.pathname
  if (!innerPath) {
    // iframe 地址 = 部署前缀 + '/'，basename 即部署前缀（候选 A 无前缀时为 ''）
    return stripTrailingSlash(pathname)
  }
  if (pathname === innerPath) return ''
  if (pathname.endsWith(innerPath)) {
    // innerPath 自带前导 '/' 时 endsWith 已是段边界；否则需前一字符为 '/'，
    // 防 innerPath='search' 误命中 '/x/mysearch'
    const atSegmentBoundary =
      innerPath.startsWith('/') || pathname[pathname.length - innerPath.length - 1] === '/'
    if (atSegmentBoundary) {
      return stripTrailingSlash(pathname.slice(0, pathname.length - innerPath.length))
    }
  }
  return ''
}

/** ConfigProvider getPopupContainer：嵌入态挂触发点父级，保证弹层落在 wujie 隔离罩内。 */
export function getPopupMountNode(triggerNode?: HTMLElement | null): HTMLElement {
  if (isEmbedded() && triggerNode?.parentElement) return triggerNode.parentElement
  return document.body
}

/** Modal / Drawer getContainer：嵌入态挂子应用根节点，独立态 document.body。 */
export function getModalContainer(): HTMLElement {
  if (!isEmbedded()) return document.body
  return document.getElementById('root') ?? document.body
}

/**
 * 嵌入态高度链：给 <html> 打 mp-embedded 类，CSS 借此补 #root{height:100%} 并
 * 清掉 body 的 min-height:100vh——否则 100% 高度链在 #root 处断裂、内部滚动失效，
 * 且 wujie 隔离罩内 vh 相对宿主视口会撑出双滚动条。main.tsx 启动时调用一次。
 */
export function applyEmbeddedDocumentClass(): boolean {
  if (!isEmbedded()) return false
  document.documentElement.classList.add('mp-embedded')
  return true
}
