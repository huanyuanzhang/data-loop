<template>
  <AppDialog v-model="visible" title="标签筛选" width="1200px" top="6vh" class="tag-filter-dialog">
    <el-tabs
      v-if="TAG_FILTER_EXPRESSION_ENABLED"
      v-model="activeTab"
      class="tag-filter-tabs"
      @tab-change="handleTabChange"
    >
      <el-tab-pane label="标签树模式" name="condition" />
      <el-tab-pane label="条件组模式" name="legacy" />
    </el-tabs>

    <el-alert v-if="showExpression" type="info" :closable="false" show-icon class="mb-12px">
      <template #title>
        <strong>且</strong
        >：条件组内及组间同时满足所选标签条件；<strong>或</strong>：条件组之间满足任意一组即可查询
      </template>
    </el-alert>

    <TagConditionChips
      v-if="showExpression"
      ref="expressionPanelRef"
      v-model="expression"
      :tag-meta="expressionTagMeta"
    />

    <template v-if="!showExpression">
      <el-alert type="info" :closable="false" show-icon class="mb-16px">
        <template #title>
          <strong>且</strong
          >：条件组内及组间同时满足所选标签条件；<strong>或</strong>：条件组之间满足任意一组即可查询
        </template>
      </el-alert>

      <div class="tag-groups">
      <template v-for="(group, groupIndex) in draftGroups" :key="group.id">
        <div v-if="groupIndex" class="group-relation">
          <span></span>
          <el-button
            size="small"
            :type="group.relationToPrevious === 'AND' ? 'primary' : 'warning'"
            plain
            @click="toggleGroupRelation(group)"
            >{{ group.relationToPrevious === 'AND' ? '且' : '或' }}</el-button
          >
          <span></span>
        </div>

        <div
          class="tag-group-card"
          :class="{ 'is-drop-target': dragOverTarget === group.id }"
          @dragover.prevent="handleConditionDragOver(group.id)"
          @dragleave="handleConditionDragLeave(group.id)"
          @drop.stop.prevent="handleConditionDropToGroup(group.id)"
        >
          <div
            v-for="(condition, conditionIndex) in group.conditions"
            :key="condition.id"
            class="condition-row"
            :class="{ 'is-dragging': draggingConditionId === condition.id }"
          >
            <span
              class="condition-drag-handle"
              draggable="true"
              title="拖动到其他条件组"
              @dragstart="handleConditionDragStart($event, condition)"
              @dragend="handleConditionDragEnd"
            >
              <Icon icon="ep:rank" />
            </span>
            <el-button
              circle
              size="small"
              :disabled="draftGroups.length === 1 && group.conditions.length === 1"
              @click="removeCondition(groupIndex, conditionIndex)"
              ><Icon icon="ep:minus"
            /></el-button>
            <span class="when-text">{{ conditionIndex === 0 ? '当' : '且' }}</span>
            <el-tree-select
              v-model="condition.categoryCode"
              :data="directoryTreeData"
              filterable
              clearable
              check-strictly
              default-expand-all
              :render-after-expand="false"
              :loading="publishedTreeLoading"
              popper-class="tag-filter-tree-popper"
              placeholder="请选择或搜索目录"
              @change="handleCategoryChange(condition)"
            />
            <el-tree-select
              :model-value="getTreeTagSelection(condition)"
              :data="getTagTreeData(condition)"
              filterable
              clearable
              check-strictly
              default-expand-all
              popper-class="tag-filter-tree-popper"
              placeholder="请选择或搜索标签键"
              @update:model-value="handleTagChange(condition, $event)"
            />
            <el-select
              v-model="condition.operator"
              :disabled="!condition.field"
              placeholder="="
              class="operator-select"
              @change="handleOperatorChange(condition)"
            >
              <el-option
                v-for="operator in getOperators(condition)"
                :key="operator.value"
                :label="operator.label"
                :value="operator.value"
              />
            </el-select>

            <template v-if="condition.operator !== 'EXISTS'">
              <div
                v-if="condition.valueType === 'NUMBER' && condition.operator === 'BETWEEN'"
                class="value-input-with-progress is-range"
              >
                <div class="between-inputs">
                  <span class="range-variable">x</span>
                  <el-select
                    :model-value="getRangeValue(condition).minInclusive"
                    class="range-operator"
                    @update:model-value="setRangeInclusive(condition, 'minInclusive', $event)"
                  >
                    <el-option label=">" :value="false" />
                    <el-option label="≥" :value="true" />
                  </el-select>
                  <el-input-number
                    :model-value="getRangeValue(condition).min"
                    controls-position="right"
                    placeholder="最小值"
                    @update:model-value="setRangeBoundary(condition, 'min', $event)"
                  />
                  <span class="range-joiner">且 x</span>
                  <el-select
                    :model-value="getRangeValue(condition).maxInclusive"
                    class="range-operator"
                    @update:model-value="setRangeInclusive(condition, 'maxInclusive', $event)"
                  >
                    <el-option label="<" :value="false" />
                    <el-option label="≤" :value="true" />
                  </el-select>
                  <el-input-number
                    :model-value="getRangeValue(condition).max"
                    controls-position="right"
                    placeholder="最大值"
                    @update:model-value="setRangeBoundary(condition, 'max', $event)"
                  />
                </div>
                <span
                  v-if="getConditionFixedValueProgressText(condition)"
                  class="value-input-progress"
                  >{{ getConditionFixedValueProgressText(condition) }}</span
                >
              </div>
              <div v-else-if="condition.valueType === 'NUMBER'" class="value-input-with-progress">
                <el-input-number
                  :model-value="getNumberValue(condition)"
                  controls-position="right"
                  :disabled="!condition.field"
                  placeholder="请输入数值"
                  class="value-input-number"
                  @update:model-value="condition.value = $event"
                />
                <span
                  v-if="getConditionFixedValueProgressText(condition)"
                  class="value-input-progress"
                  >{{ getConditionFixedValueProgressText(condition) }}</span
                >
              </div>
              <div
                v-else-if="getScopedValueEntries(condition).length"
                class="value-tree-select-wrap"
              >
                <VirtualTagValueSelect
                  :model-value="getTreeValueSelection(condition)"
                  :data="getValueTreeData(condition)"
                  :expanded-keys="getValueTreeExpandedKeys(condition)"
                  :selected-labels="getSelectedValueLabels(condition)"
                  :loading="getValueTreeLoading(condition)"
                  :revision="getValueTreeRevision(condition)"
                  :keep-keyword="keepValueKeyword"
                  :search-keyword="getValueTreeKeyword(condition)"
                  @search="(keyword) => handleValueKeywordFilter(condition, keyword)"
                  @update:model-value="setTreeValueSelection(condition, $event)"
                />
                <el-tooltip
                  :content="
                    keepValueKeyword ? '已锁定：选择后保留搜索内容' : '未锁定：选择后清空搜索内容'
                  "
                  placement="top"
                >
                  <button
                    type="button"
                    class="value-keyword-lock-button"
                    :class="{ 'is-locked': keepValueKeyword }"
                    :aria-label="keepValueKeyword ? '关闭标签值搜索锁定' : '开启标签值搜索锁定'"
                    :aria-pressed="keepValueKeyword"
                    @mousedown.prevent.stop
                    @click.prevent.stop="keepValueKeyword = !keepValueKeyword"
                  >
                    <Icon :icon="keepValueKeyword ? 'ep:lock' : 'ep:unlock'" />
                  </button>
                </el-tooltip>
              </div>
              <div v-else class="value-input-with-progress">
                <el-input
                  :model-value="getStringValue(condition)"
                  :disabled="!condition.field"
                  clearable
                  placeholder="请选择标签值"
                  class="value-input-text"
                  @update:model-value="condition.value = $event"
                />
                <span
                  v-if="getConditionFixedValueProgressText(condition)"
                  class="value-input-progress"
                  >{{ getConditionFixedValueProgressText(condition) }}</span
                >
              </div>
            </template>
            <div v-else class="exists-placeholder">无需填写值</div>
          </div>

          <el-button link type="primary" @click="addCondition(group)">
            <Icon icon="ep:plus" class="mr-4px" />添加条件
          </el-button>
        </div>
      </template>

      <div class="add-group-row">
        <span class="add-group-label">添加条件组关系：</span>
        <el-radio-group v-model="newGroupRelation">
          <el-radio value="AND">且</el-radio>
          <el-radio value="OR">或</el-radio>
        </el-radio-group>
      </div>
      <div
        class="add-group-drop-zone"
        :class="{ 'is-drop-target': dragOverTarget === 'new-group' }"
        @dragover.prevent="handleConditionDragOver('new-group')"
        @dragleave="handleConditionDragLeave('new-group')"
        @drop.stop.prevent="handleConditionDropToNewGroup"
      >
        <el-button class="add-group-button" plain type="primary" @click="addGroup">
          <Icon icon="ep:circle-plus" class="mr-4px" />添加条件组
        </el-button>
      </div>
      </div>
    </template>

    <template #footer>
      <el-button @click="handleClear">清除</el-button>
      <el-button type="primary" @click="handleApply">应用</el-button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import { computed, onBeforeUnmount, reactive, ref, toRaw, watch } from 'vue'
