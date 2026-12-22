<script lang="tsx">
import { defineComponent, computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAppStore } from '@/store/modules/app'
import { usePermissionStore } from '@/store/modules/permission'
import { Logo } from '@/layout/components/Logo'
import ToolHeader from '@/layout/components/ToolHeader.vue'
import { Menu } from '@/layout/components/Menu'
import { TagsView } from '@/layout/components/TagsView'
import AppView from '@/layout/components/AppView.vue'
import { ElScrollbar } from 'element-plus'
import { getEmbeddedApp } from '@/utils/embeddedApp'

export default defineComponent({
  name: 'MicroLayout',
  setup() {
    const appStore = useAppStore()
    const permissionStore = usePermissionStore()
    const logo = computed(() => appStore.logo)
    const collapse = computed(() => appStore.getCollapse)
    const mobile = computed(() => appStore.getMobile)
    const tagsView = computed(() => appStore.getTagsView)
    const route = useRoute()
    const embeddedView = computed(() => Boolean(getEmbeddedApp(route)))
    watch(
      () => route.path,
      () => {
        if (mobile.value) appStore.setCollapse(true)
      }
    )

    /** 统一菜单树：宿主权限路由树为唯一真相源，融合主应用与所有子应用入口 */
    const integratedRouters = computed(() => permissionStore.getIntegratedRouters)

    return () => (
      <section class={['micro-layout', { 'micro-layout--mobile': mobile.value }]}>
        {mobile.value && !collapse.value ? (
          <button
            class="micro-layout__mask"
            aria-label="关闭导航"
            onClick={() => appStore.setCollapse(true)}
          />
        ) : undefined}
        <div class="micro-layout__body">
          <div
            class={[
              'micro-layout__sidebar',
              {
                'micro-layout__sidebar--collapsed': collapse.value
              }
            ]}
          >
            {logo.value ? <Logo class="micro-layout__logo" themeMode="menu"></Logo> : undefined}
            <Menu class="micro-layout__menu" routers={integratedRouters.value} />
          </div>
          <div class="micro-layout__main">
            <div class="micro-layout__header flex items-center bg-[var(--top-header-bg-color)] layout-border__bottom">
              <ToolHeader class="flex-1"></ToolHeader>
            </div>
            {tagsView.value ? <TagsView class="layout-border__bottom" /> : undefined}
            <ElScrollbar
              class="micro-layout__scrollbar v-layout-content-scrollbar"
              viewClass={embeddedView.value ? 'micro-layout__embedded-view' : undefined}
            >
              <AppView />
            </ElScrollbar>
          </div>
        </div>
      </section>
    )
  }
})
</script>

<style scoped>
.micro-layout {
  width: 100%;
  height: 100vh;
  display: flex;
  overflow: hidden;
}

.micro-layout__header {
  flex-shrink: 0;
}

.micro-layout__body {
  flex: 1;
  display: flex;
  overflow: hidden;
}

.micro-layout__sidebar {
  flex-shrink: 0;
  width: var(--left-menu-max-width);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: var(--left-menu-bg-color);
  border-right: 1px solid var(--left-menu-border-color, var(--app-color-border));
  transition: width var(--transition-time-02);
}

.micro-layout__sidebar--collapsed {
  width: var(--left-menu-min-width);
}

.micro-layout__logo {
  width: 100%;
  flex-shrink: 0;
  background-color: var(--left-menu-bg-color);
}

.micro-layout__menu {
  flex: 1;
  min-height: 0;
}

.micro-layout__main {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: var(--app-content-bg-color);
}

.micro-layout__scrollbar {
  flex: 1;
  min-height: 0;
}

/* Only embedded routes need a definite height through Element's content wrapper. */
.micro-layout__scrollbar :deep(.micro-layout__embedded-view) {
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.micro-layout__mask {
  position: fixed;
  inset: 0;
  z-index: 2000;
  border: 0;
  background: var(--app-color-overlay);
}

.micro-layout--mobile .micro-layout__sidebar {
  position: fixed;
  inset: 0 auto 0 0;
  z-index: 2001;
  height: 100dvh;
}

.micro-layout--mobile .micro-layout__sidebar--collapsed {
  width: 0;
  visibility: hidden;
}
</style>
