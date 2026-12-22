# Task 2: API 层 — `src/api/label/workbench.ts`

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
