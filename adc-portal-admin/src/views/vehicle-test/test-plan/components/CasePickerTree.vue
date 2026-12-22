<template>
  <div class="case-picker" v-loading="loading">
    <div class="case-picker__toolbar">
      <el-input
        v-model="keyword"
        placeholder="搜索用例集 / 类别 / 用例编码或名称"
        clearable
        :prefix-icon="Search"
      />
      <span class="case-picker__count">已选 {{ selectedIds.length }} 条</span>
    </div>
    <el-scrollbar class="case-picker__body">
      <el-tree
        ref="treeRef"
        :data="treeData"
        node-key="key"
        show-checkbox
        default-expand-all
        :filter-node-method="filterNode"
        :props="{ label: 'label', children: 'children', disabled: 'disabled' }"
        @check="handleCheck"
      />
      <el-empty v-if="!loading && treeData.length === 0" description="暂无用例集" />
    </el-scrollbar>
  </div>
</template>

<script lang="ts" setup>
import { Search } from '@element-plus/icons-vue'
import * as CaseSetApi from '@/api/tc/set'
import { allPages } from '@/api/tc/allPages'
import * as CaseApi from '@/api/tc/case'

defineOptions({ name: 'CasePickerTree' })

interface PickerNode {
  key: string
  label: string
  kind: 'set' | 'cat' | 'case' | 'flat'
  children?: PickerNode[]
  disabled?: boolean
}

const props = defineProps<{ modelValue: number[]; disableDisabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: number[]] }>()

const loading = ref(false)
const keyword = ref('')
const treeData = ref<PickerNode[]>([])
const treeRef = ref<any>()

const selectedIds = computed(() => props.modelValue || [])

const caseNode = (leaf: CaseSetApi.CaseLeaf): PickerNode => ({
  key: `case-${leaf.id}`,
  label: `${leaf.caseCode} ${leaf.name}${leaf.enabled ? '' : '（停用）'}`,
  kind: 'case',
  // 新建计划不允许勾选停用用例；编辑已有计划时保留可勾选，避免保存丢失历史用例
  disabled: !!props.disableDisabled && !leaf.enabled
})

const categoryNode = (category: CaseSetApi.CategoryNode): PickerNode => ({
  key: `cat-${category.id}`,
  label: `${category.code} ${category.name}（${category.caseCount}）`,
  kind: 'cat',
  children: [
    ...(category.cases || []).map(caseNode),
    ...(category.children || []).map(categoryNode)
  ]
})

const countCaseLeaves = (nodes: PickerNode[]): number =>
  nodes.reduce(
    (total, node) =>
      total + (node.kind === 'case' ? 1 : countCaseLeaves(node.children || [])),
    0
  )

/** 集下扁平直挂（categoryId 为空）的用例不在树接口里，按用例集补齐 */
const loadFlatCases = async (setId: number): Promise<PickerNode[]> => {
  const rows = await allPages((pageNo) => CaseApi.getCasePage({ setId, pageNo, pageSize: 200 }))
  return rows
    .filter((item) => item.categoryId == null)
    .map((item) => caseNode({ ...item }))
}

const loadTree = async () => {
  loading.value = true
  try {
    const sets = await allPages((pageNo) => CaseSetApi.getCaseSetTree({ pageNo, pageSize: 200 }))
    const nodes = await Promise.all(
      sets.map(async (set) => {
        const children = (set.categories || []).map(categoryNode)
        if (set.caseCount > countCaseLeaves(children)) {
          const flatCases = await loadFlatCases(set.id)
          if (flatCases.length) {
            children.push({
              key: `flat-${set.id}`,
              label: `未分类用例（${flatCases.length}）`,
              kind: 'flat',
              children: flatCases
            })
          }
        }
        return {
          key: `set-${set.id}`,
          label: `${set.name}（${set.caseCount}）`,
          kind: 'set' as const,
          children
        }
      })
    )
    treeData.value = nodes
    await nextTick()
    syncChecked()
  } finally {
    loading.value = false
  }
}

const syncChecked = () => {
  if (!treeRef.value) return
  treeRef.value.setCheckedKeys(selectedIds.value.map((id) => `case-${id}`), false)
}

const handleCheck = () => {
  const checked = treeRef.value?.getCheckedKeys(false) || []
  const caseIds = checked
    .filter((key: string) => key.startsWith('case-'))
    .map((key: string) => Number(key.replace('case-', '')))
  const loaded = new Set<number>()
  const collect = (nodes: PickerNode[]) => nodes.forEach((node) => {
    if (node.kind === 'case') loaded.add(Number(node.key.slice(5)))
    collect(node.children || [])
  })
  collect(treeData.value)
  emit('update:modelValue', [...selectedIds.value.filter((id) => !loaded.has(id)), ...caseIds])
}

watch(keyword, (value) => treeRef.value?.filter(value))

const signature = (ids: number[]) => [...ids].sort((a, b) => a - b).join(',')

watch(
  () => props.modelValue,
  async () => {
    await nextTick()
    const current = (treeRef.value?.getCheckedKeys(false) || [])
      .filter((key: string) => key.startsWith('case-'))
      .map((key: string) => Number(key.replace('case-', '')))
    if (signature(current) !== signature(selectedIds.value)) syncChecked()
  }
)

const filterNode = (value: string, data: PickerNode) => {
  if (!value) return true
  return data.label.toLowerCase().includes(value.toLowerCase())
}

onMounted(loadTree)
defineExpose({ refresh: loadTree })
</script>

<style lang="scss" scoped>
.case-picker {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  min-height: 320px;
}

.case-picker__toolbar {
  display: flex;
  align-items: center;
  gap: var(--app-space-12);
}

.case-picker__count {
  flex-shrink: 0;
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
}

.case-picker__body {
  height: 340px;
  padding: var(--app-space-8);
  border: var(--app-border-width) solid var(--app-color-border);
  border-radius: var(--app-radius);
}
</style>