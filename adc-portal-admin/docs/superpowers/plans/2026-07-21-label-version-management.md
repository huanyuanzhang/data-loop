# 标签版本管理模块 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现标签版本管理页面，支持版本全生命周期（草稿→审核→发布→废弃）

**Architecture:** 类型定义 → API 层 → 对话框组件 → 主页面编排，依序构建

**Tech Stack:** Vue 3 + TypeScript + Element Plus + Pinia(不使用)

---

## 文件结构

```
src/
├── types/label/version.d.ts                    — 类型定义（5 个类型/接口）
├── api/label/version/index.ts                 — API 请求（8 个接口）
└── views/label/version/
    ├── index.vue                              — 页面编排（搜索+表格+操作）
    └── components/
        ├── VersionCreateDialog.vue            — 新建版本对话框
        └── VersionDetailDialog.vue            — 版本详情+差异对比对话框
```

## 任务依赖

```
类型 → API → VersionDetailDialog → VersionCreateDialog → index.vue
                                           ↑                      ↑
                                           └────────── 依赖 API ───┘
```

---

### Task 1: 类型定义

**Files:**
- Create: `src/types/label/version.d.ts`

**Interfaces:**
- Produces: `VersionStatus`, `VersionVO`, `VersionPageParams`, `VersionDiff`, 内部辅助类型

- [ ] **Step 1: 创建 `src/types/label/version.d.ts`**

```typescript
export const enum VersionStatus {
  DRAFT = 0,
  PENDING = 1,
  PUBLISHED = 2,
  REJECTED = 3,
  DEPRECATED = 4,
}

export interface VersionVO {
  id: number
  versionCode: string
  versionName: string
  status: VersionStatus
  isActive: boolean
  description: string
  creator: string
  createTime: string
  reviewer: string | null
  reviewTime: string | null
  publishedTime: string | null
  rejectReason: string | null
  totalCategories: number
  totalTags: number
}

export interface VersionPageParams {
  pageNo?: number
  pageSize?: number
  versionCode?: string
  versionName?: string
}

export interface VersionDiff {
  added: { tags: DiffTagItem[] }
  modified: { tags: ModifiedDiffItem[] }
  removed: { tags: DiffTagItem[] }
}

interface DiffTagItem {
  tagName: string
  tagCode: string
}

interface ModifiedDiffItem extends DiffTagItem {
  changes: Record<string, { old: string; new: string }>
}
```

- [ ] **Step 2: 提交**

```bash
git add src/types/label/version.d.ts
git commit -m "feat(label): add version management type definitions"
```

---

### Task 2: API 请求层

**Files:**
- Create: `src/api/label/version/index.ts`

**Dependencies:**
- Consumes: `VersionVO`, `VersionPageParams`, `VersionDiff` from `@/types/label/version`

**Interfaces:**
- Produces: 8 个 API 导出函数

- [ ] **Step 1: 创建 `src/api/label/version/index.ts`**

```typescript
import request from '@/config/axios'
import type { VersionVO, VersionPageParams, VersionDiff } from '@/types/label/version'

export const getVersionPage = (params: VersionPageParams) => {
  return request.get({ url: '/label/version/page', params })
}

export const createVersion = (data: { versionCode: string; versionName: string; description?: string }) => {
  return request.post({ url: '/label/version/create', data })
}

export const submitReview = (id: number) => {
  return request.put({ url: `/label/version/submit-review?id=${id}` })
}

export const approveVersion = (id: number) => {
  return request.put({ url: `/label/version/approve?id=${id}` })
}

export const rejectVersion = (id: number, reason: string) => {
  return request.put({ url: `/label/version/reject?id=${id}`, data: { reason } })
}

export const deprecateVersion = (id: number) => {
  return request.put({ url: `/label/version/deprecate?id=${id}` })
}

export const deleteVersion = (id: number) => {
  return request.delete({ url: `/label/version/delete?id=${id}` })
}

export const getVersionDiff = (id: number): Promise<VersionDiff> => {
  return request.get({ url: `/label/version/diff?id=${id}` })
}
```