import { ElMessageBox } from 'element-plus'
import { useMessage } from '@/hooks/web/useMessage'
import TagConditionChips from '@/views/data/mining/search/components/TagConditionChips.vue'
import {
  createEmptyExpression,
  type TagMetaMap
} from '@/views/data/mining/search/components/useTagExpression'
import { normalize } from '@/views/data/mining/search/utils/tag-expression'
import type { TagFilterExpressionV1 } from '@/views/data/mining/search/utils/tag-expression'
import VirtualTagValueSelect from './VirtualTagValueSelect.vue'
import type { ClipOperator } from '@/api/data/slice'
import type { CatalogTag, TagValueProgress } from '@/types/label/catalog'
import {
  cloneTagGroups,
  createTagCondition,
  createTagGroup,
  expressionToTagGroups,
  loadPublishedTreeForFilter,
  serializeTagGroups,
  tagGroupsToExpression,
  TAG_FILTER_EXPRESSION_ENABLED,
  type PublishedTagCategory,
  type TagConditionDraft,
  type TagGroupDraft,
  type NumericRangeValue,
  type TagOptionDraft
} from './tag-filter'

const props = defineProps<{
  modelValue: boolean
  groups: TagGroupDraft[]
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  apply: [groups: TagGroupDraft[]]
}>()
const message = useMessage()
const draftGroups = ref<TagGroupDraft[]>([createTagGroup()])
const activeTab = ref<'condition' | 'legacy'>(
  TAG_FILTER_EXPRESSION_ENABLED ? 'condition' : 'legacy'
)
const expression = ref<TagFilterExpressionV1>(createEmptyExpression())
const expressionPanelRef = ref<InstanceType<typeof TagConditionChips>>()
const legacyHydrated = ref(false)
const keepValueKeyword = ref(true)
const publishedTreeLoading = ref(false)
const publishedTree = ref<PublishedTagCategory[]>([])

const showExpression = computed(
  () => TAG_FILTER_EXPRESSION_ENABLED && activeTab.value === 'condition'
)

type PublishedTag = CatalogTag

interface TreeSelectNode {
  value: string
  label: string
  disabled?: boolean
  taggedClipCnt?: number
  taggedValuedClipCnt?: number
  children?: TreeSelectNode[]
}

interface PublishedTagEntry {
  category: PublishedTagCategory
  categoryPathLabel: string
  tag: TagOptionDraft
  taggedClipCnt?: number
  /** NUMBER / STRING 的「无固定值」进度；ENUM 没有该字段。 */
  fixedValueProgress?: TagValueProgress
}

interface PublishedValueEntry extends PublishedTagEntry {
  id: string
  value: string
  label: string
  searchText: string
  taggedClipCnt?: number
  taggedValuedClipCnt?: number
}

interface ValueTreeState {
  scopeKey: string
  keyword: string
  data: TreeSelectNode[]
  expandedKeys: string[]
  loading: boolean
  revision: number
  requestId: number
}

const categoryMap = new Map<string, PublishedTagCategory>()
const tagEntries = ref<PublishedTagEntry[]>([])
const valueEntries = ref<PublishedValueEntry[]>([])
const valueEntryById = new Map<string, PublishedValueEntry>()
const valueEntriesByCategory = new Map<string, PublishedValueEntry[]>()
const valueEntriesByTagPath = new Map<string, PublishedValueEntry[]>()

/**
 * 新面板编辑 ENUM 值时的选项索引。
 * 已发布树优先；旧条件自带 valueOptions 时作为兜底，保证回填的未知标签仍可编辑当前值。
 */
const expressionTagMeta = computed<TagMetaMap>(() => {
  const map: TagMetaMap = {}
  tagEntries.value.forEach((entry) => {
    const tag = entry.tag
    const tagPath = tag.tagPath || `${entry.category.categoryCode}.${tag.tagCode}`
    const meta = {
      tagPath,
      field: tag.tagCode,
      fieldName: tag.tagName,
      tagType: tag.valueType === 'NUMBER' ? ('NUMBER' as const) : ('ENUM' as const),
      valueUnit: tag.valueUnit,
      options: tag.valueOptions
    }
    map[tagPath] = meta
    if (!map[tag.tagCode]) map[tag.tagCode] = meta
  })
  props.groups.forEach((group) => {
    group.conditions.forEach((condition) => {
      const key = condition.tagPath || condition.field
      if (!key || map[key]) return
      const tagType =
        condition.valueType === 'NUMBER' || condition.valueType === 'INT'
          ? 'NUMBER'
          : condition.valueType === 'BOOLEAN'
            ? 'BOOLEAN'
            : condition.valueType === 'TIMESTAMP'
              ? 'TIMESTAMP'
              : condition.valueOptions.length
                ? 'ENUM'
                : 'STRING'
      map[key] = {
        tagPath: condition.tagPath,
        field: condition.field,
        fieldName: condition.fieldName,
        tagType,
        valueUnit: condition.valueUnit,
        options: condition.valueOptions
      }
      if (condition.field && !map[condition.field]) map[condition.field] = map[key]
    })
  })
  return map
})
const categoryParentCodeMap = new Map<string, string>()
const valueTreeSelections = reactive<Record<string, string[]>>({})
const valueTreeStates = new Map<string, ValueTreeState>()
const valueTreeRevision = ref(0)
const valueTreeWorker = new Worker(new URL('./tag-value-tree.worker.ts', import.meta.url), {
  type: 'module'
})
let valueTreeRequestId = 0
const valueTreeRequestTimers = new Map<string, ReturnType<typeof setTimeout>>()
const valueKeywordTimers = new Map<string, ReturnType<typeof setTimeout>>()
const splitConditionTargets = new Map<string, TagConditionDraft>()
const draggingConditionId = ref('')
const dragOverTarget = ref('')

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})

