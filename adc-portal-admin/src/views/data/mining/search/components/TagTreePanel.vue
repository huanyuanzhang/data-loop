<template>
  <div class="tag-tree-panel" :class="{ 'is-disabled': disabled }">
    <div class="tag-tree-search">
      <el-input
        :model-value="searchInput"
        :placeholder="placeholder"
        :disabled="disabled"
        clearable
        class="tag-tree-search-input"
        @update:model-value="setSearchInput"
        @keyup.esc="setSearchInput('')"
      >
        <template #prefix>
          <Icon icon="ep:search" class="tag-tree-search-icon" />
        </template>
      </el-input>
    </div>

    <div v-loading="loading" class="tag-tree-scroll">
      <div v-if="error" class="tag-tree-state">
        <span>{{ error }}</span>
        <el-button link type="primary" :disabled="loading" @click="load">重试</el-button>
      </div>
      <div v-else-if="loaded && !rows.length" class="tag-tree-state">
        <span>{{ hasKeyword ? '暂无匹配的标签' : '暂无已发布的标签' }}</span>
        <span v-if="hasKeyword" class="tag-tree-state-hint">
          试试目录名、标签键或标签值
        </span>
      </div>

      <template v-else>
        <template v-for="row in rows" :key="row.key">
          <button
            v-if="row.kind === 'category'"
            type="button"
            class="tag-tree-row is-category"
            :style="{ paddingLeft: rowIndent(row.depth) }"
            :disabled="disabled"
            :aria-expanded="isExpanded(row.key)"
            @click="handleToggle(row.key)"
          >
            <Icon
              :icon="isExpanded(row.key) ? 'ep:caret-bottom' : 'ep:caret-right'"
              class="tag-tree-caret"
            />
            <Icon icon="ep:folder" class="tag-tree-folder" />
            <span class="tag-tree-name" :title="getCategory(row)?.categoryName">
              {{ getCategory(row)?.categoryName }}
            </span>
            <span v-if="getCount(row.key) > 0" class="tag-tree-count">
              已选 {{ getCount(row.key) }}
            </span>
          </button>

          <template v-else>
            <button
              type="button"
              class="tag-tree-row is-tag"
              :style="{ paddingLeft: rowIndent(row.depth) }"
              :disabled="disabled"
              :aria-expanded="isExpanded(row.key)"
              @click="handleToggle(row.key)"
            >
              <Icon
                :icon="isExpanded(row.key) ? 'ep:caret-bottom' : 'ep:caret-right'"
                class="tag-tree-caret"
              />
              <span
                class="tag-tree-name"
                :title="`${getTag(row)?.fieldName}（${getTag(row)?.field || '-'}）`"
              >
                {{ getTag(row)?.fieldName }}
              </span>
              <span class="tag-tree-type" :class="tagTypeClass(row)">
                {{ getTag(row)?.tagType }}
              </span>
              <span
                v-if="getTagProgress(row)"
                class="tag-tree-progress"
                :title="`该标签下已打标 ${getTagProgress(row)?.taggedValuedClipCnt?.toLocaleString('en-US') ?? 0} / 共 ${getTagProgress(row)?.taggedClipCnt?.toLocaleString('en-US') ?? 0}`"
              >
                ({{ formatCount(getTagProgress(row)?.taggedValuedClipCnt) }}/{{
                  formatCount(getTagProgress(row)?.taggedClipCnt)
                }})
              </span>
              <span v-if="getCount(row.key) > 0" class="tag-tree-count">
                已选 {{ getCount(row.key) }}
              </span>
            </button>

            <div
              v-if="isExpanded(row.key)"
              class="tag-tree-values"
              :class="{ 'has-progress': hasAnyProgress(row) }"
              :style="{ paddingLeft: valueIndent(row.depth) }"
            >
              <el-checkbox
                v-for="value in visibleValues(row)"
                :key="value.key"
                class="tag-tree-value"
                :class="{ 'is-custom': value.custom, 'is-with-progress': hasProgress(value) }"
                :model-value="isChecked(row, value)"
                :disabled="disabled"
                @change="handleValueChange(getTag(row), value, $event)"
              >
                <span class="tag-tree-value-label" :title="value.label">
                  {{ value.label }}
                </span>
                <span
                  v-if="hasProgress(value)"
                  class="tag-tree-value-progress"
                  :title="`已打标 ${value.taggedValuedClipCnt?.toLocaleString('en-US') ?? 0} / 共 ${value.taggedClipCnt?.toLocaleString('en-US') ?? 0}`"
                >
                  ({{ formatCount(value.taggedValuedClipCnt) }}/{{ formatCount(value.taggedClipCnt) }})
                </span>
              </el-checkbox>

              <div v-if="getRemainingValueCount(row) > 0" class="tag-tree-more">
                <el-button
                  link
                  type="primary"
                  size="small"
                  :disabled="disabled"
                  @click="loadMoreValues(row)"
                >
                  加载更多（剩余 {{ getRemainingValueCount(row) }}）
                </el-button>
              </div>

              <div
                v-if="!getValues(row).length && !isCustomInputTag(getTag(row))"
                class="tag-tree-value-empty"
              >
                暂无数值选项
              </div>

              <div v-if="isCustomInputTag(getTag(row))" class="tag-tree-custom">
                <el-input-number
                  v-if="getTag(row)?.tagType === 'NUMBER'"
                  v-model="numericInputs[row.key]"
                  :min="getTag(row)?.range?.min"
                  :max="getTag(row)?.range?.max"
                  :controls="false"
                  :disabled="disabled"
                  :placeholder="customValuePlaceholder(getTag(row))"
                  class="tag-tree-custom-input"
                />
                <el-input
                  v-else
                  :model-value="getTextInput(row.key)"
                  :disabled="disabled"
                  :placeholder="customValuePlaceholder(getTag(row))"
                  clearable
                  class="tag-tree-custom-input"
                  @update:model-value="setTextInput(row.key, $event)"
                />
                <el-button
                  size="small"
                  :disabled="!canAddCustomValue(getTag(row))"
                  @click="addCustomValue(getTag(row))"
                >
                  添加
                </el-button>
              </div>
            </div>
          </template>
        </template>
      </template>
    </div>
  </div>
