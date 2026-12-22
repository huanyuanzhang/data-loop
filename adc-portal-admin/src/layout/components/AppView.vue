<script lang="ts" setup>
import { getEmbeddedApp } from '@/utils/embeddedApp'
import { useTagsViewStore } from '@/store/modules/tagsView'

defineOptions({ name: 'AppView' })

const tagsViewStore = useTagsViewStore()
const route = useRoute()
const compactDashboard = computed(() =>
  /^\/data-dashboard\/slice-analysis-dashboard(?:\/|$)/.test(route.path)
)

const isMicroAppHost = computed(() => Boolean(getEmbeddedApp(route)))

const getCaches = computed((): string[] => {
  return tagsViewStore.getCachedViews
})

//region 无感刷新
const routerAlive = ref(true)
// 无感刷新，防止出现页面闪烁白屏
const reload = () => {
  routerAlive.value = false
  nextTick(() => (routerAlive.value = true))
}
// 为组件后代提供刷新方法
provide('reload', reload)
//endregion
</script>

<template>
  <section
    class="v-app-view"
    :class="{ 'v-app-view--dashboard': compactDashboard, 'v-app-view--micro': isMicroAppHost }"
  >
    <router-view v-if="routerAlive">
      <template #default="{ Component, route }">
        <keep-alive :include="getCaches">
          <component :is="Component" :key="route.path" />
        </keep-alive>
      </template>
    </router-view>
  </section>
</template>

<style scoped>
.v-app-view {
  min-width: 0;
  min-height: 100%;
  padding: var(--app-content-padding);
  background: var(--app-content-bg-color);
}
.v-app-view--dashboard {
  --app-content-padding: 8px;
}
/* Wujie/iframe child apps own their content padding; avoid double padding. */
.v-app-view--micro {
  height: 100%;
  min-height: 0;
  padding: 0;
  overflow: hidden;
}
</style>