const clearValueSearchState = () => {
  valueKeywordTimers.forEach((timer) => clearTimeout(timer))
  valueKeywordTimers.clear()
  valueTreeStates.clear()
  valueTreeRevision.value += 1
}

valueTreeWorker.onmessage = (
  event: MessageEvent<{
    type: 'ready' | 'result' | 'error'
    requestId?: number
    conditionId?: string
    keyword?: string
    data?: TreeSelectNode[]
    expandedKeys?: string[]
    message?: string
  }>
) => {
  const result = event.data
  if (!result.conditionId || result.requestId === undefined || result.type === 'ready') return
  const state = valueTreeStates.get(result.conditionId)
  if (!state || state.requestId !== result.requestId) return
  const timer = valueTreeRequestTimers.get(result.conditionId)
  if (timer) clearTimeout(timer)
  valueTreeRequestTimers.delete(result.conditionId)
  if (result.type === 'error') {
    valueTreeStates.set(result.conditionId, { ...state, loading: false })
    valueTreeRevision.value += 1
    console.error('[TagFilter] 标签值树 Worker 构建失败:', result.message)
    return
  }
  valueTreeStates.set(result.conditionId, {
    ...state,
    keyword: result.keyword || '',
    data: result.data || [],
    expandedKeys: result.expandedKeys || [],
    loading: false,
    revision: state.revision + 1
  })
  valueTreeRevision.value += 1
}

valueTreeWorker.onerror = (event) => {
  console.error('[TagFilter] 标签值树 Worker 运行失败:', event.message)
  valueTreeRequestTimers.forEach((timer) => clearTimeout(timer))
  valueTreeRequestTimers.clear()
  valueTreeStates.forEach((state, conditionId) => {
    if (state.loading) valueTreeStates.set(conditionId, { ...state, loading: false })
  })
  valueTreeRevision.value += 1
}

const normalizeValueOptions = (valueConfig: unknown) => {
  if (Array.isArray(valueConfig)) {
    return valueConfig.map((value) => ({ label: String(value), value: String(value) }))
  }
  if (typeof valueConfig === 'string') {
    try {
      const parsed = JSON.parse(valueConfig)
      if (Array.isArray(parsed)) {
        return parsed.map((value) => ({ label: String(value), value: String(value) }))
      }
    } catch {
      return []
    }
  }
  return []
}

const getPublishedValueOptions = (tag: PublishedTag) => normalizeValueOptions(tag.valueConfig)

/** NUMBER / STRING / BOOL 没有枚举值，后端只给一条「无固定值」的进度。 */
const getValueProgress = (tag: PublishedTag, value: string): TagValueProgress | undefined => {
  if (!Array.isArray(tag.valueProgress) || !tag.valueProgress.length) return undefined
  const valueType = String(tag.valueType || '')
  const progressValue =
    valueType === 'NUMBER' || valueType === 'STRING' || valueType === 'BOOL'
      ? '无固定值'
      : value
  return tag.valueProgress.find((item) => String(item.tagValue) === progressValue)
}

/** 标签键列的进度：该标签下全部值的 taggedClipCnt 之和；没有进度则不挂。 */
const getTagTaggedClipCnt = (tag: PublishedTag): number | undefined => {
  if (!Array.isArray(tag.valueProgress) || !tag.valueProgress.length) return undefined
  return tag.valueProgress.reduce((total, item) => total + (Number(item.taggedClipCnt) || 0), 0)
}

const getFixedValueProgress = (tag: PublishedTag): TagValueProgress | undefined => {
  const valueType = String(tag.valueType || '')
  if (valueType !== 'NUMBER' && valueType !== 'STRING' && valueType !== 'BOOL') return undefined
  return getValueProgress(tag, '无固定值')
}

const toTagOption = (tag: PublishedTag): TagOptionDraft => ({
  tagCode: tag.tagCode || '',
  tagName: tag.tagName || tag.tagCode || '-',
  tagPath: tag.tagPath,
  valueType: tag.valueType || 'ENUM',
  valueUnit: tag.valueUnit,
  valueOptions: getPublishedValueOptions(tag)
})

const indexPublishedTree = (categories: PublishedTagCategory[]) => {
  categoryMap.clear()
  categoryParentCodeMap.clear()
  valueEntryById.clear()
  valueEntriesByCategory.clear()
  valueEntriesByTagPath.clear()
  const nextTagEntries: PublishedTagEntry[] = []
  const nextValueEntries: PublishedValueEntry[] = []
  const walk = (
    nodes: PublishedTagCategory[],
    parentNames: string[] = [],
    parentCategoryCode = ''
  ) => {
    nodes.forEach((category) => {
      const categoryNames = [...parentNames, category.categoryName || category.categoryCode]
      const categoryPathLabel = categoryNames.join(' / ')
      categoryMap.set(category.categoryCode, category)
      categoryParentCodeMap.set(
        category.categoryCode,
        category.parentCategoryCode || parentCategoryCode
      )
      ;(category.tags || []).forEach((rawTag) => {
        if (!rawTag.tagCode) return
        const tag = toTagOption(rawTag)
        const tagEntry = {
          category,
          categoryPathLabel,
          tag,
          taggedClipCnt: getTagTaggedClipCnt(rawTag),
          fixedValueProgress: getFixedValueProgress(rawTag)
        }
        nextTagEntries.push(tagEntry)
        tag.valueOptions.forEach((valueOption, valueIndex) => {
          const progress = getValueProgress(rawTag, valueOption.value)
          const valueEntry: PublishedValueEntry = {
            ...tagEntry,
            id: `${category.categoryCode}-${tag.tagCode}-${valueIndex}-${valueOption.value}`,
            value: valueOption.value,
            label: valueOption.label,
            taggedClipCnt: progress?.taggedClipCnt,
            taggedValuedClipCnt: progress?.taggedValuedClipCnt,
            searchText: [
              valueOption.label,
              valueOption.value,
              tag.tagName,
              tag.tagCode,
              tag.tagPath,
              categoryPathLabel
            ]
              .filter(Boolean)
              .join(' ')
              .toLocaleLowerCase()
          }
          nextValueEntries.push(valueEntry)
          valueEntryById.set(valueEntry.id, valueEntry)
          const categoryEntries = valueEntriesByCategory.get(category.categoryCode)
          if (categoryEntries) categoryEntries.push(valueEntry)
          else valueEntriesByCategory.set(category.categoryCode, [valueEntry])
          const tagPath = tag.tagPath || `${category.categoryCode}.${tag.tagCode}`
          const tagPathEntries = valueEntriesByTagPath.get(tagPath)
          if (tagPathEntries) tagPathEntries.push(valueEntry)
          else valueEntriesByTagPath.set(tagPath, [valueEntry])
        })
      })
      if (category.children?.length) {
        walk(category.children, categoryNames, category.categoryCode)
      }
    })
  }
  walk(categories)
  tagEntries.value = nextTagEntries
  valueEntries.value = nextValueEntries
  valueTreeWorker.postMessage({
    type: 'init',
    categories: [...categoryMap.values()].map((category, order) => ({
      code: category.categoryCode,
      name: category.categoryName || category.categoryCode,
      parentCode: categoryParentCodeMap.get(category.categoryCode) || '',
      order
    })),
    entries: nextValueEntries.map((entry, order) => ({
      id: entry.id,
      value: entry.value,
      label: entry.label,
      categoryCode: entry.category.categoryCode,
      tagCode: entry.tag.tagCode,
      tagName: entry.tag.tagName,
      tagPath: entry.tag.tagPath || `${entry.category.categoryCode}.${entry.tag.tagCode}`,
      searchText: entry.searchText,
      taggedClipCnt: entry.taggedClipCnt,
      taggedValuedClipCnt: entry.taggedValuedClipCnt,
      order
    }))
  })
  valueTreeStates.clear()
  valueTreeRevision.value += 1
}

