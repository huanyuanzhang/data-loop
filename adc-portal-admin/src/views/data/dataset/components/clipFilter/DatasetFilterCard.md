# DatasetFilterCard · 数据集查询表单（可复用通用组件）

用于数据集详情页「版本」Tab 里的查询卡片：采集时间 + 7 个筛选字段 + 智能搜索 + 查询/重置。
组件**自维护筛选状态、不调接口**，把「查询 / 重置」以事件抛给使用方，使用方自行调用自己的接口。

## 快速开始

```vue
<script setup lang="ts">
import DatasetFilterCard from '@/views/data/dataset/components/clipFilter/DatasetFilterCard.vue'
import type { DatasetFilterParams } from '@/views/data/dataset/components/clipFilter/useDatasetFilter'

function handleQuery(params: DatasetFilterParams) {
  // 在这里用 params 调你的查询接口
  console.log(params)
}

function handleReset() {
  // 重置后重新查询（或用默认条件查询）
}
</script>

<template>
  <DatasetFilterCard @query="handleQuery" @reset="handleReset" />
</template>
```

## Props

| 名称 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `hiddenFields` | `FilterFieldKey[]` | `[]` | 按 key 隐藏字段（见下方字段 key 一览） |
| `showActions` | `boolean` | `true` | 是否显示「查询 / 重置」按钮区 |
| `autoQueryOnTimeRange` | `boolean` | `true` | 点击时间快捷按钮（今日/昨日/近7日/近30日）时是否自动触发查询 |

## Emits

| 事件 | 载荷 | 说明 |
|---|---|---|
| `query` | `DatasetFilterParams` | 点击「查询」或时间快捷按钮时，携带当前完整筛选参数 |
| `reset` | 无 | 点击「重置」，内部已重置回默认 |

## Slots（均带 scoped props：`{ state, patch, reset, submit }`）

| Slot | 位置 | 用途 |
|---|---|---|
| `before` | 卡片最顶部 | 前置任意内容 |
| `extraFields` | 筛选字段区末尾（自动跨整行） | 增加自定义筛选字段 |
| `smartExtra` | 智能搜索区下方 | 智能搜索扩展 |
| `extraActions` | 查询按钮左侧 | 增加额外按钮 |
| `after` | 卡片最底部 | 后置任意内容 |

### scoped props 类型

```ts
interface FilterSlotScope {
  state: DatasetFilterParams          // 当前筛选参数（响应式快照）
  patch: (partial: Partial<DatasetFilterParams>) => void
  reset: () => void
  submit: () => void
}
```

## 字段 key 一览（`hiddenFields` / `state` / `patch` 通用）

| key | 说明 |
|---|---|
| `timeRange` | 采集时间（快捷按钮 + 日期范围，整体） |
| `vehicleId` | 车辆 ID |
| `pingcode` | PingCode 编号 |
| `businessSource` | 业务来源 |
| `qualityStatus` | 质量状态 |
| `processStatus` | 处理状态 |
| `lifecycleStatus` | 生命周期 |
| `projects` | 标注项目（多选） |
| `smartSearch` | 智能搜索（整体） |

## 参数结构 `DatasetFilterParams`

```ts
interface DatasetFilterParams {
  timeRange: 'today' | 'yesterday' | '7days' | '30days' | 'custom'
  timeStart: string   // YYYY-MM-DD
  timeEnd: string     // YYYY-MM-DD
  vehicleId: string
  pingcode: string
  businessSource: string   // '' 表示全部
  qualityStatus: string
  processStatus: string
  lifecycleStatus: string
  projects: string[]
  smartChips: SmartSearchChip[]
}
```

注意：隐藏字段的值仍会保留在 `params` 中（值为默认空值），结构始终稳定，使用方按需忽略空值。

## 场景示例

### 1. 隐藏某些字段

```vue
<DatasetFilterCard :hidden-fields="['projects', 'smartSearch']" @query="handleQuery" />
```

隐藏后剩余字段按 3 列左对齐自动前移（列默认 `3`），末行不满会留空，属预期行为。

### 2. 增加一个自定义筛选字段

```vue
<DatasetFilterCard @query="handleQuery" @reset="handleReset">
  <template #extraFields="{ state, patch }">
    <label>数据来源</label>
    <input
      class="ds-input"
      :value="state.vehicleId"
      @input="patch({ vehicleId: ($event.target as HTMLInputElement).value })"
    />
  </template>
</DatasetFilterCard>
```

### 3. 增加一个额外按钮

```vue
<DatasetFilterCard @query="handleQuery">
  <template #extraActions="{ submit }">
    <button class="ds-btn" @click="exportCsv">导出 CSV</button>
  </template>
</DatasetFilterCard>
```

### 4. 换肤（CSS 变量）

```vue
<DatasetFilterCard style="--ds-filter-primary: #fa8c16" @query="handleQuery" />
```

### 5. 改列数（如 2 列）

```vue
<DatasetFilterCard style="--ds-filter-grid-cols: 2" @query="handleQuery" />
```

### 6. 隐藏所有标准筛选、只留自定义字段

```vue
<DatasetFilterCard
  :hidden-fields="[
    'timeRange', 'vehicleId', 'pingcode', 'businessSource',
    'qualityStatus', 'processStatus', 'lifecycleStatus', 'projects', 'smartSearch'
  ]"
  @query="handleQuery"
>
  <template #extraFields="{ patch }">
    <label>关键词</label>
    <input class="ds-input" @input="patch({ vehicleId: ($event.target as HTMLInputElement).value })" />
  </template>
</DatasetFilterCard>
```

## CSS 变量主题表（覆盖可改）

| 变量 | 默认值 | 说明 |
|---|---|---|
| `--ds-filter-primary` | `#1677ff` | 主色 |
| `--ds-filter-primary-hover` | `#4096ff` | 主色 hover |
| `--ds-filter-primary-bg` | `#e6f4ff` | 主色浅底 |
| `--ds-filter-primary-border` | `#91caff` | 主色描边 |
| `--ds-filter-text-primary` | `#1f2329` | 主文字 |
| `--ds-filter-text-secondary` | `#5f6368` | 次文字 |
| `--ds-filter-text-tertiary` | `#8a8f99` | 弱文字 |
| `--ds-filter-border` | `#d9d9d9` | 控件边框 |
| `--ds-filter-border-soft` | `#e5e6eb` | 软边框 |
| `--ds-filter-radius` | `6px` | 大圆角 |
| `--ds-filter-radius-sm` | `4px` | 小圆角 |
| `--ds-filter-control-height` | `30px` | 控件高度 |
| `--ds-filter-font-size` | `13px` | 字号 |
| `--ds-filter-grid-cols` | `3` | 筛选字段列数 |