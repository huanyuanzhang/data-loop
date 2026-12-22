# 目录管理 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现标签管理模块的"目录管理"页面，包含目录树、目录详情、标签列表及完整 CRUD

**Architecture:** 两栏布局（左树右详情），5 个独立子组件 + mock API 层（内存数据）。目录树 `el-tree` + 搜索过滤，右栏展示目录详情 `el-descriptions` + 标签列表 `el-table`

**Tech Stack:** Vue 3.5 + TypeScript 6 + Element Plus 2.13 + UnoCSS + `src/api/label/request.ts`

## Global Constraints

- 不使用分号
- 单引号
- 缩进 2 空格
- 行宽 100
- 尾逗号 none
- 字段直接写中文，不使用 i18n
- 避免在 .vue 文件中添加多余的注释
- 所有组件覆盖 loading / normal / empty 三态
- 操作按钮统一使用图标 + tooltip 风格
- API 层使用 `src/api/label/request.ts` 的自定义 request 实例（但当前返回 mock）
- 数据模型用 TypeScript interface，预留扩展口子

---

### Task 1: 类型定义 — `src/types/label/catalog.d.ts`

**Files:**
- Create: `src/types/label/catalog.d.ts`

**Interfaces:**
- Produces: `CatalogCategory`, `CatalogTag`, `ValueType`, `CategoryCreateReq`, `CategoryUpdateReq`, `TagCreateReq`, `TagUpdateReq`

- [ ] **Step 1: 创建类型定义文件**

```typescript
export interface CatalogCategory {
  id: number
  parentId: number
  categoryCode: string
  categoryName: string
  level: number
  sortOrder: number
  status: 1 | 2
  description: string
  categoryPath: string
  children?: CatalogCategory[]
}

export type ValueType = 'ENUM' | 'NUMBER' | 'STRING' | 'BOOL' | 'JSON'

export interface CatalogTag {
  id: number
  tagCode: string
  tagName: string
  categoryCode: string
  valueType: ValueType
  valueUnit?: string
  status: 1 | 2
  enumValues?: string[]
}

export interface CategoryCreateReq {
  parentId: number
  categoryName: string
  sortOrder: number
  description?: string
}

export interface CategoryUpdateReq {
  id: number
  categoryName: string
  sortOrder: number
  description?: string
}

export interface TagCreateReq {
  categoryCode: string
  tagName: string
  tagCode: string
  valueType: ValueType
  valueUnit?: string
  enumValues?: string[]
}

export interface TagUpdateReq extends TagCreateReq {
  id: number
}
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
预期: 通过（新文件未引用，应安静通过）

---

### Task 2: API 层 — `src/api/label/catalog.ts`

**Files:**
- Create: `src/api/label/catalog.ts`

**Interfaces:**
- Consumes: `CatalogCategory`, `CatalogTag`, `CategoryCreateReq`, `CategoryUpdateReq`, `TagCreateReq`, `TagUpdateReq` from `@/types/label/catalog`
- Produces: `getCategoryTree()`, `createCategory()`, `updateCategory()`, `deleteCategory()`, `toggleCategoryStatus()`, `getTagsByCategory()`, `createTag()`, `updateTag()`, `deleteTag()`

- [ ] **Step 1: 创建 API 文件**

```typescript
import request from './request'
import type {
  CatalogCategory,
  CatalogTag,
  CategoryCreateReq,
  CategoryUpdateReq,
  TagCreateReq,
  TagUpdateReq
} from '@/types/label/catalog'

// ── Mock 数据 ──

let nextCategoryId = 100
const mockCategories: CatalogCategory[] = [
  { id: 1, parentId: 0, categoryCode: 'cat_road', categoryName: '基础道路网', level: 1, sortOrder: 1, status: 1, description: '道路基础属性分类', categoryPath: '/基础道路网', children: [
    { id: 11, parentId: 1, categoryCode: 'road_struct', categoryName: '道路结构', level: 2, sortOrder: 1, status: 1, description: '道路物理结构', categoryPath: '/基础道路网/道路结构' },
    { id: 12, parentId: 1, categoryCode: 'road_sign', categoryName: '道路标志', level: 2, sortOrder: 2, status: 1, description: '道路标志标线', categoryPath: '/基础道路网/道路标志' },
    { id: 13, parentId: 1, categoryCode: 'road_surface', categoryName: '路面状况', level: 2, sortOrder: 3, status: 2, description: '路面质量与状况', categoryPath: '/基础道路网/路面状况' }
  ]},
  { id: 2, parentId: 0, categoryCode: 'cat_roadside', categoryName: '路侧结构', level: 1, sortOrder: 2, status: 1, description: '路侧设施与结构物', categoryPath: '/路侧结构', children: [
    { id: 21, parentId: 2, categoryCode: 'roadside_unit', categoryName: '路侧单元', level: 2, sortOrder: 1, status: 1, description: '路侧设备单元', categoryPath: '/路侧结构/路侧单元' }
  ]},
  { id: 3, parentId: 0, categoryCode: 'cat_participant', categoryName: '交通参与者', level: 1, sortOrder: 3, status: 1, description: '道路上各类交通参与者', categoryPath: '/交通参与者' },
  { id: 4, parentId: 0, categoryCode: 'cat_ego', categoryName: '自车状态', level: 1, sortOrder: 4, status: 1, description: '自车的运行状态信息', categoryPath: '/自车状态' },
  { id: 5, parentId: 0, categoryCode: 'cat_env', categoryName: '环境条件', level: 1, sortOrder: 5, status: 2, description: '外部环境条件', categoryPath: '/环境条件' },
  { id: 6, parentId: 0, categoryCode: 'cat_digital', categoryName: '数字信息', level: 1, sortOrder: 6, status: 1, description: '数字地图与定位信息', categoryPath: '/数字信息' },
  { id: 7, parentId: 0, categoryCode: 'cat_cabin', categoryName: '驾乘状态', level: 1, sortOrder: 7, status: 1, description: '驾驶员与乘员状态', categoryPath: '/驾乘状态' },
  { id: 8, parentId: 0, categoryCode: 'cat_corner', categoryName: '难例', level: 1, sortOrder: 8, status: 1, description: '长尾难例场景', categoryPath: '/难例' },
  { id: 9, parentId: 0, categoryCode: 'cat_issue', categoryName: '问题', level: 1, sortOrder: 9, status: 1, description: '已知问题记录', categoryPath: '/问题' }
]

