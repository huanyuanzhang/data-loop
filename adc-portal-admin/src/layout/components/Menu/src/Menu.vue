<script lang="tsx">
import { PropType } from 'vue'
import { ElMenu, ElScrollbar, type MenuInstance } from 'element-plus'
import { useAppStore } from '@/store/modules/app'
import { usePermissionStore } from '@/store/modules/permission'
import { useRenderMenuItem } from './components/useRenderMenuItem'
import { hasOneShowingChild } from './helper'
import { isUrl } from '@/utils/is'
import { getEmbeddedApp } from '@/utils/embeddedApp'
import { bumpMicroAppReset, readSyncedInnerPath, resolveInnerPathOf } from '@/utils/microAppReset'
import { pathResolve } from '@/utils/routerHelper'
import { useDesign } from '@/hooks/web/useDesign'
import { LayoutType } from '@/types/layout'

const { getPrefixCls } = useDesign()

const prefixCls = getPrefixCls('menu')

export default defineComponent({
  name: 'Menu',
  props: {
    menuSelect: {
      type: Function as PropType<(index: string) => void>,
      default: undefined
    },
    routers: {
      type: Array as PropType<AppRouteRecordRaw[]>,
      default: undefined
    }
  },
  setup(props) {
    const appStore = useAppStore()

    const layout = computed(() => appStore.getLayout)

    const { push, resolve, currentRoute } = useRouter()

    const permissionStore = usePermissionStore()

    const menuMode = computed((): 'vertical' | 'horizontal' => {
      // 竖
      const vertical: LayoutType[] = ['classic', 'topLeft', 'cutMenu']

      if (vertical.includes(unref(layout))) {
        return 'vertical'
      } else {
        return 'horizontal'
      }
    })

    const routers = computed(() => {
      if (props.routers) return props.routers
      return unref(layout) === 'cutMenu'
        ? permissionStore.getMenuTabRouters
        : permissionStore.getRouters
    })

    const collapse = computed(() => appStore.getCollapse)

    const uniqueOpened = computed(() => appStore.getUniqueOpened)
    const menuRef = ref<MenuInstance>()

    const resolveMenuPath = (parentPath: string, path: string) => {
      if (isUrl(path) || path.startsWith('/')) return path
      return pathResolve(parentPath, path)
    }

    const collectSubMenuPaths = (
      routes: AppRouteRecordRaw[],
      parentPath: string,
      result: string[]
    ) => {
      routes
        .filter((route) => !route.meta?.hidden)
        .forEach((route) => {
          const { oneShowingChild, onlyOneChild } = hasOneShowingChild(route.children, route)
          const fullPath = resolveMenuPath(parentPath, route.path)
          const isFlattened =
            oneShowingChild &&
            (!onlyOneChild?.children || onlyOneChild?.noShowingChildren) &&
            !route.meta?.alwaysShow
          if (isFlattened) return
          result.push(fullPath)
          if (route.children?.length) collectSubMenuPaths(route.children, fullPath, result)
        })
    }

    const handleMenuOpen = (index: string, indexPath: string[]) => {
      if (unref(menuMode) !== 'vertical' || indexPath.length !== 1) return
      if (unref(uniqueOpened)) {
        unref(routers)
          .filter((route) => !route.meta?.hidden)
          .map((route) => resolveMenuPath('/', route.path))
          .filter((path) => path !== index)
          .forEach((path) => menuRef.value?.close(path))
      }
      const rootRoute = unref(routers).find(
        (route) => !route.meta?.hidden && resolveMenuPath('/', route.path) === index
      )
      if (!rootRoute?.children?.length) return
      const descendantPaths: string[] = []
      collectSubMenuPaths(rootRoute.children, index, descendantPaths)
      nextTick(() => descendantPaths.forEach((path) => menuRef.value?.open(path)))
    }

    const activeMenu = computed(() => {
      const { meta, path } = unref(currentRoute)
      // if set path, the sidebar will highlight the path you set
      if (meta.activeMenu) {
        return meta.activeMenu as string
      }
      return path
    })

    /**
     * 点击入口菜单时，如果子应用当前实际停在别的路由，就让宿主重建子应用回到入口。
     *
     * 为什么必须在这里判断、不能等导航结果：
     * - 子应用深层路由由它自己维护，wujie 用 history.replaceState 写进 `?<appKey>=`，
     *   vue-router 的 currentRoute 里没有这个参数，所以 `push('/logsim/sim/perception')`
     *   与当前就是同一 location——既不是 duplicated（因为 query 本来就不在 router 里），
     *   也不会改变 innerPath，url prop 不变，wujie 不会重启，页面纹丝不动。
     * - 因此只能比较「子应用现在在哪（location.search 里的同步参数）」与
     *   「这次点击指向哪（目标路由映射出的 innerPath）」，不一致就重建。
     */
    const resetMicroAppIfNeeded = (index: string) => {
      const target = resolve(index)
      // 目标 path 与当前不同时，交给正常导航即可：url prop 会随 path 变化，wujie 自己会重启子应用。
      // 这里再 bump 一次就会造成「换 key 重建 + 路由重建」双重建竞态，子应用会整块空白。
      if (target.path !== unref(currentRoute).path) return
      const app = getEmbeddedApp({ meta: target.meta, path: target.path })
      if (!app) return
      const syncedInnerPath = readSyncedInnerPath(app.name)
      if (!syncedInnerPath) return
      const targetInnerPath = resolveInnerPathOf(app.name, target.fullPath)
      if (!targetInnerPath || syncedInnerPath === targetInnerPath) return
      console.info('[micro-app] 点击入口菜单，子应用重建回入口:', app.name, syncedInnerPath, '->', targetInnerPath)
      bumpMicroAppReset(app.name)
    }

    const menuSelect = (index: string) => {
      if (appStore.getMobile) appStore.setCollapse(true)
      if (props.menuSelect) {
        props.menuSelect(index)
      }
      // 自定义事件
      if (isUrl(index)) {
        window.open(index)
      } else {
        resetMicroAppIfNeeded(index)
        push(index)
      }
    }

    const renderMenuWrap = () => {
      if (unref(layout) === 'top') {
        return renderMenu()
      } else {
        return <ElScrollbar class="v-menu__scrollbar">{renderMenu()}</ElScrollbar>
      }
    }

    const renderMenu = () => {
      return (
        <ElMenu
          ref={menuRef}
          defaultActive={unref(activeMenu)}
          mode={unref(menuMode)}
          collapse={
            unref(layout) === 'top' || unref(layout) === 'cutMenu' ? false : unref(collapse)
          }
          uniqueOpened={false}
          backgroundColor="var(--left-menu-bg-color)"
          textColor="var(--left-menu-text-color)"
          activeTextColor="var(--left-menu-text-active-color)"
          popperClass={
            unref(menuMode) === 'vertical'
              ? `${prefixCls}-popper--vertical`
              : `${prefixCls}-popper--horizontal`
          }
          onSelect={menuSelect}
          onOpen={handleMenuOpen}
        >
          {{
            default: () => {
              const { renderMenuItem } = useRenderMenuItem()
              return renderMenuItem(unref(routers))
            }
          }}
        </ElMenu>
      )
    }

    return () => (
      <div
        id={prefixCls}
        class={[
          `${prefixCls} ${prefixCls}__${unref(menuMode)}`,
          'h-[100%] overflow-hidden flex flex-col bg-[var(--left-menu-bg-color)]',
          {
            'w-[var(--left-menu-min-width)]': unref(collapse) && unref(layout) !== 'cutMenu',
            'w-[var(--left-menu-max-width)]': !unref(collapse) && unref(layout) !== 'cutMenu'
          }
        ]}
      >
        {renderMenuWrap()}
      </div>
    )
  }
})
</script>

