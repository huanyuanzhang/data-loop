# 标签管理工作台 设计文档

> **用于实现:** 工作台模块（标签管理的首个子页面）

---

## 1. 问题陈述

标签管理系统需要提供一个**仪表盘概览页面**，让用户进入系统后能快速掌握：
- 标签目录的整体规模和数据量
- 各目录版本的发布状态
- 近期的关键操作记录
- 版本从创建到上线的完整流转过程

## 2. 目标与非目标

### 目标
- 实现 StatCard × 4 统计卡片（标签目录、打标数据、标签版本、关联场景）
- 实现目录概览表格
- 实现最近操作时间线
- 实现版本流转说明
- 所有组件覆盖 Loading / Normal / Empty 三种状态
- Mock 数据先行，API 路径预留

### 非目标
- 不接入真实后端接口（当前阶段 mock）
- 不做国际化（项目约定直接写中文）
- 不做路由权限控制（标签管理整体路由尚未添加）

## 3. 设计

### 3.1 页面布局

```
┌──────────────────────────────────────────────────┐
│  标签管理 / 工作台                                 │
├──────────────────────────────────────────────────┤
│ ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐            │
│ │卡片 1 │ │卡片 2 │ │卡片 3 │ │卡片 4 │            │
│ └──────┘ └──────┘ └──────┘ └──────┘            │
├──────────────────────┬───────────────────────────┤
│                      │                           │
│  目录概览表格         │  最近操作                  │
│                      │                           │
│                      │                           │
│                      ├───────────────────────────┤
│                      │                           │
│                      │  版本流转                  │
│                      │                           │
├──────────────────────┴───────────────────────────┤
│  版本流转步骤条（底部全宽）                        │
└──────────────────────────────────────────────────┘
```

### 3.2 组件树

```
index.vue
├── PageHeader（面包屑 + 标题，由路由 meta 控制）
├── StatCard × 4
│   ├── accent bar（左侧 4px 彩色竖条）
│   ├── icon（右上角半透明装饰图标）
│   ├── label（标题文案）
│   ├── value（数值，带动画）
│   └── suffix（可选后缀）
├── OverviewTable
│   ├── el-table（目录概览）
│   └── 状态: loading / empty / normal
├── RecentTimeline
│   ├── el-timeline（操作记录）
│   └── 状态: loading / empty / normal
└── VersionFlow
    └── 静态版本步骤说明
```

### 3.3 数据模型

```typescript
// 工作台统计 — StatCard × 4 的数据源
interface WorkbenchStats {
  labelCatalogCount: number     // 标签目录总数
  labeledDataCount: number      // 打标数据总量
  labelVersionCount: number     // 标签版本总数
  relatedSceneCount: number     // 关联场景总数
}

// 目录概览行
interface CategoryOverview {
  id: number
  name: string                  // 目录名称
  versionCount: number          // 版本数
  dataCount: number             // 数据量
  status: string                // 状态
  updatedAt: string             // 更新时间
}

// 操作日志
interface OperationLog {
  id: number
  operator: string              // 操作人
  action: string                // 操作描述
  target: string                // 操作对象
  createdAt: string             // 操作时间
  status?: string               // 操作状态
}
```

### 3.4 API

```typescript
// api/label/workbench.ts
// 当前返回 mock，路径为真实后端路径预留

// GET /label/workbench/dashboard
// 返回工作台全部数据（合并接口）
interface DashboardResponse {
  stats: WorkbenchStats
  overviews: CategoryOverview[]
  recentOperations: OperationLog[]
}
```

### 3.5 组件 Props 接口

**StatCard.vue**
```typescript
interface StatCardProps {
  accentColor: string       // 主题色
  icon: string              // Element Plus icon
  label: string             // 标题
  value: number | string    // 数值
  suffix?: string           // 后缀
  loading?: boolean
  trend?: {
    value: number
    direction: 'up' | 'down' | 'flat'
  }
  size?: 'default' | 'small'
}
```

**OverviewTable.vue**
```typescript
interface OverviewTableProps {
  data: CategoryOverview[]
  loading?: boolean
  emptyText?: string
  height?: string | number
}
```

**RecentTimeline.vue**
```typescript
interface RecentTimelineProps {
  data: OperationLog[]
  loading?: boolean
  maxItems?: number
}
```

**VersionFlow.vue** — 纯静态展示，预留 `steps` prop 供后续动态化。

## 4. 文件清单

| 文件 | 职责 |
|---|---|
| `src/api/label/workbench.ts` | Mock API 层，返回工作台数据 |
| `src/types/label/workbench.d.ts` | 类型定义 |
| `src/views/label/workbench/index.vue` | 页面入口，组合子组件 |
| `src/views/label/workbench/components/StatCard.vue` | 统计卡片 |
| `src/views/label/workbench/components/OverviewTable.vue` | 目录概览表格 |
| `src/views/label/workbench/components/RecentTimeline.vue` | 最近操作时间线 |
| `src/views/label/workbench/components/VersionFlow.vue` | 版本流转说明 |

## 5. 设计决策

| 决策 | 选择 | 理由 |
|---|---|---|
| 数据获取 | 单接口合并返回 | 减少页面级联请求，一个 Promise.all 就行 |
| Mock 策略 | 直接写 mock 数据 + 延迟 | 接口路径已预留，后期替换 URL 即可 |
| StatCard 样式 | B: 左彩条 + 右上 icon | 用户明确选定 |
| 版本流转 | 列表式文案（非图形化） | 参考原型设计 |
| 动画 | 数值 CountTo 动画 | 企业级仪表盘常见效果 |