const loadPublishedTree = async () => {
  if (publishedTree.value.length || publishedTreeLoading.value) return
  publishedTreeLoading.value = true
  try {
    const publishedIndex = await loadPublishedTreeForFilter()
    const tree = publishedIndex?.tree || []
    publishedTree.value = tree
    indexPublishedTree(tree)
  } finally {
    publishedTreeLoading.value = false
  }
}

const directoryTreeData = computed<TreeSelectNode[]>(() => {
  const mapNodes = (nodes: PublishedTagCategory[]): TreeSelectNode[] =>
    nodes.map((category) => {
      const hasChildren = Boolean(category.children?.length)
      return {
        value: category.categoryCode,
        label: category.categoryName || category.categoryCode,
        disabled: hasChildren,
        children: hasChildren ? mapNodes(category.children || []) : undefined
      }
    })
  return mapNodes(publishedTree.value)
})

const getScopedTagEntries = (condition: TagConditionDraft) =>
  condition.categoryCode
    ? tagEntries.value.filter((entry) => entry.category.categoryCode === condition.categoryCode)
    : tagEntries.value

const getTagEntrySelectionValue = (entry: PublishedTagEntry) =>
  entry.tag.tagPath || `tag:${entry.category.categoryCode}:${entry.tag.tagCode}`

const buildTagTreeNodes = (
  categories: PublishedTagCategory[],
  entries: PublishedTagEntry[]
): TreeSelectNode[] =>
  categories.flatMap((category) => {
    const childCategories = buildTagTreeNodes(category.children || [], entries)
    const tagNodes = entries
      .filter((entry) => entry.category.categoryCode === category.categoryCode)
      .map((entry) => ({
        value: getTagEntrySelectionValue(entry),
        label: entry.tag.tagName,
        taggedClipCnt: entry.taggedClipCnt
      }))
    const children = [...childCategories, ...tagNodes]
    return children.length
      ? [
          {
            value: `category:${category.categoryCode}`,
            label: category.categoryName || category.categoryCode,
            disabled: true,
            children
          }
        ]
      : []
  })

const getTagTreeData = (condition: TagConditionDraft): TreeSelectNode[] => {
  const categories = condition.categoryCode
    ? [categoryMap.get(condition.categoryCode)].filter(Boolean)
    : publishedTree.value
  return buildTagTreeNodes(categories as PublishedTagCategory[], getScopedTagEntries(condition))
}

/** 标签值按已选前置条件逐级收窄；未选择目录或标签键时仍支持全局搜索。 */
const getScopedValueEntries = (condition: TagConditionDraft) => {
  if (condition.field) {
    const tagPath = getConditionTagPath(condition)
    return valueEntriesByTagPath.get(tagPath) || []
  }
  if (condition.categoryCode) {
    return valueEntriesByCategory.get(condition.categoryCode) || []
  }
  return valueEntries.value
}

const getValueTreeScopeKey = (condition: TagConditionDraft) =>
  `${condition.categoryCode || '*'}|${getConditionTagPath(condition) || '*'}`

const requestValueTree = (condition: TagConditionDraft, keyword = '', expandAll = false) => {
  const normalizedKeyword = keyword.trim().toLocaleLowerCase()
  const requestId = ++valueTreeRequestId
  const previousState = valueTreeStates.get(condition.id)
  valueTreeStates.set(condition.id, {
    scopeKey: getValueTreeScopeKey(condition),
    keyword: normalizedKeyword,
    data: previousState?.data || [],
    expandedKeys: previousState?.expandedKeys || [],
    loading: true,
    revision: previousState?.revision || 0,
    requestId
  })
  valueTreeRevision.value += 1
  const previousTimer = valueTreeRequestTimers.get(condition.id)
  if (previousTimer) clearTimeout(previousTimer)
  valueTreeRequestTimers.set(
    condition.id,
    setTimeout(() => {
      const currentState = valueTreeStates.get(condition.id)
      if (!currentState || currentState.requestId !== requestId || !currentState.loading) return
      valueTreeStates.set(condition.id, { ...currentState, loading: false })
      valueTreeRevision.value += 1
      console.error('[TagFilter] 标签值树 Worker 构建超时')
    }, 5000)
  )
  try {
    valueTreeWorker.postMessage({
      type: 'build',
      requestId,
      conditionId: String(condition.id),
      categoryCode: String(condition.categoryCode || ''),
      tagPath: String(condition.field ? getConditionTagPath(condition) : ''),
      keyword: normalizedKeyword,
      // reactive 数组是 Proxy，不能被 postMessage 的结构化克隆算法复制。
      selectedIds: [...(toRaw(valueTreeSelections[condition.id]) || [])].map(String),
      expandAll: Boolean(expandAll)
    })
  } catch (error) {
    const timer = valueTreeRequestTimers.get(condition.id)
    if (timer) clearTimeout(timer)
    valueTreeRequestTimers.delete(condition.id)
    const currentState = valueTreeStates.get(condition.id)
    if (currentState?.requestId === requestId) {
      valueTreeStates.set(condition.id, { ...currentState, loading: false })
      valueTreeRevision.value += 1
    }
    console.error('[TagFilter] 标签值树 Worker 消息发送失败:', error)
  }
}

const ensureValueTreeState = (condition: TagConditionDraft) => {
  // 订阅搜索结果版本；树本身保存在非深度响应式 Map，避免 Vue 代理庞大的树结构。
  void valueTreeRevision.value
  const state = valueTreeStates.get(condition.id)
  const scopeKey = getValueTreeScopeKey(condition)
  if (!state || state.scopeKey !== scopeKey) {
    // 首次进入，或切换目录/标签键后生成的是一棵新树，默认展开一次。
    // 同一 scope 内后续刷新不强制展开，保留用户自己的收起状态。
    requestValueTree(condition, state?.keyword || '', true)
  }
  return valueTreeStates.get(condition.id)
}

const getValueTreeData = (condition: TagConditionDraft): TreeSelectNode[] =>
  ensureValueTreeState(condition)?.data || []

