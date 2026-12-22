
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
/**
 * CLIP 台账列表状态与逻辑
 *
 * 职责：分页、筛选、批量重匹配
 */
import { computed, ref } from 'vue'
import { useMessage } from '@/hooks/web/useMessage'
import * as CollectTagApi from '@/api/label/collect-tag'
import type { ClipQuery, CollectClip } from '@/types/label/collect-tag'
import { CLIP_BATCH_MAX, DEFAULT_PAGE_SIZE } from '../constants'

const pad2 = (n: number) => String(n).padStart(2, '0')

const formatInputDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

/** 默认业务日期范围：今天往前推 2 周 */
const getDefaultDateRange = () => {
  const end = new Date()
  const start = new Date(end.getTime() - 14 * 24 * 60 * 60 * 1000)
  return { start: formatInputDate(start), end: formatInputDate(end) }
}

export const useClipList = () => {
  const message = useMessage()

  const loading = ref(false)
  const list = ref<CollectClip[]>([])
  const total = ref(0)
  const selected = ref<number[]>([])

  const defaultRange = getDefaultDateRange()
  const queryParams = ref<ClipQuery>({
    vehicleNo: '',
    bizDateFrom: defaultRange.start,
    bizDateTo: defaultRange.end,
    matchStatus: '',
    clipId: '',
    pageNo: 1,
    pageSize: DEFAULT_PAGE_SIZE
  })

  /** 筛选校验：车编号或业务日期至少填一项 */
  const filterError = computed(() => {
    const { vehicleNo, bizDateFrom, bizDateTo } = queryParams.value
    const hasBizDate = bizDateFrom || bizDateTo
    if (bizDateFrom && bizDateTo && bizDateFrom > bizDateTo) {
      return '业务日期起不能晚于业务日期止'
    }
    if (!vehicleNo.trim() && !hasBizDate) {
      return '请先填写车编号或业务日期，缩小查询范围'
    }
    return ''
  })

  const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void fetchList() } })

const fetchList = async () => {
  syncTableToUrl()
    loading.value = true
    try {
      const data = await CollectTagApi.getClipPage(queryParams.value)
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
    selected.value = []
    return fetchList()
  }

  const resetQuery = () => {
  resetTableState()
    const range = getDefaultDateRange()
    queryParams.value = {
      vehicleNo: '',
      bizDateFrom: range.start,
      bizDateTo: range.end,
      matchStatus: '',
      clipId: '',
      pageNo: 1,
      pageSize: DEFAULT_PAGE_SIZE
    }
    selected.value = []
    return fetchList()
  }

  /** 批量重匹配（返回成功条数） */
  const rematch = async (ids: number[]): Promise<boolean> => {
    if (!ids.length) {
      message.warning('请先勾选要重算的 CLIP')
      return false
    }
    if (ids.length > CLIP_BATCH_MAX) {
      message.warning(`单次批量重算不得超过 ${CLIP_BATCH_MAX} 个`)
      return false
    }
    try {
      const count = await CollectTagApi.rematchClips(ids)
      message.success(`重新匹配完成，成功 ${count ?? 0} 个`)
      selected.value = []
      await fetchList()
      return true
    } catch {
      return false
    }
  }

  return {
    loading,
    list,
    total,
    selected,
    queryParams,
    filterError,
    fetchList,
    handleQuery,
    resetQuery,
    rematch
  }
}