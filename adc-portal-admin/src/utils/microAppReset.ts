import { reactive } from 'vue'
import { microApps } from '@/micro-apps'

/**
 * 微应用「重新从入口进入」信号。
 *
 * 背景：微应用（wujie）的深层路由由子应用自己维护，wujie 的 `sync` 会把子应用当前路由
 * 以 `?<appKey>=<encoded path>` 的形式用 `history.replaceState` 写进宿主地址栏 ——
 * 这条写入不经过 vue-router，所以宿主 `route` 看起来「没有变过」。
 *
 * 于是用户点侧边栏回到同一个入口菜单时，`router.push` 会判定为目标与当前完全相同
 * （NavigationDuplicated）而被 abort：地址栏不动、`microAppUrl` 不动、wujie 也不会
 * 重新 `startApp`，表现就是「点了侧边栏回不到入口」。
 *
 * 这里用一个自增计数器表达「用户要重新进入这个入口」：宿主把它拼进微应用 url 让 url 真的
 * 变化一次，从而触发 wujie 以入口路径重新启动子应用。不改子应用、不改 URL 语义。
 */
const resetCounters = reactive<Record<string, number>>({})

/** 请求某个微应用回到入口（自增即生效） */
export const bumpMicroAppReset = (appKey?: string) => {
  if (!appKey) return
  resetCounters[appKey] = (resetCounters[appKey] || 0) + 1
}

/** 读取当前的重置序号；0 表示从未请求过重置 */
export const getMicroAppResetCounter = (appKey?: string) => (appKey ? resetCounters[appKey] || 0 : 0)
/**
 * 读取 wujie 写在宿主地址栏里的子应用当前路由：`?<appKey>=<encoded innerPath>`。
 *
 * wujie 的 `sync` 用 `history.replaceState` 写这个参数，不经过 vue-router，
 * 所以 `route.query` 里读不到，只能直接读 `window.location.search`。
 * 这也是判断「子应用现在到底在哪」的唯一可靠来源。
 */
export const readSyncedInnerPath = (appKey?: string): string | null => {
  if (!appKey || typeof window === 'undefined') return null
  const search = window.location.search
  if (!search || search.length < 2) return null
  const params = new URLSearchParams(search)
  const raw = params.get(appKey)
  if (!raw) return null
  const decoded = raw.trim()
  return decoded ? decoded : null
}

/**
 * 宿主 fullPath → 子应用 innerPath（最小实现，规则与 MicroAppHost 内的 normalizeInnerPath 一致）。
 *
 * TODO: worker 产出的 src/utils/microAppRoute.ts（带 alias 表 + 单测）落地后改为复用，
 * 现在这里只覆盖侧边栏点击判断所需的两种情形：深层恒等投影、旧菜单 /sim/{taskType} 别名。
 */
export const resolveInnerPathOf = (appKey: string, hostFullPath: string): string | null => {
  const app = microApps[appKey]
  if (!app) return null
  const basePath = app.basePath || app.path
  const queryIndex = hostFullPath.indexOf('?')
  const pathPart = queryIndex >= 0 ? hostFullPath.slice(0, queryIndex) : hostFullPath
  const search = queryIndex >= 0 ? hostFullPath.slice(queryIndex) : ''
  const relative = pathPart.startsWith(basePath) ? pathPart.slice(basePath.length) : pathPart
  const innerPath = relative || '/'
  const legacy = innerPath.match(/^\/sim\/(perception|control|prediction)$/)
  if (legacy) return `/sim?taskType=${legacy[1]}`
  return `${innerPath}${search}`
}
