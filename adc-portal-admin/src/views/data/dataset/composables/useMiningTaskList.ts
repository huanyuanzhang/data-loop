/**
 * 「可建数据集的挖掘任务」列表
 *
 * 设计稿：仅展示「已完成」且尚未绑定数据集的挖掘任务。
 * 真接口：GET /admin-api/data/dataset/mining-task/unbound
 *   后端已经按 status=SUCCESS + boundDataset=false 过滤好；
 *   客户端仅做字段映射 totalHitCount → hitCount。
 */
import { ref } from 'vue'
import { getUnboundMiningTasks } from '@/api/data/dataset'

export interface AvailableMiningTask {
  id: number
  taskNo: string
  taskName: string
  hitCount: number
  completedAt: string
  boundDatasetId: number | null
}

export const useMiningTaskList = () => {
  const tasks = ref<AvailableMiningTask[]>([])
  const loading = ref(false)

  /**
   * 获取未绑定数据集的可用挖掘任务列表。
   * 后端已过滤 status=SUCCESS + boundDataset=false。
   */
  const fetchTasks = async () => {
    loading.value = true
    try {
      const list = await getUnboundMiningTasks()
      tasks.value = (list || []).map((t) => ({
        id: t.id,
        taskNo: t.taskNo,
        taskName: t.taskName,
        hitCount: t.totalHitCount,
        completedAt: '',
        boundDatasetId: null
      }))
    } finally {
      loading.value = false
    }
  }

  return { tasks, loading, fetchTasks }
}
