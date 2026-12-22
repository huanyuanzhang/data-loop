import { onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'

type QueryValue = string | number | undefined

type Params = Record<string, QueryValue>

interface UrlQueryOptions {
  /** 需要同步的键名列表 */
  keys: string[]
  /** 不写入 URL 的默认值（键 → 默认值） */
  defaults?: Record<string, QueryValue>
  /** 值转换函数（键 → 转换函数），用于从 URL 恢复时做类型转换 */
  parsers?: Record<string, (val: string) => QueryValue>
  /** 同步模式：'replace' 不产生历史记录，'push' 产生历史记录 */
  mode?: 'replace' | 'push'
}

/**
 * 将查询参数同步到 URL query 的 composable
 *
 * 用法：
 * ```ts
 * const queryParams = reactive({ pageNo: 1, pageSize: 10, name: '', status: '' })
 * const { syncToUrl } = useUrlQuery(queryParams, {
 *   keys: ['name', 'status', 'pageNo', 'pageSize'],
 *   defaults: { pageNo: 1 }
 * })
 * ```
 */
export function useUrlQuery<T extends Params>(
  params: T,
  options: UrlQueryOptions
) {
  const { keys, defaults = {}, parsers = {}, mode = 'replace' } = options
  const route = useRoute()
  const router = useRouter()

  /** 从 URL query 恢复参数 */
  const restoreFromUrl = () => {
    const q = route.query
    for (const key of keys) {
      const val = q[key]
      if (val !== undefined && val !== null) {
        const parser = parsers[key]
        ;(params as any)[key] = parser ? parser(String(val)) : String(val)
      }
    }
  }

  /** 将当前参数同步到 URL */
  const syncToUrl = () => {
    const query: Record<string, string> = {}
    for (const key of keys) {
      const val = (params as any)[key]
      if (val === '' || val === undefined || val === null) continue
      // 等于默认值时跳过
      if (key in defaults && val === defaults[key]) continue
      query[key] = String(val)
    }
    const method = mode === 'push' ? router.push : router.replace
    method({ query })
  }

  onMounted(() => {
    restoreFromUrl()
  })

  return { syncToUrl, restoreFromUrl }
}