- [ ] **Step 2: 提交**

```bash
git add src/api/label/version/index.ts
git commit -m "feat(label): add version management API layer"
```

---

### Task 3: 版本详情+差异对比对话框

**Files:**
- Create: `src/views/label/version/components/VersionDetailDialog.vue`

**Dependencies:**
- Consumes: `VersionVO`, `VersionDiff` from `@/types/label/version`
- Consumes: `getVersionDiff` from `@/api/label/version`

**Interfaces:**
- Produces: 组件 `LabelVersionDetailDialog`，暴露 `open(record: VersionVO)` 方法

- [ ] **Step 1: 创建 `src/views/label/version/components/VersionDetailDialog.vue`**

```vue
<template>
  <el-dialog v-model="visible" :title="'版本详情 - ' + record?.versionCode" width="760px" top="5vh">
    <template v-if="record">
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="版本号">{{ record.versionCode }}</el-descriptions-item>
        <el-descriptions-item label="版本名称">{{ record.versionName }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="statusType" size="small">{{ statusText }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="是否生效">
          <el-tag :type="record.isActive ? 'success' : 'info'" size="small">
            {{ record.isActive ? '是' : '否' }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="创建者">{{ record.creator }}</el-descriptions-item>
        <el-descriptions-item label="创建时间">{{ record.createTime }}</el-descriptions-item>
        <el-descriptions-item label="审核人">{{ record.reviewer || '待审核' }}</el-descriptions-item>
        <el-descriptions-item label="审核时间">{{ record.reviewTime || '-' }}</el-descriptions-item>
        <el-descriptions-item label="发布时间">{{ record.publishedTime || '-' }}</el-descriptions-item>
        <el-descriptions-item label="目录/标签数">{{ record.totalCategories }} / {{ record.totalTags }}</el-descriptions-item>
        <el-descriptions-item label="版本说明" :span="2">{{ record.description }}</el-descriptions-item>
        <el-descriptions-item v-if="record.status === 3" label="驳回原因" :span="2">
          <el-text type="danger">{{ record.rejectReason }}</el-text>
        </el-descriptions-item>
      </el-descriptions>

      <el-divider>版本变更差异</el-divider>

      <div v-loading="diffLoading">
        <template v-if="diff">
          <el-row :gutter="16">
            <el-col :span="8">
              <el-statistic title="新增标签" :value="diff.added.tags.length" />
            </el-col>
            <el-col :span="8">
              <el-statistic title="修改标签" :value="diff.modified.tags.length" />
            </el-col>
            <el-col :span="8">
              <el-statistic title="删除标签" :value="diff.removed.tags.length" />
            </el-col>
          </el-row>
          <div class="diff-list">
            <div v-for="tag in diff.added.tags" :key="'a' + tag.tagCode" class="diff-item diff-added">
              <el-tag size="small" type="success">新增</el-tag>
              {{ tag.tagName }} ({{ tag.tagCode }})
            </div>
            <div v-for="tag in diff.modified.tags" :key="'m' + tag.tagCode" class="diff-item diff-modified">
              <el-tag size="small" type="warning">修改</el-tag>
              {{ tag.tagCode }}:
              <span v-for="(change, field) in tag.changes" :key="field">
                {{ field }}: {{ change.old }} → {{ change.new }}
              </span>
            </div>
            <div v-for="tag in diff.removed.tags" :key="'r' + tag.tagCode" class="diff-item diff-removed">
              <el-tag size="small" type="danger">删除</el-tag>
              {{ tag.tagCode }}
            </div>
          </div>
        </template>
        <el-empty v-else description="暂无差异数据" />
      </div>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { ref, computed } from 'vue'
import type { VersionVO, VersionDiff } from '@/types/label/version'
import { getVersionDiff } from '@/api/label/version'

defineOptions({ name: 'LabelVersionDetailDialog' })

const visible = ref(false)
const record = ref<VersionVO | null>(null)
const diff = ref<VersionDiff | null>(null)
const diffLoading = ref(false)

const STATUS_MAP: Record<number, { text: string; type: 'info' | 'warning' | 'success' | 'danger' }> = {
  0: { text: '草稿', type: 'info' },
  1: { text: '待审核', type: 'warning' },
  2: { text: '已发布', type: 'success' },
  3: { text: '已驳回', type: 'danger' },
  4: { text: '已废弃', type: 'info' },
}

const statusText = computed(() => STATUS_MAP[record.value?.status ?? 0]?.text ?? '')
const statusType = computed(() => STATUS_MAP[record.value?.status ?? 0]?.type ?? 'info')

const open = async (row: VersionVO) => {
  record.value = row
  diff.value = null
  visible.value = true
  diffLoading.value = true
  try {
    diff.value = await getVersionDiff(row.id)
  } catch {
    diff.value = null
  } finally {
    diffLoading.value = false
  }
}

defineExpose({ open })
</script>

<style scoped lang="scss">
.diff-list {
  margin-top: 16px;
  max-height: 240px;
  overflow-y: auto;
}

.diff-item {
  padding: 8px 12px;
  margin-bottom: 8px;
  border-radius: 4px;
  font-size: 13px;
}

.diff-added {
  background: #f6ffed;
  border-left: 3px solid #52c41a;
}

.diff-modified {
  background: #fffbe6;
  border-left: 3px solid #faad14;
}

.diff-removed {
  background: #fff2f0;
  border-left: 3px solid #ff4d4f;
}
</style>
```

