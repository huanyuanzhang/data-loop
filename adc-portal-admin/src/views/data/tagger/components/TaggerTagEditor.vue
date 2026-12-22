<template>
  <div class="tag-editor">
    <div v-for="(draft, index) in drafts" :key="index" class="tag-field">
      <div class="tag-field__row tag-field__row--base">
        <el-select
          :model-value="draft.c1Code"
          clearable
          placeholder="一级目录"
          @update:model-value="updateC1(index, $event)"
        >
          <el-option
            v-for="item in firstLevelCategories"
            :key="item.categoryCode"
            :label="item.categoryName"
            :value="item.categoryCode"
          />
        </el-select>
        <el-select
          :model-value="draft.c2Code"
          clearable
          :disabled="!draft.c1Code"
          :placeholder="draft.c1Code ? '二级目录' : '先选一级目录'"
          @update:model-value="updateC2(index, $event)"
        >
          <el-option
            v-for="item in childCategoriesOf(draft.c1Code)"
            :key="item.categoryCode"
            :label="item.categoryName"
            :value="item.categoryCode"
          />
        </el-select>
        <el-select
          :model-value="draft.tagCode"
          filterable
          clearable
          :disabled="!draft.c1Code"
          :placeholder="draft.c1Code ? '标签' : '先选一级目录'"
          @update:model-value="updateTag(index, $event)"
        >
          <el-option
            v-for="item in tagGroupsOf(draft).ungrouped"
            :key="item.tagCode"
            :label="`${item.tagName}（${item.tagCode}）`"
            :value="item.tagCode"
          />
          <el-option-group
            v-for="group in tagGroupsOf(draft).groups"
            :key="group.label"
            :label="group.label"
          >
            <el-option
              v-for="item in group.entries"
              :key="item.tagCode"
              :label="`${item.tagName}（${item.tagCode}）`"
              :value="item.tagCode"
            />
          </el-option-group>
        </el-select>
        <el-button link type="danger" @click="removeField(index)">
          <Icon icon="ep:minus" class="mr-4px" />删除
        </el-button>
      </div>

      <div v-if="draft.tagCode" class="tag-field__row tag-field__row--detail">
        <div class="tag-field__control tag-field__control--values">
          <span class="tag-field__label">标签值</span>
          <div v-if="draft.valueType === 'ENUM'" class="tag-value-picker">
            <div class="tag-value-picker__toolbar">
              <el-checkbox
                :model-value="isAllValuesSelected(draft)"
                :indeterminate="isValuesIndeterminate(draft)"
                :disabled="!enumValuesOf(draft).length"
                @change="toggleAllValues(index)"
              >全选（{{ draft.values.length }}/{{ enumValuesOf(draft).length }}）</el-checkbox>
              <div class="tag-value-picker__actions">
                <el-button
                  link
                  type="primary"
                  :disabled="!enumValuesOf(draft).length"
                  @click="invertValues(index)"
                >反选</el-button>
                <el-button link :disabled="!draft.values.length" @click="clearValues(index)"
                >清空</el-button>
              </div>
            </div>
            <el-checkbox-group
              v-if="enumValuesOf(draft).length"
              class="tag-value-picker__options"
              :model-value="draft.values"
              @update:model-value="updateValues(index, $event)"
            >
              <el-checkbox v-for="value in enumValuesOf(draft)" :key="value" :value="value"
              >{{ value }}</el-checkbox>
            </el-checkbox-group>
            <span v-else class="empty-hint">该标签没有可选值</span>
          </div>
          <span v-else class="empty-hint">{{ valuePlaceholder(draft) }}</span>
        </div>
        <div class="tag-field__control">
          <span class="tag-field__label">备注</span>
          <el-input
            :model-value="draft.remark"
            clearable
            placeholder="值口径 / 单位 / 算法窗口"
            @update:model-value="updateRemark(index, $event)"
          />
        </div>
      </div>
    </div>

    <div class="tag-editor__actions">
      <el-button link type="primary" @click="addField">
        <Icon icon="ep:plus" class="mr-4px" />添加标签
      </el-button>
    </div>

    <p class="dialog-note tag-editor__summary">{{ summaryText }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { TaggerTagVO } from '@/api/data/tagger'
import {
  childCategories,
  createEmptyTagDraft,
  expandTagDrafts,
  loadTagCatalog,
  tagEntriesUnder,
  type TagCatalog,
  type TagCatalogEntry,
  type TaggerTagDraft
} from '../composables/useTagCatalog'

defineOptions({ name: 'TaggerTagEditor' })

const props = withDefaults(
  defineProps<{
    modelValue: TaggerTagDraft[]
    // 详情页绑定标签时传入已有关联，用于预览「新增 / 跳过」行数
    existingItems?: TaggerTagVO[]
  }>(),
  { existingItems: () => [] }
)
const emit = defineEmits<{ 'update:modelValue': [value: TaggerTagDraft[]] }>()

const catalog = ref<TagCatalog>()

onMounted(async () => {
  try {
    catalog.value = await loadTagCatalog()
  } catch {
    // 请求层已统一提示，这里保持目录为空即可
  }
})

const drafts = computed(() => props.modelValue)
const firstLevelCategories = computed(() => catalog.value?.tree || [])
const childCategoriesOf = (c1Code?: string) => childCategories(catalog.value, c1Code)
const entryOf = (tagCode: string) => catalog.value?.byCode.get(tagCode)

const tagGroupsOf = (draft: TaggerTagDraft) => {
  const ungrouped: TagCatalogEntry[] = []
  const groups = new Map<string, TagCatalogEntry[]>()
  tagEntriesUnder(catalog.value, draft.c1Code, draft.c2Code).forEach((entry) => {
    const label = entry.categoryPathNames.slice(2).filter(Boolean).join(' / ')
    if (!label) {
      ungrouped.push(entry)
      return
    }
    const group = groups.get(label)
    if (group) group.push(entry)
    else groups.set(label, [entry])
  })
  return {
    ungrouped,
    groups: [...groups.entries()].map(([label, entries]) => ({ label, entries }))
  }
}

const patchDraft = (index: number, patch: Partial<TaggerTagDraft>) => {
  const next = [...drafts.value]
  next.splice(index, 1, { ...next[index], ...patch })
  emit('update:modelValue', next)
}

const updateC1 = (index: number, c1Code?: string) => {
  patchDraft(index, {
    c1Code: c1Code || '',
    c2Code: '',
    tagCode: '',
    tagName: '',
    categoryPath: '',
    valueType: '',
    values: []
  })
}

const updateC2 = (index: number, c2Code?: string) => {
  patchDraft(index, {
    c2Code: c2Code || '',
    tagCode: '',
    tagName: '',
    categoryPath: '',
    valueType: '',
    values: []
  })
}

const updateTag = (index: number, tagCode?: string) => {
  const entry = tagCode ? entryOf(tagCode) : undefined
  patchDraft(index, {
    tagCode: tagCode || '',
    tagName: entry?.tagName || '',
    categoryPath: entry?.categoryPath || '',
    valueType: entry?.valueType || '',
    values: entry ? (entry.valueType === 'ENUM' ? [] : ['']) : []
  })
}

const valuePlaceholder = (draft: TaggerTagDraft) =>
  `${draft.valueType || '非 ENUM'} 类型不枚举值，tag_value 存空串`

const enumValuesOf = (draft: TaggerTagDraft) => entryOf(draft.tagCode)?.enumValues || []

// 平铺复选框组的「全选 / 反选 / 清空」与全局 Select 工具条同一口径
const isAllValuesSelected = (draft: TaggerTagDraft) => {
  const all = enumValuesOf(draft)
  return all.length > 0 && all.every((value) => draft.values.includes(value))
}

const isValuesIndeterminate = (draft: TaggerTagDraft) =>
  draft.values.length > 0 && !isAllValuesSelected(draft)

const toggleAllValues = (index: number) => {
  const draft = drafts.value[index]
  if (!draft) return
  patchDraft(index, { values: isAllValuesSelected(draft) ? [] : [...enumValuesOf(draft)] })
}

const invertValues = (index: number) => {
  const draft = drafts.value[index]
  if (!draft) return
  patchDraft(index, {
    values: enumValuesOf(draft).filter((value) => !draft.values.includes(value))
  })
}

const clearValues = (index: number) => {
  patchDraft(index, { values: [] })
}

const updateValues = (index: number, values: Array<string | number | boolean>) => {
  patchDraft(index, { values: values.map((value) => String(value)) })
}

const updateRemark = (index: number, remark: string) => {
  patchDraft(index, { remark })
}

const addField = () => {
  emit('update:modelValue', [...drafts.value, createEmptyTagDraft()])
}

const removeField = (index: number) => {
  const next = [...drafts.value]
  next.splice(index, 1)
  emit('update:modelValue', next)
}

const plannedItems = computed(() => expandTagDrafts(drafts.value))
const filledDrafts = computed(() => drafts.value.filter((draft) => draft.tagCode))
const incompleteCount = computed(
  () =>
    drafts.value.filter((draft) => !draft.tagCode && (draft.c1Code || draft.c2Code)).length
)
const emptyEnumCount = computed(
  () => filledDrafts.value.filter((draft) => draft.valueType === 'ENUM' && !draft.values.length).length
)
const existingKeys = computed(
  () =>
    new Set(
      (props.existingItems || []).map((item) => `${item.tagCode}\u0000${item.tagValue ?? ''}`)
    )
)
const addedCount = computed(
  () =>
    plannedItems.value.filter(
      (item) => !existingKeys.value.has(`${item.tagCode}\u0000${item.tagValue}`)
    ).length
)
const skippedCount = computed(() => plannedItems.value.length - addedCount.value)
const summaryText = computed(() => {
  if (!drafts.value.length) return '还没有标签，点击「添加标签」开始。'
  if (!filledDrafts.value.length) return '还没有选择标签，选好目录和标签后会写入清单。'
  const parts = [`已添加 ${filledDrafts.value.length} 个标签，将写入 ${plannedItems.value.length} 行标签关联`]
  if (incompleteCount.value) parts.push(`${incompleteCount.value} 个字段未选标签，不会写入`)
  if (emptyEnumCount.value) parts.push(`${emptyEnumCount.value} 个 ENUM 标签还未选值，不会写入`)
  if (props.existingItems.length) {
    parts.push(`新增 ${addedCount.value} 行`)
    if (skippedCount.value) parts.push(`已存在自动跳过 ${skippedCount.value} 行`)
  }
  return `${parts.join('；')}。`
})
</script>

<style scoped lang="scss">
.tag-editor {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  width: 100%;
}

.tag-field {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  padding: var(--app-space-10) var(--app-space-12);
  background: var(--app-color-fill-quaternary);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
}

.tag-field__row {
  display: grid;
  align-items: center;
  gap: var(--app-space-8);
}

.tag-field__row--base {
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.6fr) auto;
}

