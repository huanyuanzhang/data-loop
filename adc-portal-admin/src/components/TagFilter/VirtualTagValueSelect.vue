<template>
  <el-popover
    v-model:visible="visible"
    trigger="click"
    placement="bottom-start"
    :width="Math.max(triggerWidth, 420)"
    popper-class="virtual-tag-value-popper"
  >
    <template #reference>
      <div ref="triggerRef" class="virtual-value-trigger" :class="{ 'is-open': visible }">
        <span v-if="!selectedLabels.length" class="virtual-value-placeholder">
          请选择或搜索标签值
        </span>
        <template v-else>
          <el-tag
            v-for="item in selectedLabels.slice(0, 3)"
            :key="item.value"
            closable
            size="small"
            @close.stop="removeValue(item.value)"
          >
            {{ item.label }}
          </el-tag>
          <el-tag v-if="selectedLabels.length > 3" size="small">
            +{{ selectedLabels.length - 3 }}
          </el-tag>
        </template>
      </div>
    </template>

    <el-input
      ref="searchInputRef"
      v-model="keyword"
      clearable
      placeholder="搜索标签值"
      class="virtual-value-search"
      @input="emitSearch"
    >
      <template #prefix><Icon icon="ep:search" /></template>
    </el-input>
    <div v-loading="loading" class="virtual-value-tree-wrap">
      <el-tree-v2
        v-if="data.length"
        ref="treeRef"
        :key="`${revision}-${openRevision}`"
        :data="data"
        :props="treeProps"
        :height="320"
        show-checkbox
        check-strictly
        :default-checked-keys="modelValue"
        :default-expanded-keys="expandedKeys"
        @check="handleCheck"
      >
        <template #default="{ data: nodeData }">
          <span class="virtual-value-node" :class="{ 'is-untagged': isUntagged(nodeData) }">
            <span class="virtual-value-node-label">
              <span
                v-for="(part, index) in getHighlightedParts(nodeData.label)"
                :key="`${index}-${part.text}`"
                :class="{ 'is-keyword': part.matched }"
              >
                {{ part.text }}
              </span>
            </span>
            <span v-if="hasProgress(nodeData)" class="virtual-value-node-progress">
              ({{ formatCount(nodeData.taggedValuedClipCnt) }}/{{
                formatCount(nodeData.taggedClipCnt)
              }})
            </span>
          </span>
        </template>
      </el-tree-v2>
      <el-empty v-else-if="!loading" description="暂无匹配的标签值" :image-size="72" />
    </div>
  </el-popover>
</template>

<script setup lang="ts">
interface TreeNode {
  value: string
  label: string
  disabled?: boolean
  taggedClipCnt?: number
  taggedValuedClipCnt?: number
  children?: TreeNode[]
}

interface SelectedLabel {
  value: string
  label: string
}

const props = defineProps<{
  modelValue: string[]
  data: TreeNode[]
  expandedKeys: string[]
  selectedLabels: SelectedLabel[]
  loading: boolean
  revision: number
  keepKeyword: boolean
  searchKeyword: string
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string[]]
  search: [keyword: string]
}>()

const visible = ref(false)
const triggerRef = ref<HTMLElement>()
const treeRef = ref<{ setCheckedKeys: (keys: string[]) => void }>()
const searchInputRef = ref<{ focus: () => void }>()
const triggerWidth = ref(420)
const openRevision = ref(0)
const keyword = ref(props.searchKeyword)
const treeProps = { value: 'value', label: 'label', children: 'children', disabled: 'disabled' }

watch(
  () => props.searchKeyword,
  (value) => {
    if (value !== keyword.value) keyword.value = value
  }
)

watch(
  () => props.modelValue,
  (value) => nextTick(() => treeRef.value?.setCheckedKeys(value)),
  { deep: true }
)

watch(visible, (opened) => {
  if (!opened) return
  openRevision.value += 1
  triggerWidth.value = triggerRef.value?.offsetWidth || 420
  nextTick(() => {
    requestAnimationFrame(() => searchInputRef.value?.focus())
  })
})

const emitSearch = (value: string) => emit('search', value)

const isLeafNode = (node: TreeNode) => !node.children?.length

/** 末级值行带有 progress 数据；回退接口没有该字段时为 false。 */
const hasProgressData = (node: TreeNode): node is TreeNode & { taggedClipCnt: number } =>
  isLeafNode(node) && typeof node.taggedClipCnt === 'number'

/** 有 progress 但 taggedClipCnt 为 0 的末级值行只做视觉弱化，仍可勾选。 */
const isUntagged = (node: TreeNode) => hasProgressData(node) && node.taggedClipCnt === 0

/** 只在末级值行有真实打标总量时展示，回退或未打标的 0/0 不渲染。 */
const hasProgress = (node: TreeNode) => hasProgressData(node) && node.taggedClipCnt > 0

const formatCount = (value?: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const getHighlightedParts = (label: string) => {
  const source = String(label || '')
  const search = keyword.value.trim()
  if (!search) return [{ text: source, matched: false }]
  const sourceLower = source.toLocaleLowerCase()
  const searchLower = search.toLocaleLowerCase()
  const parts: Array<{ text: string; matched: boolean }> = []
  let cursor = 0
  let matchedIndex = sourceLower.indexOf(searchLower, cursor)
  while (matchedIndex >= 0) {
    if (matchedIndex > cursor) {
      parts.push({ text: source.slice(cursor, matchedIndex), matched: false })
    }
    const end = matchedIndex + search.length
    parts.push({ text: source.slice(matchedIndex, end), matched: true })
    cursor = end
    matchedIndex = sourceLower.indexOf(searchLower, cursor)
  }
  if (cursor < source.length) parts.push({ text: source.slice(cursor), matched: false })
  return parts.length ? parts : [{ text: source, matched: false }]
}

const handleCheck = (_data: TreeNode, state: { checkedKeys: Array<string | number> }) => {
  const selected = state.checkedKeys
    .map(String)
    .filter((key) => !key.startsWith('category:') && !key.startsWith('tag:'))
  emit('update:modelValue', selected)
  if (!props.keepKeyword && keyword.value) {
    keyword.value = ''
    emitSearch('')
  }
}

const removeValue = (value: string) => {
  emit(
    'update:modelValue',
    props.modelValue.filter((item) => item !== value)
  )
}
</script>

<style scoped>
.virtual-value-trigger {
  position: relative;
  display: flex;
  gap: 4px;
  align-items: center;
  width: 100%;
  min-height: 32px;
  padding: 3px 34px 3px 11px;
  overflow: hidden;
  cursor: pointer;
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  transition: border-color var(--app-motion-fast);
}

.virtual-value-trigger:hover,
.virtual-value-trigger.is-open {
  border-color: var(--app-color-primary);
}

.virtual-value-placeholder {
  overflow: hidden;
  color: var(--app-color-text-tertiary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.virtual-value-search {
  margin-bottom: 8px;
}

.virtual-value-tree-wrap {
  min-height: 180px;
}

.virtual-value-node {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-between;
  min-width: 0;
}

.virtual-value-node.is-untagged {
  color: var(--app-color-text-tertiary);
}

.virtual-value-node-label {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.virtual-value-node-label .is-keyword {
  color: var(--app-color-error);
  font-weight: inherit;
}

.virtual-value-node-progress {
  flex: 0 0 auto;
  margin-right: var(--app-space-8);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  white-space: nowrap;
}
</style>

<style>
.virtual-tag-value-popper {
  padding: 10px !important;
}
</style>
