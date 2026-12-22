
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
/**
 * 数据集列表的状态与查询逻辑
 *
 * 职责：分页参数、loading、列表数据、查询/重置、归档
 * 不涉及：UI 渲染、Element Plus 组件
 */
import { computed, ref } from 'vue'
import * as DatasetApi from '@/api/data/dataset'
import type { DatasetPageReqVO, DatasetRespVO } from '@/api/data/dataset'
import { DEFAULT_PAGE_SIZE } from '../constants'

export const useDatasetList = () => {
  const message = useMessage()

  const loading = ref(false)
  const list = ref<DatasetRespVO[]>([])
  const total = ref(0)

  const queryParams = ref<DatasetPageReqVO>({
    pageNo: 1,
    pageSize: DEFAULT_PAGE_SIZE,
    name: '',
    datasetNo: '',
    keyword: '',
    datasetType: '',
    usageType: '',
    sourceType: '',
    status: '',
    creator: '',
    taskTypeList: []
  })

  /** 列表为空时是否显示空态 */
  const isEmpty = computed(() => !loading.value && list.value.length === 0)

  const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void fetchList() } })

const fetchList = async () => {
  syncTableToUrl()
    loading.value = true
    try {
      const data = await DatasetApi.getDatasetPage(queryParams.value)
      list.value = data?.list || []
      total.value = data?.total || 0
    } finally {
      loading.value = false
    }
  }

  const handleQuery = () => {
    queryParams.value.pageNo = 1
    return fetchList()
  }

  const resetQuery = () => {
  resetTableState()
    queryParams.value = {
      pageNo: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      name: '',
      datasetNo: '',
      keyword: '',
      datasetType: '',
      usageType: '',
      sourceType: '',
      status: '',
      creator: '',
      taskTypeList: []
    }
    return fetchList()
  }

  /**
   * 归档单个数据集。归档成功后自动刷新列表。
   * 用户取消时静默返回。
   */
  const archive = async (row: DatasetRespVO): Promise<boolean> => {
    try {
      await message.confirm(`确认归档数据集「${row.name}」吗？归档后将不可继续使用。`)
    } catch {
      return false
    }
    try {
      await DatasetApi.archiveDataset(row.id)
      message.success(`数据集「${row.name}」已归档`)
      await fetchList()
      return true
    } catch {
      return false
    }
  }

  /**
   * 删除单个数据集（逻辑删除，仅送标数据集）。删除成功后自动刷新列表。
   * 用户取消时静默返回。
   */
  const remove = async (row: DatasetRespVO): Promise<boolean> => {
    try {
      await message.confirm(
        `确认删除数据集「${row.name}」吗？操作不可恢复。`
      )
    } catch {
      return false
    }
    try {
      await DatasetApi.deleteDataset(row.id)
      message.success(`数据集「${row.name}」已删除`)
      await fetchList()
      return true
    } catch {
      return false
    }
  }

  return {
    // state（只读语义，调用方不应直接改；如需查询请走 handleQuery / resetQuery）
    loading,
    list,
    total,
    queryParams,
    isEmpty,
    // actions
    fetchList,
    handleQuery,
    resetQuery,
    archive,
    remove
  }
}
