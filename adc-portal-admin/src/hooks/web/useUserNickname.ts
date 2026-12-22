import { ref } from 'vue'
import * as UserApi from '@/api/system/user'

/** 用户精简列表模块级缓存（用户 ID → 昵称），全局共享，成功后只拉一次 */
let nicknameMapCache: Map<string, string> | null = null

/** 并发去重：多个页面同时首次加载时只发一次请求 */
let loadingPromise: Promise<Map<string, string>> | null = null

const loadNicknameMap = (): Promise<Map<string, string>> => {
  if (nicknameMapCache) {
    return Promise.resolve(nicknameMapCache)
  }
  if (!loadingPromise) {
    loadingPromise = UserApi.getSimpleUserList()
      .then((list) => {
        nicknameMapCache = new Map((list || []).map((user) => [String(user.id), user.nickname]))
        return nicknameMapCache
      })
      .catch(() => new Map()) // 失败返回空映射（不缓存），下次调用自动重试
      .finally(() => {
        loadingPromise = null
      })
  }
  return loadingPromise
}

/**
 * 用户昵称展示 hook
 *
 * 后端 create_by / update_by 存用户 ID 字符串，列表展示需转换为昵称；
 * 用户精简列表全页面共享一份模块级缓存，避免每个页面重复请求。
 */
export const useUserNickname = () => {
  const nicknameMap = ref<Map<string, string>>(new Map())

  /** 加载用户映射（幂等，缓存命中时直接返回） */
  const loadUserNicknameMap = async () => {
    nicknameMap.value = await loadNicknameMap()
  }

  /** 用户 ID → 昵称；映射不到（如 system 兜底、历史数据）时原样返回 */
  const getUserNickname = (userId?: string | number | null): string => {
    if (userId === null || userId === undefined || userId === '') {
      return ''
    }
    const key = String(userId)
    return nicknameMap.value.get(key) || key
  }

  return { loadUserNicknameMap, getUserNickname }
}
