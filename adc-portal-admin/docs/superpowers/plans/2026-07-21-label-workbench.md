# 标签管理工作台 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现标签管理模块的"工作台"仪表盘页面，包含 4 个 StatCard、目录概览表格、最近操作时间线、版本流转说明

**Architecture:** 单页面 + 4 个子组件 + mock API 层。数据通过单接口聚合返回，所有组件覆盖 loading/normal/empty 三态

**Tech Stack:** Vue 3.5 + TypeScript 6 + Element Plus 2.13 + UnoCSS

## Global Constraints

- 不使用分号
- 单引号
- 缩进 2 空格
- 行宽 100
- 尾逗号 none
- 字段直接写中文，不使用 i18n
- 避免在 .vue 文件中添加多余的注释
- 组件的 props 定义必须完整覆盖所有使用场景（loading/empty/normal）
- API 层使用 `src/api/label/request.ts` 的自定义 request 实例

---

### Task 1: 类型定义 — `src/types/label/workbench.d.ts`

**Files:**
- Create: `src/types/label/workbench.d.ts`

**Interfaces:**
- Produces: `WorkbenchStats`, `CategoryOverview`, `OperationLog`, `DashboardResponse`, `TrendDirection`, `StatCardProps`, `OverviewTableProps`, `RecentTimelineProps`

- [ ] **Step 1: 创建类型定义文件**

```typescript
export interface WorkbenchStats {
  labelCatalogCount: number
  labeledDataCount: number
  labelVersionCount: number
  relatedSceneCount: number
}

export interface CategoryOverview {
  id: number
  name: string
  versionCount: number
  dataCount: number
  status: string
  updatedAt: string
}

export interface OperationLog {
  id: number
  operator: string
  action: string
  target: string
  createdAt: string
  status?: 'success' | 'failed' | 'pending'
}

export interface DashboardResponse {
  stats: WorkbenchStats
  overviews: CategoryOverview[]
  recentOperations: OperationLog[]
}

export type TrendDirection = 'up' | 'down' | 'flat'

export interface StatCardProps {
  accentColor: string
  icon: string
  label: string
  value: number | string
  suffix?: string
  loading?: boolean
  trend?: {
    value: number
    direction: TrendDirection
  }
  size?: 'default' | 'small'
}

export interface OverviewTableProps {
  data: CategoryOverview[]
  loading?: boolean
  emptyText?: string
  height?: string | number
}

export interface RecentTimelineProps {
  data: OperationLog[]
  loading?: boolean
  maxItems?: number
}
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
预期: 无类型错误（新文件未引用，应该安静通过）

---

### Task 2: API 层 — `src/api/label/workbench.ts`

**Files:**
- Create: `src/api/label/workbench.ts`

**Interfaces:**
- Consumes: `DashboardResponse` from `@/types/label/workbench`
- Produces: `getWorkbenchDashboard()` → `Promise<DashboardResponse>`

- [ ] **Step 1: 创建 API 文件**

```typescript
import request from './request'
import type { DashboardResponse } from '@/types/label/workbench'

const mockData: DashboardResponse = {
  stats: {
    labelCatalogCount: 128,
    labeledDataCount: 15680,
    labelVersionCount: 45,
    relatedSceneCount: 12
  },
  overviews: [
    { id: 1, name: '交通标志识别', versionCount: 3, dataCount: 2560, status: '已发布', updatedAt: '2026-07-20 14:30:00' },
    { id: 2, name: '车道线检测', versionCount: 5, dataCount: 4200, status: '草稿', updatedAt: '2026-07-19 09:15:00' },
    { id: 3, name: '行人检测', versionCount: 2, dataCount: 1800, status: '已发布', updatedAt: '2026-07-18 16:45:00' },
    { id: 4, name: '路面标识分割', versionCount: 4, dataCount: 3200, status: '审核中', updatedAt: '2026-07-17 11:20:00' },
    { id: 5, name: '障碍物分类', versionCount: 3, dataCount: 3920, status: '已发布', updatedAt: '2026-07-16 08:00:00' }
  ],
  recentOperations: [
    { id: 1, operator: '张三', action: '创建新版本', target: '交通标志识别 v1.3', createdAt: '2026-07-21 10:30:00', status: 'success' },
    { id: 2, operator: '李四', action: '提交审核', target: '路面标识分割 v2.1', createdAt: '2026-07-21 09:15:00', status: 'success' },
    { id: 3, operator: '王五', action: '审核驳回', target: '车道线检测 v1.5', createdAt: '2026-07-20 16:40:00', status: 'failed' },
    { id: 4, operator: '张三', action: '上传数据', target: '行人检测 v2.0', createdAt: '2026-07-20 14:20:00', status: 'success' },
    { id: 5, operator: '赵六', action: '发布版本', target: '障碍物分类 v3.0', createdAt: '2026-07-19 11:00:00', status: 'success' }
  ]
}