const getValueTreeExpandedKeys = (condition: TagConditionDraft) =>
  ensureValueTreeState(condition)?.expandedKeys || []

const getValueTreeLoading = (condition: TagConditionDraft) =>
  ensureValueTreeState(condition)?.loading || false

const getValueTreeRevision = (condition: TagConditionDraft) =>
  ensureValueTreeState(condition)?.revision || 0

const getValueTreeKeyword = (condition: TagConditionDraft) =>
  ensureValueTreeState(condition)?.keyword || ''

const getSelectedValueLabels = (condition: TagConditionDraft) =>
  (valueTreeSelections[condition.id] || []).map((id) => ({
    value: id,
    label: valueEntryById.get(id)?.label || id
  }))

/** 搜索请求交给 Worker，主线程只更新虚拟树视口。 */
const handleValueKeywordFilter = (condition: TagConditionDraft, keyword = '') => {
  const previousTimer = valueKeywordTimers.get(condition.id)
  if (previousTimer) clearTimeout(previousTimer)
  const normalizedKeyword = keyword.trim().toLocaleLowerCase()
  const currentState = ensureValueTreeState(condition)
  if (currentState?.keyword === normalizedKeyword) {
    valueKeywordTimers.delete(condition.id)
    return
  }
  valueKeywordTimers.set(
    condition.id,
    setTimeout(() => {
      requestValueTree(condition, keyword, true)
      valueKeywordTimers.delete(condition.id)
    }, 180)
  )
}

const resetTagAndValue = (condition: TagConditionDraft) => {
  condition.field = ''
  condition.fieldName = ''
  condition.tagPath = ''
  condition.value = ''
  condition.tagOptions = []
  condition.valueOptions = []
  valueTreeSelections[condition.id] = []
}

const handleCategoryChange = (condition: TagConditionDraft) => {
  const category = categoryMap.get(condition.categoryCode)
  condition.categoryName = category?.categoryName || ''
  resetTagAndValue(condition)
  condition.tagOptions = getScopedTagEntries(condition).map((entry) => entry.tag)
}

const getTreeTagSelection = (condition: TagConditionDraft) => {
  const entry = getScopedTagEntries(condition).find(
    (item) =>
      (!!condition.tagPath && item.tag.tagPath === condition.tagPath) ||
      item.tag.tagCode === condition.field
  )
  return entry ? getTagEntrySelectionValue(entry) : ''
}

const handleTagChange = (condition: TagConditionDraft, selectedValue?: string) => {
  const entry = tagEntries.value.find((item) => getTagEntrySelectionValue(item) === selectedValue)
  if (!entry) {
    resetTagAndValue(condition)
    condition.tagOptions = getScopedTagEntries(condition).map((item) => item.tag)
    return
  }
  const tag = entry?.tag
  condition.field = tag.tagCode
  if (!condition.categoryCode) {
    condition.categoryCode = entry.category.categoryCode
    condition.categoryName = entry.category.categoryName
  }
  condition.tagOptions = getScopedTagEntries(condition).map((item) => item.tag)
  condition.fieldName = tag?.tagName || condition.field
  condition.tagPath = tag?.tagPath || condition.field
  condition.valueType = tag?.valueType === 'NUMBER' ? 'NUMBER' : 'STRING'
  condition.valueOptions = tag?.valueOptions || []
  condition.valueUnit = tag?.valueUnit
  condition.operator = 'EQ'
  condition.value = ''
  valueTreeSelections[condition.id] = []
}

const getTreeValueSelection = (condition: TagConditionDraft) =>
  valueTreeSelections[condition.id] || []

const getValueEntryTagPath = (entry: PublishedValueEntry) =>
  entry.tag.tagPath || `${entry.category.categoryCode}.${entry.tag.tagCode}`

const getConditionTagPath = (condition: TagConditionDraft) =>
  condition.tagPath ||
  (condition.categoryCode && condition.field
    ? `${condition.categoryCode}.${condition.field}`
    : condition.field)

