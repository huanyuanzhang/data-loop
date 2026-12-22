<template>
  <button
    v-if="!isModal"
    type="button"
    class="v-router-search custom-hover"
    aria-label="搜索页面"
    title="搜索页面（Ctrl / ⌘ + K）"
    @click="showSearch = true"
  >
    <Icon icon="ep:search" :color="color" :size="18" />
  </button>
  <Dialog v-model="showSearch" title="搜索页面" width="560px" :fullscreen="false">
    <el-input ref="searchInput" v-model="value" placeholder="输入页面名称或路径" clearable>
      <template #prefix><Icon icon="ep:search" /></template>
    </el-input>
    <div class="v-router-search__results">
      <button
        v-for="item in options"
        :key="item.value"
        type="button"
        @click="handleChange(item.value)"
      >
        {{ item.label }}
      </button>
      <el-empty v-if="!options.length" description="没有找到匹配页面" :image-size="64" />
    </div>
  </Dialog>
</template>

<script lang="ts" setup>
import type { InputInstance } from 'element-plus'
import Dialog from '@/components/Dialog/src/Dialog.vue'
import { propTypes } from '@/utils/propTypes'

defineOptions({ name: 'RouterSearch' })
const props = defineProps({
  // App 中的默认实例负责快捷键，顶栏实例提供按钮，避免重复监听快捷键。
  isModal: { type: Boolean, default: true },
  color: propTypes.string.def('')
})
const router = useRouter()
const { t } = useI18n()
const showSearch = ref(false)
const value = ref('')
const searchInput = ref<InputInstance>()
const options = computed(() => {
  const query = value.value.trim().toLowerCase()
  return router
    .getRoutes()
    .filter(
      (item) =>
        item.meta.title && !item.meta.hidden && !item.children.length && !item.path.includes(':')
    )
    .map((item) => ({ label: t(item.meta.title as string), value: item.path }))
    .filter(
      (item) =>
        !query ||
        item.label.toLowerCase().includes(query) ||
        item.value.toLowerCase().includes(query)
    )
})
watch(showSearch, async (visible) => {
  if (!visible) return
  value.value = ''
  await nextTick()
  searchInput.value?.focus()
})
const handleChange = (path: string) => {
  showSearch.value = false
  void router.push({ path })
}
const listenKey = (event: KeyboardEvent) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    showSearch.value = !showSearch.value
  }
}
onMounted(() => {
  if (props.isModal) window.addEventListener('keydown', listenKey)
})
onUnmounted(() => {
  if (props.isModal) window.removeEventListener('keydown', listenKey)
})
defineExpose({
  openSearch: () => {
    showSearch.value = true
  }
})
</script>

<style scoped>
.v-router-search {
  font: inherit;
  color: var(--top-header-text-color);
  border: 0;
}

.v-router-search__results {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-4);
  max-height: 320px;
  margin-top: var(--app-space-12);
  overflow-y: auto;
}

.v-router-search__results button {
  padding: var(--app-space-10) var(--app-space-12);
  color: var(--app-color-text-secondary);
  text-align: left;
  font: inherit;
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--app-radius);
}

.v-router-search__results button:hover,
.v-router-search__results button:focus-visible {
  color: var(--app-color-primary);
  background: var(--app-menu-selected-bg);
}
</style>
