<template>
  <AppDialog v-model="visible" title="标签筛选" width="900px" top="6vh" class="tag-filter-dialog">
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

        <div class="tag-group-card">
          <div
            v-for="(condition, conditionIndex) in group.conditions"
            :key="condition.id"
            class="condition-row"
          >
            <el-button
              circle
              size="small"
              :disabled="draftGroups.length === 1 && group.conditions.length === 1"
              @click="removeCondition(groupIndex, conditionIndex)"
            ><Icon icon="ep:minus"
            /></el-button>
            <span class="when-text">{{ conditionIndex === 0 ? '当' : '且' }}</span>
            <el-popover
              :ref="(element) => setCategoryPopoverRef(condition.id, element)"
              :visible="activeTreeId === condition.id"
              placement="bottom-start"
              :width="280"
              trigger="manual"
              popper-class="tree-select-popper"
            >
              <template #reference>
                <el-input
                  :ref="(element) => setCategoryInputRef(condition.id, element)"
                  :model-value="getCategorySearchValue(condition)"
                  clearable
                  placeholder="搜索并选择目录结构"
                  @focus="openCategorySearch(condition)"
                  @click="openCategorySearch(condition)"
                  @input="handleCategorySearch(condition, $event)"
                  @clear="clearCategory(condition)"
                />
              </template>
              <el-tree
                :ref="(element) => setCategoryTreeRef(condition.id, element)"
                v-loading="publishedTreeLoading"
                :data="publishedTree"
                :props="treeProps"
                node-key="categoryCode"
                default-expand-all
                highlight-current
                :filter-node-method="filterCategoryNode"
                @node-click="(data) => handleTreeNodeClick(data, condition)"
              >
                <template #default="{ data }">
                  <span>
                    <template
                      v-for="(part, index) in getHighlightedParts(
                        `${data.categoryName} (${data.categoryCode})`,
                        categorySearchKeywords[condition.id]
                      )"
                      :key="index"
                    >
                      <mark v-if="part.matched" class="search-highlight">{{ part.text }}</mark>
                      <span v-else>{{ part.text }}</span>
                    </template>
                  </span>
                </template>
              </el-tree>
            </el-popover>
            <el-select
              v-model="condition.field"
              filterable
              clearable
              :disabled="!condition.categoryCode"
              placeholder="请选择标签键"
              :filter-method="(keyword) => (tagSearchKeywords[condition.id] = keyword)"
              @visible-change="(opened) => !opened && (tagSearchKeywords[condition.id] = '')"
              @change="handleTagChange(condition)"
            >
              <el-option
                v-for="tag in getFilteredTagOptions(condition)"
                :key="tag.tagCode"
                :label="`${tag.tagName} (${tag.tagCode})`"
                :value="tag.tagCode"
              >
                <template
                  v-for="(part, index) in getHighlightedParts(
                    `${tag.tagName} (${tag.tagCode})`,
                    tagSearchKeywords[condition.id]
                  )"
                  :key="index"
                >
                  <mark v-if="part.matched" class="search-highlight">{{ part.text }}</mark>
                  <span v-else>{{ part.text }}</span>
                </template>
              </el-option>
            </el-select>
            <el-select
              v-model="condition.operator"
              :disabled="!condition.field || condition.valueType !== 'NUMBER'"
              placeholder="="
              class="operator-select"
              @change="resetConditionValue(condition)"
            >
              <el-option
                v-for="operator in getOperators(condition)"
                :key="operator.value"
                :label="operator.label"
                :value="operator.value"
              />
            </el-select>

            <template v-if="condition.operator !== 'EXISTS'">
              <el-select
                v-if="condition.valueOptions.length"
                :ref="(element) => setValueSelectRef(condition.id, element)"
                v-model="valueDraftSelections[condition.id]"
                multiple
                collapse-tags
                collapse-tags-tooltip
                filterable
                clearable
                :disabled="!condition.field"
                placeholder="请选择标签值"
                :filter-method="(keyword) => (valueSearchKeywords[condition.id] = keyword)"
                @visible-change="(opened) => handleValueSelectVisibleChange(condition, opened)"
              >
                <el-option
                  v-for="option in getFilteredValueOptions(condition)"
                  :key="option.value"
                  :label="option.label"
                  :value="option.value"
                >
                  <template
                    v-for="(part, index) in getHighlightedParts(
                      option.label,
                      valueSearchKeywords[condition.id]
                    )"
                    :key="index"
                  >
                    <mark v-if="part.matched" class="search-highlight">{{ part.text }}</mark>
                    <span v-else>{{ part.text }}</span>
                  </template>
                </el-option>
                <template #footer>
                  <div class="value-select-footer">
                    <el-button size="small" @click="cancelValueSelection(condition)">取消</el-button>
                    <el-button size="small" type="primary" @click="confirmValueSelection(condition)">确认</el-button>
                  </div>
                </template>
              </el-select>
              <div v-else-if="condition.operator === 'BETWEEN'" class="between-inputs">
                <el-input-number
                  :model-value="getRangeValue(condition, 0)"
                  controls-position="right"
                  placeholder="最小值"
                  @update:model-value="setRangeValue(condition, 0, $event)"
                />
                <span>至</span>
                <el-input-number
                  :model-value="getRangeValue(condition, 1)"
                  controls-position="right"
                  placeholder="最大值"
                  @update:model-value="setRangeValue(condition, 1, $event)"
                />
              </div>
              <el-input-number
                v-else-if="condition.valueType === 'NUMBER'"
                :model-value="getNumberValue(condition)"
                controls-position="right"
                :disabled="!condition.field"
                placeholder="请输入数值"
                class="value-input-number"
                @update:model-value="condition.value = $event"
              />
              <el-input
                v-else
                :model-value="getStringValue(condition)"
                :disabled="!condition.field"
                clearable
                placeholder="请选择标签值"
                @update:model-value="condition.value = $event"
              />
            </template>
            <div v-else class="exists-placeholder">无需填写值</div>
          </div>

          <el-button link type="primary" @click="addCondition(group)">
            <Icon icon="ep:plus" class="mr-4px" />添加条件
          </el-button>
        </div>
      </template>

      <div class="add-group-row">
        <span class="add-group-label">新增条件组关系：</span>
        <el-radio-group v-model="newGroupRelation">
          <el-radio value="AND">且</el-radio>
          <el-radio value="OR">或</el-radio>
        </el-radio-group>
      </div>
      <el-button class="add-group-button" plain type="primary" @click="addGroup">
        <Icon icon="ep:circle-plus" class="mr-4px" />添加条件组
      </el-button>
    </div>

    <template #footer>
      <el-button @click="clearGroups">清除</el-button>
      <el-button type="primary" @click="applyGroups">应用</el-button>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import AppDialog from '@/components/AppDialog/index.vue'