const formatProgressCount = (value?: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** NUMBER / STRING 使用标签上的「无固定值」进度，显示在输入框右侧。 */
const getConditionFixedValueProgressText = (condition: TagConditionDraft) => {
  if (condition.valueType !== 'NUMBER' && condition.valueType !== 'STRING') return ''
  const entry = tagEntries.value.find(
    (item) =>
      (!!condition.tagPath && item.tag.tagPath === condition.tagPath) ||
      (!!condition.field &&
        item.category.categoryCode === condition.categoryCode &&
        item.tag.tagCode === condition.field)
  )
  const progress = entry?.fixedValueProgress
  if (!progress || !(progress.taggedClipCnt > 0)) return ''
  return `(${formatProgressCount(progress.taggedValuedClipCnt)}/${formatProgressCount(progress.taggedClipCnt)})`
}

/** 可搜索的标签值均为枚举值，按标签路径合并到同一条条件。 */
const getValueEntryGroupKey = (entry: PublishedValueEntry) => getValueEntryTagPath(entry)

const fillConditionWithValueEntries = (
  condition: TagConditionDraft,
  entries: PublishedValueEntry[]
) => {
  const firstEntry = entries[0]
  if (!firstEntry) return
  condition.categoryCode = firstEntry.category.categoryCode
  condition.categoryName = firstEntry.category.categoryName
  condition.field = firstEntry.tag.tagCode
  condition.fieldName = firstEntry.tag.tagName
  condition.tagPath = getValueEntryTagPath(firstEntry)
  condition.tagOptions = getScopedTagEntries(condition).map((entry) => entry.tag)
  condition.valueOptions = firstEntry.tag.valueOptions
  condition.valueType = firstEntry.tag.valueType === 'NUMBER' ? 'NUMBER' : 'STRING'
  condition.valueUnit = firstEntry.tag.valueUnit
  valueTreeSelections[condition.id] = entries.map((entry) => entry.id)
  const values = entries.map((entry) => entry.value)
  const keepInAll = condition.operator === 'IN_ALL' && getEnumValues(condition).length > 1
  condition.value = values.length > 1 ? values : values[0] || ''
  condition.operator = values.length > 1 ? (keepInAll ? 'IN_ALL' : 'IN') : 'EQ'
}

const getEnumValues = (condition: TagConditionDraft) => {
  const values = Array.isArray(condition.value) ? condition.value : [condition.value]
  return values.filter((value) => value !== '' && value !== null && value !== undefined).map(String)
}

/** 将同一标签键的枚举条件合并，并同步树选择状态与实际提交值。 */
const mergeEnumConditions = (
  targetCondition: TagConditionDraft,
  incomingCondition: TagConditionDraft
) => {
  const mergedIds = [
    ...(valueTreeSelections[targetCondition.id] || []),
    ...(valueTreeSelections[incomingCondition.id] || [])
  ]
  const mergedEntries = [...new Set(mergedIds)]
    .map((id) => valueEntryById.get(id))
    .filter(Boolean) as PublishedValueEntry[]

  if (mergedEntries.length) {
    fillConditionWithValueEntries(targetCondition, mergedEntries)
  } else {
    const values = [
      ...new Set([...getEnumValues(targetCondition), ...getEnumValues(incomingCondition)])
    ]
    const keepInAll =
      targetCondition.operator === 'IN_ALL' && getEnumValues(targetCondition).length > 1
    targetCondition.value = values.length > 1 ? values : values[0] || ''
    targetCondition.operator = values.length > 1 ? (keepInAll ? 'IN_ALL' : 'IN') : 'EQ'
  }
  delete valueTreeSelections[incomingCondition.id]
}

/** 以条件组当前数据为准消除重复，避免搜索拆分或拖拽后出现同 path 的多条枚举条件。 */
const mergeDuplicateEnumConditions = (group: TagGroupDraft) => {
  const pathTargets = new Map<string, TagConditionDraft>()
  group.conditions = group.conditions.filter((condition) => {
    if (condition.valueType === 'NUMBER') return true
    const tagPath = getConditionTagPath(condition)
    if (!tagPath) return true
    const targetCondition = pathTargets.get(tagPath)
    if (!targetCondition) {
      pathTargets.set(tagPath, condition)
      return true
    }
    mergeEnumConditions(targetCondition, condition)
    return false
  })
}

const insertSplitConditions = (
  sourceCondition: TagConditionDraft,
  entryGroups: Array<[string, PublishedValueEntry[]]>
) => {
  if (!entryGroups.length) return
  const group = draftGroups.value.find((item) => item.conditions.includes(sourceCondition))
  if (!group) return
  let insertIndex = group.conditions.indexOf(sourceCondition) + 1
  entryGroups.forEach(([groupKey, entries]) => {
    const targetKey = `${sourceCondition.id}:${groupKey}`
    const mappedCondition = splitConditionTargets.get(targetKey)
    const existingCondition =
      group.conditions.find(
        (condition) =>
          condition !== sourceCondition &&
          condition.valueType !== 'NUMBER' &&
          getConditionTagPath(condition) === groupKey
      ) ||
      (mappedCondition && group.conditions.includes(mappedCondition) ? mappedCondition : undefined)
    if (existingCondition && group.conditions.includes(existingCondition)) {
      const incomingCondition = createTagCondition()
      fillConditionWithValueEntries(incomingCondition, entries)
      mergeEnumConditions(existingCondition, incomingCondition)
      splitConditionTargets.set(targetKey, existingCondition)
      return
    }
    const nextCondition = createTagCondition()
    fillConditionWithValueEntries(nextCondition, entries)
    group.conditions.splice(insertIndex, 0, nextCondition)
    insertIndex += 1
    splitConditionTargets.set(targetKey, nextCondition)
  })
}

const setTreeValueSelection = (condition: TagConditionDraft, selectedIds: string[]) => {
  if (!selectedIds.length) {
    valueTreeSelections[condition.id] = []
    condition.value = ''
    condition.operator = 'EQ'
    return
  }
  const selectedEntries = selectedIds
    .map((id) => valueEntryById.get(id))
    .filter(Boolean) as PublishedValueEntry[]
  if (!selectedEntries.length) return

  const groupedEntries = new Map<string, PublishedValueEntry[]>()
  selectedEntries.forEach((entry) => {
    const groupKey = getValueEntryGroupKey(entry)
    groupedEntries.set(groupKey, [...(groupedEntries.get(groupKey) || []), entry])
  })

  const previousEntry = (valueTreeSelections[condition.id] || [])
    .map((id) => valueEntryById.get(id))
    .find(Boolean)
  const previousGroupKey = previousEntry ? getValueEntryGroupKey(previousEntry) : ''
  const primaryGroupKey =
    (previousGroupKey && groupedEntries.has(previousGroupKey) && previousGroupKey) ||
    groupedEntries.keys().next().value
  if (!primaryGroupKey) return

  fillConditionWithValueEntries(condition, groupedEntries.get(primaryGroupKey) || [])
  const splitGroups = [...groupedEntries.entries()].filter(
    ([groupKey]) => groupKey !== primaryGroupKey
  )
  insertSplitConditions(condition, splitGroups)
  const currentGroup = draftGroups.value.find((group) => group.conditions.includes(condition))
  if (currentGroup) mergeDuplicateEnumConditions(currentGroup)
}

const enumSingleOperators: Array<{ label: string; value: ClipOperator }> = [
  { label: '==', value: 'EQ' }
]
const enumMultiOperators: Array<{ label: string; value: ClipOperator }> = [
  { label: '或', value: 'IN' },
  { label: '且', value: 'IN_ALL' }
]
const numberOperators: Array<{ label: string; value: ClipOperator }> = [
  { label: '=', value: 'EQ' },
  { label: '>', value: 'GT' },
  { label: '<', value: 'LT' },
  { label: '≥', value: 'GTE' },
  { label: '≤', value: 'LTE' },
  { label: '区间', value: 'BETWEEN' }
]
const getOperators = (condition: TagConditionDraft) =>
  condition.valueType === 'NUMBER'
    ? numberOperators
    : getEnumValues(condition).length > 1
      ? enumMultiOperators
      : enumSingleOperators

const toEnumValueArray = (value: TagConditionDraft['value']) => {
  if (Array.isArray(value)) return value
  return typeof value === 'string' || typeof value === 'number' ? [value] : []
}

const handleOperatorChange = (condition: TagConditionDraft) => {
  if (condition.valueType !== 'NUMBER') {
    const values = getEnumValues(condition)
    if (values.length > 1) {
      condition.value = values
      condition.operator = condition.operator === 'IN_ALL' ? 'IN_ALL' : 'IN'
    } else {
      condition.value = values[0] || ''
      condition.operator = 'EQ'
    }
    return
  }
  condition.value =
    condition.operator === 'BETWEEN'
      ? { min: undefined, max: undefined, minInclusive: true, maxInclusive: true }
      : ''
}

const getRangeValue = (condition: TagConditionDraft): NumericRangeValue =>
  condition.value && !Array.isArray(condition.value) && typeof condition.value === 'object'
    ? (condition.value as NumericRangeValue)
    : { min: undefined, max: undefined, minInclusive: true, maxInclusive: true }
const getNumberValue = (condition: TagConditionDraft) =>
  typeof condition.value === 'number' ? condition.value : undefined
const getStringValue = (condition: TagConditionDraft) =>
  typeof condition.value === 'string' ? condition.value : ''
const setRangeBoundary = (
  condition: TagConditionDraft,
  field: 'min' | 'max',
  value: number | undefined
) => {
  condition.value = { ...getRangeValue(condition), [field]: value }
}
const setRangeInclusive = (
  condition: TagConditionDraft,
  field: 'minInclusive' | 'maxInclusive',
  value: boolean
) => {
  condition.value = { ...getRangeValue(condition), [field]: value }
}

const addCondition = (group: TagGroupDraft) => group.conditions.push(createTagCondition())
const removeCondition = (groupIndex: number, conditionIndex: number) => {
  const group = draftGroups.value[groupIndex]
  group.conditions.splice(conditionIndex, 1)
  if (!group.conditions.length) draftGroups.value.splice(groupIndex, 1)
  if (!draftGroups.value.length) draftGroups.value = [createTagGroup()]
  draftGroups.value[0].relationToPrevious = 'AND'
}
const newGroupRelation = ref<'AND' | 'OR'>('OR')
const addGroup = () => draftGroups.value.push(createTagGroup(newGroupRelation.value))

const handleConditionDragStart = (event: DragEvent, condition: TagConditionDraft) => {
  draggingConditionId.value = condition.id
  dragOverTarget.value = ''
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', condition.id)
  }
}

