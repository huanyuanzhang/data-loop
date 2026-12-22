import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { microApps } from '@/micro-apps'

/** Match the same entry metadata/path fallback used by MicroAppHost, including detail routes. */
export function getEmbeddedApp(
  route?: Pick<RouteLocationNormalizedLoaded, 'meta' | 'path'> | null
) {
  // 调用方可能在没有组件实例的位置求值（例如模块顶层），route 会是 undefined。
  // 这里不抛错，按「不是内嵌应用」处理，避免把布局渲染整个带崩。
  if (!route) return undefined
  const appKey = (route.meta as { query?: Record<string, unknown> }).query?.appKey
  const app =
    typeof appKey === 'string' && appKey
      ? microApps[appKey]
      : Object.values(microApps)
          .filter((item) => item.type === 'micro' || item.type === 'iframe')
          .filter((item) => {
            const basePath = item.basePath || item.path
            return route.path === basePath || route.path.startsWith(`${basePath}/`)
          })
          .sort((a, b) => (b.basePath || b.path).length - (a.basePath || a.path).length)[0]
  return app?.type === 'micro' || app?.type === 'iframe' ? app : undefined
}

/**
 * 仅按 path 前缀判断是否落在某个内嵌子应用（micro / iframe）下。
 *
 * 布局层（如 ToolHeader）拿不到可靠的路由 meta 时用这个：菜单里的
 * meta.query.appKey 可能缺失，也可能指向非 micro 的 app，只看 meta 会漏判。
 * 子应用的 basePath 是唯一稳定的锚点。
 */
export function isMicroAppPath(path?: string | null) {
  if (!path) return false
  return Object.values(microApps).some((item) => {
    if (item.type !== 'micro' && item.type !== 'iframe') return false
    const basePath = item.basePath || item.path
    return path === basePath || path.startsWith(`${basePath}/`)
  })
}
