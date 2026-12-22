<script lang="ts" setup>
import { useAppStore } from '@/store/modules/app'

defineOptions({ name: 'ThemeSwitch' })

const appStore = useAppStore()
const label = computed(() => (appStore.getIsDark ? '切换浅色主题' : '切换深色主题'))
</script>

<template>
  <button
    class="v-theme-switch custom-hover"
    type="button"
    :aria-label="label"
    :title="label"
    @click="appStore.setIsDark(!appStore.getIsDark)"
  >
    <Icon :icon="appStore.getIsDark ? 'ep:sunny' : 'ep:moon'" :size="18" />
  </button>
</template>
<style lang="scss" scoped>
.v-theme-switch {
  color: var(--top-header-text-color);
  border: 0;
  font: inherit;
}
</style>