</template>

<script lang="ts">
import type { InjectionKey } from 'vue'

/** 与 GET /mining/tag-tree/published 响应同形状的已发布标签树加载器。 */
export type TagTreeLoader = () => Promise<unknown>

/**
 * dev harness 注入缝：TagConditionChips 内部固定挂载本面板，无法透传 prop，
 * 因此外层可通过 provide 注入 mock loader；生产环境不提供该 key，行为不变。
 */
export const TAG_TREE_LOADER_KEY: InjectionKey<TagTreeLoader> = Symbol('tag-tree-loader')
</script>

<script setup lang="ts">
import { computed, inject, onMounted, reactive, watch } from 'vue'
import type { TagTreeRow, TagTreeTagNode, TagTreeValueNode } from './useTagTree'
import { TAG_TREE_VALUE_BATCH_SIZE, useTagTree } from './useTagTree'

defineOptions({ name: 'TagTreePanel' })

type TagTreePickPayload = {
  categoryCode: string
  categoryName?: string
  tagPath: string
  field: string
  fieldName: string
  tagType: 'ENUM' | 'NUMBER' | 'BOOLEAN' | 'STRING' | 'TIMESTAMP'
  value: string | number
}

type TagTreeUnpickPayload = {
  tagPath: string
  field: string
  value: string | number
}

const props = withDefaults(
  defineProps<{
    selected: Array<{ tagPath: string; field: string; value: string | number | boolean }>
    disabled?: boolean
    placeholder?: string
    /** 可选的数据加载器；不传时沿用真实已发布标签树接口。 */
    treeLoader?: TagTreeLoader
  }>(),
  {
    disabled: false,
    placeholder: '搜索目录 / 标签键 / 标签值'
  }
)

const emit = defineEmits<{
  pick: [payload: TagTreePickPayload]
  unpick: [payload: TagTreeUnpickPayload]
  search: [keyword: string]
}>()

const {
  loading,
  loaded,
  error,
  searchInput,
  searchKeyword,
  rows,
  isLargeTree,
  load,
  setSearchInput,
  isExpanded,
  toggleExpanded,
  getCount,
  isValueSelected
} = useTagTree({
  selected: () => props.selected,
  onSearch: (keyword) => emit('search', keyword),
  loader: props.treeLoader ?? inject(TAG_TREE_LOADER_KEY, undefined)
})