const handleConditionDragEnd = () => {
  draggingConditionId.value = ''
  dragOverTarget.value = ''
}

const handleConditionDragOver = (target: string) => {
  if (draggingConditionId.value) dragOverTarget.value = target
}

const handleConditionDragLeave = (target: string) => {
  if (dragOverTarget.value === target) dragOverTarget.value = ''
}

const findDraggedCondition = () => {
  for (const group of draftGroups.value) {
    const conditionIndex = group.conditions.findIndex(
      (condition) => condition.id === draggingConditionId.value
    )
    if (conditionIndex >= 0) return { group, conditionIndex }
  }
  return undefined
}

const removeEmptySourceGroup = (sourceGroup: TagGroupDraft) => {
  if (sourceGroup.conditions.length) return
  const sourceGroupIndex = draftGroups.value.indexOf(sourceGroup)
  if (sourceGroupIndex >= 0) draftGroups.value.splice(sourceGroupIndex, 1)
  if (draftGroups.value[0]) draftGroups.value[0].relationToPrevious = 'AND'
}

const handleConditionDropToGroup = (targetGroupId: string) => {
  const source = findDraggedCondition()
  const targetGroup = draftGroups.value.find((group) => group.id === targetGroupId)
  if (!source || !targetGroup || source.group === targetGroup) {
    handleConditionDragEnd()
    return
  }
  const [condition] = source.group.conditions.splice(source.conditionIndex, 1)
  const samePathCondition =
    condition.valueType !== 'NUMBER'
      ? targetGroup.conditions.find(
          (targetCondition) =>
            targetCondition.valueType !== 'NUMBER' &&
            getConditionTagPath(targetCondition) === getConditionTagPath(condition)
        )
      : undefined
  if (samePathCondition && getConditionTagPath(condition)) {
    mergeEnumConditions(samePathCondition, condition)
  } else {
    targetGroup.conditions.push(condition)
  }
  removeEmptySourceGroup(source.group)
  handleConditionDragEnd()
}

const handleConditionDropToNewGroup = () => {
  const source = findDraggedCondition()
  if (!source) {
    handleConditionDragEnd()
    return
  }
  const [condition] = source.group.conditions.splice(source.conditionIndex, 1)
  removeEmptySourceGroup(source.group)
  const newGroup = createTagGroup(newGroupRelation.value)
  newGroup.conditions = [condition]
  draftGroups.value.push(newGroup)
  if (draftGroups.value.length === 1) newGroup.relationToPrevious = 'AND'
  handleConditionDragEnd()
}

const toggleGroupRelation = (group: TagGroupDraft) => {
  group.relationToPrevious = group.relationToPrevious === 'AND' ? 'OR' : 'AND'
}

const ensureLegacyHydrated = () => {
  if (legacyHydrated.value) return
  draftGroups.value.forEach((group) =>
    group.conditions.forEach((condition) => hydrateConditionFromPublishedTree(condition))
  )
  legacyHydrated.value = true
}

/** 标签树模式 → 条件组模式（旧表格）：无法扁平化时阻止切换，避免旧表格显示不完整或被误改。 */
const syncExpressionToLegacy = () => {
  // 编辑态允许保留空组；切到旧表格前先按应用口径 normalize，避免空组被 validate 误判。
  const adapted = expressionToTagGroups(normalize(expression.value))
  if (!adapted.ok) {
    // 未在新面板做过修改时，draftGroups 仍是打开时回填的原始旧数据；
    // 直接沿用可避免“旧数据本身是混用关系”导致旧表格不可访问。
    if (expressionPanelRef.value && expressionPanelRef.value.dirty === false) {
      legacyHydrated.value = false
      return true
    }
    message.warning(`当前条件组表达式无法完整显示在旧表格中：${adapted.reason}`)
    return false
  }
  draftGroups.value = adapted.groups.length ? cloneTagGroups(adapted.groups) : [createTagGroup()]
  legacyHydrated.value = false
  return true
}

/** 条件组模式（旧表格）→ 标签树模式：旧组内条件视为 AND，组间关系保留为顶层 relationToPrevious。 */
const syncLegacyToExpression = () => {
  expression.value = tagGroupsToExpression(draftGroups.value)
}

const handleTabChange = (name: string | number) => {
  if (name === 'legacy') {
    if (!syncExpressionToLegacy()) {
      activeTab.value = 'condition'
      return
    }
    ensureLegacyHydrated()
    return
  }
  syncLegacyToExpression()
}

/**
 * 现有弹窗 emit 契约是 `apply: [TagGroupDraft[]]`，父组件 DataSearchPage 再用
 * `serializeTagGroups` 生成 `ClipConditionGroup[]`。新面板先 compileNested 校验 AST，
 * 再通过 legacy-flat 适配器还原成同一份 `TagGroupDraft[]`，因此对外参数形状保持不变。
 */
const handleApply = async () => {
  if (!showExpression.value) {
    applyGroups()
    return
  }
  const result = expressionPanelRef.value?.buildApplyPayload()
  if (!result) return
  if (!result.ok) {
    message.warning(result.reason)
    return
  }
  const hadConditions =
    props.groups.some((group) => group.conditions.length > 0) ||
    draftGroups.value.some((group) => group.conditions.length > 0)
  if (result.empty && hadConditions) {
    try {
      await ElMessageBox.confirm(
        '当前没有有效标签条件，应用将清除已有条件，是否继续？',
        '提示',
        { type: 'warning', confirmButtonText: '继续', cancelButtonText: '取消' }
      )
    } catch {
      return
    }
  }
  emit('apply', result.groups)
  visible.value = false
}

const handleClear = async () => {
  if (!showExpression.value) {
    clearGroups()
    return
  }
  if (expressionPanelRef.value?.hasContent) {
    try {
      await ElMessageBox.confirm('确定清空所有标签条件？', '提示', {
        type: 'warning',
        confirmButtonText: '清空',
        cancelButtonText: '取消'
      })
    } catch {
      return
    }
  }
  expressionPanelRef.value?.clear()
}
const clearGroups = () => {
  splitConditionTargets.clear()
  draftGroups.value = [createTagGroup()]
}
const applyGroups = () => {
  const hasInvalidRange = draftGroups.value.some((group) =>
    group.conditions.some((condition) => {
      if (condition.operator !== 'BETWEEN') return false
      const range = getRangeValue(condition)
      if (range.min === undefined || range.max === undefined) return false
      return (
        range.min > range.max ||
        (range.min === range.max && (!range.minInclusive || !range.maxInclusive))
      )
    })
  )
  if (hasInvalidRange) {
    message.warning('区间下限不能大于上限，且相等边界必须同时包含')
    return
  }
  const hasIncomplete = draftGroups.value.some((group) =>
    group.conditions.some(
      (condition) =>
        (condition.categoryCode || condition.field || condition.value !== '') &&
        !serializeTagGroups([{ ...group, conditions: [condition] }]).length
    )
  )
  if (hasIncomplete) {
    message.warning('请完善已添加的标签条件')
    return
  }
  emit('apply', cloneTagGroups(draftGroups.value))
  visible.value = false
}

