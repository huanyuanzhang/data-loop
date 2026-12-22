
import { useUrlTableState } from '@/hooks/web/useUrlTableState'
/**
 * 人员访问码列表状态与逻辑
 *
 * 职责：分页、加载、查询/重置、新增/编辑、停用
 */
import { ref } from 'vue'
import { useMessage } from '@/hooks/web/useMessage'
import * as CollectTagApi from '@/api/label/collect-tag'
import type { AccessCode, AccessCodeQuery, AccessCodeSaveReq } from '@/types/label/collect-tag'
import { DEFAULT_PAGE_SIZE } from '../constants'

export const useAccessCode = () => {
  const message = useMessage()

  const loading = ref(false)
  const list = ref<AccessCode[]>([])
  const total = ref(0)

  const queryParams = ref<AccessCodeQuery>({
    tagger: '',
    codeStatus: '',
    pageNo: 1,
    pageSize: DEFAULT_PAGE_SIZE
  })

  const { syncToUrl: syncTableToUrl, reset: resetTableState } = useUrlTableState(queryParams, { onRestore: () => { void fetchList() } })

const fetchList = async () => {
  syncTableToUrl()
    loading.value = true
    try {
      const data = await CollectTagApi.getAccessCodePage(queryParams.value)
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
    queryParams.value = { tagger: '', codeStatus: '', pageNo: 1, pageSize: DEFAULT_PAGE_SIZE }
    return fetchList()
  }

  /** 新增/编辑访问码（有无 id 区分） */
  const saveCode = async (payload: AccessCodeSaveReq): Promise<boolean> => {
    try {
      if (payload.id != null) {
        await CollectTagApi.updateAccessCode(payload)
        message.success('访问码已更新')
      } else {
        await CollectTagApi.createAccessCode(payload)
        message.success('访问码已生成，请在列表中查看明文')
      }
      await fetchList()
      return true
    } catch {
      return false
    }
  }

  /** 停用访问码 */
  const disableCode = async (row: AccessCode): Promise<boolean> => {
    try {
      await message.confirm(`停用后「${row.tagger}」不能再凭此码登录计划，确认停用？`, '停用人员访问码')
    } catch {
      return false
    }
    try {
      await CollectTagApi.disableAccessCode(row.id)
      message.success('访问码已停用')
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
    queryParams,
    fetchList,
    handleQuery,
    resetQuery,
    saveCode,
    disableCode
  }
}