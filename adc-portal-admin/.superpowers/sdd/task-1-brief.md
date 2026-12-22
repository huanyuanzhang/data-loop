# Task 1: 类型定义 — `src/types/label/workbench.d.ts`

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
