import request from '@/config/axios'
import type {
  DashboardOverviewResponse,
  DashboardResponse,
  OperationLog
} from '@/types/label/workbench'

/**
 * 获取工作台概览数据（真实接口）
 * GET /infra/tag-dashboard/overview
 */
export async function getDashboardOverview(): Promise<DashboardOverviewResponse> {
  const res = await request.get<DashboardOverviewResponse>({
    url: '/infra/tag-dashboard/overview'
  })
  return res as DashboardOverviewResponse
}

// ── Mock 数据（最近操作日志，接口未提供，后续接入后可移除） ──

const mockRecentOperations: OperationLog[] = [
  { id: 1, operator: '张三', action: '创建新版本', target: '交通标志识别 v1.3', createdAt: '2026-07-21 10:30:00', status: 'success' },
  { id: 2, operator: '李四', action: '提交审核', target: '路面标识分割 v2.1', createdAt: '2026-07-21 09:15:00', status: 'success' },
  { id: 3, operator: '王五', action: '审核驳回', target: '车道线检测 v1.5', createdAt: '2026-07-20 16:40:00', status: 'failed' },
  { id: 4, operator: '张三', action: '上传数据', target: '行人检测 v2.0', createdAt: '2026-07-20 14:20:00', status: 'success' },
  { id: 5, operator: '赵六', action: '发布版本', target: '障碍物分类 v3.0', createdAt: '2026-07-19 11:00:00', status: 'success' }
]

/**
 * 获取最近操作日志（Mock，接口未提供）
 */
export async function getRecentOperations(): Promise<OperationLog[]> {
  await new Promise((resolve) => setTimeout(resolve, 200))
  return mockRecentOperations
}

/**
 * 获取工作台聚合数据（接口数据 + Mock 操作日志）
 */
export async function getWorkbenchDashboard(): Promise<DashboardResponse> {
  const [overview, recentOperations] = await Promise.all([
    getDashboardOverview(),
    getRecentOperations()
  ])
  return {
    overview,
    recentOperations
  }
}
