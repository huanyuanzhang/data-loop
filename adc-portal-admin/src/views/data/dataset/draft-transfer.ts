import type { ClipVO } from '@/api/data/slice'
import {
  useDatasetClipDraftStoreWithOut,
  type DatasetClipDraftSource,
  type DatasetClipDraftStatus
} from '@/store/modules/datasetClipDraft'

/**
 * 「圈选 Clip → 新建数据集」的跨路由草稿门面。
 *
 * - 草稿内容只有 clipNo（新建页只用它拼 textarea / previewOverview 入参），
 *   不再把完整 ClipVO 塞进浏览器存储。
 * - 读取不删除：F5、路由往返、取消后重进都能恢复；显式 `clear` 才清理。
 */
export interface ManualDatasetDraft {
  clipNos: string[]
  source: DatasetClipDraftSource | ''
  createdAt: number
}

export interface ReadManualDatasetDraftResult {
  status: DatasetClipDraftStatus
  draft?: ManualDatasetDraft
}

/** 写入草稿：返回 false 表示存储失败（配额 / 隐私模式），调用方需提示用户 */
export const saveManualDatasetDraft = (clips: ClipVO[], source: DatasetClipDraftSource): boolean => {
  const store = useDatasetClipDraftStoreWithOut()
  const clipNos = (clips || [])
    .map((clip) => (typeof clip?.clipNo === 'string' ? clip.clipNo : ''))
    .filter((no) => Boolean(no))
  return store.save(clipNos, source)
}

/** 读取草稿（不删除）。status 区分「没有草稿」与「有但不可用」 */
export const readManualDatasetDraft = (): ReadManualDatasetDraftResult => {
  const store = useDatasetClipDraftStoreWithOut()
  const status = store.hydrate()
  if (status !== 'ok') return { status }
  return {
    status,
    draft: {
      clipNos: [...store.clipNos],
      source: store.source,
      createdAt: store.createdAt
    }
  }
}

/** 清空草稿（用户主动取消 / 提交成功后调用） */
export const clearManualDatasetDraft = () => {
  useDatasetClipDraftStoreWithOut().clear()
}