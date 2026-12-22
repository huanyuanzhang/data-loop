/**
 * 打标计划详情状态与逻辑
 *
 * 职责：加载计划详情、重置共享链接
 */
import { ref } from 'vue'
import { useMessage } from '@/hooks/web/useMessage'
import * as CollectTagApi from '@/api/label/collect-tag'
import type { CollectPlanDetail } from '@/types/label/collect-tag'

export const usePlanDetail = () => {
  const message = useMessage()

  const loading = ref(false)
  const plan = ref<CollectPlanDetail | null>(null)
  const resetting = ref(false)

  const load = async (id: number) => {
    loading.value = true
    try {
      plan.value = await CollectTagApi.getPlanDetail(id)
    } catch {
      plan.value = null
    } finally {
      loading.value = false
    }
  }

  /** 重置共享链接（旧链接立即失效） */
  const resetLink = async (id: number): Promise<boolean> => {
    if (!plan.value) return false
    try {
      await message.confirm(
        `确认重置共享链接？旧链接立即失效，已打开的页面下次操作时需要重新进入。`,
        '重置共享链接'
      )
    } catch {
      return false
    }
    resetting.value = true
    try {
      await CollectTagApi.resetPlanLink(id)
      message.success('共享链接已重置，旧链接立即失效')
      await load(id)
      return true
    } catch {
      return false
    } finally {
      resetting.value = false
    }
  }

  return { loading, plan, resetting, load, resetLink }
}