export const getWorkbenchDashboard = async (): Promise<DashboardResponse> => {
  // Mock: 模拟 300ms 网络延迟
  // 后续替换为:
  // return request.get({ url: '/label/workbench/dashboard' })
  await new Promise(resolve => setTimeout(resolve, 300))
  return mockData
}
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```
预期: 通过

---

### Task 3: StatCard 组件 — `src/views/label/workbench/components/StatCard.vue`

**Files:**
- Create: `src/views/label/workbench/components/StatCard.vue`

**Interfaces:**
- Consumes: `StatCardProps` from `@/types/label/workbench`
- Produces: 自包含统计卡片组件

- [ ] **Step 1: 创建 StatCard 组件**

```vue
<template>
  <div
    class="stat-card"
    :class="[`stat-card--${size}`]"
    :style="{ '--stat-card-accent': accentColor }"
  >
    <el-skeleton :loading="loading" animated :rows="4">
      <template #default>
        <slot name="icon">
          <div class="stat-card__icon">
            <Icon :icon="icon" />
          </div>
        </slot>
        <div class="stat-card__bar" />
        <div class="stat-card__body">
          <slot name="label">
            <div class="stat-card__label">{{ label }}</div>
          </slot>
          <div class="stat-card__value-row">
            <slot name="value">
              <span class="stat-card__value">
                <CountTo
                  v-if="isNumberVal"
                  :end-val="numericValue"
                  :duration="1500"
                  separator=","
                />
                <span v-else>--</span>
              </span>
            </slot>
            <slot name="suffix">
              <span v-if="suffix" class="stat-card__suffix">{{ suffix }}</span>
            </slot>
            <span v-if="trend" class="stat-card__trend" :class="`stat-card__trend--${trend.direction}`">
              <Icon
                :icon="trend.direction === 'up' ? 'ep:caret-top' : trend.direction === 'down' ? 'ep:caret-bottom' : 'ep:minus'"
              />
              {{ trend.value }}%
            </span>
          </div>
        </div>
        <slot name="extra" />
      </template>
    </el-skeleton>
  </div>
</template>

<script lang="ts" setup>
import { computed } from 'vue'
import type { StatCardProps } from '@/types/label/workbench'

defineOptions({ name: 'StatCard' })

const props = withDefaults(defineProps<StatCardProps>(), {
  suffix: '',
  loading: false,
  size: 'default',
  trend: undefined
})

defineSlots<{
  icon?: () => any
  label?: () => any
  value?: () => any
  suffix?: () => any
  extra?: () => any
}>()

const isNumberVal = computed(() => {
  return !props.loading && typeof props.value === 'number' && !Number.isNaN(props.value)
})

const numericValue = computed(() => {
  if (typeof props.value === 'number') return props.value
  return 0
})
</script>

