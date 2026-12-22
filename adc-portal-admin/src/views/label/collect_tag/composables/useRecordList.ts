
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
/**
 * 打标记录列表状态与逻辑
 *
 * 职责：分页、筛选（主 5 项 + 更多 6 项）、批量操作（确认/撤回/作废）
 */
import { computed, ref } from 'vue'
import { useMessage } from '@/hooks/web/useMessage'
import * as CollectTagApi from '@/api/label/collect-tag'
import type { CollectRecord, RecordAction, RecordQuery } from '@/types/label/collect-tag'
import { DEFAULT_PAGE_SIZE, RECORD_BATCH_MAX, RECORD_DATE_MAX_DAYS } from '../constants'

interface Option {
  label: string
  value: string
}

const daySpan = (a?: string, b?: string): number => {
  if (!a || !b) return 0
  return (
    Math.round(
      (new Date(String(b).replace(/-/g, '/')).getTime() -
        new Date(String(a).replace(/-/g, '/')).getTime()) /
        86400000
    ) + 1
  )
}

export const useRecordList = () => {
  const message = useMessage()

  const loading = ref(false)
  const list = ref<CollectRecord[]>([])
  const total = ref(0)
  const selected = ref<number[]>([])
  /** 是否展开更多筛选 */
  const moreVisible = ref(false)

  const queryParams = ref<RecordQuery>({
    id: '',
    planId: '',
    taskId: '',
    vehicleNo: '',
    tagCode: '',
    categoryCode: '',
    tagValue: '',
    recordStatusList: [],
    inputMode: '',
    tagger: '',
    bizDateFrom: '',
    bizDateTo: '',
    createTimeStart: '',
    createTimeEnd: '',
    orderBy: '',
    pageNo: 1,
    pageSize: DEFAULT_PAGE_SIZE
  })

  // 更多筛选里的下拉选项（标签目录 / 标签）
  const categoryOptions = ref<Option[]>([])
  const tagOptions = ref<Option[]>([])

  /** 业务日期范围校验 */
  const dateError = computed(() => {
    const { bizDateFrom, bizDateTo } = queryParams.value
    if (bizDateFrom && bizDateTo && bizDateFrom > bizDateTo) {
      return '业务日期起不能晚于业务日期止'
    }
    const span = daySpan(bizDateFrom, bizDateTo)
    if (span > RECORD_DATE_MAX_DAYS) {
      return `业务日期范围不得超过 ${RECORD_DATE_MAX_DAYS} 天（当前 ${span} 天）`
    }
    return ''
  })

  /** 加载「标签目录 / 标签」下拉选项（来自已发布标签树） */
  const loadFilterOptions = async () => {
    try {
      const tree = await CollectTagApi.getCollectTagTree()
      const cats: Option[] = []
      const tags: Option[] = []
      const walk = (nodes: typeof tree.tree, depth: number) => {
        for (const node of nodes) {
          cats.push({ label: '　'.repeat(depth) + node.categoryName, value: node.categoryCode })
          for (const tag of node.tags ?? []) {
            tags.push({ label: tag.tagName, value: tag.tagCode })
          }
          walk(node.children ?? [], depth + 1)
        }
      }
      walk(tree.tree, 0)
      categoryOptions.value = cats
      tagOptions.value = tags
    } catch {
      categoryOptions.value = []
      tagOptions.value = []
    }
  }

  const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void fetchList() } })

const fetchList = async () => {
  syncTableToUrl()
    loading.value = true
    try {
      const data = await CollectTagApi.getRecordPage(queryParams.value)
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
    queryParams.value = {
      id: '',
      planId: '',
      taskId: '',
      vehicleNo: '',
      tagCode: '',
      categoryCode: '',
      tagValue: '',
      recordStatusList: [],
      inputMode: '',
      tagger: '',
      bizDateFrom: '',
      bizDateTo: '',
      createTimeStart: '',
      createTimeEnd: '',
      orderBy: '',
      pageNo: 1,
      pageSize: DEFAULT_PAGE_SIZE
    }
    selected.value = []
    return fetchList()
  }

  /** 批量操作（confirm 确认 / withdraw 撤回 / invalidate 作废） */
  const batchAct = async (ids: number[], action: RecordAction): Promise<boolean> => {
    if (!ids.length) {
      message.warning('请先勾选要操作的打标记录')
      return false
    }
    if (ids.length > RECORD_BATCH_MAX) {
      message.warning(`单次批量操作不得超过 ${RECORD_BATCH_MAX} 条`)
      return false
    }
    const text = { confirm: '确认', withdraw: '撤回', invalidate: '作废' }[action]
    try {
      await message.confirm(
        `确定${text}选中的 ${ids.length} 条打标记录？仅更改记录状态，不会自动重算 CLIP 或更改已有打标结果。`,
        `${text}打标记录`
      )
    } catch {
      return false
    }
    try {
      const res = await CollectTagApi.actRecords(ids, action)
      message.success(`已${text} ${res ?? ids.length} 条记录`)
      selected.value = []
      await fetchList()
      return true
    } catch {
      return false
    }
  }

  /** 单条操作（操作列里的确认/撤回/作废） */
  const actOne = (row: CollectRecord, action: RecordAction) => batchAct([row.id], action)

  return {
    loading,
    list,
    total,
    selected,
    moreVisible,
    queryParams,
    categoryOptions,
    tagOptions,
    dateError,
    loadFilterOptions,
    fetchList,
    handleQuery,
    resetQuery,
    batchAct,
    actOne
  }
}