const hasKeyword = computed(() => Boolean(searchKeyword.value.trim()))

const getCategory = (row: TagTreeRow) =>
  row.kind === 'category' ? row.category : undefined
const getTag = (row: TagTreeRow) => (row.kind === 'tag' ? row.tag : undefined)
const getValues = (row: TagTreeRow): TagTreeValueNode[] =>
  row.kind === 'tag' ? row.values : []

/**
 * 标签键行的打标进度：该标签下全部值已打标 clip 数 / 总数。
 *
 * 与条件组模式口径一致 —— 只在 taggedClipCnt > 0 时展示，
 * 回退接口（published）没有 valueProgress 时不挂字段、不渲染。
 */
const getTagProgress = (row: TagTreeRow) => {
  const tag = getTag(row)
  if (!tag || typeof tag.taggedClipCnt !== 'number' || tag.taggedClipCnt <= 0) return undefined
  return tag
}

/** 值行的进度：同样只在 taggedClipCnt > 0 时展示，0/0 不渲染。 */
const hasProgress = (value: TagTreeValueNode) =>
  typeof value.taggedClipCnt === 'number' && value.taggedClipCnt > 0

/** 该标签下是否有任意值带进度：有则值列表切单列，给数量留出宽度。 */
const hasAnyProgress = (row: TagTreeRow) => getValues(row).some((value) => hasProgress(value))

/**
 * 侧栏只有 320px，长数字会把名称挤没。
 * 万位以上用 万 / 亿 缩写（保留 1 位小数），万位以内仍用千分位。
 * 完整数值放在 title 里，悬停可看。
 */