<style scoped lang="scss">
.stat-card {
  --stat-card-accent: #1890ff;
  position: relative;
  background: var(--el-bg-color);
  border-radius: 8px;
  padding: 20px;
  overflow: hidden;
  transition: box-shadow 0.3s;

  &:hover {
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  }

  &--small {
    padding: 14px;
  }

  &__bar {
    position: absolute;
    top: 0;
    left: 0;
    width: 4px;
    height: 100%;
    background: var(--stat-card-accent);
    border-radius: 4px 0 0 4px;
  }

  &__icon {
    position: absolute;
    top: 12px;
    right: 16px;
    font-size: 48px;
    color: var(--stat-card-accent);
    opacity: 0.12;
    line-height: 1;
    pointer-events: none;
  }

  &__body {
    position: relative;
    z-index: 1;
  }

  &__label {
    font-size: 14px;
    color: var(--el-text-color-secondary);
    margin-bottom: 8px;
  }

  &__value-row {
    display: flex;
    align-items: baseline;
    gap: 6px;
  }

  &__value {
    font-size: 28px;
    font-weight: 600;
    color: var(--el-text-color-primary);
    line-height: 1.2;
  }

  &__suffix {
    font-size: 14px;
    color: var(--el-text-color-secondary);
  }

  &__trend {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font-size: 12px;
    margin-left: auto;

    &--up {
      color: var(--el-color-success);
    }

    &--down {
      color: var(--el-color-danger);
    }

    &--flat {
      color: var(--el-text-color-secondary);
    }
  }
}
</style>
```

注：`CountTo` 是项目已有全局组件（`src/components/CountTo/`），会被自动导入，无需手动 import。

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```

---

### Task 4: OverviewTable 组件

**Files:**
- Create: `src/views/label/workbench/components/OverviewTable.vue`

- [ ] **Step 1: 创建 OverviewTable 组件**

```vue
<template>
  <div class="overview-table">
    <slot name="header">
      <div class="overview-table__header">
        <span class="overview-table__title">目录概览</span>
      </div>
    </slot>
    <el-table
      v-loading="loading"
      :data="resolvedData"
      :height="height"
      stripe
      border
      :empty-text="emptyText"
      style="width: 100%"
    >
      <el-table-column label="目录名称" prop="name" min-width="160" />
      <el-table-column label="版本数" prop="versionCount" width="100" align="center" />
      <el-table-column label="数据量" prop="dataCount" width="100" align="center" />
      <el-table-column label="状态" prop="status" width="100" align="center">
        <template #default="{ row }">
          <el-tag
            :type="row.status === '已发布' ? 'success' : row.status === '审核中' ? 'warning' : 'info'"
            size="small"
          >
            {{ row.status }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="更新时间" prop="updatedAt" width="180" align="center" />
    </el-table>
  </div>
</template>

<script lang="ts" setup>
import type { CategoryOverview } from '@/types/label/workbench'

defineOptions({ name: 'OverviewTable' })

const props = withDefaults(defineProps<{
  data: CategoryOverview[]
  loading?: boolean
  emptyText?: string
  height?: string | number
}>(), {
  loading: false,
  emptyText: '暂无目录概览数据'
})

defineSlots<{
  header?: () => any
}>()

const resolvedData = computed(() => {
  if (props.loading) return [] as CategoryOverview[]
  return props.data
})
</script>

<style scoped lang="scss">
.overview-table {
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
}
</style>
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```

---

### Task 5: RecentTimeline 组件

**Files:**
- Create: `src/views/label/workbench/components/RecentTimeline.vue`

- [ ] **Step 1: 创建 RecentTimeline 组件**

