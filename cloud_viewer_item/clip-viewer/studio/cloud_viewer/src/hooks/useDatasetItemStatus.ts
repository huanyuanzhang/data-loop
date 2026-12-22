/**
 * useDatasetItemStatus - Dataset 条目状态开关编排层
 *
 * 提交制翻转：请求在途禁用（显旧值）；成功（受影响行数 > 0）才按 itemId
 * 双补丁（队列项 + 页缓存）并 toast 成功；失败 toast、值不变（无需回滚）。
 * 绝不重查、不重置游标/页码；状态挂在队列项上，切走 clip 再切回状态保持。
 *
 * @module hooks/useDatasetItemStatus
 */

import { useCallback, useState } from 'react'
import { updateDatasetItemStatus } from '../services/api'
import { showToast } from '../components/ui/Toast'
import { DATASET_STATUS_LABEL, type ClipQueueItem, type DatasetClipStatus } from '../types'

interface UseDatasetItemStatusOptions {
  /** 数据集 ID（'' = 禁用） */
  datasetId: string
  /** 队列当前项（状态受控值来源） */
  current: ClipQueueItem | null
  /** 队列项状态补丁（useClipQueue.patchItemStatus） */
  patchQueueItemStatus: (itemId: number, status: DatasetClipStatus) => void
  /** 页缓存状态补丁（useDatasetClipPager.patchCachedItemStatus） */
  patchCachedItemStatus: (itemId: number, status: DatasetClipStatus) => void
}

interface UseDatasetItemStatusResult {
  /** 是否可切换（datasetId 有效 + 当前项携带 itemId/clipId/itemStatus） */
  canToggle: boolean
  /** 更新请求在途（switch 禁用） */
  updating: boolean
  toggle: (next: DatasetClipStatus) => void
}

export function useDatasetItemStatus({
  datasetId,
  current,
  patchQueueItemStatus,
  patchCachedItemStatus,
}: UseDatasetItemStatusOptions): UseDatasetItemStatusResult {
  const [updating, setUpdating] = useState(false)

  const datasetIdNum = Number(datasetId)
  const canToggle =
    datasetId !== '' &&
    Number.isInteger(datasetIdNum) &&
    datasetIdNum > 0 &&
    current?.itemId != null &&
    current?.itemStatus != null &&
    current?.clipId != null

  const toggle = useCallback(
    (next: DatasetClipStatus) => {
      const itemId = current?.itemId
      const clipId = current?.clipId
      if (!canToggle || updating || itemId == null || clipId == null || next === current?.itemStatus) return
      setUpdating(true)
      updateDatasetItemStatus({ datasetId: datasetIdNum, clipId, status: next })
        .then((affected) => {
          if (affected === 0) {
            showToast('状态未更新：条目不存在或已删除', 6000)
            return
          }
          // 按本次捕获的 itemId 补丁：响应回来时用户可能已切走 clip，依然精确命中
          patchQueueItemStatus(itemId, next)
          patchCachedItemStatus(itemId, next)
          showToast(`状态已更新：${DATASET_STATUS_LABEL[next]}`, 4000, 'success')
        })
        .catch((err) => {
          showToast(`状态更新失败：${err instanceof Error ? err.message : '未知错误'}`, 6000)
        })
        .finally(() => setUpdating(false))
    },
    [canToggle, updating, current, datasetIdNum, patchQueueItemStatus, patchCachedItemStatus],
  )

  return { canToggle, updating, toggle }
}