- [ ] **Step 2: 提交**

```bash
git add src/views/label/version/components/VersionDetailDialog.vue
git commit -m "feat(label): add version detail dialog with diff display"
```

---

### Task 4: 新建版本对话框

**Files:**
- Create: `src/views/label/version/components/VersionCreateDialog.vue`

**Dependencies:**
- Consumes: `createVersion` from `@/api/label/version`

**Interfaces:**
- Produces: 组件 `LabelVersionCreateDialog`，暴露 `open()` 方法，emit `success` 事件

- [ ] **Step 1: 创建 `src/views/label/version/components/VersionCreateDialog.vue`**

```vue
<template>
  <Dialog v-model="visible" title="新建版本">
    <el-form ref="formRef" v-loading="loading" :model="formData" :rules="rules" label-width="80px">
      <el-form-item label="版本号" prop="versionCode">
        <el-input v-model="formData.versionCode" placeholder="如 v2.2" />
      </el-form-item>
      <el-form-item label="版本名称" prop="versionName">
        <el-input v-model="formData.versionName" placeholder="如 感知标签体系v2.2" />
      </el-form-item>
      <el-form-item label="版本说明" prop="description">
        <el-input v-model="formData.description" type="textarea" :rows="3" placeholder="描述本次变更内容（选填）" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="loading" type="primary" @click="submit">确 定</el-button>
      <el-button @click="visible = false">取 消</el-button>
    </template>
  </Dialog>
</template>

<script lang="ts" setup>
import { reactive, ref } from 'vue'
import { createVersion } from '@/api/label/version'

defineOptions({ name: 'LabelVersionCreateDialog' })

const emit = defineEmits<{ success: [] }>()
const message = useMessage()

const visible = ref(false)
const loading = ref(false)
const formRef = ref()

const formData = reactive({
  versionCode: '',
  versionName: '',
  description: '',
})

const rules = {
  versionCode: [{ required: true, message: '请输入版本号', trigger: 'blur' }],
  versionName: [{ required: true, message: '请输入版本名称', trigger: 'blur' }],
}

const open = () => {
  formData.versionCode = ''
  formData.versionName = ''
  formData.description = ''
  visible.value = true
}

const submit = async () => {
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return
  loading.value = true
  try {
    await createVersion(formData)
    message.success('草稿版本创建成功')
    visible.value = false
    emit('success')
  } finally {
    loading.value = false
  }
}

defineExpose({ open })
</script>
```

- [ ] **Step 2: 提交**

