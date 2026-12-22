<script lang="ts" setup>
import { computed, onMounted, ref, unref, watch } from 'vue'
import { useAppStore } from '@/store/modules/app'
import { useDesign } from '@/hooks/web/useDesign'

defineOptions({ name: 'Logo' })

const props = withDefaults(
  defineProps<{
    themeMode?: 'auto' | 'menu' | 'header'
  }>(),
  {
    themeMode: 'auto'
  }
)

const { getPrefixCls } = useDesign()

const prefixCls = getPrefixCls('logo')

const appStore = useAppStore()

const show = ref(true)

const title = computed(() => appStore.getTitle)

const layout = computed(() => appStore.getLayout)

const collapse = computed(() => appStore.getCollapse)

const isMenuTheme = computed(() => {
  if (props.themeMode === 'menu') return true
  if (props.themeMode === 'header') return false
  return unref(layout) === 'classic'
})

const isHeaderTheme = computed(() => !unref(isMenuTheme))

onMounted(() => {
  if (unref(collapse)) show.value = false
})

watch(
  () => collapse.value,
  (collapse: boolean) => {
    if (unref(layout) === 'topLeft' || unref(layout) === 'cutMenu') {
      show.value = true
      return
    }
    if (!collapse) {
      setTimeout(() => {
        show.value = !collapse
      }, 400)
    } else {
      show.value = !collapse
    }
  }
)

watch(
  () => layout.value,
  (layout) => {
    if (layout === 'top' || layout === 'cutMenu') {
      show.value = true
    } else {
      if (unref(collapse)) {
        show.value = false
      } else {
        show.value = true
      }
    }
  }
)
</script>

<template>
  <div>
    <router-link
      :class="[
        prefixCls,
        isHeaderTheme ? `${prefixCls}__Top` : '',
        'flex !h-[var(--logo-height)] items-center cursor-pointer relative decoration-none overflow-hidden',
        { 'v-logo--collapsed': collapse && isMenuTheme }
      ]"
      to="/"
    >
      <img class="v-logo__mark" src="@/assets/imgs/logo.png" alt="" />
      <div
        v-if="show"
        :class="[
          'v-logo__title',
          {
            'text-[var(--logo-title-text-color)]': isMenuTheme,
            'text-[var(--top-header-text-color)]': isHeaderTheme
          }
        ]"
      >
        {{ title }}
      </div>
    </router-link>
  </div>
</template>

<style scoped>
.v-logo {
  gap: var(--app-space-12);
  padding: var(--app-space-12) var(--app-space-16);
  border-bottom: 1px solid var(--app-color-border-secondary);
  box-sizing: border-box;
}

.v-logo--collapsed {
  justify-content: center;
  padding-inline: 0;
}

.v-logo__mark {
  width: 24px;
  height: 20px;
  flex-shrink: 0;
  object-fit: contain;
}

.v-logo__title {
  min-width: 0;
  overflow: hidden;
  font-size: var(--app-font-size-lg);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.v-logo img {
  filter: var(--app-logo-filter);
}
</style>