let nextTagId = 100
const mockTags: CatalogTag[] = [
  { id: 1, tagCode: 'road_type', tagName: '道路类型', categoryCode: 'cat_road', valueType: 'ENUM', status: 1, enumValues: ['高速公路', '城市道路', '乡村道路', '隧道'] },
  { id: 2, tagCode: 'lane_count', tagName: '车道数', categoryCode: 'cat_road', valueType: 'NUMBER', status: 1, valueUnit: '条' },
  { id: 3, tagCode: 'speed_limit', tagName: '限速值', categoryCode: 'cat_road', valueType: 'NUMBER', status: 1, valueUnit: 'km/h' },
  { id: 4, tagCode: 'has_median', tagName: '有中央隔离带', categoryCode: 'road_struct', valueType: 'BOOL', status: 1 },
  { id: 5, tagCode: 'road_width', tagName: '路面宽度', categoryCode: 'road_struct', valueType: 'NUMBER', status: 1, valueUnit: 'm' },
  { id: 6, tagCode: 'sign_type', tagName: '标志类型', categoryCode: 'road_sign', valueType: 'ENUM', status: 1, enumValues: ['警告', '禁令', '指示', '指路'] },
  { id: 7, tagCode: 'surface_condition', tagName: '路面状况', categoryCode: 'road_surface', valueType: 'ENUM', status: 1, enumValues: ['干燥', '潮湿', '积雪', '结冰'] },
  { id: 8, tagCode: 'unit_type', tagName: '单元类型', categoryCode: 'roadside_unit', valueType: 'ENUM', status: 1, enumValues: ['RSU', '摄像头', '雷达', '信号灯'] },
  { id: 9, tagCode: 'participant_type', tagName: '参与者类型', categoryCode: 'cat_participant', valueType: 'ENUM', status: 1, enumValues: ['行人', '自行车', '汽车', '卡车', '公交车'] },
  { id: 10, tagCode: 'speed', tagName: '自车速度', categoryCode: 'cat_ego', valueType: 'NUMBER', status: 1, valueUnit: 'km/h' }
]

function delay(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 200))
}

function cloneTree(nodes: CatalogCategory[]): CatalogCategory[] {
  return JSON.parse(JSON.stringify(nodes))
}

function findNode(nodes: CatalogCategory[], id: number): CatalogCategory | null {
  for (const n of nodes) {
    if (n.id === id) return n
    if (n.children) {
      const found = findNode(n.children, id)
      if (found) return found
    }
  }
  return null
}

function removeNode(nodes: CatalogCategory[], id: number): boolean {
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].id === id) {
      nodes.splice(i, 1)
      return true
    }
    if (nodes[i].children && removeNode(nodes[i].children!, id)) return true
  }
  return false
}

// ── API ──

export async function getCategoryTree(): Promise<CatalogCategory[]> {
  // 后续替换为: return request.get({ url: '/label/category/tree' })
  await delay()
  return cloneTree(mockCategories)
}

export async function createCategory(data: CategoryCreateReq): Promise<void> {
  // 后续替换为: return request.post({ url: '/label/category', data })
  await delay()
  const parent = data.parentId === 0 ? null : findNode(mockCategories, data.parentId)
  const newCategory: CatalogCategory = {
    id: ++nextCategoryId,
    parentId: data.parentId,
    categoryCode: '',
    categoryName: data.categoryName,
    level: parent ? parent.level + 1 : 1,
    sortOrder: data.sortOrder,
    status: 1,
    description: data.description || '',
    categoryPath: parent ? `${parent.categoryPath}/${data.categoryName}` : `/${data.categoryName}`
  }
  if (parent) {
    if (!parent.children) parent.children = []
    parent.children.push(newCategory)
  } else {
    mockCategories.push(newCategory)
  }
}

export async function updateCategory(data: CategoryUpdateReq): Promise<void> {
  // 后续替换为: return request.put({ url: '/label/category', data })
  await delay()
  const node = findNode(mockCategories, data.id)
  if (node) {
    node.categoryName = data.categoryName
    node.sortOrder = data.sortOrder
    if (data.description !== undefined) node.description = data.description
  }
}

export async function deleteCategory(id: number): Promise<void> {
  // 后续替换为: return request.delete({ url: `/label/category/${id}` })
  await delay()
  removeNode(mockCategories, id)
}

export async function toggleCategoryStatus(id: number): Promise<void> {
  // 后续替换为: return request.put({ url: `/label/category/${id}/status` })
  await delay()
  const node = findNode(mockCategories, id)
  if (node) {
    node.status = node.status === 1 ? 2 : 1
  }
}

export async function getTagsByCategory(categoryCode: string): Promise<CatalogTag[]> {
  // 后续替换为: return request.get({ url: '/label/tag/list', params: { categoryCode } })
  await delay()
  return JSON.parse(JSON.stringify(mockTags.filter(t => t.categoryCode === categoryCode)))
}