```vue
<template>
  <div class="recent-timeline">
    <div class="recent-timeline__header">
      <span class="recent-timeline__title">最近操作</span>
    </div>
    <el-skeleton :loading="loading" animated :count="3" :rows="2">
      <template #default>
        <el-timeline v-if="resolvedData.length > 0">
          <el-timeline-item
            v-for="item in resolvedData"
            :key="item.id"
            :timestamp="item.createdAt"
            placement="top"
            :color="item.status === 'failed' ? 'var(--el-color-danger)' : item.status === 'pending' ? 'var(--el-color-warning)' : 'var(--el-color-success)'"
          >
            <slot name="item" :data="item">
              <div class="recent-timeline__content">
                <span class="recent-timeline__operator">{{ item.operator }}</span>
                <span class="recent-timeline__action">{{ item.action }}</span>
                <span class="recent-timeline__target">{{ item.target }}</span>
              </div>
            </slot>
          </el-timeline-item>
        </el-timeline>
        <el-empty v-else :description="emptyText" :image-size="80" />
      </template>
    </el-skeleton>
  </div>
</template>

<script lang="ts" setup>
import type { OperationLog } from '@/types/label/workbench'

defineOptions({ name: 'RecentTimeline' })

const props = withDefaults(defineProps<{
  data: OperationLog[]
  loading?: boolean
  maxItems?: number
  emptyText?: string
}>(), {
  loading: false,
  maxItems: 5,
  emptyText: '暂无最近操作记录'
})

defineSlots<{
  item?: (scope: { data: OperationLog }) => any
}>()

const resolvedData = computed(() => {
  if (props.loading) return [] as OperationLog[]
  return props.data.slice(0, props.maxItems)
})
</script>

<style scoped lang="scss">
.recent-timeline {
  &__header {
    margin-bottom: 16px;
  }

  &__title {
    font-size: 16px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }

  &__content {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: baseline;
    font-size: 14px;
    line-height: 1.6;
  }

  &__operator {
    font-weight: 500;
    color: var(--el-text-color-primary);
  }

  &__action {
    color: var(--el-text-color-secondary);
  }

  &__target {
    color: var(--el-color-primary);
    font-weight: 500;
  }
}
</style>
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```

---

### Task 6: VersionFlow 组件

**Files:**
- Create: `src/views/label/workbench/components/VersionFlow.vue`

- [ ] **Step 1: 创建 VersionFlow 组件**

```vue
<template>
  <div class="version-flow">
    <div class="version-flow__header">
      <span class="version-flow__title">版本流转</span>
    </div>
    <el-steps :active="steps.filter(s => s.active).length" align-center>
      <el-step
        v-for="step in steps"
        :key="step.title"
        :title="step.title"
        :description="step.description"
        :status="step.active ? 'process' : step.completed ? 'finish' : 'wait'"
      />
    </el-steps>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'VersionFlow' })

interface VersionFlowStep {
  title: string
  description: string
  active: boolean
  completed: boolean
}

const steps: VersionFlowStep[] = [
  { title: '创建版本', description: '基于当前目录数据创建标签版本，初始化版本内容', active: false, completed: true },
  { title: '数据标注', description: '对版本内的数据进行标注和修订，完善标签质量', active: false, completed: true },
  { title: '版本审核', description: '提交审核，由审核人员检查标签准确性和完整性', active: true, completed: false },
  { title: '发布上线', description: '审核通过后发布版本，供下游场景消费使用', active: false, completed: false }
]
</script>

<style scoped lang="scss">
.version-flow {
  &__header {
    margin-bottom: 24px;
  }

  &__title {
    font-size: 16px;
    font-weight: 600;
    color: var(--el-text-color-primary);
  }
}
</style>
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```

---

### Task 7: 页面入口 — `src/views/label/workbench/index.vue`

**Files:**
- Create: `src/views/label/workbench/index.vue`

**Interfaces:**
- Consumes: `getWorkbenchDashboard` from `@/api/label/workbench`, `DashboardResponse` from `@/types/label/workbench`, and all 4 components

- [ ] **Step 1: 创建页面入口**

