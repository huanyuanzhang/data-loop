import { defineStore } from 'pinia'
import { store } from '@/store'
import { cloneDeep } from 'lodash-es'
import remainingRouter from '@/router/modules/remaining'
import {
  flatMultiLevelRoutes,
  generateRoute,
  pathResolve
} from '@/utils/routerHelper'
import { CACHE_KEY, useCache } from '@/hooks/web/useCache'
import { microApps } from '@/micro-apps'
import { useUserStoreWithOut } from '@/store/modules/user'
import qs from 'qs'

const { wsCache } = useCache()

const EXCLUDED_ROUTE_PATHS = ['/member', '/mall', '/mp', '/erp', '/wms', '/mes', '/ai', '/iot', '/im', '/bpm', '/pay', '/crm']
// Trigger 配置版本已合并到“配置管理”页面，保留页面文件供内嵌组件使用，
// 但不再将其作为后端动态菜单路由注册。
const DISABLED_DYNAMIC_ROUTE_COMPONENTS = ['trigger/version-management/index']

function filterExcludedRoutes(routes: AppCustomRouteRecordRaw[]): AppCustomRouteRecordRaw[] {
  return routes
    .filter(
      (route) =>
        !EXCLUDED_ROUTE_PATHS.includes(route.path) &&
        !DISABLED_DYNAMIC_ROUTE_COMPONENTS.includes(route.component || '')
    )
    .map((route) => ({
      ...route,
      children: route.children ? filterExcludedRoutes(route.children) : undefined
    }))
}

/**
 * 子应用分组配置：按路由前缀将动态路由归属到对应的子应用。
 * 顺序决定菜单分组优先级。
 *
 * 数据采集 / 数据管理 / 数据可视化 不再作为独立菜单组出现，
 * 由后端菜单树驱动。
 */
const SUB_APP_GROUP_CONFIG: { prefix: string; appKey: string }[] = []

/** 不在统一菜单中展示的路由前缀（路由本身仍注册，仅菜单不可见） */
const HIDDEN_MENU_PREFIXES = ['/data-collection', '/data-management']

type RawMenuRecord = AppCustomRouteRecordRaw & {
  permission?: string
  type?: number
}

function normalizeBasePath(path?: string): string {
  if (!path || path === '/') return '/'
  return path.endsWith('/') ? path.slice(0, -1) : path
}

function resolveMenuFullPath(parentPath: string, currentPath?: string): string {
  if (!currentPath) return parentPath
  if (currentPath.startsWith('/')) return normalizeBasePath(currentPath)
  return normalizeBasePath(pathResolve(parentPath || '/', currentPath))
}

function getAppKeyFromComponent(component?: string): string | undefined {
  if (!component || !component.includes('?')) return undefined
  const [componentPath, queryString] = component.split('?')
  if (componentPath !== 'micro/MicroAppHost') return undefined
  const query = qs.parse(queryString)
  return typeof query.appKey === 'string' ? query.appKey : undefined
}

function isMenuMatchedToMicroApp(
  menu: RawMenuRecord,
  fullPath: string,
  options: { appKey?: string; basePath: string }
): boolean {
  const normalizedBasePath = normalizeBasePath(options.basePath)
  const componentAppKey = getAppKeyFromComponent(menu.component)

  if (componentAppKey && options.appKey && componentAppKey === options.appKey) {
    return true
  }

  return (
    fullPath === normalizedBasePath ||
    fullPath.startsWith(`${normalizedBasePath}/`) ||
    (menu.path === normalizedBasePath && Number(menu.parentId) === 0)
  )
}

function filterMicroMenuTree(
  menus: RawMenuRecord[],
  options: { appKey?: string; basePath: string },
  parentPath = '',
  ancestorMatched = false
): RawMenuRecord[] {
  return menus.flatMap((menu) => {
    const fullPath = resolveMenuFullPath(parentPath, menu.path)
    const selfMatched = isMenuMatchedToMicroApp(menu, fullPath, options)
    const subtreeMatched = ancestorMatched || selfMatched
    const childMenus = (menu.children || []) as RawMenuRecord[]
    const children = filterMicroMenuTree(
      childMenus,
      options,
      fullPath,
      subtreeMatched
    )

    if (!subtreeMatched && children.length === 0) {
      return []
    }

    return [
      {
        ...menu,
        children: children.length > 0 ? children : menu.children ? [] : undefined
      }
    ]
  })
}

function collectMenuPermissions(menus: RawMenuRecord[]): string[] {
  const permissions = new Set<string>()

  const walk = (nodes: RawMenuRecord[]) => {
    for (const node of nodes) {
      if (node.permission) {
        permissions.add(node.permission)
      }
      if (node.children?.length) {
        walk(node.children as RawMenuRecord[])
      }
    }
  }

  walk(menus)
  return Array.from(permissions)
}

function getMicroAppBasePath(appKeyOrBasePath: string): { appKey?: string; basePath: string } {
  const appConfig = microApps[appKeyOrBasePath]
  if (appConfig) {
    return {
      appKey: appConfig.name,
      basePath: normalizeBasePath(appConfig.basePath || appConfig.path)
    }
  }

  const matchedApp = Object.values(microApps).find((item) => item.path === appKeyOrBasePath)
  return {
    appKey: matchedApp?.name,
    basePath: normalizeBasePath(appKeyOrBasePath)
  }
}