import { getMiningPublishedTagTree } from '@/api/data/mining/tag'
import type { ClipOperator } from '@/api/data/slice'
import type { CatalogCategory, CatalogTag } from '@/types/label/catalog'
import {
  cloneTagGroups,
  createTagCondition,
  createTagGroup,
  serializeTagGroups,
  type TagConditionDraft,
  type TagGroupDraft,
  type TagOptionDraft
} from '../tag-filter'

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
const publishedTree = ref<CatalogCategory[]>([])
const publishedTreeLoading = ref(false)
const categoryTreeRefs = new Map<
  string,
  { filter: (keyword: string) => void; setCurrentKey: (key: string) => void }
>()
const categoryPopoverRefs = new Map<string, { hide?: () => void }>()
const categoryInputRefs = new Map<string, { blur?: () => void }>()
const closingCategoryIds = new Set<string>()
const categorySearchKeywords = reactive<Record<string, string>>({})
const tagSearchKeywords = reactive<Record<string, string>>({})
const valueSearchKeywords = reactive<Record<string, string>>({})
const valueDraftSelections = reactive<Record<string, string[]>>({})
const valueSelectRefs = new Map<string, { blur?: () => void }>()
const confirmingValueIds = new Set<string>()

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value)
})

const treeProps = {
  label: 'categoryName',
  value: 'categoryCode',
  children: 'children'
}
const normalizePublishedTree = (nodes: CatalogCategory[] = []): CatalogCategory[] =>
  nodes.map((node) => ({
    ...node,
    children: Array.isArray(node.children) ? normalizePublishedTree(node.children) : []
  }))
