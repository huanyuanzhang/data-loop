<template>
  <div class="micro-app-host" :class="{ 'micro-app-host--fill': appKey === 'clip-viewer' }">
    <WujieView
      v-if="shouldRenderWujie && appKey"
      :key="`${appKey}-${resetNonce}`"
      :app-name="appKey"
      :url="microAppUrl"
      :props-data="microContext"
    />
    <IFrame v-else-if="iframeSrc" class="micro-app-host__iframe" :src="iframeSrc" />
    <div v-else class="micro-app-host__empty"> 无法识别子应用 </div>
  </div>
</template>

<script setup lang="ts">
import { bus } from 'wujie'
import { IFrame } from '@/components/IFrame'
import { microApps } from '@/micro-apps'
import { useAppStore } from '@/store/modules/app'
import { usePermissionStore } from '@/store/modules/permission'
import { useTagsViewStore } from '@/store/modules/tagsView'
import { useUserStore } from '@/store/modules/user'
import { getAccessToken } from '@/utils/auth'
import { getMicroAppResetCounter } from '@/utils/microAppReset'
import { pathResolve } from '@/utils/routerHelper'
import WujieView from './WujieView.vue'

defineOptions({ name: 'MicroAppHost' })

const route = useRoute()
const appStore = useAppStore()
const permissionStore = usePermissionStore()
const tagsViewStore = useTagsViewStore()
const userStore = useUserStore()

