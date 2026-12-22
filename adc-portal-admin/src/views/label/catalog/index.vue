<template>
  <div class="catalog-page">
    <ContentWrap class="stats-panel">
      <div class="stats-row">
        <div v-for="s in STATS_CONFIG" :key="s.key" class="stat-card">
          <div class="stat-icon" :style="{ background: s.bg, color: s.color }">
            <Icon :icon="s.icon" />
          </div>
          <div class="stat-body">
            <span class="stat-label">{{ s.label }}</span>
            <span class="stat-value">{{ stats[s.key] }}</span>
          </div>
        </div>
      </div>
    </ContentWrap>

    <ContentWrap
      title="目录管理"
      description="维护标签目录树与标签值配置，支持草稿 / 启用两种视图。"
    >
      <template #header>
        <div class="catalog-toolbar">
          <el-input
            v-model="keyword"
            class="catalog-toolbar__search"
            placeholder="搜索目录名 / 标签名 / tagCode / 值名"
            aria-label="搜索目录名、标签名、tagCode 或值名"
            clearable
            :prefix-icon="Search"
          />
          <el-radio-group :model-value="scope" @change="handleScopeChange">
            <el-radio-button value="CURRENT_CHANGE">草稿</el-radio-button>
            <el-radio-button value="ACTIVE">启用</el-radio-button>
          </el-radio-group>
          <el-tooltip content="刷新" placement="top">
            <el-button
              :icon="Refresh"
              :loading="loading"
              circle
              aria-label="刷新"
              @click="loadAll()"
            />
          </el-tooltip>
          <el-button v-if="editable" type="primary" :icon="Plus" @click="openCreateTopLevel">
            新增一级分类
          </el-button>
        </div>
      </template>

      <div v-loading="loading" class="catalog-tree">
        <template v-if="roots.length">
          <p
            v-if="searchState.active && !visibleRoots.length"
            class="catalog-empty-state"
          >
            没有找到匹配的标签或目录
          </p>

          <section
            v-for="root in visibleRoots"
            :key="root.categoryCode"
            class="catalog-section"
          >
            <header class="catalog-section__header">
              <button
                type="button"
                class="catalog-section__toggle"
                :aria-expanded="isExpanded(root.categoryCode)"
                :aria-label="`${isExpanded(root.categoryCode) ? '收起' : '展开'}一级分类 ${root.category.categoryName}`"
                @click="toggleCollapsed(root.categoryCode)"
              >
                <span class="catalog-section__symbol" aria-hidden="true">
                  {{ isExpanded(root.categoryCode) ? '▾' : '▸' }}
                </span>
                <span class="catalog-section__heading">
                  <span class="catalog-section__name" :title="root.category.categoryName">
                    {{ root.category.categoryName }}
                  </span>
                  <span class="catalog-section__count">{{ rootCountText(root) }}</span>
                </span>
              </button>
              <span v-if="editable" class="catalog-section__actions">
                <el-button link type="primary" size="small" @click="openCreateDirectory(root)">
                  新增目录
                </el-button>
                <el-button link type="primary" size="small" @click="openEditCategory(root)">
                  编辑
                </el-button>
                <el-button
                  link
                  :type="root.category.status === 1 ? 'danger' : 'primary'"
                  size="small"
                  @click="handleToggleStatus(root)"
                >
                  {{ root.category.status === 1 ? '下线' : '启用' }}
                </el-button>
                <el-button link type="danger" size="small" @click="handleDeleteCategory(root)">
                  删除
                </el-button>
              </span>
            </header>

            <div v-if="isExpanded(root.categoryCode)" class="catalog-section__body">
              <template v-if="root.children.length">
                <CatalogCategoryNode
                  v-for="child in visibleChildrenForRoot(root)"
                  :key="child.categoryCode"
                  :node="child"
                  :collapsed="collapsed"
                  :search="searchState"
                  :editable="editable"
                  :ancestor-matched="rootAncestorMatched(root)"
                  v-on="forwardNodeEvents"
                />
              </template>
              <template v-else>
                <CatalogTagRow
                  v-for="tag in visibleRootTags(root)"
                  :key="tag.key"
                  :tag="tag"
                  :editable="editable"
                  @edit="openEditTag"
                  @delete="handleDeleteTag"
                />
                <p v-if="!root.tags.length" class="catalog-empty-state catalog-empty-state--inline">
                  该分类下暂无目录
                </p>
              </template>
            </div>
          </section>
        </template>

        <p v-else-if="loadError" class="catalog-empty-state">
          目录数据加载失败，请点击刷新重试
        </p>
        <p v-else-if="!loading" class="catalog-empty-state">
          {{ editable ? '暂无目录，点击「新增一级分类」开始创建' : '暂无可查看的目录' }}
        </p>
      </div>
    </ContentWrap>

    <CategoryDialog
      :visible="categoryDialog.visible"
      :mode="categoryDialog.mode"
      :parent-code="categoryDialog.parentCode"
      :parent-name="categoryDialog.parentName"
      :category="categoryDialog.category"
      @submit="handleCategorySubmit"
      @close="categoryDialog.visible = false"
    />

    <TagDialog
      :visible="tagDialog.visible"
      :mode="tagDialog.mode"
      :category-code="tagDialog.categoryCode"
      :category-name="tagDialog.categoryName"
      :tag="tagDialog.tag"
      @submit="handleTagSubmit"
      @close="tagDialog.visible = false"
    />
  </div>
