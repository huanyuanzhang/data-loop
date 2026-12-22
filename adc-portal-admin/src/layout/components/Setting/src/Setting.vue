<script lang="ts" setup>
import { useAppStore } from '@/store/modules/app'
import { DEFAULT_THEME } from '@/config/theme'
import { ThemeSwitch } from '@/layout/components/ThemeSwitch'
import InterfaceDisplay from './components/InterfaceDisplay.vue'

defineOptions({ name: 'Setting' })
const { t } = useI18n()
const appStore = useAppStore()
const drawer = ref(false)

const resetAppearance = () => {
  appStore.setTheme({ ...DEFAULT_THEME })
  appStore.setIsDark(false)
  appStore.setTagsView(true)
  appStore.setTagsViewImmerse(false)
  appStore.setTagsViewIcon(true)
  appStore.setCollapse(false)
}
</script>

<template>
  <button
    type="button"
    class="v-setting custom-hover"
    :aria-label="t('setting.projectSetting')"
    :title="t('setting.projectSetting')"
    @click="drawer = true"
  >
    <Icon icon="ep:setting" :size="18" />
  </button>
  <ElDrawer
    v-model="drawer"
    :z-index="4000"
    direction="rtl"
    size="min(350px, 100vw)"
    :title="t('setting.projectSetting')"
  >
    <div class="v-setting__theme">
      <div>
        <strong>GI 主题</strong>
        <p>切换浅色或深色外观</p>
      </div>
      <ThemeSwitch />
    </div>
    <ElDivider>{{ t('setting.interfaceDisplay') }}</ElDivider>
    <InterfaceDisplay />
    <template #footer>
      <ElButton class="w-full" @click="resetAppearance">恢复默认外观</ElButton>
    </template>
  </ElDrawer>
</template>

<style lang="scss" scoped>
.v-setting {
  color: var(--top-header-text-color);
  border: 0;
  font: inherit;
}

.v-setting__theme {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--app-space-16);
  background: var(--app-color-fill-alter);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);

  p {
    margin-top: var(--app-space-6);
    color: var(--app-color-text-tertiary);
    font-size: var(--app-font-size-description);
  }
}
</style>
