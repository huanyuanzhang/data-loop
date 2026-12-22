import { defineStore } from 'pinia'
import { store } from '@/store'
import type { ClipConditionGroup, ClipMetadataFilter, ClipTimeRange } from '@/api/data/slice'

/**
 * 从「挖掘任务」跳转到「数据检索」时携带的预设条件。
 * 条件结构较大（含标签条件），走 Pinia（persist）而非 URL，避免 URL 超长。
 */
export interface ClipSearchPreset {
  /** 挖掘任务 ID（非空表示当前有 preset） */
  miningTaskId: number | null
  miningTaskName: string
  /** 挖掘任务条件快照的 collectTime；相对时间模式仅含 days（近 N 天），固定范围含 start/end */
  collectTime?: ClipTimeRange & { days?: number }
  metadataFilter?: ClipMetadataFilter
  tagFilter?: ClipConditionGroup[]
  /** 标签来源（字典 tag_source_type，多选），与 metadataFilter / tagFilter 同级 */
  resultSources?: string[]
}

export const useClipSearchPresetStore = defineStore('clipSearchPreset', {
  state: (): ClipSearchPreset => ({
    miningTaskId: null,
    miningTaskName: ''
  }),
  actions: {
    set(payload: ClipSearchPreset) {
      this.miningTaskId = payload.miningTaskId
      this.miningTaskName = payload.miningTaskName
      this.collectTime = payload.collectTime
      this.metadataFilter = payload.metadataFilter
      this.tagFilter = payload.tagFilter
      this.resultSources = payload.resultSources
    },
    clear() {
      this.miningTaskId = null
      this.miningTaskName = ''
      this.collectTime = undefined
      this.metadataFilter = undefined
      this.tagFilter = undefined
      this.resultSources = undefined
    }
  },
  persist: true
})

export const useClipSearchPresetStoreWithOut = () => {
  return useClipSearchPresetStore(store)
}
