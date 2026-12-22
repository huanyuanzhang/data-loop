
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
/**
 * 打标计划列表状态与查询逻辑
 *
 * 职责：分页、loading、列表数据、查询/重置、复制共享链接
 * 不涉及：UI 渲染、Element Plus 组件
 */
import { ref } from 'vue'
import { useMessage } from '@/hooks/web/useMessage'
import * as CollectTagApi from '@/api/label/collect-tag'
import type { CollectPlan, PlanPageQuery } from '@/types/label/collect-tag'
import { DEFAULT_PAGE_SIZE } from '../constants'
import { buildShareLink, copyText } from '../formatters'

export const usePlanList = () => {
  const message = useMessage()

  const loading = ref(false)
  const list = ref<CollectPlan[]>([])
  const total = ref(0)

  const queryParams = ref<PlanPageQuery>({
    planName: '',
    planStatus: '',
    planNo: '',
    pageNo: 1,
    pageSize: DEFAULT_PAGE_SIZE
  })

  const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void fetchList() } })

const fetchList = async () => {
  syncTableToUrl()
    loading.value = true
    try {
      const data = await CollectTagApi.getPlanPage(queryParams.value)
      list.value = data?.list ?? []
      total.value = data?.total ?? 0
    } catch {
      list.value = []
      total.value = 0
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
      planName: '',
      planStatus: '',
      planNo: '',
      pageNo: 1,
      pageSize: DEFAULT_PAGE_SIZE
    }
    return fetchList()
  }

  /** 复制计划共享链接 */
  const copyLink = async (plan: CollectPlan) => {
    const link = buildShareLink(plan.planNo)
    const ok = await copyText(link)
    if (ok) {
      message.success('链接已复制')
    } else {
      message.warning('复制失败，请手动复制')
    }
  }

  return {
    loading,
    list,
    total,
    queryParams,
    fetchList,
    handleQuery,
    resetQuery,
    copyLink
  }
}