</template>

<script lang="ts" setup>
import { computed, onActivated, onMounted, reactive, ref } from 'vue'
import { Plus, Refresh, Search } from '@element-plus/icons-vue'
import { useMessage } from '@/hooks/web/useMessage'
import {
  deleteCategory,
  deleteTag,
  saveCategory,
  saveTag,
  updateCategoryStatus
} from '@/api/label/catalog'
import type {
  CatalogCategory,
  CatalogTag,
  CategorySaveReq,
  TagSaveReq,
  TagTreeScope
} from '@/types/label/catalog'
import CategoryDialog from './components/CategoryDialog.vue'
import TagDialog from './components/TagDialog.vue'
import CatalogCategoryNode from './components/CatalogCategoryNode.vue'
import CatalogTagRow from './components/CatalogTagRow.vue'
import {
  buildCatalogSearchState,
  countNodeTags,
  countNodeValues,
  findCatalogNode,
  useCatalogData
} from './composables/useCatalogData'
import type {
  CatalogNode,
  CatalogTagRow as CatalogTagRowModel
} from './composables/useCatalogData'

defineOptions({ name: 'CatalogPage' })

const STATS_CONFIG = [
  {
    key: 'topLevel',
    label: '一级分类数',
    icon: 'ep:folder-opened',
    color: 'var(--app-color-primary)',
    bg: 'var(--app-color-primary-bg)'
  },
  {
    key: 'categories',
    label: '目录总数',
    icon: 'ep:files',
    color: 'var(--app-color-primary)',
    bg: 'var(--app-color-fill-tertiary)'
  },
  {
    key: 'tags',
    label: '标签总数',
    icon: 'ep:collection-tag',
    color: 'var(--app-color-success)',
    bg: 'var(--app-color-success-bg)'
  },
  {
    key: 'values',
    label: '值总数',
    icon: 'ep:list',
    color: 'var(--app-color-warning)',
    bg: 'var(--app-color-warning-bg)'
  }
]

const message = useMessage()
const {
  roots,
  loading,
  editable,
  loadError,
  load,
  reloadCategoryBranch,
  reloadTagNode
} = useCatalogData()

const scope = ref<TagTreeScope>('ACTIVE')
const keyword = ref('')
const collapsed = ref<Set<string>>(new Set())

const categoryDialog = reactive({
  visible: false,
  mode: 'create' as 'create' | 'edit',
  parentCode: '',
  parentName: '',
  category: null as CatalogCategory | null
})

const tagDialog = reactive({
  visible: false,
  mode: 'create' as 'create' | 'edit',
  categoryCode: '',
  categoryName: '',
  tag: null as CatalogTag | null
})

const searchState = computed(() =>
  buildCatalogSearchState(roots.value, keyword.value)
)

const countNodeCategories = (node: CatalogNode): number =>
  1 +
  node.children.reduce(
    (total, child) => total + countNodeCategories(child),
    0
  )

const stats = computed(() => ({
  topLevel: roots.value.length,
  categories: roots.value.reduce(
    (total, root) => total + countNodeCategories(root),
    0
  ),
  tags: roots.value.reduce((total, root) => total + countNodeTags(root), 0),
  values: roots.value.reduce(
    (total, root) => total + countNodeValues(root),
    0
  )
}))

const visibleRoots = computed(() => {
  if (!searchState.value.active) return roots.value
  return roots.value.filter((root) =>
    searchState.value.categorySubtree.has(root.categoryCode)
  )
})

function rootCountText(root: CatalogNode): string {
  return `${countNodeTags(root)} 个标签 · ${countNodeValues(root)} 个值`
}