<style lang="scss" scoped>
$prefix-cls: #{$namespace}-menu;

.#{$prefix-cls} {
  position: relative;
  min-height: 0;
  transition: width var(--transition-time-02);

  :deep(.v-menu__scrollbar) {
    flex: 1;
    min-height: 0;
  }

  :deep(.#{$elNamespace}-menu) {
    width: 100% !important;
    border-right: none;
    --el-menu-item-height: 40px;
    --el-menu-sub-item-height: 40px;

    /* 设置选中时子标题的颜色*/
    .is-active {
      & > .#{$elNamespace}-sub-menu__title {
        color: var(--left-menu-text-active-color) !important;
      }
    }

    /* 设置子菜单悬停的高亮和背景色*/
    .#{$elNamespace}-sub-menu__title,
    .#{$elNamespace}-menu-item {
      &:hover {
        color: var(--left-menu-text-active-color) !important;
        background-color: var(--app-menu-hover-bg) !important;
      }
    }

    /* 设置选中时的高亮背景和高亮颜色*/
    .#{$elNamespace}-menu-item.is-active {
      color: var(--left-menu-text-active-color) !important;
      background-color: var(--left-menu-bg-active-color) !important;

      &:hover {
        background-color: var(--left-menu-bg-active-color) !important;
      }
    }

    .#{$elNamespace}-menu-item.is-active {
      position: relative;
    }

    .#{$elNamespace}-menu {
      background-color: var(--left-menu-bg-light-color);
    }
  }

  /* 全宽无间隙菜单，选中态右侧 3px 标记。*/
  &__vertical {
    :deep(.el-menu--vertical) {
      --el-menu-base-level-padding: 20px;
      --el-menu-level-padding: 20px;
      padding-block: 0;
      background: transparent;

      .el-menu {
        padding-block: 0;
        background: transparent;
      }

      .el-menu-item,
      .el-sub-menu__title {
        width: 100%;
        height: 40px;
        margin: 0;
        padding-right: var(--app-space-32);
        border-radius: 0;
        font-size: var(--app-font-size);
        line-height: 40px;
        color: var(--app-color-text);
        transition: background-color 0.2s, color 0.2s;
      }

      .el-sub-menu__title {
        font-weight: 500;
      }

      .el-menu-item.is-active {
        font-weight: 500;
        box-shadow: inset -3px 0 0 var(--app-color-primary);
      }

      .el-menu-item:not(.is-active):hover,
      .el-sub-menu:not(.is-active) > .el-sub-menu__title:hover {
        color: var(--app-color-text) !important;
      }

      .el-sub-menu__icon-arrow {
        /* Element 默认 width: inherit 会继承菜单标题宽度，必须独立限定尺寸。*/
        position: absolute;
        top: 50%;
        right: 16px;
        width: 12px;
        height: 12px;
        margin: calc(-1 * var(--app-space-6)) 0 0;
        font-size: var(--app-font-size-sm);
        line-height: 12px;
      }

      .el-icon:not(.el-sub-menu__icon-arrow) {
        width: 16px;
        min-width: 16px;
        margin-right: var(--app-space-10);
        font-size: var(--app-font-size-lg);
      }
    }

    :deep(.el-menu--collapse) {
      > .el-menu-item,
      > .el-sub-menu > .el-sub-menu__title {
        padding: 0 !important;
        justify-content: center;
      }

      .el-menu-item .el-menu-tooltip__trigger {
        padding: 0;
        justify-content: center;
      }

      .el-icon:not(.el-sub-menu__icon-arrow) {
        margin: 0;
      }
    }
  }

  /* 折叠时的最小宽度*/
  :deep(.#{$elNamespace}-menu--collapse) {
    width: var(--left-menu-min-width);

    & > .#{$elNamespace}-menu-item.is-active,
    & > .is-active > .#{$elNamespace}-sub-menu__title {
      position: relative;
      background-color: var(--left-menu-collapse-bg-active-color) !important;
    }
  }

  /* 折叠动画的时候，就需要把文字给隐藏掉*/
  :deep(.horizontal-collapse-transition) {
    /* transition: 0s width ease-in-out, 0s padding-left ease-in-out, 0s padding-right ease-in-out !important;*/
    .#{$prefix-cls}__title {
      display: none;
    }
  }

  /* 垂直菜单*/
  &__vertical {
    :deep(.#{$elNamespace}-menu--vertical) {
      &:not(.#{$elNamespace}-menu--collapse) .#{$elNamespace}-sub-menu__title,
      .#{$elNamespace}-menu-item {
        padding-right: var(--app-space-32);
      }
    }
  }

  /* 水平菜单*/
  &__horizontal {
    height: calc(var(--top-tool-height)) !important;

    :deep(.#{$elNamespace}-menu--horizontal) {
      height: calc(var(--top-tool-height));
      border-bottom: none;
      /* 重新设置底部高亮颜色*/
      & > .#{$elNamespace}-sub-menu.is-active {
        .#{$elNamespace}-sub-menu__title {
          border-bottom-color: var(--app-color-primary) !important;
        }
      }

      .#{$elNamespace}-menu-item.is-active {
        position: relative;

        &::after {
          display: none !important;
        }
      }

      .#{$prefix-cls}__title {
        /* stylelint-disable-next-line */
        max-height: calc(var(--top-tool-height) - 2px) !important;
        /* stylelint-disable-next-line */
        line-height: calc(var(--top-tool-height) - 2px);
      }
    }
  }
}
</style>

