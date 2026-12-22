<script lang="ts" setup>
import { useAppStore } from '@/store/modules/app'
import { useWatermark } from '@/hooks/web/useWatermark'

defineOptions({ name: 'InterfaceDisplay' })
const { t } = useI18n()
const appStore = useAppStore()
const { setWatermark } = useWatermark()
const water = ref('')

// 界面配置直接读取 store，恢复默认外观后开关也随之更新。
const controls = [
  { label: 'setting.breadcrumb', get: () => appStore.getBreadcrumb, set: appStore.setBreadcrumb },
  {
    label: 'setting.breadcrumbIcon',
    get: () => appStore.getBreadcrumbIcon,
    set: appStore.setBreadcrumbIcon
  },
  { label: 'setting.hamburgerIcon', get: () => appStore.getHamburger, set: appStore.setHamburger },
  {
    label: 'setting.screenfullIcon',
    get: () => appStore.getScreenfull,
    set: appStore.setScreenfull
  },
  { label: 'setting.sizeIcon', get: () => appStore.getSize, set: appStore.setSize },
  { label: 'setting.localeIcon', get: () => appStore.getLocale, set: appStore.setLocale },
  { label: 'setting.messageIcon', get: () => appStore.getMessage, set: appStore.setMessage },
  { label: 'setting.tagsView', get: () => appStore.getTagsView, set: appStore.setTagsView },
  {
    label: 'setting.tagsViewIcon',
    get: () => appStore.getTagsViewIcon,
    set: appStore.setTagsViewIcon
  },
  { label: 'setting.logo', get: () => appStore.getLogo, set: appStore.setLogo },
  {
    label: 'setting.uniqueOpened',
    get: () => appStore.getUniqueOpened,
    set: appStore.setUniqueOpened
  },
  { label: 'setting.greyMode', get: () => appStore.getGreyMode, set: appStore.setGreyMode }
]
</script>

<template>
  <div class="v-interface-display">
    <div v-for="control in controls" :key="control.label" class="v-interface-display__row">
      <span>{{ t(control.label) }}</span>
      <ElSwitch
        :model-value="control.get()"
        :aria-label="t(control.label)"
        @change="control.set(Boolean($event))"
      />
    </div>
    <div class="v-interface-display__row">
      <span>{{ t('watermark.watermark') }}</span>
      <ElInput
        v-model="water"
        class="v-interface-display__watermark"
        clearable
        @change="setWatermark(water)"
      />
    </div>
  </div>
</template>

<style scoped>
.v-interface-display__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-16);
  min-height: 42px;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size);
}

.v-interface-display__watermark {
  width: 140px;
}
</style>