```bash
git add src/views/label/version/components/VersionCreateDialog.vue
git commit -m "feat(label): add version create dialog"
```

---

### Task 5: 主页面编排

**Files:**
- Create: `src/views/label/version/index.vue`

**Dependencies:**
- Consumes: 所有 API from `@/api/label/version`
- Consumes: `VersionCreateDialog`, `VersionDetailDialog` 组件
- Consumes: `VersionVO`, `VersionPageParams` from `@/types/label/version`

- [ ] **Step 1: 创建 `src/views/label/version/index.vue`**

```vue
<template>
  <ContentWrap>
    <el-form ref="queryFormRef" :model="queryParams" :inline="true" label-width="68px" class="-mb-15px">
      <el-form-item label="版本号" prop="versionCode">
        <el-input v-model="queryParams.versionCode" class="!w-240px" clearable placeholder="请输入版本号" @keyup.enter="handleQuery" />
      </el-form-item>
      <el-form-item label="版本名称" prop="versionName">
        <el-input v-model="queryParams.versionName" class="!w-240px" clearable placeholder="请输入版本名称" @keyup.enter="handleQuery" />
      </el-form-item>
      <el-form-item>
        <el-button @click="handleQuery">
          <Icon class="mr-5px" icon="ep:search" />搜索
        </el-button>
        <el-button @click="resetQuery">
          <Icon class="mr-5px" icon="ep:refresh" />重置
        </el-button>
        <el-button type="primary" plain @click="openCreateDialog">
          <Icon class="mr-5px" icon="ep:plus" />新增版本
        </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <ContentWrap>
    <el-table v-loading="loading" :data="list" stripe>
      <el-table-column align="center" label="版本号" prop="versionCode" width="100">
        <template #default="{ row }">
          <span class="version-code">{{ row.versionCode }}</span>
          <el-tag v-if="row.isActive" type="success" size="small" style="margin-left: 4px">生效</el-tag>
        </template>
      </el-table-column>
      <el-table-column align="center" label="版本名称" prop="versionName" min-width="160" show-overflow-tooltip />
      <el-table-column align="center" label="状态" prop="status" width="90">
        <template #default="{ row }">
          <el-tag :type="versionStatusMap[row.status]?.type ?? 'info'" size="small">
            {{ versionStatusMap[row.status]?.text ?? row.status }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column align="center" label="是否生效" prop="isActive" width="90">
        <template #default="{ row }">
          <el-tag :type="row.isActive ? 'success' : 'info'" size="small">{{ row.isActive ? '是' : '否' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column align="center" label="创建人" prop="creator" width="80" />
      <el-table-column align="center" label="审核人" prop="reviewer" width="80">
        <template #default="{ row }">{{ row.reviewer || '-' }}</template>
      </el-table-column>
      <el-table-column align="center" label="审核时间" prop="reviewTime" width="160" :formatter="dateFormatter">
        <template #default="{ row }">{{ row.reviewTime || '-' }}</template>
      </el-table-column>
      <el-table-column align="center" label="发布时间" prop="publishedTime" width="160" :formatter="dateFormatter">
        <template #default="{ row }">{{ row.publishedTime || '-' }}</template>
      </el-table-column>
      <el-table-column align="center" label="操作" width="200" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openDetailDialog(row)">详情</el-button>
          <template v-if="row.status === 0">
            <el-button link type="primary" @click="handleSubmitReview(row.id)">提交审核</el-button>
            <el-popconfirm title="确定删除该草稿版本？" @confirm="handleDelete(row.id)">
              <template #reference>
                <el-button link type="danger">删除</el-button>
              </template>
            </el-popconfirm>
          </template>
          <template v-if="row.status === 1">
            <el-button link type="primary" @click="handleApprove(row.id)">审核通过</el-button>
            <el-button link type="danger" @click="openRejectDialog(row.id)">驳回</el-button>
          </template>
          <template v-if="row.status === 2">
            <el-popconfirm title="确定废弃该版本？" @confirm="handleDeprecate(row.id)">
              <template #reference>
                <el-button link type="danger">废弃</el-button>
              </template>
            </el-popconfirm>
          </template>
          <template v-if="row.status === 3">
            <el-button link type="primary" @click="handleSubmitReview(row.id)">重新提交</el-button>
          </template>
        </template>
      </el-table-column>
    </el-table>
    <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total" @pagination="getList" />
  </ContentWrap>

  <VersionCreateDialog ref="createDialogRef" @success="getList" />
  <VersionDetailDialog ref="detailDialogRef" />

  <el-dialog v-model="rejectVisible" title="驳回版本" width="480px">
    <el-form>
      <el-form-item label="驳回原因" required>
        <el-input v-model="rejectReason" type="textarea" :rows="3" placeholder="请输入驳回原因" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="!rejectReason.trim()" type="primary" @click="confirmReject">确认驳回</el-button>
      <el-button @click="rejectVisible = false">取消</el-button>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { reactive, ref, onMounted } from 'vue'
import { dateFormatter } from '@/utils/formatTime'
import type { VersionVO, VersionPageParams } from '@/types/label/version'
import * as VersionApi from '@/api/label/version'
import VersionCreateDialog from './components/VersionCreateDialog.vue'
import VersionDetailDialog from './components/VersionDetailDialog.vue'

defineOptions({ name: 'LabelVersion' })

const message = useMessage()

const versionStatusMap: Record<number, { text: string; type: 'info' | 'warning' | 'success' | 'danger' }> = {
  0: { text: '草稿', type: 'info' },
  1: { text: '待审核', type: 'warning' },
  2: { text: '已发布', type: 'success' },
  3: { text: '已驳回', type: 'danger' },
  4: { text: '已废弃', type: 'info' },
}

const loading = ref(false)
const total = ref(0)
const list = ref<VersionVO[]>([])
const queryParams = reactive<VersionPageParams>({
  pageNo: 1,
  pageSize: 10,
  versionCode: '',
  versionName: '',
})
const queryFormRef = ref()

const createDialogRef = ref()
const detailDialogRef = ref()

const rejectVisible = ref(false)
const rejectReason = ref('')
const rejectTargetId = ref(0)

const getList = async () => {
  loading.value = true
  try {
    const data = await VersionApi.getVersionPage(queryParams)
    list.value = data.list
    total.value = data.total
  } finally {
    loading.value = false
  }
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

const resetQuery = () => {
  queryFormRef.value?.resetFields()
  handleQuery()
}

const openCreateDialog = () => {
  createDialogRef.value?.open()
}

const openDetailDialog = (row: VersionVO) => {
  detailDialogRef.value?.open(row)
}

const handleSubmitReview = async (id: number) => {
  try {
    await VersionApi.submitReview(id)
    message.success('已提交审核')
    await getList()
  } catch {}
}

const handleApprove = async (id: number) => {
  try {
    await VersionApi.approveVersion(id)
    message.success('审核通过，版本已发布上线')
    await getList()
  } catch {}
}

const openRejectDialog = (id: number) => {
  rejectTargetId.value = id
  rejectReason.value = ''
  rejectVisible.value = true
}

const confirmReject = async () => {
  if (!rejectReason.value.trim()) return
  try {
    await VersionApi.rejectVersion(rejectTargetId.value, rejectReason.value)
    message.success('版本已驳回')
    rejectVisible.value = false
    await getList()
  } catch {}
}

const handleDeprecate = async (id: number) => {
  try {
    await VersionApi.deprecateVersion(id)
    message.success('版本已废弃')
    await getList()
  } catch {}
}

const handleDelete = async (id: number) => {
  try {
    await VersionApi.deleteVersion(id)
    message.success('删除成功')
    await getList()
  } catch {}
}

onMounted(() => {
  getList()
})
</script>

<style scoped lang="scss">
.version-code {
  font-weight: 600;
}
</style>
```

- [ ] **Step 2: 提交**

```bash
git add src/views/label/version/index.vue
git commit -m "feat(label): add version management main page"
```
