import { isRef, onActivated, watch } from 'vue'
import type { Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { LocationQuery, LocationQueryRaw } from 'vue-router'

interface TableStateOptions {
  numberKeys?: string[]
  booleanKeys?: string[]
  alwaysKeys?: string[]
  onRestore?: () => void
}

/** 只在查询/分页时写 URL；编辑筛选表单不会触发请求。兼容 keep-alive 和浏览器前进后退。 */
export function useUrlTableState<T extends object>(params: T | Ref<T>, options: TableStateOptions = {}) {
  const route = useRoute()
  const router = useRouter()
  const path = route.path
  const getState = () => (isRef(params) ? params.value : params) as Record<string, unknown>
  const state = getState()
  const keys = Object.keys(state)
  const defaults = Object.fromEntries(keys.map((key) => [key, state[key]]))
  const numberKeys = new Set(options.numberKeys || [])
  const alwaysKeys = new Set(options.alwaysKeys || [])
  const signature = (query: LocationQuery | LocationQueryRaw) =>
    JSON.stringify(keys.map((key) => query[key] ?? null))
  let lastQuery = signature(route.query)

  const restore = () => {
    for (const key of keys) {
      const raw = route.query[key]
      const fallback = defaults[key]
      let value: unknown = Array.isArray(fallback) ? [...fallback] : fallback
      if (typeof raw === 'string') {
        if (Array.isArray(fallback)) {
          try {
            const parsed: unknown = JSON.parse(raw)
            if (
              Array.isArray(parsed) &&
              parsed.every((item) => typeof item === 'string' || typeof item === 'number')
            )
              value = parsed
          } catch {
            /* 无效日期范围等参数使用默认值 */
          }
        } else if (typeof fallback === 'number' || numberKeys.has(key)) {
          const parsed = Number(raw)
          const validPage =
            (key !== 'pageNo' && key !== 'pageNum' && key !== 'pageSize') || (Number.isInteger(parsed) && parsed > 0)
          if (raw.trim() && Number.isFinite(parsed) && validPage) value = parsed
        } else if (typeof fallback === 'boolean' || options.booleanKeys?.includes(key)) {
          value = raw === 'true'
        } else {
          value = raw
        }
      }
      getState()[key] = value
    }
  }
  restore()

  const restoreNavigation = () => {
    if (route.path !== path || signature(route.query) === lastQuery) return
    lastQuery = signature(route.query)
    restore()
    options.onRestore?.()
  }
  watch(() => route.query, restoreNavigation)
  onActivated(restoreNavigation)

  const syncToUrl = () => {
    if (route.path !== path) return
    const query: LocationQueryRaw = { ...route.query }
    for (const key of keys) {
      delete query[key]
      const value = getState()[key]
      if (
        value === undefined ||
        value === null ||
        value === '' ||
        (Array.isArray(value) && !value.length)
      )
        continue
      if (!alwaysKeys.has(key) && JSON.stringify(value) === JSON.stringify(defaults[key])) continue
      query[key] = Array.isArray(value) ? JSON.stringify(value) : String(value)
    }
    if (signature(query) === lastQuery) return
    lastQuery = signature(query)
    void router.replace({ path, query, hash: route.hash })
  }

  const reset = () => {
    for (const key of keys)
      getState()[key] = Array.isArray(defaults[key]) ? [...defaults[key]] : defaults[key]
  }

  return { syncToUrl, reset }
}