const formatCount = (value?: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
  const n = Math.trunc(value)
  if (n >= 100000000) return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')}亿`
  if (n >= 10000) {
    const wan = n / 10000
    // 9999.9 万会被 toFixed 成 10000 万，进位到亿
    if (Number(wan.toFixed(1)) >= 10000) {
      return `${(n / 100000000).toFixed(1).replace(/\.0$/, '')}亿`
    }
    return `${wan.toFixed(1).replace(/\.0$/, '')}万`
  }
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const tagTypeClass = (row: TagTreeRow) => {
  const tagType = getTag(row)?.tagType
  return tagType ? `is-${tagType.toLowerCase()}` : ''
}

const isChecked = (row: TagTreeRow, value: TagTreeValueNode) => {
  const tag = getTag(row)
  return tag ? isValueSelected(tag, value.value) : false
}

const handleToggle = (key: string) => {
  if (props.disabled) return
  toggleExpanded(key)
}

const buildPickPayload = (
  tag: TagTreeTagNode,
  value: string | number
): TagTreePickPayload => ({
  categoryCode: tag.categoryCode,
  categoryName: tag.categoryName,
  tagPath: tag.tagPath,
  field: tag.field,
  fieldName: tag.fieldName,
  tagType: tag.tagType,
  value
})

const handleValueChange = (
  tag: TagTreeTagNode | undefined,
  value: TagTreeValueNode,
  checked: unknown
) => {
  if (!tag || props.disabled) return
  if (checked === true) {
    emit('pick', buildPickPayload(tag, value.value))
    return
  }
  emit('unpick', {
    tagPath: tag.tagPath,
    field: tag.field,
    value: value.value
  })
}

const rowIndent = (depth: number) =>
  `calc(var(--app-space-12) + ${depth} * var(--app-space-16))`
const valueIndent = (depth: number) =>
  `calc(var(--app-space-32) + ${depth} * var(--app-space-16))`

/**
 * 大树分页：总节点数超过阈值后，每个标签值域按 60 个递增渲染。
 * 阈值和分页理由见 useTagTree.ts 的 TAG_TREE_LARGE_THRESHOLD 注释。
 */
const valueLimits = reactive(new Map<string, number>())
const getValueLimit = (key: string) =>
  valueLimits.get(key) ?? TAG_TREE_VALUE_BATCH_SIZE

const visibleValues = (row: TagTreeRow) => {
  const values = getValues(row)
  if (!isLargeTree.value) return values
  return values.slice(0, getValueLimit(row.key))
}

const getRemainingValueCount = (row: TagTreeRow) => {
  if (!isLargeTree.value) return 0
  return Math.max(0, getValues(row).length - getValueLimit(row.key))
}

const loadMoreValues = (row: TagTreeRow) => {
  valueLimits.set(row.key, getValueLimit(row.key) + TAG_TREE_VALUE_BATCH_SIZE)
}

watch(searchKeyword, () => valueLimits.clear())

const numericInputs = reactive<Record<string, number | undefined>>({})
const textInputs = reactive<Record<string, string>>({})
const getTextInput = (key: string) => textInputs[key] ?? ''
const setTextInput = (key: string, value: string | number) => {
  textInputs[key] = String(value ?? '')
}

const isCustomInputTag = (tag?: TagTreeTagNode) =>
  tag?.tagType === 'NUMBER' || tag?.tagType === 'STRING' || tag?.tagType === 'TIMESTAMP'

const customValuePlaceholder = (tag?: TagTreeTagNode) => {
  if (!tag) return ''
  if (tag.tagType !== 'NUMBER') return '输入标签值'
  const unit = tag.valueUnit ? `（${tag.valueUnit}）` : ''
  const { min, max } = tag.range || {}
  if (min !== undefined && max !== undefined) return `范围 ${min} ~ ${max}${unit}`
  if (min !== undefined) return `不小于 ${min}${unit}`
  if (max !== undefined) return `不大于 ${max}${unit}`
  return `输入数值${unit}`
}

const canAddCustomValue = (tag?: TagTreeTagNode) => {
  if (!tag || props.disabled) return false
  if (tag.tagType === 'NUMBER') {
    const value = numericInputs[tag.key]
    return typeof value === 'number' && Number.isFinite(value)
  }
  return Boolean((textInputs[tag.key] || '').trim())
}

const clearCustomInput = (tag: TagTreeTagNode) => {
  if (tag.tagType === 'NUMBER') numericInputs[tag.key] = undefined
  else textInputs[tag.key] = ''
}

const addCustomValue = (tag?: TagTreeTagNode) => {
  if (!tag || !canAddCustomValue(tag)) return
  let value: string | number
  if (tag.tagType === 'NUMBER') {
    value = numericInputs[tag.key] as number
  } else {
    value = (textInputs[tag.key] || '').trim()
  }
  if (isValueSelected(tag, value)) {
    clearCustomInput(tag)
    return
  }
  emit('pick', buildPickPayload(tag, value))
  clearCustomInput(tag)
}

onMounted(load)
</script>

<style scoped>
.tag-tree-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--app-color-bg-container);
  border: 1px solid var(--app-color-border);
  border-radius: var(--app-radius);
  container-type: inline-size;
}

.tag-tree-search {
  flex: none;
  padding: var(--app-space-8);
  border-bottom: 1px solid var(--app-color-border-secondary);
}

.tag-tree-search-input {
  width: 100%;
}

.tag-tree-search-icon {
  color: var(--app-color-text-tertiary);
}

.tag-tree-scroll {
  flex: 1;
  min-height: 0;
  max-height: min(560px, 56vh);
  padding: var(--app-space-6) var(--app-space-6) var(--app-space-12);
  overflow-y: auto;
}

.tag-tree-row {
  display: flex;
  gap: var(--app-space-6);
  align-items: center;
  width: 100%;
  min-height: 30px;
  padding-top: var(--app-space-2);
  padding-right: var(--app-space-6);
  padding-bottom: var(--app-space-2);
  color: var(--app-color-text-secondary);
  text-align: left;
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--app-radius);
}

.tag-tree-row:hover {
  color: var(--app-color-text);
  background: var(--app-color-primary-bg);
}

.tag-tree-row:focus-visible {
  outline: 2px solid var(--app-color-primary);
  outline-offset: -2px;
}

.tag-tree-row:disabled {
  color: var(--app-color-text-quaternary);
  cursor: not-allowed;
}

.tag-tree-row:disabled:hover {
  background: transparent;
}

.tag-tree-row.is-category {
  color: var(--app-color-text);
}

.tag-tree-caret,
.tag-tree-folder {
  flex: none;
  color: var(--app-color-text-tertiary);
}

.tag-tree-folder {
  color: var(--app-color-primary);
}