const filterCategoryNode = (keyword: string, data: CatalogCategory) => {
  const value = keyword.trim().toLowerCase()
  return !value || `${data.categoryName} ${data.categoryCode}`.toLowerCase().includes(value)
}
const getHighlightedParts = (text: string, keyword = '') => {
  const value = keyword.trim()
  if (!value) return [{ text, matched: false }]
  const index = text.toLowerCase().indexOf(value.toLowerCase())
  if (index < 0) return [{ text, matched: false }]
  return [
    { text: text.slice(0, index), matched: false },
    { text: text.slice(index, index + value.length), matched: true },
    { text: text.slice(index + value.length), matched: false }
  ].filter((part) => part.text)
}
const includesKeyword = (text: string, keyword = '') =>
  !keyword.trim() || text.toLowerCase().includes(keyword.trim().toLowerCase())
const getFilteredTagOptions = (condition: TagConditionDraft) =>
  condition.tagOptions.filter((tag) =>
    includesKeyword(`${tag.tagName} ${tag.tagCode}`, tagSearchKeywords[condition.id])
  )
const getFilteredValueOptions = (condition: TagConditionDraft) =>
  condition.valueOptions.filter((option) =>
    includesKeyword(`${option.label} ${option.value}`, valueSearchKeywords[condition.id])
  )
const setCategoryTreeRef = (id: string, element: any) => {
  if (element) categoryTreeRefs.set(id, element)
  else categoryTreeRefs.delete(id)
}
const setCategoryPopoverRef = (id: string, element: any) => {
  if (element) categoryPopoverRefs.set(id, element)
  else categoryPopoverRefs.delete(id)
}
const setCategoryInputRef = (id: string, element: any) => {
  if (element) categoryInputRefs.set(id, element)
  else categoryInputRefs.delete(id)
}
const filterCategoryTree = (id: string, keyword: string) => categoryTreeRefs.get(id)?.filter(keyword)
const findCategory = (
  nodes: CatalogCategory[],
  categoryCode: string
): CatalogCategory | undefined => {
  for (const node of nodes) {
    if (node.categoryCode === categoryCode) return node
    const matched = findCategory(node.children || [], categoryCode)
    if (matched) return matched
  }
}
const syncConditionWithPublishedTree = (condition: TagConditionDraft) => {
  if (!condition.categoryCode) return
  const category = findCategory(publishedTree.value, condition.categoryCode)
  if (!category) return
  condition.categoryName = category.categoryName
  condition.tagOptions = (category.tags || []).map(toTagOption).filter((item) => item.tagCode)
  const selectedTag = condition.tagOptions.find((tag) => tag.tagCode === condition.field)
  if (!selectedTag) return
  condition.fieldName = selectedTag.tagName
  condition.tagPath = selectedTag.tagPath || condition.tagPath
  condition.valueType = selectedTag.valueType === 'NUMBER' ? 'NUMBER' : 'STRING'
  condition.valueOptions = selectedTag.valueOptions
  condition.valueUnit = selectedTag.valueUnit
}
const syncAllConditionsWithPublishedTree = () =>
  draftGroups.value.forEach((group) =>
    group.conditions.forEach(syncConditionWithPublishedTree)
  )
const getCategorySearchValue = (condition: TagConditionDraft) =>
  activeTreeId.value === condition.id
    ? (categorySearchKeywords[condition.id] ?? '')
    : condition.categoryName || condition.categoryCode
const openCategorySearch = (condition: TagConditionDraft) => {
  if (closingCategoryIds.has(condition.id)) return
  if (activeTreeId.value === condition.id) return
  syncConditionWithPublishedTree(condition)
  activeTreeId.value = condition.id
  const keyword = condition.categoryName || condition.categoryCode
  categorySearchKeywords[condition.id] = keyword
  nextTick(() => {
    filterCategoryTree(condition.id, keyword)
    if (condition.categoryCode) {
      categoryTreeRefs.get(condition.id)?.setCurrentKey(condition.categoryCode)
    }
  })
}
const handleCategorySearch = (condition: TagConditionDraft, keyword: string) => {
  activeTreeId.value = condition.id
  categorySearchKeywords[condition.id] = keyword
  nextTick(() => filterCategoryTree(condition.id, keyword))
}
const loadPublishedTree = async () => {
  if (publishedTree.value.length) {
    syncAllConditionsWithPublishedTree()
    return
  }
  publishedTreeLoading.value = true
  try {
    const data = await getMiningPublishedTagTree()
    publishedTree.value = normalizePublishedTree(data.tree)
    syncAllConditionsWithPublishedTree()
  } finally {
    publishedTreeLoading.value = false
  }
}