function splitPathSuffix(fullPath: string) {
  const match = fullPath.match(/^([^?#]*)(.*)$/)
  return {
    pathname: match?.[1] || fullPath,
    suffix: match?.[2] || ''
  }
}

function isHtmlEntryUrl(url: string) {
  return /\.html?(?:[?#].*)?$/i.test(url)
}

function ensureTrailingSlash(url: string) {
  const qIdx = url.indexOf('?')
  const hIdx = url.indexOf('#')
  const splitIdx = qIdx === -1 ? hIdx : hIdx === -1 ? qIdx : Math.min(qIdx, hIdx)
  if (splitIdx === -1) {
    return url.endsWith('/') ? url : `${url}/`
  }
  const base = url.slice(0, splitIdx)
  const suffix = url.slice(splitIdx)
  return base.endsWith('/') ? url : `${base}/${suffix}`
}

function resolveBaseUrl(baseUrl: string) {
  const normalizedBaseUrl = isHtmlEntryUrl(baseUrl) ? baseUrl : ensureTrailingSlash(baseUrl)
  if (/^[a-z][a-z\d+\-.]*:\/\//i.test(normalizedBaseUrl)) {
    return normalizedBaseUrl
  }
  if (normalizedBaseUrl.startsWith('//')) {
    return `${window.location.protocol}${normalizedBaseUrl}`
  }
  return new URL(normalizedBaseUrl, window.location.origin).toString()
}

function buildIframeSrc(baseUrl: string, targetPath: string) {
  const { pathname, suffix } = splitPathSuffix(targetPath)
  const relativePath = pathname === '/' ? '' : pathname.replace(/^\/+/, '')
  return new URL(`${relativePath}${suffix}`, resolveBaseUrl(baseUrl)).toString()
}

function normalizeInnerPath(basePath: string, currentPath: string, currentFullPath: string) {
  const normalizedBasePath =
    basePath !== '/' && basePath.endsWith('/') ? basePath.slice(0, -1) : basePath
  const { suffix } = splitPathSuffix(currentFullPath)
  const relativePath = currentPath.startsWith(normalizedBasePath)
    ? currentPath.slice(normalizedBasePath.length)
    : currentPath
  const normalizedRelativePath = relativePath ? relativePath : '/'
  const pathWithLeadingSlash = normalizedRelativePath.startsWith('/')
    ? normalizedRelativePath
    : `/${normalizedRelativePath}`
  const dedupedPath =
    normalizedBasePath !== '/' && pathWithLeadingSlash.startsWith(`${normalizedBasePath}/`)
      ? pathWithLeadingSlash.slice(normalizedBasePath.length)
      : pathWithLeadingSlash

  // 门户历史菜单仍使用 /logsim/sim/{taskType}。当前仿真平台的任务类型入口
  // 已调整为项目列表 /sim?taskType={taskType}，在宿主侧兼容旧菜单配置，
  // 避免子应用将旧路径重定向到默认项目详情。
  const legacySimTaskTypeMatch = dedupedPath.match(/^\/sim\/(perception|control|prediction)$/)
  if (normalizedBasePath === '/logsim' && legacySimTaskTypeMatch) {
    return `/sim?taskType=${legacySimTaskTypeMatch[1]}`
  }

  return `${dedupedPath}${suffix}`
}

function resolveAppKeyFromPath(path: string) {
  const matchedApp = Object.values(microApps).find((item) => {
    const basePath = item.basePath || item.path
    return path === basePath || path.startsWith(`${basePath}/`)
  })

  return matchedApp?.name
}

function resolveMenuFullPath(parentPath: string, currentPath?: string) {
  if (!currentPath) return parentPath
  if (currentPath.startsWith('/')) return currentPath
  return pathResolve(parentPath || '/', currentPath)
}

function findMatchedMenu(
  menuTree: AppCustomRouteRecordRaw[],
  targetPath: string,
  parentPath = ''
): { title?: string; fullPath: string; entryUrl?: string } | undefined {
  let matched: { title?: string; fullPath: string; entryUrl?: string } | undefined

  for (const menu of menuTree) {
    const fullPath = resolveMenuFullPath(parentPath, menu.path)
    if (
      (targetPath === fullPath || targetPath.startsWith(`${fullPath}/`)) &&
      (!matched || fullPath.length > matched.fullPath.length)
    ) {
      const component = menu.component || ''
      const queryIndex = component.indexOf('?')
      const entryUrl =
        queryIndex >= 0 && component.slice(0, queryIndex) === 'micro/MicroAppHost'
          ? new URLSearchParams(component.slice(queryIndex + 1)).get('entryUrl')?.trim()
          : undefined
      matched = { title: menu.name, fullPath, entryUrl }
    }

    if (menu.children?.length) {
      const childMatched = findMatchedMenu(menu.children, targetPath, fullPath)
      if (childMatched && (!matched || childMatched.fullPath.length > matched.fullPath.length)) {
        matched = childMatched
      }
    }
  }

  return matched
}

const appKey = computed(() => {
  const queryAppKey = (route.meta as { query?: Record<string, unknown> }).query?.appKey
  if (typeof queryAppKey === 'string' && queryAppKey.length > 0) {
    return queryAppKey
  }
  return resolveAppKeyFromPath(route.path)
})

const appConfig = computed(() => (appKey.value ? microApps[appKey.value] : undefined))
const entryUrl = computed(() => {
  const menuEntryUrl = (route.meta as { query?: Record<string, unknown> }).query?.entryUrl
  return (
    (typeof menuEntryUrl === 'string' && menuEntryUrl.trim()) ||
    matchedMenu.value?.entryUrl ||
    appConfig.value?.url ||
    ''
  )
})
const basePath = computed(() => appConfig.value?.basePath || appConfig.value?.path || '/')
const currentPath = computed(() => route.path)
const currentFullPath = computed(() => route.fullPath)
const innerPath = computed(() =>
  normalizeInnerPath(basePath.value, currentPath.value, currentFullPath.value)
)
const shouldRenderWujie = computed(() => appConfig.value?.type === 'micro')
/**
 * 「重新从入口进入」信号：用户再次点同一个入口菜单时自增（见 utils/microAppReset.ts）。
 * 子应用深层路由由它自己维护，宿主 route 看起来没变，改 url 也不够 —— wujie 换 url 只做
 * `history.replaceState`，React Router 不会因此重新渲染。所以这里销毁旧实例并给
 * WujieView 换 key 重建，让子应用从入口路径冷启动。
 */
const resetNonce = computed(() => getMicroAppResetCounter(appKey.value))
/**
 * 重置信号只做一件事：让 WujieView 换 key 重建。
 *
 * 不要在这里手动 destroyApp —— wujie 在组件卸载时会自己回收实例，手动再销毁一次会让
 * 内部对已置空的实例调用 $destroy（TypeError: Cannot read properties of null），
 * 结果就是子应用整块空白、只有刷新才能恢复。
 */
watch(resetNonce, (next) => {
  if (next > 0) console.info('[micro-app] 换 key 重建微应用:', appKey.value, `reset#${next}`)
})
const microAppUrl = computed(() => {
  if (appConfig.value?.type !== 'micro' || !entryUrl.value) {
    return ''
  }

  try {
    return buildIframeSrc(entryUrl.value, innerPath.value)
  } catch (error) {
    console.error('[micro-app-host] failed to build micro app url', error)
    return entryUrl.value
  }
})
const iframeSrc = computed(() => {
  if (appConfig.value?.type !== 'iframe' || !entryUrl.value) {
    return ''
  }

  try {
    return buildIframeSrc(entryUrl.value, innerPath.value)
  } catch (error) {
    console.error('[micro-app-host] failed to build iframe src', error)
    return ''
  }
})
const menus = computed(() => (appKey.value ? permissionStore.getMicroMenusByApp(appKey.value) : []))
const permissions = computed(() =>
  appKey.value ? permissionStore.getMicroPermissionsByApp(appKey.value) : []
)
const matchedMenu = computed(() => findMatchedMenu(menus.value, currentPath.value))

const microTheme = computed(() => ({
  themeId: appStore.getIsDark ? 'dark' : 'gi',
  isDark: appStore.getIsDark,
  primary: appStore.getTheme.elColorPrimary
}))

const microContext = computed(() => ({
  embedded: true,
  appKey: appKey.value,
  token: getAccessToken() || '',
  baseUrl: import.meta.env.VITE_BASE_URL || '',
  basePath: basePath.value,
  currentPath: currentPath.value,
  currentFullPath: currentFullPath.value,
  innerPath: innerPath.value,
  menus: menus.value,
  permissions: permissions.value,
  user: userStore.getUser,
  theme: microTheme.value
}))

// ================= [DEBUG] 闪烁根因追踪（排查完成后删除本段） =================
// 重点观察：
// 1. appKey 是否有 undefined→有值 的跳变（会触发 v-if 切换，重建 WujieView）
// 2. microAppUrl 是否发生变化（会触发 wujie 二次 startApp 导致销毁重建）
// 3. matchedMenu/entryUrl 的异步就绪（后端菜单返回前后 entryUrl 可能跳变）
const router = useRouter()
// 追踪宿主路由的每次导航（两次导航 = MicroAppHost 可能被重建两次）
const removeRouteDebugHook = router.afterEach((to, from) => {
  if (!to.path.startsWith('/clip-viewer')) return
  console.log(
    `[wujie-debug][route] t=${performance.now().toFixed(0)} from=${from.fullPath} to=${to.fullPath} matched=${to.matched.map((m) => m.name).join(' > ')}`
  )
})

onMounted(() => {
  console.log(`[wujie-debug][host-mounted] t=${performance.now().toFixed(0)} appKey=${appKey.value} url=${microAppUrl.value}`)
  console.log(`[wujie-debug][host-mounted][stack]\n${new Error('host-mounted').stack}`)
})

onBeforeUnmount(() => {
  console.log(`[wujie-debug][host-unmounted] t=${performance.now().toFixed(0)} appKey=${appKey.value} url=${microAppUrl.value}`)
  // 注销 debug 导航钩子，避免组件重建时重复注册
  removeRouteDebugHook()
})

watchEffect(() => {
  console.log(
    `[wujie-debug][host] t=${performance.now().toFixed(0)} appKey=${appKey.value} render=${shouldRenderWujie.value} url=${microAppUrl.value} entryUrl=${entryUrl.value} innerPath=${innerPath.value} fullPath=${currentFullPath.value}`
  )
})

// Wujie props are captured at start; use the shared bus for runtime theme updates.
watch(
  () => [appStore.getIsDark, appStore.getTheme.elColorPrimary] as const,
  ([isDark, primary]) => {
    bus.$emit('portal-theme-change', {
      themeId: isDark ? 'dark' : 'gi',
      isDark,
      primary
    })
  },
  { flush: 'post' }
)

watchEffect(() => {
  if (!matchedMenu.value) return
  if (currentPath.value !== matchedMenu.value.fullPath) {
    route.meta.activeMenu = matchedMenu.value.fullPath
  }
  if (matchedMenu.value.title) {
    route.meta.title = matchedMenu.value.title
    nextTick(() => {
      tagsViewStore.setTitle(matchedMenu.value!.title!, currentPath.value)
    })
  }
})
</script>

<style scoped>
.micro-app-host {
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.micro-app-host__iframe {
  height: 100%;
  min-height: 0;
}

.micro-app-host :deep(iframe) {
  display: block;
}

/* clip-viewer：需要确定高度才能让子应用的 height:100% 生效（父级 auto 时
   百分比高度解析为 auto 导致塌陷）；仅对 clip-viewer 生效，不影响其他子应用 */
.micro-app-host--fill {
  height: calc(100vh - var(--top-tool-height) - var(--tags-view-height));
}

.micro-app-host__empty {
  padding: var(--app-space-24);
  color: var(--app-color-text-tertiary);
}
</style>