.tag-tree-name {
  /*
   * 标签行：名称 + 类型 + 数量 + 已选（编码已并入 title 提示）。
   * 名称用 flex:1 1 0 吃掉剩余宽度并省略；有最小宽度保底，
   * 防止数量很长时名称被压成 0 而完全消失。
   */
  flex: 1 1 0;
  min-width: 3em;
  overflow: hidden;
  font-size: var(--app-font-size);
  font-weight: var(--app-font-weight-strong);
  color: var(--app-color-text);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tag-tree-row:disabled .tag-tree-name {
  color: var(--app-color-text-quaternary);
}

.tag-tree-type {
  flex: none;
  height: 16px;
  padding: 0 var(--app-space-4);
  font-size: var(--app-font-size-sm);
  font-weight: var(--app-font-weight-medium);
  line-height: 16px;
  color: var(--app-color-text-tertiary);
  text-transform: uppercase;
  background: var(--app-color-fill-tertiary);
  border-radius: var(--app-radius);
}

.tag-tree-type.is-number {
  color: var(--app-color-success);
  background: var(--app-color-success-bg);
}

.tag-tree-type.is-boolean {
  color: var(--app-color-warning);
  background: var(--app-color-warning-bg);
}

.tag-tree-type.is-timestamp {
  color: var(--app-color-info);
  background: var(--app-color-info-bg);
}

.tag-tree-count {
  flex: none;
  height: 18px;
  padding: 0 var(--app-space-6);
  margin-left: auto;
  font-size: var(--app-font-size-sm);
  line-height: 18px;
  color: var(--app-color-primary);
  white-space: nowrap;
  background: var(--app-color-primary-bg);
  border-radius: var(--app-radius-pill);
}

/* 标签键行的打标进度：与「已选」区分，用次级文字色，不抢主色 */
.tag-tree-progress {
  flex: none;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  white-space: nowrap;
  /* 数字不折行、不被压扁 */
  font-variant-numeric: tabular-nums;
  overflow: visible;
}

.tag-tree-value-progress {
  flex: 0 0 auto;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/*
 * 值列表：默认两列。带打标数量时改成单列 —— 320px 侧栏两列每列仅约 140px，
 * 「值名称 + (已打标/总数)」放不下，名称会被挤成省略号。
 */
.tag-tree-values {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--app-space-2) var(--app-space-8);
  padding-right: var(--app-space-4);
}

.tag-tree-values.has-progress {
  grid-template-columns: minmax(0, 1fr);
}

.tag-tree-value {
  height: 26px;
  margin-right: 0;
}

.tag-tree-value :deep(.el-checkbox__label) {
  min-width: 0;
  overflow: hidden;
}

.tag-tree-value-label {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  font-size: var(--app-font-size-description);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 带数量时：名称占剩余宽度并省略，数量固定不被压缩 */
.tag-tree-value.is-with-progress :deep(.el-checkbox__label) {
  display: inline-flex;
  align-items: baseline;
  gap: var(--app-space-4);
  max-width: 100%;
}

.tag-tree-value.is-with-progress .tag-tree-value-label {
  flex: 1 1 auto;
  min-width: 0;
}

.tag-tree-value.is-custom .tag-tree-value-label {
  color: var(--app-color-primary);
}

.tag-tree-more {
  grid-column: 1 / -1;
  padding-left: var(--app-space-24);
}

.tag-tree-value-empty {
  grid-column: 1 / -1;
  padding: var(--app-space-4) var(--app-space-4) var(--app-space-4) var(--app-space-24);
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}

.tag-tree-custom {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  gap: var(--app-space-6);
  padding: var(--app-space-4) var(--app-space-4) var(--app-space-4) var(--app-space-24);
}

.tag-tree-custom-input {
  width: 180px;
}

.tag-tree-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--app-space-4);
  padding: var(--app-space-40) var(--app-space-12);
  font-size: var(--app-font-size-description);
  color: var(--app-color-text-tertiary);
  text-align: center;
}

.tag-tree-state-hint {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-quaternary);
}

@container (width < 300px) {
  .tag-tree-type {
    display: none;
  }
}

@media (width <= 960px) {
  .tag-tree-scroll {
    max-height: 260px;
  }
}
</style>
