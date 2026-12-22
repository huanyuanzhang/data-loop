import router from './router'
import { isNavigationFailure, NavigationFailureType } from 'vue-router'
import { getEmbeddedApp } from '@/utils/embeddedApp'
import { bumpMicroAppReset } from '@/utils/microAppReset'
import type { RouteRecordRaw } from 'vue-router'
import { isRelogin } from '@/config/axios/service'
import { getAccessToken, syncSharedCookies } from '@/utils/auth'
import { useTitle } from '@/hooks/web/useTitle'
import { useNProgress } from '@/hooks/web/useNProgress'
import { usePageLoading } from '@/hooks/web/usePageLoading'
import { useDictStoreWithOut } from '@/store/modules/dict'
import { useUserStoreWithOut } from '@/store/modules/user'
import { usePermissionStoreWithOut } from '@/store/modules/permission'
import { registerFaIcons } from '@/plugins/svgIcon'

const { start, done } = useNProgress()

const { loadStart, loadDone } = usePageLoading()

const parseURL = (
  url: string | null | undefined
): { basePath: string; paramsObject: { [key: string]: string } } => {
  // 如果输入为 null 或 undefined，返回空字符串和空对象
  if (url == null) {
    return { basePath: '', paramsObject: {} }
  }

  // 找到问号 (?) 的位置，它之前是基础路径，之后是查询参数
  const questionMarkIndex = url.indexOf('?')
  let basePath = url
  const paramsObject: { [key: string]: string } = {}

  // 如果找到了问号，说明有查询参数
  if (questionMarkIndex !== -1) {
    // 获取 basePath
    basePath = url.substring(0, questionMarkIndex)

    // 从 URL 中获取查询字符串部分
    const queryString = url.substring(questionMarkIndex + 1)

    // 使用 URLSearchParams 遍历参数
    const searchParams = new URLSearchParams(queryString)
    searchParams.forEach((value, key) => {
      // 封装进 paramsObject 对象
      paramsObject[key] = value
    })
  }

  // 返回 basePath 和 paramsObject
  return { basePath, paramsObject }
}

// 路由不重定向白名单
const whiteList = [
  '/login',
  '/social-login',
  '/open-login-callback',
  '/auth-redirect',
  '/bind',
  '/register',
  '/oauthLogin/gitee'
]

// 路由加载前
router.beforeEach(async (to, from, next) => {
  start()
  loadStart()
  // 回调页先换取新会话，不能被旧 token 的用户/权限初始化拦截。
  if (to.path === '/open-login-callback') {
    next()
    return
  }
  if (getAccessToken()) {
    // 有会话即同步共享 Cookie，消除「localStorage 有会话但 Cookie 缺失」空窗（覆盖其下所有子分支）
    syncSharedCookies()
    if (to.path === '/login') {
      // 如果是从外部应用跳转过来的（有 redirect 参数），允许进入登录页
      if (to.query.redirect) {
        next()
      } else {
        next({ path: '/' })
      }
    } else {
      const dictStore = useDictStoreWithOut()
      const userStore = useUserStoreWithOut()
      const permissionStore = usePermissionStoreWithOut()
      // 异步加载字典
      if (!dictStore.getIsSetDict) {
        dictStore.setDictMap().then()
      }
      if (!userStore.getIsSetUser) {
        // fa/fa-solid 菜单图标为懒注册：与用户/权限请求并行加载，
        // 渲染菜单前确保已就绪，避免图标回退在线 API（内网/离线会永久空白）
        const faIconsReady = registerFaIcons().catch(() => {})
        isRelogin.show = true
        const userInfo = await userStore.setUserInfoAction()
        isRelogin.show = false
        if (!userInfo) {
          next(`/login?redirect=${to.fullPath}`)
          return
        }
        // 后端过滤菜单
        await permissionStore.generateRoutes()
        await faIconsReady
        permissionStore.getAddRouters.forEach((route) => {
          router.addRoute(route as unknown as RouteRecordRaw) // 动态添加可访问路由表
        })
        const redirectPath = from.query.redirect || to.path
        // 修复跳转时不带参数的问题
        const redirect = decodeURIComponent(redirectPath as string)
        const { paramsObject: query } = parseURL(redirect)
        const nextData = to.path === redirect ? { ...to, replace: true } : { path: redirect, query }
        next(nextData)
      } else {
        next()
      }
    }
  } else {
    if (whiteList.indexOf(to.path) !== -1) {
      next()
    } else {
      next(`/login?redirect=${to.fullPath}`) // 否则全部重定向到登录页
    }
  }
})

/**
 * 微应用（wujie）入口的「重新进入」兜底。
 *
 * 子应用的深层路由由它自己维护，wujie `sync` 用 history.replaceState 把子应用路径写进
 * 地址栏 query —— 这条写入不经过 vue-router，所以宿主 route.path 始终停在入口菜单上。
 * 于是侧边栏、面包屑、搜索结果等任何入口再次导航到同一入口时，vue-router 都判为
 * duplicated：既不刷新页面、也不触发任何组件更新，表现就是「点了没反应」。
 * 这里统一把 duplicated 解释为「重新从入口进入」，由宿主销毁并重建子应用。
 */
router.afterEach((to, _from, failure) => {
  if (!isNavigationFailure(failure, NavigationFailureType.duplicated)) return
  const app = getEmbeddedApp({ meta: to.meta, path: to.path })
  if (!app) return
  console.info('[micro-app] 重复导航到入口，重建子应用:', app.name, to.path)
  bumpMicroAppReset(app.name)
})

router.afterEach((to) => {
  useTitle(to?.meta?.title as string)
  done() // 结束Progress
  loadDone()
})