function rootAncestorMatched(root: CatalogNode): boolean {
  return (
    searchState.value.active &&
    searchState.value.categorySelf.has(root.categoryCode)
  )
}

function visibleChildrenForRoot(root: CatalogNode): CatalogNode[] {
  if (!searchState.value.active) return root.children
  return root.children.filter(
    (child) =>
      rootAncestorMatched(root) ||
      searchState.value.categorySubtree.has(child.categoryCode)
  )
}

function visibleRootTags(root: CatalogNode): CatalogTagRowModel[] {
  if (!searchState.value.active) return root.tags
  return root.tags.filter(
    (tag) =>
      rootAncestorMatched(root) || searchState.value.tagKeys.has(tag.key)
  )
}

function isExpanded(categoryCode: string): boolean {
  return searchState.value.active || !collapsed.value.has(categoryCode)
}

function toggleCollapsed(categoryCode: string) {
  // 搜索态强制展开祖先；此时不写入折叠集合，避免清空搜索后出现意外折叠。
  if (searchState.value.active) return
  const next = new Set(collapsed.value)
  if (next.has(categoryCode)) next.delete(categoryCode)
  else next.add(categoryCode)
  collapsed.value = next
}

function expandCategory(categoryCode: string) {
  if (!categoryCode || !collapsed.value.has(categoryCode)) return
  const next = new Set(collapsed.value)
  next.delete(categoryCode)
  collapsed.value = next
}

async function loadAll(silent = false) {
  try {
    await load(scope.value)
  } catch (error) {
    console.error('[CatalogPage] loadAll error:', error)
    if (!silent) message.error('目录数据加载失败')
  }
}

function handleScopeChange(next: string | number | boolean) {
  const value = next as TagTreeScope
  if (scope.value === value) return
  scope.value = value
  // 重新取数，但保留 collapsed / keyword，滚动位置由未清空的旧列表自然保持。
  void loadAll()
}

function openCreateTopLevel() {
  categoryDialog.mode = 'create'
  categoryDialog.parentCode = ''
  categoryDialog.parentName = ''
  categoryDialog.category = null
  categoryDialog.visible = true
}

function openCreateDirectory(node: CatalogNode) {
  categoryDialog.mode = 'create'
  categoryDialog.parentCode = node.categoryCode
  categoryDialog.parentName = node.category.categoryName
  categoryDialog.category = null
  categoryDialog.visible = true
}

function openEditCategory(node: CatalogNode) {
  categoryDialog.mode = 'edit'
  categoryDialog.parentCode = node.category.parentCategoryCode ?? ''
  categoryDialog.parentName = ''
  categoryDialog.category = node.category
  categoryDialog.visible = true
}

function openAddTag(node: CatalogNode) {
  tagDialog.mode = 'create'
  tagDialog.categoryCode = node.categoryCode
  tagDialog.categoryName = node.category.categoryName
  tagDialog.tag = null
  tagDialog.visible = true
}

function openEditTag(tag: CatalogTagRowModel) {
  const node = findCatalogNode(roots.value, tag.categoryCode)
  tagDialog.mode = 'edit'
  tagDialog.categoryCode = tag.categoryCode
  tagDialog.categoryName = node?.category.categoryName ?? ''
  tagDialog.tag = tag.source
  tagDialog.visible = true
}

async function handleCategorySubmit(data: CategorySaveReq, done: () => void) {
  let saved = false
  try {
    await saveCategory(data)
    saved = true
    message.success(data.saveMode === 'CREATE' ? '新增成功' : '编辑成功')
    categoryDialog.visible = false
    const targetCode = data.parentCategoryCode || ''
    if (data.saveMode === 'CREATE' && targetCode) {
      expandCategory(targetCode)
    }
  } catch (error) {
    console.error('[CatalogPage] handleCategorySubmit error:', error)
    message.error('目录保存失败')
  } finally {
    done()
  }
  if (!saved) return
  try {
    // 编辑只重载被编辑节点这一支；新增重载父分支；均不重建整页、不回到顶部。
    const targetCode =
      data.saveMode === 'UPDATE'
        ? data.categoryCode
        : data.parentCategoryCode || ''
    await reloadCategoryBranch(targetCode, scope.value)
  } catch (error) {
    console.error('[CatalogPage] reload category branch error:', error)
    message.error('目录已保存，但列表刷新失败')
  }
}