<style lang="scss">
$prefix-cls: #{$namespace}-menu-popper;

.#{$prefix-cls}--vertical,
.#{$prefix-cls}--horizontal {
  --el-menu-item-height: 40px;
  --el-menu-sub-item-height: 40px;
  border: 1px solid var(--app-color-border-secondary);
  border-radius: 0;
  background: var(--left-menu-bg-color);

  .el-menu {
    background: var(--left-menu-bg-color);
  }

  .el-menu-item,
  .el-sub-menu__title {
    margin: 0;
    border-radius: 0;
    font-size: var(--app-font-size);
  }

  /* 设置选中时子标题的颜色*/
  .is-active {
    & > .el-sub-menu__title {
      color: var(--left-menu-text-active-color) !important;
    }
  }

  /* 设置子菜单悬停的高亮和背景色*/
  .el-sub-menu__title,
  .el-menu-item {
    &:hover {
      color: var(--left-menu-text-active-color) !important;
      background-color: var(--app-menu-hover-bg) !important;
    }
  }

  /* 设置选中时的高亮背景*/
  .el-menu-item.is-active {
    position: relative;
    color: var(--left-menu-text-active-color) !important;
    font-weight: 500;
    box-shadow: inset -3px 0 0 var(--app-color-primary);
    background-color: var(--left-menu-bg-active-color) !important;

    &:hover {
      background-color: var(--left-menu-bg-active-color) !important;
    }
  }
}
</style>
