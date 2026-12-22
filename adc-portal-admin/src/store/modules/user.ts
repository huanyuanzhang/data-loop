import { store } from '@/store'
import { defineStore } from 'pinia'
import { getAccessToken, removeToken } from '@/utils/auth'
import { CACHE_KEY, useCache, deleteUserCache } from '@/hooks/web/useCache'
import { getInfo, loginOut } from '@/api/login'

const { wsCache } = useCache()

interface UserVO {
  id: number
  avatar: string
  nickname: string
  deptId: number
}

interface UserInfoVO {
  // USER 缓存
  permissions: Set<string>
  roles: string[]
  isSetUser: boolean
  user: UserVO
}

type RawUserInfo = {
  permissions?: string[]
  roles?: string[]
  user?: Partial<UserVO>
  menus?: unknown[]
}

const createDefaultUser = (): UserVO => ({
  id: 0,
  avatar: '',
  nickname: '',
  deptId: 0
})

const normalizeUserInfo = (userInfo: unknown): RawUserInfo | null => {
  if (!userInfo || typeof userInfo !== 'object') {
    return null
  }

  const rawUserInfo = userInfo as RawUserInfo
  return {
    permissions: Array.isArray(rawUserInfo.permissions) ? rawUserInfo.permissions : [],
    roles: Array.isArray(rawUserInfo.roles) ? rawUserInfo.roles : [],
    user: {
      ...createDefaultUser(),
      ...(rawUserInfo.user || {})
    },
    menus: Array.isArray(rawUserInfo.menus) ? rawUserInfo.menus : []
  }
}

export const useUserStore = defineStore('admin-user', {
  state: (): UserInfoVO => ({
    permissions: new Set<string>(),
    roles: [],
    isSetUser: false,
    user: createDefaultUser()
  }),
  getters: {
    getPermissions(): Set<string> {
      return this.permissions
    },
    getRoles(): string[] {
      return this.roles
    },
    getIsSetUser(): boolean {
      return this.isSetUser
    },
    getUser(): UserVO {
      return this.user
    }
  },
  actions: {
    async setUserInfoAction() {
      if (!getAccessToken()) {
        this.resetState()
        return null
      }
      const cachedUserInfo = normalizeUserInfo(wsCache.get(CACHE_KEY.USER))
      let userInfo = cachedUserInfo
      if (!userInfo) {
        userInfo = normalizeUserInfo(await getInfo())
      } else {
        // 特殊：在有缓存的情况下，进行加载。但是即使加载失败，也不影响后续的操作，保证可以进入系统
        try {
          userInfo = normalizeUserInfo(await getInfo()) || cachedUserInfo
        } catch (error) {}
      }

      if (!userInfo) {
        deleteUserCache()
        removeToken()
        this.resetState()
        return null
      }

      this.permissions = new Set(userInfo.permissions)
      this.roles = userInfo.roles
      this.user = {
        ...createDefaultUser(),
        ...userInfo.user
      }
      this.isSetUser = true
      wsCache.set(CACHE_KEY.USER, userInfo)
      wsCache.set(CACHE_KEY.ROLE_ROUTERS, userInfo.menus || [])
      return userInfo
    },
    async setUserAvatarAction(avatar: string) {
      const userInfo = normalizeUserInfo(wsCache.get(CACHE_KEY.USER))
      this.user.avatar = avatar
      if (userInfo?.user) {
        userInfo.user.avatar = avatar
        wsCache.set(CACHE_KEY.USER, userInfo)
      }
    },
    async setUserNicknameAction(nickname: string) {
      const userInfo = normalizeUserInfo(wsCache.get(CACHE_KEY.USER))
      this.user.nickname = nickname
      if (userInfo?.user) {
        userInfo.user.nickname = nickname
        wsCache.set(CACHE_KEY.USER, userInfo)
      }
    },
    async loginOut() {
      await loginOut()
      removeToken()
      deleteUserCache() // 删除用户缓存
      this.resetState()
    },
    resetState() {
      this.permissions = new Set<string>()
      this.roles = []
      this.isSetUser = false
      this.user = createDefaultUser()
    }
  }
})

export const useUserStoreWithOut = () => {
  return useUserStore(store)
}