/**
 * 将权限路由树重组为"单一统一菜单树"。
 *
 * 输入：`this.routers`（remainingRouter + 后端动态路由）
 * 输出：一棵可直接交给 `Menu` 组件使用的整合路由树。
 *
 * 规则：
 * 1. 主应用路由（无子应用前缀）保持原样，作为顶级菜单项
 * 2. 数据采集 / 数据管理 路由不进入菜单
 * 3. 隐藏挂载点不进入菜单树
 */
function buildIntegratedRouters(allRouters: AppRouteRecordRaw[]): AppRouteRecordRaw[] {
  // ---- 过滤并分组 ----
  const mainRoutes: AppRouteRecordRaw[] = []

  for (const route of allRouters) {
    // 跳过隐藏的挂载点路由
    const isMountPoint = SUB_APP_GROUP_CONFIG.some(
      (sp) => route.path === sp.prefix && route.meta?.hidden
    )
    if (isMountPoint) continue

    // 跳过不在菜单中展示的路由前缀（数据采集 / 数据管理）
    const isHiddenMenu = HIDDEN_MENU_PREFIXES.some(
      (prefix) => route.path === prefix || route.path.startsWith(prefix + '/')
    )
    if (isHiddenMenu) continue

    // 按前缀匹配分组
    let matched = false
    for (const { prefix } of SUB_APP_GROUP_CONFIG) {
      if (route.path.startsWith(prefix)) {
        matched = true
        break
      }
    }
    if (!matched) {
      mainRoutes.push(route)
    }
  }

  // ---- 构建统一菜单树 ----
  return [...mainRoutes]
}

export interface PermissionState {
  routers: AppRouteRecordRaw[]
  addRouters: AppRouteRecordRaw[]
  menuTabRouters: AppRouteRecordRaw[]
}

export const usePermissionStore = defineStore('permission', {
  state: (): PermissionState => ({
    routers: [],
    addRouters: [],
    menuTabRouters: []
  }),
  getters: {
    getRouters(): AppRouteRecordRaw[] {
      return this.routers
    },
    getAddRouters(): AppRouteRecordRaw[] {
      return flatMultiLevelRoutes(cloneDeep(this.addRouters))
    },
    getMenuTabRouters(): AppRouteRecordRaw[] {
      return this.menuTabRouters
    },
    /**
     * 统一菜单树：基于宿主权限路由树，将主应用与子应用融合为同一棵菜单树。
     * 消费端（如 Menu 组件）直接使用这棵树，不再需要自行过滤或拼接。
     */
    getIntegratedRouters(): AppRouteRecordRaw[] {
      return buildIntegratedRouters(this.routers)
    }
  },
  actions: {
    async generateRoutes(): Promise<unknown> {
      return new Promise<void>(async (resolve) => {
        // 获得菜单列表，它在登录的时候，setUserInfoAction 方法中已经进行获取
        let res: AppCustomRouteRecordRaw[] = []
        const roleRouters = wsCache.get(CACHE_KEY.ROLE_ROUTERS)
        if (roleRouters) {
          res = filterExcludedRoutes(roleRouters as AppCustomRouteRecordRaw[])
        }
        const routerMap: AppRouteRecordRaw[] = generateRoute(res, true)
        // 动态路由，404一定要放到最后面
        // preschooler：vue-router@4以后已支持静态404路由，此处可不再追加
        this.addRouters = routerMap.concat([
          {
            path: '/:path(.*)*',
            // redirect: '/404',
            component: () => import('@/views/Error/404.vue'),
            name: '404Page',
            meta: {
              hidden: true,
              breadcrumb: false
            }
          }
        ])
        // 渲染菜单的所有路由
        this.routers = cloneDeep(remainingRouter).concat(routerMap)
        resolve()
      })
    },
    setMenuTabRouters(routers: AppRouteRecordRaw[]): void {
      this.menuTabRouters = routers
    },
    getMicroMenusByApp(appKeyOrBasePath: string): AppCustomRouteRecordRaw[] {
      const roleRouters = (wsCache.get(CACHE_KEY.ROLE_ROUTERS) || []) as RawMenuRecord[]
      const options = getMicroAppBasePath(appKeyOrBasePath)
      return filterMicroMenuTree(roleRouters, options)
    },
    getMicroPermissionsByApp(appKeyOrBasePath: string): string[] {
      const { appKey } = getMicroAppBasePath(appKeyOrBasePath)
      const permissions = Array.from(useUserStoreWithOut().getPermissions)
      const menuPermissions = new Set(
        collectMenuPermissions(this.getMicroMenusByApp(appKeyOrBasePath) as RawMenuRecord[])
      )

      return permissions.filter((permission) => {
        return (
          permission === '*:*:*' ||
          menuPermissions.has(permission) ||
          (!!appKey && permission.startsWith(`${appKey}:`))
        )
      })
    }
  },
  persist: false
})

export const usePermissionStoreWithOut = () => {
  return usePermissionStore(store)
}