const hydrateConditionFromPublishedTree = (condition: TagConditionDraft) => {
  const tagEntry = tagEntries.value.find((entry) => entry.tag.tagCode === condition.field)
  const category = categoryMap.get(condition.categoryCode) || tagEntry?.category
  if (category) {
    condition.categoryCode = category.categoryCode
    condition.categoryName = category.categoryName
  }
  condition.tagOptions = getScopedTagEntries(condition).map((entry) => entry.tag)
  if (tagEntry) {
    condition.fieldName = tagEntry.tag.tagName
    condition.tagPath = tagEntry.tag.tagPath || tagEntry.tag.tagCode
    condition.valueType = tagEntry.tag.valueType === 'NUMBER' ? 'NUMBER' : 'STRING'
    condition.valueOptions = tagEntry.tag.valueOptions
    condition.valueUnit = tagEntry.tag.valueUnit
  }
  if (condition.valueType !== 'NUMBER') {
    const values = toEnumValueArray(condition.value)
      .filter((value) => value !== '' && value !== null && value !== undefined)
      .map(String)
    condition.value = values.length > 1 ? values : values[0] || ''
    condition.operator =
      values.length > 1 ? (condition.operator === 'IN_ALL' ? 'IN_ALL' : 'IN') : 'EQ'
  }
  const values = (Array.isArray(condition.value) ? condition.value : [condition.value])
    .filter((value) => value !== '' && value !== null && value !== undefined)
    .map(String)
  valueTreeSelections[condition.id] = valueEntries.value
    .filter(
      (entry) =>
        getValueEntryTagPath(entry) === getConditionTagPath(condition) &&
        values.includes(String(entry.value))
    )
    .map((entry) => entry.id)
}

watch(
  () => props.modelValue,
  async (opened) => {
    if (opened) {
      clearValueSearchState()
      splitConditionTargets.clear()
      draftGroups.value = props.groups.length ? cloneTagGroups(props.groups) : [createTagGroup()]
      expression.value = props.groups.length
        ? tagGroupsToExpression(props.groups)
        : createEmptyExpression()
      legacyHydrated.value = false
      if (!TAG_FILTER_EXPRESSION_ENABLED) activeTab.value = 'legacy'
      await loadPublishedTree()
      if (!showExpression.value) ensureLegacyHydrated()
    }
  }
)

onBeforeUnmount(() => {
  clearValueSearchState()
  valueTreeRequestTimers.forEach((timer) => clearTimeout(timer))
  valueTreeRequestTimers.clear()
  valueTreeWorker.terminate()
})
</script>

<style scoped>
.tag-filter-tabs {
  margin-bottom: var(--app-space-12);
}

.tag-filter-tabs :deep(.el-tabs__header) {
  margin-bottom: 0;
}

.tag-groups {
  max-height: 62vh;
  padding-right: var(--app-space-4);
  overflow-y: auto;
}

.tag-group-card {
  padding: var(--app-space-12);
  background: var(--app-color-fill-quaternary);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease,
    box-shadow 0.2s ease;
}

.tag-group-card.is-drop-target,
.add-group-drop-zone.is-drop-target {
  background: var(--app-color-primary-bg);
  border-color: var(--app-color-primary);
  box-shadow: var(--app-shadow-none);
}

.condition-row {
  display: grid;
  grid-template-columns: 22px 28px 20px minmax(120px, 0.8fr) minmax(120px, 0.8fr) 84px minmax(
      390px,
      2fr
    );
  gap: var(--app-space-8);
  align-items: center;
  margin-bottom: var(--app-space-10);
  transition: opacity 0.2s ease;
}

.condition-row.is-dragging {
  opacity: 0.45;
}

.condition-drag-handle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--app-color-text-tertiary);
  cursor: grab;
  user-select: none;
}

.condition-drag-handle:active {
  cursor: grabbing;
}

.when-text {
  color: var(--app-color-text-secondary);
  text-align: center;
}

.operator-select {
  width: 84px;
}

.between-inputs {
  display: grid;
  grid-template-columns: auto 72px minmax(86px, 1fr) auto 72px minmax(86px, 1fr);
  min-width: 0;
  align-items: center;
  gap: var(--app-space-4);
}

.between-inputs :deep(.el-input-number) {
  width: 100%;
}

.range-variable,
.range-joiner {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-secondary);
  white-space: nowrap;
}

.range-operator {
  width: 72px;
}

.value-input-number {
  width: 100%;
}

.value-input-with-progress {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
  gap: var(--app-space-4);
}

.value-input-with-progress > .value-input-number,
.value-input-with-progress > .value-input-text {
  flex: 1;
  width: auto;
  min-width: 0;
}

.value-input-with-progress.is-range {
  justify-content: flex-end;
}

.value-input-with-progress.is-range > .between-inputs {
  flex: 1 1 100%;
}

.value-input-progress {
  flex: none;
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
  white-space: nowrap;
}

.exists-placeholder {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
}

.value-tree-select-wrap {
  position: relative;
  min-width: 0;
}

.value-tree-select-wrap :deep(.el-tree-select) {
  width: 100%;
}

.value-tree-select-wrap :deep(.virtual-value-trigger) {
  width: 100%;
}

.value-tree-select-wrap :deep(.el-select__wrapper) {
  padding-right: 34px;
}

.value-keyword-lock-button {
  position: absolute;
  top: 50%;
  right: 0;
  z-index: 2;
  display: inline-flex;
  width: 30px;
  height: 30px;
  padding: 0;
  color: var(--app-color-text-tertiary);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: var(--app-radius);
  transform: translateY(-50%);
  align-items: center;
  justify-content: center;
}

.value-keyword-lock-button:hover {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}

.value-keyword-lock-button.is-locked {
  color: var(--app-color-primary);
  background: var(--app-color-primary-bg);
}

.group-relation {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--app-space-10);
  padding: var(--app-space-10) 0;
}

.group-relation > span {
  height: 1px;
  background: var(--app-color-border-secondary);
}

.add-group-button {
  width: 100%;
  border-style: dashed;
}

.add-group-drop-zone {
  padding: var(--app-space-4);
  margin-top: var(--app-space-8);
  border: 1px dashed transparent;
  border-radius: var(--app-radius);
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease,
    box-shadow 0.2s ease;
}

.add-group-row {
  display: flex;
  align-items: center;
  gap: var(--app-space-8);
  margin-top: var(--app-space-12);
}

.add-group-label {
  font-size: var(--app-font-size-description);
  color: var(--app-color-text-secondary);
}

:global(.tag-filter-tree-popper .el-tree-node__content) {
  height: 32px;
}

:global(.tag-filter-tree-popper .el-tree-node__label) {
  font-size: var(--app-font-size-card);
  line-height: calc(var(--app-font-size) * var(--app-line-height));
}

@media (width <= 1200px) {
  .condition-row {
    grid-template-columns: 22px 28px 20px 1fr 1fr;
  }

  .condition-row > :nth-child(n + 6) {
    grid-column: span 2;
  }
}
</style>
