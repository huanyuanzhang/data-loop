// ── 工作台概览接口（GET /infra/tag-dashboard/overview） ──

/**
 * 目录状态枚举
 * 1 = 启用，0 = 下线，2 = 审核中
 * 注意：后续后端可能会扩展，预留扩展接口，使用时通过 statusToMeta 统一映射
 */
export type CategoryStatus = number

export interface CategoryStatusMeta {
  label: string
  tagType: 'success' | 'info' | 'warning' | 'primary' | 'danger'
  color: string
}

/**
 * 目录概览项（对应接口 categoryOverviewList 数组元素）
 */
export interface CategoryOverview {
  categoryId: number
  categoryCode: string
  categoryName: string
  childCategoryCount: number
  tagCount: number
  status: CategoryStatus
}

/**
 * 工作台概览响应（对应接口 data 字段）
 */
export interface DashboardOverviewResponse {
  rootCategoryCount: number
  totalTagCount: number
  activeVersionCode: string
  tagResultCount: number
  categoryOverviewList: CategoryOverview[]
}

// ── 以下为前端 Mock 数据相关类型（接口暂未提供，后续接入后可移除） ──

/**
 * 操作日志（Mock，接口未提供）
 */
export interface OperationLog {
  id: number
  operator: string
  action: string
  target: string
  createdAt: string
  status?: 'success' | 'failed' | 'pending'
}

/**
 * 工作台聚合数据（接口数据 + Mock 操作日志）
 */
export interface DashboardResponse {
  overview: DashboardOverviewResponse
  recentOperations: OperationLog[]
}

// ── 组件 Props 类型 ──

export type TrendDirection = 'up' | 'down' | 'flat'

export interface StatCardProps {
  accentColor: string
  icon: string
  label: string
  value?: number | string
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