.tag-field__row--detail {
  grid-template-columns: minmax(0, 1fr);
  gap: var(--app-space-8);
}

.tag-field__control {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr);
  align-items: center;
  gap: var(--app-space-8);
}

.tag-field__control--values {
  align-items: start;
}

.tag-field__control--values > .tag-field__label {
  padding-top: var(--app-space-2);
}

.tag-value-picker {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-6);
  min-height: var(--app-control-height);
}

.tag-value-picker__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-8);
  padding-bottom: var(--app-space-4);
  border-bottom: 1px solid var(--app-color-border-secondary);
}

.tag-value-picker__toolbar :deep(.el-checkbox) {
  height: 22px;
  margin-right: 0;
}

.tag-value-picker__actions {
  display: flex;
  align-items: center;
  gap: var(--app-space-4);
}

.tag-value-picker__options {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-4) var(--app-space-16);
}

.tag-value-picker__options :deep(.el-checkbox) {
  height: 22px;
  margin-right: 0;
}

.tag-field__label {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  line-height: 1.5;
  text-align: right;
  white-space: nowrap;
}

.tag-field :deep(.el-select),
.tag-field :deep(.el-input) {
  width: 100%;
}

.tag-editor__actions {
  display: flex;
  justify-content: flex-end;
}

.tag-editor__summary {
  margin: 0;
}

@media (max-width: 900px) {
  .tag-field__row--base,
  .tag-field__row--detail {
    grid-template-columns: 1fr;
  }

  .tag-field__control {
    grid-template-columns: 1fr;
  }

  .tag-field__label {
    text-align: left;
  }
}
</style>