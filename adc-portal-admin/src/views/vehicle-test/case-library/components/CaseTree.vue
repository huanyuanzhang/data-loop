<template>
  <div class="case-tree">
    <div class="case-tree__head">
      <span class="case-tree__title">用例集</span>
      <el-button link type="primary" @click="emit('manage')">管理</el-button>
    </div>
    <el-input
      v-model="keyword"
      placeholder="搜索用例集 / 用例"
      clearable
      @input="handleKeywordInput"
    />
    <el-scrollbar ref="scrollbarRef" class="case-tree__body" :always="treeOverflow">
      <div class="case-tree__all" :class="{ 'is-active': !selectedKey }" @click="selectAll">
        全部用例
      </div>
      <el-tree
        ref="treeRef"
        v-loading="loading"
        :data="treeData"
        node-key="key"
        :props="{ label: 'label', children: 'children' }"
        highlight-current
        :expand-on-click-node="false"
        @node-click="handleNodeClick"
      >
        <template #default="{ data }">
          <span class="tree-node" :class="{ 'is-case': data.kind === 'case' }">
            <span class="tree-node__label" :title="data.label">{{ data.label }}</span>
            <el-dropdown
              v-if="data.kind === 'set'"
              trigger="click"
              @command="(command: string) => handleSetCommand(command, data)"
              @click.stop
            >
              <span class="tree-node__more" @click.stop>···</span>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item v-hasPermi="['tc:set:update']" command="rename">重命名</el-dropdown-item>
                  <el-dropdown-item v-hasPermi="['tc:set:delete']" command="delete" :disabled="(data.caseCount || 0) > 0">
                    删除用例集
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </span>
        </template>
      </el-tree>
      <el-empty v-if="!loading && treeData.length === 0" description="暂无用例集" />
    </el-scrollbar>
  </div>
</template>

<script lang="ts" setup>
import { ElMessageBox } from 'element-plus'
import * as CaseSetApi from '@/api/tc/set'
import { allPages } from '@/api/tc/allPages'
import * as CaseApi from '@/api/tc/case'

defineOptions({ name: 'CaseLibraryTree' })

interface TreeNode {
  key: string
  label: string
  kind: 'set' | 'cat' | 'case'
  setId: number
  categoryId: number | null
  caseId?: number
  caseCount?: number
  children?: TreeNode[]
}

const emit = defineEmits<{
  select: [payload: { setId?: number; categoryId?: number; categoryIds?: number[]; label: string }]
  manage: []
  case: [id: number]
  changed: []
}>()

const message = useMessage()
const loading = ref(false)
const keyword = ref('')
const treeData = ref<TreeNode[]>([])
const treeRef = ref<any>()
const selectedKey = ref('')
/** 树内容超出可视高度时让纵向滚动条常显，未超出时不留空轨道 */
const scrollbarRef = ref<{ wrapRef?: HTMLElement }>()
const treeOverflow = ref(false)

const syncOverflow = () => {
  const wrap = scrollbarRef.value?.wrapRef
  if (!wrap) return
  treeOverflow.value = wrap.scrollHeight - wrap.clientHeight > 1
}

/**
 * 内容或容器任一高度变化都重新判断：节点展开/收起、搜索结果变化改的是内容高度，
 * 窗口缩放、面板宽度变化改的是容器高度，只观察容器会漏掉前者。
 */
const setupOverflowObserver = () => {
  if (typeof ResizeObserver === 'undefined') return
  const wrap = scrollbarRef.value?.wrapRef
  if (!wrap) return
  overflowObserver?.disconnect()
  overflowObserver = new ResizeObserver(() => syncOverflow())
  overflowObserver.observe(wrap)
  const content = wrap.firstElementChild
  if (content) overflowObserver.observe(content)
  syncOverflow()
}

let searchTimer: ReturnType<typeof setTimeout> | undefined
let overflowObserver: ResizeObserver | undefined

const caseNode = (leaf: CaseSetApi.CaseLeaf): TreeNode => ({
  key: `case-${leaf.id}`,
  label: `${leaf.caseCode} ${leaf.name}${leaf.enabled ? '' : '（停用）'}`,
  kind: 'case',
  setId: 0,
  categoryId: null,
  caseId: leaf.id
})

const categoryNode = (setId: number, category: CaseSetApi.CategoryNode): TreeNode => ({
  key: `cat-${category.id}`,
  label: `${category.code} ${category.name}（${category.caseCount}）`,
  kind: 'cat',
  setId,
  categoryId: category.id,
  children: [
    ...(category.cases || []).map((leaf) => ({ ...caseNode(leaf), setId, categoryId: category.id })),
    ...(category.children || []).map((child) => categoryNode(setId, child))
  ]
})

const countCaseLeaves = (nodes: TreeNode[]): number =>
  nodes.reduce(
    (total, node) => total + (node.kind === 'case' ? 1 : countCaseLeaves(node.children || [])),
    0
  )

/** 收集某个集下所有类别 id（含子类别），用于判断用例的类别归属是否有效 */
const collectTreeCategoryIds = (nodes: TreeNode[]): Set<number> => {
  const ids = new Set<number>()
  const walk = (items: TreeNode[]) => {
    items.forEach((item) => {
      if (item.kind === 'cat' && item.categoryId != null) ids.add(item.categoryId)
      if (item.children?.length) walk(item.children)
    })
  }
  walk(nodes)
  return ids
}