const normalizeValueOptions = (valueConfig: CatalogTag['valueConfig']) => {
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

const toTagOption = (tag: CatalogTag): TagOptionDraft => ({
  tagCode: tag.tagCode || '',
  tagName: tag.tagName || tag.tagCode || '-',
  tagPath: tag.tagPath,
  valueType: tag.valueType || 'ENUM',
  valueUnit: tag.valueUnit,
  valueOptions: normalizeValueOptions(tag.valueConfig)
})

const activeTreeId = ref<string | null>(null)

const clearCategory = (condition: TagConditionDraft) => {
  condition.categoryCode = ''
  condition.categoryName = ''
  categorySearchKeywords[condition.id] = ''
  activeTreeId.value = null
}

const handleTreeNodeClick = (
  data: CatalogCategory,
  condition: TagConditionDraft
) => {
  if (Array.isArray(data.children) && data.children.length > 0) {
    // 父节点：只展开不选中，下拉保持打开
    return
  }
  // 叶子节点：设置值并触发选中逻辑
  condition.categoryCode = data.categoryCode
  condition.categoryName = data.categoryName
  handleCategoryChange(condition, data)
  // 搜索态和已选值分离：选中后立即退出搜索态，输入框改为展示目录名称
  closingCategoryIds.add(condition.id)
  delete categorySearchKeywords[condition.id]
  categoryInputRefs.get(condition.id)?.blur?.()
  activeTreeId.value = null
  categoryPopoverRefs.get(condition.id)?.hide?.()
  nextTick(() => closingCategoryIds.delete(condition.id))
}

const handleCategoryChange = (condition: TagConditionDraft, category?: CatalogCategory) => {
  condition.field = ''
  condition.fieldName = ''
  condition.tagPath = ''
  condition.value = ''
  condition.tagOptions = []
  condition.valueOptions = []
  if (!condition.categoryCode) return
  condition.tagOptions = (category?.tags || []).map(toTagOption).filter((item) => item.tagCode)
}

const handleTagChange = (condition: TagConditionDraft) => {
  const tag = condition.tagOptions.find((item) => item.tagCode === condition.field)
  condition.fieldName = tag?.tagName || condition.field
  condition.tagPath = tag?.tagPath || condition.field
  condition.valueType = tag?.valueType === 'NUMBER' ? 'NUMBER' : 'STRING'
  condition.valueOptions = tag?.valueOptions || []
  condition.valueUnit = tag?.valueUnit
  condition.operator = 'EQ'
  condition.value = ''
  valueDraftSelections[condition.id] = []
}

const getCommittedValueSelection = (condition: TagConditionDraft) =>
  (Array.isArray(condition.value)
    ? condition.value
    : condition.operator === 'IN' && typeof condition.value === 'string'
      ? condition.value.split(',')
      : [condition.value])
    .filter((value) => value !== '' && value !== null && value !== undefined)
    .map((value) => String(value).trim())
const setValueSelectRef = (id: string, element: any) => {
  if (element) valueSelectRefs.set(id, element)
  else valueSelectRefs.delete(id)
}
const handleValueSelectVisibleChange = (condition: TagConditionDraft, opened: boolean) => {
  if (opened) {
    valueDraftSelections[condition.id] = getCommittedValueSelection(condition)
  } else if (!confirmingValueIds.has(condition.id)) {
    valueDraftSelections[condition.id] = getCommittedValueSelection(condition)
  }
  if (!opened) valueSearchKeywords[condition.id] = ''
}
const cancelValueSelection = (condition: TagConditionDraft) => {
  valueDraftSelections[condition.id] = getCommittedValueSelection(condition)
  valueSelectRefs.get(condition.id)?.blur?.()
}
const confirmValueSelection = (condition: TagConditionDraft) => {
  const values = [...(valueDraftSelections[condition.id] || [])]
  condition.value = values.length > 1 ? values : values[0] || ''
  condition.operator = values.length > 1 ? 'IN' : 'EQ'
  confirmingValueIds.add(condition.id)
  valueSelectRefs.get(condition.id)?.blur?.()
  nextTick(() => confirmingValueIds.delete(condition.id))
}

const enumOperators: Array<{ label: string; value: ClipOperator }> = [
  { label: '==', value: 'EQ' },
  { label: '或', value: 'IN' }
]
const numberOperators: Array<{ label: string; value: ClipOperator }> = [
  { label: '=', value: 'EQ' },
  { label: '>', value: 'GT' },
  { label: '<', value: 'LT' },
  { label: '≥', value: 'GTE' },
  { label: '≤', value: 'LTE' }
]
const getOperators = (condition: TagConditionDraft) =>
  condition.valueType === 'NUMBER' ? numberOperators : enumOperators

const resetConditionValue = (condition: TagConditionDraft) => {
  condition.value = condition.operator === 'BETWEEN' ? [undefined, undefined] : ''
}

const getRangeValue = (condition: TagConditionDraft, index: number) =>
  Array.isArray(condition.value) ? (condition.value[index] as number | undefined) : undefined
const getNumberValue = (condition: TagConditionDraft) =>
  typeof condition.value === 'number' ? condition.value : undefined
const getStringValue = (condition: TagConditionDraft) =>
  typeof condition.value === 'string' ? condition.value : ''
const setRangeValue = (condition: TagConditionDraft, index: number, value: number | undefined) => {
  const range = Array.isArray(condition.value) ? [...condition.value] : [undefined, undefined]
  range[index] = value
  condition.value = range
}

const addCondition = (group: TagGroupDraft) => group.conditions.push(createTagCondition())
const removeCondition = (groupIndex: number, conditionIndex: number) => {
  const group = draftGroups.value[groupIndex]
  group.conditions.splice(conditionIndex, 1)
  if (!group.conditions.length) draftGroups.value.splice(groupIndex, 1)
  if (!draftGroups.value.length) draftGroups.value = [createTagGroup()]
}
const newGroupRelation = ref<'AND' | 'OR'>('OR')
const addGroup = () => draftGroups.value.push(createTagGroup(newGroupRelation.value))
const toggleGroupRelation = (group: TagGroupDraft) => {
  group.relationToPrevious = group.relationToPrevious === 'AND' ? 'OR' : 'AND'
}
const clearGroups = () => {
  draftGroups.value = [createTagGroup()]
}
const applyGroups = () => {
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

watch(
  () => props.modelValue,
  (opened) => {
    if (opened) {
      draftGroups.value = props.groups.length ? cloneTagGroups(props.groups) : [createTagGroup()]
      Object.keys(categorySearchKeywords).forEach((key) => delete categorySearchKeywords[key])
      draftGroups.value.forEach((group) =>
        group.conditions.forEach((condition) => {
          categorySearchKeywords[condition.id] = condition.categoryName || condition.categoryCode
          valueDraftSelections[condition.id] = getCommittedValueSelection(condition)
        })
      )
      loadPublishedTree()
    } else {
      activeTreeId.value = null
      Object.keys(categorySearchKeywords).forEach((key) => delete categorySearchKeywords[key])
    }
  }
)
</script>

<style scoped>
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
}

.condition-row {
  display: grid;
  grid-template-columns: 28px 20px minmax(150px, 1.1fr) minmax(150px, 1fr) 92px minmax(170px, 1fr);
  gap: var(--app-space-8);
  align-items: center;
  margin-bottom: var(--app-space-10);
}

.when-text {
  color: var(--app-color-text-secondary);
  text-align: center;
}

.operator-select {
  width: 92px;
}

.between-inputs {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: var(--app-space-6);
}

.between-inputs :deep(.el-input-number),
.value-input-number {
  width: 100%;
}

.exists-placeholder {
  font-size: var(--app-font-size-sm);
  color: var(--app-color-text-tertiary);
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
  margin-top: var(--app-space-8);
  border-style: dashed;
}

.value-select-footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--app-space-8);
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

/* 树下拉面板内边距 */
:global(.tree-select-popper) {
  padding: var(--app-space-8);
  max-height: 300px;
  overflow: auto;
}

.search-highlight {
  color: var(--app-color-error);
  background: transparent;
}

/* 输入框只读但仍可点击 */
:deep(.el-input.is-readonly .el-input__inner) {
  cursor: pointer;
}

@media (width <= 1200px) {
  .condition-row {
    grid-template-columns: 28px 20px 1fr 1fr;
  }

  .condition-row > :nth-child(n + 5) {
    grid-column: span 2;
  }
}
</style>
