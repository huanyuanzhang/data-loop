import { defineStore } from 'pinia'
import { store } from '@/store'

/**
 * 从「挖掘任务」表格跳转到「新建数据集」时携带的预设数据。
 * - URL query 作为初始来源（可分享 / 刷新安全）
 * - Pinia 作为运行时缓存（persist 持久化，跨刷新 / 跨页）
 *
 * 锁定语义：当 store 非空时，新建数据集 Step 1 的下拉框被禁用，不允许更换任务。
 */
export interface MiningTaskPreset {
  /** 挖掘任务 ID（必填，非空时表示当前有 preset） */
  miningTaskId: number | null
  /** 挖掘任务名（用于展示） */
  miningTaskName: string
  /** 挖掘任务编号（用于展示） */
  miningTaskNo: string
  /** 命中 Clip 数（用于展示命中提示） */
  hitCount: number | null
}

export const useMiningTaskPresetStore = defineStore('miningTaskPreset', {
  state: (): MiningTaskPreset => ({
    miningTaskId: null,
    miningTaskName: '',
    miningTaskNo: '',
    hitCount: null
  }),
  getters: {
    /** 是否处于「带 preset 锁定」状态 */
    isPresetLocked: (state): boolean => state.miningTaskId !== null
  },
  actions: {
    set(payload: Omit<MiningTaskPreset, 'isPresetLocked'>) {
      this.miningTaskId = payload.miningTaskId
      this.miningTaskName = payload.miningTaskName
      this.miningTaskNo = payload.miningTaskNo
      this.hitCount = payload.hitCount
    },
    clear() {
      this.miningTaskId = null
      this.miningTaskName = ''
      this.miningTaskNo = ''
      this.hitCount = null
    }
  },
  persist: true
})

export const useMiningTaskPresetStoreWithOut = () => {
  return useMiningTaskPresetStore(store)
}