export async function createTag(data: TagCreateReq): Promise<void> {
  // 后续替换为: return request.post({ url: '/label/tag', data })
  await delay()
  const newTag: CatalogTag = {
    id: ++nextTagId,
    tagCode: data.tagCode,
    tagName: data.tagName,
    categoryCode: data.categoryCode,
    valueType: data.valueType,
    valueUnit: data.valueUnit,
    status: 1,
    enumValues: data.enumValues
  }
  mockTags.push(newTag)
}

export async function updateTag(data: TagUpdateReq): Promise<void> {
  // 后续替换为: return request.put({ url: '/label/tag', data })
  await delay()
  const tag = mockTags.find(t => t.id === data.id)
  if (tag) {
    tag.tagName = data.tagName
    tag.valueType = data.valueType
    tag.valueUnit = data.valueUnit
    tag.enumValues = data.enumValues
  }
}

export async function deleteTag(id: number): Promise<void> {
  // 后续替换为: return request.delete({ url: `/label/tag/${id}` })
  await delay()
  const idx = mockTags.findIndex(t => t.id === id)
  if (idx !== -1) mockTags.splice(idx, 1)
}
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
预期: 通过

---

### Task 3: CategoryTree 组件

**Files:**
- Create: `src/views/label/catalog/components/CategoryTree.vue`

**Interfaces:**
- Consumes: `CatalogCategory` from `@/types/label/catalog`
- Produces: `<CategoryTree>` — emits `select(node: CatalogCategory)`, `add-top-level`

- [ ] **Step 1: 创建 CategoryTree 组件**