async function handleToggleStatus(node: CatalogNode) {
  const current = node.category
  const isCurrentlyActive = current.status === 1
  const nextStatus = isCurrentlyActive ? 2 : 1
  const actionText = isCurrentlyActive ? '下线' : '启用'
  try {
    await message.confirm(`确定${actionText}目录「${current.categoryName}」？`)
    await updateCategoryStatus(current.categoryCode, nextStatus)
    current.status = nextStatus
    message.success(`${actionText}成功`)
  } catch (error) {
    if (error !== 'cancel') {
      console.error('[CatalogPage] handleToggleStatus error:', error)
    }
  }
}

async function handleDeleteCategory(node: CatalogNode) {
  try {
    await message.delConfirm(
      `确定删除目录「${node.category.categoryName}」？删除后不可恢复。`
    )
  } catch (error) {
    if (error !== 'cancel') {
      console.error('[CatalogPage] handleDeleteCategory confirm error:', error)
    }
    return
  }
  try {
    await deleteCategory(node.categoryCode)
    message.success('删除成功')
  } catch (error) {
    console.error('[CatalogPage] handleDeleteCategory error:', error)
    return
  }
  try {
    await reloadCategoryBranch(
      node.category.parentCategoryCode || '',
      scope.value
    )
  } catch (error) {
    console.error('[CatalogPage] reload category branch error:', error)
    message.error('目录已删除，但列表刷新失败')
  }
}

async function handleTagSubmit(data: TagSaveReq) {
  try {
    await saveTag(data)
    message.success(data.saveMode === 'CREATE' ? '新增成功' : '编辑成功')
    tagDialog.visible = false
  } catch (error) {
    console.error('[CatalogPage] handleTagSubmit error:', error)
    message.error('标签保存失败')
    return
  }
  try {
    await reloadTagNode(data.categoryCode, scope.value)
  } catch (error) {
    console.error('[CatalogPage] reload tag node error:', error)
    message.error('标签已保存，但列表刷新失败')
  }
}

async function handleDeleteTag(tag: CatalogTagRowModel) {
  if (!tag.tagCode) {
    message.warning('标签编码为空，无法删除')
    return
  }
  try {
    await message.delConfirm(
      `确定删除标签「${tag.tagName}」？删除后不可恢复。`
    )
  } catch (error) {
    if (error !== 'cancel') {
      console.error('[CatalogPage] handleDeleteTag confirm error:', error)
    }
    return
  }
  try {
    await deleteTag(tag.tagCode)
    message.success('删除成功')
  } catch (error) {
    console.error('[CatalogPage] handleDeleteTag error:', error)
    return
  }
  try {
    await reloadTagNode(tag.categoryCode, scope.value)
  } catch (error) {
    console.error('[CatalogPage] reload tag node error:', error)
    message.error('标签已删除，但列表刷新失败')
  }
}

const forwardNodeEvents = {
  toggle: toggleCollapsed,
  'add-directory': openCreateDirectory,
  'add-tag': openAddTag,
  'edit-category': openEditCategory,
  'toggle-status': handleToggleStatus,
  'delete-category': handleDeleteCategory,
  'edit-tag': openEditTag,
  'delete-tag': handleDeleteTag
}

let firstActivated = true

onMounted(() => {
  void loadAll()
})

onActivated(() => {
  if (firstActivated) {
    firstActivated = false
    return
  }
  // 页签切回时静默刷新，折叠集合与滚动位置保持不变。
  void loadAll(true)
})
</script>

<style scoped lang="scss">
.catalog-page {
  /* 浅色值来自 docs/features/label-catalog/preview-flat-tree.html；暗色在下方统一覆盖为系统 token。 */
  --catalog-text: #1f2328;
  --catalog-text-secondary: #656d76;
  --catalog-text-tertiary: #8b949e;
  --catalog-accent: #0b5cad;
  --catalog-line: #eaeef2;
  --catalog-chip-border: #d0d7de;
  --catalog-chip-bg: var(--app-color-fill-secondary);

  display: flex;
  flex-direction: column;
  min-width: 0;
}

.stats-panel {
  margin-bottom: var(--app-space-12);
}

.stats-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--app-space-12);
}

.stat-card {
  display: flex;
  align-items: center;
  gap: var(--app-space-12);
  padding: var(--app-space-12) var(--app-space-16);
  background: var(--app-color-fill-alter);
  border: 1px solid var(--app-color-border-secondary);
  border-radius: var(--app-radius);
}

.stat-icon {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  font-size: var(--app-font-size-xl);
  border-radius: var(--app-radius);
}