```vue
<template>
  <div class="workbench">
    <el-alert
      v-if="error"
      :title="error"
      type="error"
      show-icon
      closable
      class="mb-16px"
    >
      <template #action>
        <el-button size="small" type="danger" @click="fetchData">重试</el-button>
      </template>
    </el-alert>

    <div class="workbench__stats">
      <StatCard
        accent-color="#1890ff"
        icon="ep:folder-opened"
        label="标签目录"
        :value="data?.stats.labelCatalogCount"
        suffix="个"
        :loading="loading"
      />
      <StatCard
        accent-color="#52c41a"
        icon="ep:data-board"
        label="打标数据"
        :value="data?.stats.labeledDataCount"
        suffix="条"
        :loading="loading"
        :trend="{ value: 12.5, direction: 'up' }"
      />
      <StatCard
        accent-color="#722ed1"
        icon="ep:collection-tag"
        label="标签版本"
        :value="data?.stats.labelVersionCount"
        suffix="个"
        :loading="loading"
        :trend="{ value: 3.2, direction: 'up' }"
      />
      <StatCard
        accent-color="#fa8c16"
        icon="ep:connection"
        label="关联场景"
        :value="data?.stats.relatedSceneCount"
        suffix="个"
        :loading="loading"
      />
    </div>

    <div class="workbench__main">
      <div class="workbench__overview">
        <OverviewTable
          :data="data?.overviews ?? []"
          :loading="loading"
          height="auto"
        />
      </div>
      <div class="workbench__side">
        <RecentTimeline
          :data="data?.recentOperations ?? []"
          :loading="loading"
          :max-items="5"
        />
      </div>
    </div>

    <div class="workbench__flow">
      <VersionFlow />
    </div>
  </div>
</template>

<script lang="ts" setup>
import { ref, onMounted, onActivated } from 'vue'
import { getWorkbenchDashboard } from '@/api/label/workbench'
import type { DashboardResponse } from '@/types/label/workbench'
import StatCard from './components/StatCard.vue'
import OverviewTable from './components/OverviewTable.vue'
import RecentTimeline from './components/RecentTimeline.vue'
import VersionFlow from './components/VersionFlow.vue'

defineOptions({ name: 'LabelWorkbench' })

const loading = ref(true)
const error = ref<string | null>(null)
const data = ref<DashboardResponse | null>(null)

const fetchData = async () => {
  loading.value = true
  error.value = null
  try {
    data.value = await getWorkbenchDashboard()
  } catch (e) {
    error.value = '加载工作台数据失败'
    console.error('[LabelWorkbench] fetchData error:', e)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  fetchData()
})

onActivated(() => {
  fetchData()
})
</script>

<style scoped lang="scss">
.workbench {
  display: flex;
  flex-direction: column;
  gap: 20px;

  &__stats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 16px;
  }

  &__main {
    display: grid;
    grid-template-columns: 1fr 360px;
    gap: 16px;
    align-items: start;
  }

  &__overview {
    background: var(--el-bg-color);
    border-radius: 8px;
    padding: 20px;
  }

  &__side {
    background: var(--el-bg-color);
    border-radius: 8px;
    padding: 20px;
  }

  &__flow {
    background: var(--el-bg-color);
    border-radius: 8px;
    padding: 20px;
  }
}

@media (max-width: 1200px) {
  .workbench {
    &__stats {
      grid-template-columns: repeat(2, 1fr);
    }

    &__main {
      grid-template-columns: 1fr;
    }
  }
}
</style>
```

- [ ] **Step 2: 验证**

```bash
pnpm.CMD ts:check
```

---

### 验证清单

- [ ] `pnpm ts:check` 通过
- [ ] `pnpm dev` 能正常启动并访问工作台页面
- [ ] StatCard 展示 4 种颜色卡片（蓝/绿/紫/橙），左侧 4px 彩色竖条
- [ ] StatCard loading 时显示 el-skeleton，隐藏 CountTo 动画
- [ ] StatCard normal 时显示 CountTo 数字动画
- [ ] StatCard empty（value=null/undefined）时显示 `--`
- [ ] StatCard trend 箭头方向正确（up/down/flat）
- [ ] OverviewTable 展示 5 条目录数据，状态列用 el-tag 区分颜色
- [ ] OverviewTable loading 时 el-table 显示 loading spinner
- [ ] RecentTimeline 展示 5 条操作记录，状态颜色正确（success=绿/failed=红）
- [ ] RecentTimeline loading 时显示 el-skeleton
- [ ] RecentTimeline 空数据时显示 el-empty
- [ ] VersionFlow 展示 4 步流转说明，当前步骤高亮（审核中）
- [ ] 页面布局适配 1200px 以下屏幕（响应式缩为一列）
- [ ] 接口失败时显示 el-alert 错误提示 + 重试按钮
- [ ] 路由 keep-alive 切换回来后自动刷新数据（onActivated）