```vue
<template>
  <div class="category-tree">
    <div class="category-tree__header">
      <span class="category-tree__title">目录树</span>
      <el-tooltip content="新增一级目录" placement="top">
        <el-button
          size="small"
          type="primary"
          :icon="Plus"
          circle
          @click="$emit('add-top-level')"
        />
      </el-tooltip>
    </div>
    <el-input
      v-model="searchValue"
      placeholder="搜索目录..."
      clearable
      class="category-tree__search"
      :prefix-icon="Search"
    />
    <div class="category-tree__body">
      <el-tree
        ref="treeRef"
        v-loading="loading"
        :data="treeData"
        :props="treeProps"
        node-key="id"
        :filter-node-method="filterNode"
        :expand-on-click-node="false"
        :highlight-current="true"
        show-line
        default-expand-all
        @node-click="handleNodeClick"
      >
        <template #default="{ node, data }">
          <span class="category-tree__node">
            <Icon :icon="getNodeIcon(data)" class="category-tree__node-icon" />
            <span class="category-tree__node-name">{{ data.categoryName }}</span>
            <span class="category-tree__level-tag" :class="`category-tree__level-tag--l${data.level}`">
              L{{ data.level }}
            </span>
            <el-tag
              v-if="data.status === 2"
              size="small"
              type="danger"
              effect="plain"
              class="category-tree__status-tag"
            >
              已下线
            </el-tag>
          </span>
        </template>
      </el-tree>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, watch } from 'vue'
import { Plus, Search } from '@element-plus/icons-vue'
import type { CatalogCategory } from '@/types/label/catalog'

defineOptions({ name: 'CategoryTree' })

const props = withDefaults(defineProps<{
  treeData: CatalogCategory[]
  loading?: boolean
}>(), {
  loading: false
})

const emit = defineEmits<{
  select: [node: CatalogCategory]
  'add-top-level': []
}>()

const treeProps = {
  children: 'children',
  label: 'categoryName'
}

const searchValue = ref('')
const treeRef = ref()

watch(searchValue, (val) => {
  treeRef.value?.filter(val)
})

function filterNode(value: string, data: CatalogCategory): boolean {
  if (!value) return true
  return data.categoryName.toLowerCase().includes(value.toLowerCase())
}

function getNodeIcon(data: CatalogCategory): string {
  if (data.status === 2) return 'ep:remove'
  if (data.children && data.children.length > 0) return 'ep:folder'
  return 'ep:document'
}

function handleNodeClick(data: CatalogCategory) {
  emit('select', data)
}
</script>

<style scoped lang="scss">
.category-tree {
  display: flex;
  flex-direction: column;
  height: 100%;

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
  }

  &__title {
    font-size: 16px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__search {
    margin-bottom: 12px;
  }

  &__body {
    flex: 1;
    overflow-y: auto;
    min-height: 0;
  }

  &__node {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
  }

  &__node-icon {
    font-size: 16px;
    color: var(--el-text-color-secondary);
    flex-shrink: 0;
  }

  &__node-name {
    color: var(--el-text-color-primary);
  }

  &__level-tag {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 22px;
    height: 18px;
    padding: 0 5px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 500;
    line-height: 1;

    &--l1 {
      background: #e6f7ff;
      color: #1890ff;
    }

    &--l2 {
      background: #e6fffb;
      color: #13c2c2;
    }

    &--l3 {
      background: #f6ffed;
      color: #52c41a;
    }
  }

  &__status-tag {
    margin-left: 4px;
  }
}
</style>
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
预期: 通过

- [ ] **Step 3: 审查样式**

确保 el-tree 的 ± 展开图标被覆盖为下箭头样式（通过 CSS 隐藏默认图标，使用时用 show-line 自带箭头效果，或通过 deep 覆写）。如果 `show-line` 属性本身已经有箭头样式则可直接保留。

---

### Task 4: CategoryDetail 组件

**Files:**
- Create: `src/views/label/catalog/components/CategoryDetail.vue`

**Interfaces:**
- Consumes: `CatalogCategory` from `@/types/label/catalog`
- Produces: `<CategoryDetail>` — emits `add-child`, `edit`, `toggle-status`, `delete`

- [ ] **Step 1: 创建 CategoryDetail 组件**

```vue
<template>
  <div class="category-detail">
    <div v-if="category" class="category-detail__content">
      <div class="category-detail__header">
        <span class="category-detail__title">目录详情</span>
        <div class="category-detail__actions">
          <el-tooltip content="新增子目录" placement="top">
            <el-button
              size="small"
              :icon="FolderAdd"
              :disabled="!canAddChild"
              circle
              @click="$emit('add-child')"
            />
          </el-tooltip>
          <el-tooltip content="编辑目录" placement="top">
            <el-button
              size="small"
              :icon="Edit"
              circle
              @click="$emit('edit')"
            />
          </el-tooltip>
          <el-tooltip :content="category.status === 1 ? '下线目录' : '启用目录'" placement="top">
            <el-button
              size="small"
              :icon="category.status === 1 ? 'ep:circle-close-filled' : 'ep:circle-check-filled'"
              :type="category.status === 1 ? 'warning' : 'success'"
              circle
              @click="$emit('toggle-status')"
            />
          </el-tooltip>
          <el-tooltip content="删除目录" placement="top">
            <el-popconfirm
              title="确定删除该目录？"
              width="180"
              @confirm="$emit('delete')"
            >
              <template #reference>
                <el-button
                  size="small"
                  :icon="Delete"
                  type="danger"
                  circle
                />
              </template>
            </el-popconfirm>
          </el-tooltip>
        </div>
      </div>
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="目录名称">
          {{ category.categoryName }}
        </el-descriptions-item>
        <el-descriptions-item label="目录编码">
          {{ category.categoryCode }}
        </el-descriptions-item>
        <el-descriptions-item label="层级">
          第 {{ category.level }} 级
        </el-descriptions-item>
        <el-descriptions-item label="排序号">
          {{ category.sortOrder }}
        </el-descriptions-item>
        <el-descriptions-item label="路径" :span="2">
          {{ category.categoryPath }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag
            :type="category.status === 1 ? 'success' : 'danger'"
            size="small"
            effect="plain"
          >
            {{ category.status === 1 ? '启用' : '下线' }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="子目录数">
          {{ childCount }} 个
        </el-descriptions-item>
        <el-descriptions-item label="描述" :span="2">
          {{ category.description || '暂无描述' }}
        </el-descriptions-item>
      </el-descriptions>
    </div>
    <el-empty v-else description="请从左侧选择一个目录节点" />
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import { FolderAdd, Edit, Delete } from '@element-plus/icons-vue'
import type { CatalogCategory } from '@/types/label/catalog'

defineOptions({ name: 'CategoryDetail' })

const props = defineProps<{
  category: CatalogCategory | null
  canAddChild?: boolean
}>()

defineEmits<{
  'add-child': []
  edit: []
  'toggle-status': []
  delete: []
}>()

const childCount = computed(() => {
  if (!props.category?.children) return 0
  return props.category.children.length
})
</script>

<style scoped lang="scss">
.category-detail {
  &__content {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  &__title {
    font-size: 16px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__actions {
    display: flex;
    gap: 8px;
  }
}
</style>
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
预期: 通过

---

### Task 5: CategoryDialog 组件

**Files:**
- Create: `src/views/label/catalog/components/CategoryDialog.vue`

**Interfaces:**
- Consumes: `CatalogCategory`, `CategoryCreateReq`, `CategoryUpdateReq` from `@/types/label/catalog`
- Produces: `<CategoryDialog>` — emits `submit(data: CategoryCreateReq | CategoryUpdateReq)`, `close`

- [ ] **Step 1: 创建 CategoryDialog 组件**

```vue
<template>
  <el-dialog
    :model-value="visible"
    :title="mode === 'create' ? '新增目录' : '编辑目录'"
    width="520px"
    @close="handleClose"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="100px"
      label-position="right"
    >
      <el-form-item label="父级目录">
        <el-input :model-value="parentLabel" disabled />
      </el-form-item>
      <el-form-item label="目录名称" prop="categoryName">
        <el-input v-model="form.categoryName" placeholder="请输入目录名称" maxlength="50" />
      </el-form-item>
      <el-form-item
        v-if="mode === 'create'"
        label="目录编码"
        prop="categoryCode"
      >
        <el-input v-model="form.categoryCode" placeholder="请输入目录编码，如 cat_xxx" maxlength="30" />
      </el-form-item>
      <el-form-item label="排序号" prop="sortOrder">
        <el-input-number
          v-model="form.sortOrder"
          :min="0"
          :max="9999"
          controls-position="right"
        />
      </el-form-item>
      <el-form-item label="描述" prop="description">
        <el-input
          v-model="form.description"
          type="textarea"
          :rows="3"
          placeholder="可选，请输入目录描述"
          maxlength="200"
          show-word-limit
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="handleClose">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">确定</el-button>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { ref, reactive, watch } from 'vue'
import type { FormInstance, FormRules } from 'element-plus'
import type { CatalogCategory, CategoryCreateReq, CategoryUpdateReq } from '@/types/label/catalog'

defineOptions({ name: 'CategoryDialog' })

const props = withDefaults(defineProps<{
  visible: boolean
  mode: 'create' | 'edit'
  parentId?: number
  parentName?: string
  category?: CatalogCategory | null
}>(), {
  parentId: 0,
  parentName: '',
  category: null
})

const emit = defineEmits<{
  submit: [data: CategoryCreateReq | CategoryUpdateReq]
  close: []
}>()

const formRef = ref<FormInstance>()
const submitting = ref(false)

const form = reactive({
  categoryName: '',
  categoryCode: '',
  sortOrder: 0,
  description: ''
})

const parentLabel = computed(() => {
  if (props.mode === 'create') {
    return props.parentName || '（顶级目录）'
  }
  return props.category?.categoryPath || ''
})

const rules: FormRules = {
  categoryName: [
    { required: true, message: '请输入目录名称', trigger: 'blur' },
    { max: 50, message: '目录名称不超过 50 个字符', trigger: 'blur' }
  ],
  categoryCode: [
    { required: true, message: '请输入目录编码', trigger: 'blur' },
    { pattern: /^[a-zA-Z][a-zA-Z0-9_]*$/, message: '编码以字母开头，只能包含字母、数字、下划线', trigger: 'blur' }
  ],
  sortOrder: [
    { type: 'number', required: true, message: '请输入排序号', trigger: 'blur' }
  ]
}

watch(() => props.visible, (val) => {
  if (val && props.mode === 'edit' && props.category) {
    form.categoryName = props.category.categoryName
    form.sortOrder = props.category.sortOrder
    form.description = props.category.description || ''
  }
  if (val && props.mode === 'create') {
    form.categoryName = ''
    form.categoryCode = ''
    form.sortOrder = 0
    form.description = ''
  }
})

function handleClose() {
  formRef.value?.resetFields()
  emit('close')
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    if (props.mode === 'create') {
      emit('submit', {
        parentId: props.parentId,
        categoryName: form.categoryName,
        sortOrder: form.sortOrder,
        description: form.description || undefined
      } as CategoryCreateReq)
    } else {
      emit('submit', {
        id: props.category!.id,
        categoryName: form.categoryName,
        sortOrder: form.sortOrder,
        description: form.description || undefined
      } as CategoryUpdateReq)
    }
  } finally {
    submitting.value = false
  }
}
</script>
```

注意：`parentLabel` 用了 `computed`，需要从 vue 导入。`parentName` prop 在 create 模式时由父组件传入（当前选中的目录名），edit 模式时显示路径。

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
预期: 通过

---

### Task 6: TagTable 组件

**Files:**
- Create: `src/views/label/catalog/components/TagTable.vue`

**Interfaces:**
- Consumes: `CatalogTag` from `@/types/label/catalog`
- Produces: `<TagTable>` — emits `add`, `edit(tag: CatalogTag)`, `delete(tag: CatalogTag)`

- [ ] **Step 1: 创建 TagTable 组件**

```vue
<template>
  <div class="tag-table">
    <div class="tag-table__header">
      <span class="tag-table__title">标签列表</span>
      <el-tooltip v-if="canManage" content="新增标签" placement="top">
        <el-button
          size="small"
          type="primary"
          :icon="Plus"
          circle
          @click="$emit('add')"
        />
      </el-tooltip>
      <el-tag v-else type="info" effect="plain" size="small">
        仅叶子目录可管理标签
      </el-tag>
    </div>
    <el-table
      v-loading="loading"
      :data="tags"
      stripe
      border
      empty-text="该目录下暂无标签"
      style="width: 100%"
    >
      <el-table-column label="标签名称" prop="tagName" min-width="120" />
      <el-table-column label="标签编码" prop="tagCode" min-width="120" />
      <el-table-column label="值类型" prop="valueType" width="100" align="center">
        <template #default="{ row }">
          <el-tag :type="valueTypeTagType(row.valueType)" size="small" effect="plain">
            {{ row.valueType }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="状态" width="80" align="center">
        <template #default="{ row }">
          <el-tag
            :type="row.status === 1 ? 'success' : 'danger'"
            size="small"
            effect="plain"
          >
            {{ row.status === 1 ? '启用' : '下线' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="100" align="center" fixed="right">
        <template #default="{ row }">
          <div class="tag-table__actions">
            <el-tooltip content="编辑标签" placement="top">
              <el-button
                size="small"
                :icon="Edit"
                circle
                @click="$emit('edit', row)"
              />
            </el-tooltip>
            <el-tooltip content="删除标签" placement="top">
              <el-popconfirm
                title="确定删除该标签？"
                width="160"
                @confirm="$emit('delete', row)"
              >
                <template #reference>
                  <el-button
                    size="small"
                    :icon="Delete"
                    type="danger"
                    circle
                  />
                </template>
              </el-popconfirm>
            </el-tooltip>
          </div>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script lang="ts" setup>
import { Plus, Edit, Delete } from '@element-plus/icons-vue'
import type { CatalogTag, ValueType } from '@/types/label/catalog'

defineOptions({ name: 'TagTable' })

withDefaults(defineProps<{
  tags: CatalogTag[]
  loading?: boolean
  canManage?: boolean
}>(), {
  loading: false,
  canManage: false
})

defineEmits<{
  add: []
  edit: [tag: CatalogTag]
  delete: [tag: CatalogTag]
}>()

const valueTypeColorMap: Record<ValueType, string> = {
  ENUM: 'warning',
  NUMBER: 'primary',
  STRING: '',
  BOOL: 'success',
  JSON: 'info'
}

function valueTypeTagType(vt: ValueType): string {
  return valueTypeColorMap[vt] || ''
}
</script>

<style scoped lang="scss">
.tag-table {
  &__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 16px;
  }

  &__title {
    font-size: 16px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__actions {
    display: flex;
    gap: 4px;
    justify-content: center;
  }
}
</style>
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
预期: 通过

---

### Task 7: TagDialog 组件

**Files:**
- Create: `src/views/label/catalog/components/TagDialog.vue`

**Interfaces:**
- Consumes: `CatalogTag`, `TagCreateReq`, `TagUpdateReq`, `ValueType` from `@/types/label/catalog`
- Produces: `<TagDialog>` — emits `submit(data: TagCreateReq | TagUpdateReq)`, `close`

- [ ] **Step 1: 创建 TagDialog 组件**

```vue
<template>
  <el-dialog
    :model-value="visible"
    :title="mode === 'create' ? '新增标签' : '编辑标签'"
    width="520px"
    @close="handleClose"
  >
    <el-form
      ref="formRef"
      :model="form"
      :rules="rules"
      label-width="100px"
      label-position="right"
    >
      <el-form-item label="所属目录">
        <el-input :model-value="categoryName" disabled />
      </el-form-item>
      <el-form-item label="标签名称" prop="tagName">
        <el-input v-model="form.tagName" placeholder="请输入标签名称" maxlength="50" />
      </el-form-item>
      <el-form-item
        v-if="mode === 'create'"
        label="标签编码"
        prop="tagCode"
      >
        <el-input v-model="form.tagCode" placeholder="请输入标签编码，如 tag_xxx" maxlength="30" />
      </el-form-item>
      <el-form-item label="值类型" prop="valueType">
        <el-select v-model="form.valueType" placeholder="选择值类型" style="width: 100%">
          <el-option label="枚举(ENUM)" value="ENUM" />
          <el-option label="数值(NUMBER)" value="NUMBER" />
          <el-option label="字符串(STRING)" value="STRING" />
          <el-option label="布尔(BOOL)" value="BOOL" />
          <el-option label="JSON" value="JSON" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="form.valueType === 'NUMBER'" label="值单位">
        <el-input v-model="form.valueUnit" placeholder="可选，请输入值单位" maxlength="20" />
      </el-form-item>
      <el-form-item v-if="form.valueType === 'ENUM'" label="枚举值">
        <div class="tag-dialog__enum-list">
          <div
            v-for="(item, index) in form.enumValues"
            :key="index"
            class="tag-dialog__enum-row"
          >
            <el-input
              v-model="form.enumValues[index]"
              placeholder="输入枚举值"
              size="small"
              style="flex: 1"
            />
            <el-button
              size="small"
              type="danger"
              :icon="Delete"
              circle
              @click="removeEnum(index)"
            />
          </div>
          <el-button size="small" type="primary" plain @click="addEnum">
            + 添加枚举值
          </el-button>
        </div>
      </el-form-item>
      <el-form-item v-if="mode === 'edit'" label="状态">
        <el-switch
          :model-value="form.status === 1"
          active-text="启用"
          inactive-text="下线"
          @change="(val: boolean) => form.status = val ? 1 : 2"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="handleClose">取消</el-button>
      <el-button type="primary" :loading="submitting" @click="handleSubmit">确定</el-button>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { ref, reactive, watch } from 'vue'
import { Delete } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'
import type { CatalogTag, TagCreateReq, TagUpdateReq, ValueType } from '@/types/label/catalog'

defineOptions({ name: 'TagDialog' })

const props = withDefaults(defineProps<{
  visible: boolean
  mode: 'create' | 'edit'
  categoryCode: string
  categoryName: string
  tag?: CatalogTag | null
}>(), {
  tag: null
})

const emit = defineEmits<{
  submit: [data: TagCreateReq | TagUpdateReq]
  close: []
}>()

const formRef = ref<FormInstance>()
const submitting = ref(false)

const form = reactive({
  tagName: '',
  tagCode: '',
  valueType: '' as ValueType | '',
  valueUnit: '',
  status: 1 as 1 | 2,
  enumValues: [''] as string[]
})

const rules: FormRules = {
  tagName: [
    { required: true, message: '请输入标签名称', trigger: 'blur' },
    { max: 50, message: '标签名称不超过 50 个字符', trigger: 'blur' }
  ],
  tagCode: [
    { required: true, message: '请输入标签编码', trigger: 'blur' },
    { pattern: /^[a-zA-Z][a-zA-Z0-9_]*$/, message: '编码以字母开头，只能包含字母、数字、下划线', trigger: 'blur' }
  ],
  valueType: [
    { required: true, message: '请选择值类型', trigger: 'change' }
  ]
}

watch(() => props.visible, (val) => {
  if (!val) return
  if (props.mode === 'edit' && props.tag) {
    form.tagName = props.tag.tagName
    form.valueType = props.tag.valueType
    form.valueUnit = props.tag.valueUnit || ''
    form.status = props.tag.status
    form.enumValues = props.tag.enumValues?.length ? [...props.tag.enumValues] : ['']
    form.tagCode = ''
  } else {
    form.tagName = ''
    form.tagCode = ''
    form.valueType = ''
    form.valueUnit = ''
    form.status = 1
    form.enumValues = ['']
  }
})

function addEnum() {
  form.enumValues.push('')
}

function removeEnum(index: number) {
  form.enumValues.splice(index, 1)
}

function handleClose() {
  formRef.value?.resetFields()
  emit('close')
}

async function handleSubmit() {
  const valid = await formRef.value?.validate().catch(() => false)
  if (!valid) return
  submitting.value = true
  try {
    const filteredEnumValues = form.enumValues.filter(v => v.trim())
    const base = {
      categoryCode: props.categoryCode,
      tagName: form.tagName,
      valueType: form.valueType as ValueType,
      valueUnit: form.valueType === 'NUMBER' ? form.valueUnit : undefined,
      enumValues: form.valueType === 'ENUM' ? filteredEnumValues : undefined
    }
    if (props.mode === 'create') {
      emit('submit', {
        ...base,
        tagCode: form.tagCode
      } as TagCreateReq)
    } else {
      emit('submit', {
        ...base,
        id: props.tag!.id
      } as TagUpdateReq)
    }
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped lang="scss">
.tag-dialog {
  &__enum-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
  }

  &__enum-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
}
</style>
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
预期: 通过

---

### Task 8: 页面入口 + 路由

**Files:**
- Create: `src/views/label/catalog/index.vue`
- Modify: `src/router/modules/remaining.ts` (追加临时路由)

**Interfaces:**
- Consumes: All API functions from `@/api/label/catalog`, all type interfaces from `@/types/label/catalog`, all 5 child components

- [ ] **Step 1: 创建页面入口 `index.vue`**

```vue
<template>
  <div class="catalog-page">
    <el-alert
      v-if="error"
      :title="error"
      type="error"
      show-icon
      closable
      class="mb-16px"
    >
      <template #action>
        <el-button size="small" type="danger" @click="init">重试</el-button>
      </template>
    </el-alert>

    <div class="catalog-page__layout">
      <div class="catalog-page__tree">
        <CategoryTree
          :tree-data="treeData"
          :loading="treeLoading"
          @select="handleSelect"
          @add-top-level="openAddDialog(0, null)"
        />
      </div>
      <div class="catalog-page__main">
        <CategoryDetail
          :category="selectedCategory"
          :can-add-child="canAddChild"
          @add-child="openAddDialog(selectedCategory!.id, selectedCategory!.categoryName)"
          @edit="openEditDialog"
          @toggle-status="handleToggleStatus"
          @delete="handleDelete"
        />

        <TagTable
          v-if="selectedCategory"
          :tags="currentTags"
          :loading="tagLoading"
          :can-manage="isLeafNode"
          @add="openAddTagDialog"
          @edit="openEditTagDialog"
          @delete="handleDeleteTag"
        />
      </div>
    </div>

    <CategoryDialog
      :visible="categoryDialogVisible"
      :mode="categoryDialogMode"
      :parent-id="categoryDialogParentId"
      :parent-name="categoryDialogParentName"
      :category="editingCategory"
      @submit="handleCategorySubmit"
      @close="categoryDialogVisible = false"
    />

    <TagDialog
      :visible="tagDialogVisible"
      :mode="tagDialogMode"
      :category-code="selectedCategory?.categoryCode ?? ''"
      :category-name="selectedCategory?.categoryName ?? ''"
      :tag="editingTag"
      @submit="handleTagSubmit"
      @close="tagDialogVisible = false"
    />
  </div>
</template>

<script lang="ts" setup>
import { ref, computed, onMounted, onActivated } from 'vue'
import {
  getCategoryTree,
  createCategory,
  updateCategory,
  deleteCategory,
  toggleCategoryStatus,
  getTagsByCategory,
  createTag,
  updateTag,
  deleteTag
} from '@/api/label/catalog'
import type { CatalogCategory, CategoryCreateReq, CategoryUpdateReq, CatalogTag, TagCreateReq, TagUpdateReq } from '@/types/label/catalog'
import CategoryTree from './components/CategoryTree.vue'
import CategoryDetail from './components/CategoryDetail.vue'
import CategoryDialog from './components/CategoryDialog.vue'
import TagTable from './components/TagTable.vue'
import TagDialog from './components/TagDialog.vue'

defineOptions({ name: 'CatalogPage' })

// ── Data ──

const error = ref<string | null>(null)
const treeLoading = ref(true)
const treeData = ref<CatalogCategory[]>([])
const selectedCategory = ref<CatalogCategory | null>(null)
const currentTags = ref<CatalogTag[]>([])
const tagLoading = ref(false)

// 目录弹窗
const categoryDialogVisible = ref(false)
const categoryDialogMode = ref<'create' | 'edit'>('create')
const categoryDialogParentName = ref('')
const categoryDialogParentId = ref(0)
const editingCategory = ref<CatalogCategory | null>(null)

// 标签弹窗
const tagDialogVisible = ref(false)
const tagDialogMode = ref<'create' | 'edit'>('create')
const editingTag = ref<CatalogTag | null>(null)

// ── Computed ──

const isLeafNode = computed(() => {
  if (!selectedCategory.value) return false
  return !selectedCategory.value.children || selectedCategory.value.children.length === 0
})

const canAddChild = computed(() => {
  if (!selectedCategory.value) return false
  // 有标签的目录不能添加子目录
  return currentTags.value.length === 0
})

// ── Init ──

async function init() {
  error.value = null
  treeLoading.value = true
  try {
    treeData.value = await getCategoryTree()
  } catch (e) {
    error.value = '加载目录树失败'
    console.error('[CatalogPage] init error:', e)
  } finally {
    treeLoading.value = false
  }
}

// ── Tree Selection ──

let currentCode = ''

async function handleSelect(node: CatalogCategory) {
  selectedCategory.value = node
  currentCode = node.categoryCode
  tagLoading.value = true
  try {
    currentTags.value = await getTagsByCategory(node.categoryCode)
  } catch {
    currentTags.value = []
  } finally {
    tagLoading.value = false
  }
}

// ── Category CRUD ──

function openAddDialog(parentId: number, parentName: string | null) {
  categoryDialogMode.value = 'create'
  categoryDialogParentName.value = parentName || ''
  categoryDialogParentId.value = parentId
  editingCategory.value = null
  categoryDialogVisible.value = true
}

function openEditDialog() {
  categoryDialogMode.value = 'edit'
  editingCategory.value = selectedCategory.value
  categoryDialogVisible.value = true
}

async function handleCategorySubmit(data: CategoryCreateReq | CategoryUpdateReq) {
  try {
    if ('parentId' in data) {
      await createCategory(data)
    } else {
      await updateCategory(data)
    }
    categoryDialogVisible.value = false
    await init()
    if (selectedCategory.value) {
      const refreshed = findNode(treeData.value, selectedCategory.value.id)
      selectedCategory.value = refreshed
    }
  } catch (e) {
    console.error('[CatalogPage] handleCategorySubmit error:', e)
  }
}

async function handleToggleStatus() {
  if (!selectedCategory.value) return
  try {
    await toggleCategoryStatus(selectedCategory.value.id)
    await init()
    const refreshed = findNode(treeData.value, selectedCategory.value.id)
    if (refreshed) selectedCategory.value = refreshed
  } catch (e) {
    console.error('[CatalogPage] handleToggleStatus error:', e)
  }
}

async function handleDelete() {
  if (!selectedCategory.value) return
  try {
    await deleteCategory(selectedCategory.value.id)
    selectedCategory.value = null
    currentTags.value = []
    await init()
  } catch (e) {
    console.error('[CatalogPage] handleDelete error:', e)
  }
}

// ── Tag CRUD ──

function openAddTagDialog() {
  tagDialogMode.value = 'create'
  editingTag.value = null
  tagDialogVisible.value = true
}

function openEditTagDialog(tag: CatalogTag) {
  tagDialogMode.value = 'edit'
  editingTag.value = tag
  tagDialogVisible.value = true
}

async function handleTagSubmit(data: TagCreateReq | TagUpdateReq) {
  try {
    if ('id' in data) {
      await updateTag(data as TagUpdateReq)
    } else {
      await createTag(data as TagCreateReq)
    }
    tagDialogVisible.value = false
    currentTags.value = await getTagsByCategory(currentCode)
  } catch (e) {
    console.error('[CatalogPage] handleTagSubmit error:', e)
  }
}

async function handleDeleteTag(tag: CatalogTag) {
  try {
    await deleteTag(tag.id)
    currentTags.value = await getTagsByCategory(currentCode)
  } catch (e) {
    console.error('[CatalogPage] handleDeleteTag error:', e)
  }
}

// ── Helpers ──

function findNode(nodes: CatalogCategory[], id: number): CatalogCategory | null {
  for (const n of nodes) {
    if (n.id === id) return n
    if (n.children) {
      const found = findNode(n.children, id)
      if (found) return found
    }
  }
  return null
}

// ── Lifecycle ──

onMounted(() => {
  init()
})

onActivated(() => {
  init()
})
</script>

<style scoped lang="scss">
.catalog-page {
  display: flex;
  flex-direction: column;
  overflow: hidden;

  &__layout {
    display: grid;
    grid-template-columns: 340px 1fr;
    gap: 16px;
    align-items: start;
    flex: 1;
    min-height: 0;
  }

  &__tree {
    background: var(--el-bg-color);
    border-radius: 8px;
    padding: 20px;
    min-height: calc(100vh - 200px);
  }

  &__main {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
}

@media (max-width: 960px) {
  .catalog-page {
    &__layout {
      grid-template-columns: 1fr;
    }

    &__tree {
      min-height: auto;
      max-height: 300px;
    }
  }
}
</style>
```

- [ ] **Step 2: 追加临时路由**

在 `src/router/modules/remaining.ts` 中，在 workbench 路由之后追加：

```typescript
{
  path: '/label/catalog',
  component: Layout,
  name: 'LabelCatalogDev',
  meta: { hidden: true, canTo: true, title: '目录管理' },
  children: [
    {
      path: '',
      component: () => import('@/views/label/catalog/index.vue'),
      name: 'LabelCatalogDevIndex',
      meta: { title: '目录管理', icon: 'ep:list' }
    }
  ]
}
```

- [ ] **Step 3: 验证**

```bash
pnpm.CMD ts:check
pnpm.CMD dev
```
预期: `ts:check` 通过，`pnpm dev` 启动后访问 `/label/catalog` 可正常显示页面

---

### 验证清单

- [ ] `pnpm ts:check` 通过
- [ ] `pnpm dev` 能正常启动并访问 `/label/catalog`
- [ ] 左栏展示 9 个一级目录 + 子目录，默认全部展开
- [ ] 目录树搜索可按名称过滤节点
- [ ] 节点前有图标（文件夹/文档），带层级标签 L1/L2/L3（蓝/青/绿）
- [ ] 已下线目录带红色「已下线」标签
- [ ] 选中叶子目录后右栏显示目录详情 + 标签列表
- [ ] 选中非叶子目录（有子节点）时右栏目录详情显示「仅叶子目录可管理标签」
- [ ] 新增一级目录 → 弹窗表单 → 提交后树刷新
- [ ] 新增子目录 → 仅当前目录无标签时可操作
- [ ] 编辑目录 → 弹窗回填 → 提交后树刷新
- [ ] 下线/启用目录 → 状态切换
- [ ] 删除目录 → 二次确认 → 确认后树刷新
- [ ] 新增标签 → 弹窗含 valueType 联动（NUMBER 显示单位/ENUM 显示枚举值列表）
- [ ] 编辑标签 → 弹窗回填 → 提交后表格刷新
- [ ] 删除标签 → 二次确认 → 确认后表格刷新
- [ ] 页面加载/错误/空数据三态覆盖正确
- [ ] 响应式：960px 以下左树折叠到顶部