.stat-body {
  display: flex;
  flex-direction: column;
  gap: var(--app-space-2);
  min-width: 0;
}

.stat-label {
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
}

.stat-value {
  color: var(--app-color-text);
  font-size: var(--app-font-size-heading-3);
  line-height: 1.2;
  font-weight: var(--app-font-weight-strong);
  font-variant-numeric: tabular-nums;
}

.catalog-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--app-space-8);
  align-items: center;
}

.catalog-toolbar__search {
  width: 280px;
  max-width: 100%;
}

.catalog-tree {
  min-width: 0;
  min-height: 120px;
}

.catalog-section {
  /* 一级分类独立成卡：白底 + 1px 边框 + 12px 圆角，子元素全部收在卡片内 */
  min-width: 0;
  overflow: hidden;
  background: var(--app-color-bg-container);
  border: var(--app-border-width) solid var(--app-color-border-secondary);
  border-radius: var(--app-radius-surface);

  /* 卡片之间只留 12px 间距，不再画分区 border-top 分隔线 */
  & + & {
    margin-top: var(--app-space-12);
  }

  &__header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--app-space-8);
    min-width: 0;
    /* 稿：details.l1>summary padding 11px 14px、font-weight 700、font-size 15px，浅灰实色底 */
    padding: 11px 14px;
    font-size: 15px;
    font-weight: 700;
    line-height: 1.65;
    background: var(--app-color-fill-secondary);
    border-radius: calc(var(--app-radius-surface) - var(--app-border-width))
      calc(var(--app-radius-surface) - var(--app-border-width)) 0 0;
  }

  &__toggle {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: var(--app-space-8);
    min-width: 0;
    padding: 0;
    color: var(--app-color-text);
    font: inherit;
    text-align: left;
    cursor: pointer;
    background: transparent;
    border: 0;
    border-radius: var(--app-radius);

    &:focus-visible {
      outline: 2px solid var(--app-color-primary);
      outline-offset: 2px;
    }
  }

  &__symbol {
    flex: none;
    /* 一级分类用小三角：收起 ▸、展开 ▾，12px 三级文字色，与目录行线形符号区分 */
    color: var(--app-color-text-tertiary);
    font-size: 12px;
    line-height: 1;
    text-align: center;
  }

  &__heading {
    display: inline-flex;
    flex: 1 1 auto;
    align-items: baseline;
    min-width: 0;
  }

  &__name {
    min-width: 0;
    overflow: hidden;
    /* 稿：details.l1>summary font-weight 700、font-size 15px，正文色 #1f2328 */
    color: var(--catalog-text);
    font-size: 15px;
    line-height: 1.65;
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &__count {
    flex: none;
    /* 稿：details.l1>summary .cnt font-weight 400、font-size 12px、#656d76、margin-left 9px */
    margin-left: 9px;
    color: var(--catalog-text-secondary);
    font-size: 12px;
    line-height: 1.65;
    font-weight: 400;
    white-space: nowrap;
  }

  &__actions {
    display: inline-flex;
    flex-wrap: wrap;
    gap: var(--app-space-4);
    align-items: center;
    margin-left: auto;

    :deep(.el-button + .el-button) {
      margin-left: 0;
    }
  }

  &__body {
    /* 卡片体：4px 14px 13px，目录树与标签行都在卡片内 */
    padding: var(--app-space-4) calc(var(--app-space-16) - 2px)
      calc(var(--app-space-12) + 1px);
  }
}

.catalog-empty-state {
  margin: 0;
  padding: var(--app-space-24);
  color: var(--app-color-text-secondary);
  font-size: var(--app-font-size-description);
  line-height: var(--app-line-height-description);
  text-align: center;

  &--inline {
    padding: var(--app-space-6) 0;
    text-align: left;
  }
}

@media (max-width: 1200px) {
  .stats-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 768px) {
  .stats-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .catalog-toolbar__search {
    width: 100%;
  }
}
</style>

<style lang="scss">
/* 暗色统一走系统 token；变量随 .catalog-page 继承到目录树与标签行子组件。 */
html.dark .catalog-page {
  --catalog-text: var(--app-color-text);
  --catalog-text-secondary: var(--app-color-text-secondary);
  --catalog-text-tertiary: var(--app-color-text-tertiary);
  --catalog-accent: var(--app-color-primary);
  --catalog-line: var(--app-color-border-secondary);
  --catalog-chip-border: var(--app-color-border-secondary);
  --catalog-chip-bg: var(--app-color-fill-secondary);
}
</style>
