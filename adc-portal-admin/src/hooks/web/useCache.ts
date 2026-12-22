/**
 * 配置浏览器本地存储的方式，可直接存储对象数组。
 */

import WebStorageCache from 'web-storage-cache'
import { useDatasetClipDraftStoreWithOut } from '@/store/modules/datasetClipDraft'

type CacheType = 'localStorage' | 'sessionStorage'

export const CACHE_KEY = {
  // 用户相关
  ROLE_ROUTERS: 'roleRouters',
  USER: 'user',
  VisitTenantId: 'visitTenantId',
  // 系统设置
  IS_DARK: 'isDark',
  LANG: 'lang',
  THEME: 'theme',
  LAYOUT: 'layout',
  DICT_CACHE: 'dictCache',
  // 登录表单
  LoginForm: 'loginForm',
  TenantId: 'tenantId',
  UnifiedLoginTenantId: 'unifiedLoginTenantId'
}

export const useCache = (type: CacheType = 'localStorage') => {
  const wsCache: WebStorageCache = new WebStorageCache({
    storage: type
  })

  return {
    wsCache
  }
}

export const deleteUserCache = () => {
  const { wsCache } = useCache()
  wsCache.delete(CACHE_KEY.USER)
  wsCache.delete(CACHE_KEY.ROLE_ROUTERS)
  wsCache.delete(CACHE_KEY.VisitTenantId)
  // 注意，不要清理 LoginForm 登录表单
  // 圈选草稿的 key 是 `dataset:create:draft:<tenant>:<user>`，上面三条删掉后旧账号的
  // 归属信息已不可还原，只能按前缀兜底清理；放在最后执行，确保先清身份缓存再清草稿。
  // 不清理会让同一标签页内切换账号后读到上一个账号圈选的 clipNo。
  useDatasetClipDraftStoreWithOut().clearAllOwners()
}