/**
 * 集下「没有有效类别归属」的用例不在树接口里，按用例集补齐。
 *
 * 不能只认 `categoryId == null`：历史数据里有用例的 setId 指向本集、categoryId 却指向
 * 别的集（跨集移动只改了 setId），这些用例既不会出现在本集任何类别下，也不会被当成扁平
 * 用例，于是树的子节点数比徽标的 caseCount 少。这里把「类别不属于本集」也视为未归类。
 */
const loadFlatCases = async (setId: number, knownCategoryIds: Set<number>): Promise<TreeNode[]> => {
  const rows = await allPages((pageNo) => CaseApi.getCasePage({ setId, pageNo, pageSize: 200 }))
  return rows
    .filter((item) => item.categoryId == null || !knownCategoryIds.has(item.categoryId))
    .map((item) => ({ ...caseNode({ ...item }), setId, categoryId: null }))
}

let treeRequest = 0
const loadTree = async () => {
  const request = ++treeRequest
  const search = keyword.value || undefined
  loading.value = true
  try {
    const sets = await allPages((pageNo) => CaseSetApi.getCaseSetTree({
      keyword: search,
      pageNo,
      pageSize: 200
    }))
    const nodes = await Promise.all(
      sets.map(async (set) => {
        const children = (set.categories || []).map((category) => categoryNode(set.id, category))
        if (set.caseCount > countCaseLeaves(children)) {
          const flatCases = await loadFlatCases(set.id, collectTreeCategoryIds(children))
          children.push(...flatCases)
        }
        return {
          key: `set-${set.id}`,
          label: `${set.name}（${set.caseCount}）`,
          kind: 'set' as const,
          setId: set.id,
          categoryId: null,
          caseCount: set.caseCount,
          children
        }
      })
    )
    if (request === treeRequest) {
      treeData.value = nodes
      await nextTick()
      syncOverflow()
    }
  } finally {
    if (request === treeRequest) loading.value = false
  }
}

const selectAll = () => {
  selectedKey.value = ''
  treeRef.value?.setCurrentKey(null)
  emit('select', { setId: undefined, categoryId: undefined, categoryIds: undefined, label: '全部用例' })
}

/** 类别节点自身 + 全部子类别 id：后端只支持精确 categoryId，子树过滤由页面侧完成 */
const collectCategoryIds = (node: TreeNode): number[] => {
  const ids: number[] = []
  const walk = (item: TreeNode) => {
    if (item.kind === 'cat' && item.categoryId != null) ids.push(item.categoryId)
    item.children?.forEach(walk)
  }
  walk(node)
  return ids
}

const handleNodeClick = (node: TreeNode) => {
  if (node.kind === 'case' && node.caseId) {
    emit('case', node.caseId)
    return
  }
  selectedKey.value = node.key
  emit('select', {
    setId: node.setId,
    categoryId: node.categoryId || undefined,
    categoryIds: node.kind === 'cat' ? collectCategoryIds(node) : undefined,
    label: node.label
  })
}

const handleSetCommand = async (command: string, node: TreeNode) => {
  if (command === 'rename') {
    try {
      const { value } = await ElMessageBox.prompt('请输入新的用例集名称', '重命名用例集', {
        inputValue: node.label.replace(/（\d+）$/, ''),
        inputValidator: (val: string) => (val?.trim() ? true : '名称不能为空'),
        confirmButtonText: '保存',
        cancelButtonText: '取消'
      })
      await CaseSetApi.updateCaseSet(node.setId, { name: value.trim() })
      message.success('保存成功')
      await loadTree()
      emit('changed')
    } catch {}
    return
  }
  try {
    await message.delConfirm(`确认删除用例集「${node.label.replace(/（\d+）$/, '')}」吗？`)
    await CaseSetApi.deleteCaseSet(node.setId)
    message.success('删除成功')
    await loadTree()
    emit('changed')
  } catch {}
}

const handleKeywordInput = () => {
  treeRequest++
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    loadTree().then(() => {
      if (selectedKey.value) treeRef.value?.setCurrentKey(selectedKey.value)
    })
  }, 300)
}

onMounted(async () => {
  loadTree()
  await nextTick()
  setupOverflowObserver()
})
onBeforeUnmount(() => {
  clearTimeout(searchTimer)
  overflowObserver?.disconnect()
})

defineExpose({ refresh: loadTree, reset: selectAll })
</script>

<style lang="scss" scoped>
.case-tree {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-8);
  height: 100%;
  min-height: 0;
}

.case-tree__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.case-tree__title {
  color: var(--app-color-text);
  font-size: var(--app-font-size);
  font-weight: 600;
}

.case-tree__body {
  flex: 1;
  min-height: 0;

  /* 标签已省略号截断，横向滚动条只会盖住最后一行，直接不显示 */
  :deep(.el-scrollbar__bar.is-horizontal) {
    display: none;
  }
}

.case-tree__all {
  padding: var(--app-space-6) var(--app-space-8);
  margin-bottom: var(--app-space-4);
  color: var(--app-color-text-secondary);
  border-radius: var(--app-radius);
  cursor: pointer;

  &:hover {
    background: var(--app-color-fill-quaternary);
  }

  &.is-active {
    color: var(--app-color-primary);
    font-weight: 600;
    background: var(--app-color-fill-tertiary);
  }
}

.tree-node {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--app-space-8);
  width: 100%;
  padding-right: var(--app-space-4);
}

.tree-node__label {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-node__more {
  flex-shrink: 0;
  padding: 0 var(--app-space-4);
  color: var(--app-color-text-secondary);
  cursor: pointer;
  opacity: 0;
}

.tree-node:hover .tree-node__more {
  opacity: 1;
}

.tree-node.is-case .tree-node__label {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-sm);
}
</style>