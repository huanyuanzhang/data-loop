/**
 * useTagDrafts - 打标草稿状态机
 *
 * 草稿来源（均仅存前端内存，「保存草稿」才批量提交入库）：
 *   - 打标面板：止帧完成 → 新增草稿（operationType=1）；
 *   - 已打标签反馈：选定单个区间 → 一条修改草稿（operationType=2）
 *     或删除草稿（operationType=3，tagValue 为空）。
 *     反馈草稿携带 groupKey（摘要行组键），按组键 + 区间精确覆盖 / 删除。
 *
 * 保存草稿批量提交入库（后端单事务整批回滚），成功后清空草稿。
 * 草稿不可编辑，只能删除。
 *
 * 帧号约定：与标注域一致，1-based 显示帧号。
 *
 * @module hooks/useTagDrafts
 */

import { useCallback, useMemo, useRef, useState } from 'react'

import type { OperationType } from '../services/tagModifyApi'
import { submitTagModifyBatch } from '../services/tagModifyApi'

/** 打标草稿（打标面板止帧 / 已打标签反馈产生；未入库） */
export interface TagDraft {
  draftId: number
  /** 所属 clip（提交与清理均按 clip 隔离） */
  clipNo: string
  tagCode: string
  tagName: string
  /** 新值（删除草稿为空字符串，提交后后端置 NULL） */
  tagValue: string
  /** ENUM / NUMBER / BOOL */
  valueType: string
  /** 起始时间（纳秒字符串，帧 timestamp） */
  startTime: string
  /** 结束时间（纳秒字符串，帧 timestamp） */
  endTime: string
  /** 起帧（1-based 显示帧号，展示用） */
  startFrame: number
  /** 止帧（1-based 显示帧号，展示用） */
  endFrame: number
  /** 操作类型：1=新增（打标面板）2=修改 3=删除（反馈） */
  operationType: OperationType
  /** 帧级目标标识（反馈草稿携带摘要行 targetId；可空） */
  targetId?: string
  /** 修改/删除前的旧值（反馈草稿；取结果表真实值，展示「旧→新」用） */
  oldValue?: string
  /** 反馈组键（摘要行组键；结合起止时间戳精确覆盖/删除单区间。打标面板草稿无组键） */
  groupKey?: string
  /** 修改原因（反馈表单选填） */
  remark?: string
  /** 打标完成时间（本地时间文案） */
  createdAt: string
}

export interface TagDraftsApi {
  /** 当前 clip 的草稿 */
  drafts: TagDraft[]
  /** 保存进行中（保存按钮禁用态） */
  saving: boolean
  /** 新增草稿（打标止帧完成 / 反馈时调用） */
  addDraft: (draft: Omit<TagDraft, 'draftId' | 'createdAt'>) => void
  /** 删除草稿 */
  removeDraft: (draftId: number) => void
  /** 删除同组键下指定区间的草稿（反馈覆盖/撤销精确到区间；组键为空时不处理） */
  removeDraftSegment: (groupKey: string, startTime: string, endTime: string) => void
  /**
   * 保存全部草稿：批量提交（任一失败整批回滚，草稿全部保留）。
   * 成功 → 清空草稿并返回保存条数
   */
  saveAll: () => Promise<number>
  /** 清空草稿（切走拦截确认丢弃时调用） */
  clearAll: () => void
}

function localTime(): string {
  return new Date().toLocaleString('zh-CN', { hour12: false }).replaceAll('/', '-')
}

export function useTagDrafts(clipNo: string | undefined): TagDraftsApi {
  /** 全部草稿（按 clip 隔离；切走确认后由调用方 clearAll） */
  const [allDrafts, setAllDrafts] = useState<TagDraft[]>([])
  const [saving, setSaving] = useState(false)
  const seqRef = useRef(0)

  // 草稿始终归属产生时的 clip：切换 clip 期间产生的任务不受影响；
  // 展示与保存仅针对当前 clip 的草稿（useMemo 稳定引用，避免下游 effect 抖动）
  const drafts = useMemo(
    () => (clipNo ? allDrafts.filter((d) => d.clipNo === clipNo) : []),
    [allDrafts, clipNo],
  )

  const addDraft = useCallback((draft: Omit<TagDraft, 'draftId' | 'createdAt'>) => {
    setAllDrafts((prev) => [
      ...prev,
      { ...draft, draftId: ++seqRef.current, createdAt: localTime() },
    ])
  }, [])

  const removeDraft = useCallback((draftId: number) => {
    setAllDrafts((prev) => prev.filter((d) => d.draftId !== draftId))
  }, [])

  const removeDraftSegment = useCallback(
    (groupKey: string, startTime: string, endTime: string) => {
      if (!groupKey) return
      setAllDrafts((prev) =>
        prev.filter(
          (d) =>
            !(d.groupKey === groupKey && d.startTime === startTime && d.endTime === endTime),
        ),
      )
    },
    [],
  )

  const saveAll = useCallback(async (): Promise<number> => {
    if (!clipNo || drafts.length === 0 || saving) return 0
    setSaving(true)
    try {
      await submitTagModifyBatch({
        records: drafts.map((d) => ({
          clipNo: d.clipNo,
          tagCode: d.tagCode,
          tagValue: d.tagValue,
          tagValueOld: d.oldValue,
          valueType: d.valueType,
          startTime: d.startTime,
          endTime: d.endTime,
          targetId: d.targetId,
          operationType: d.operationType,
          remark: d.remark,
        })),
      })
      // 成功 → 仅移除本次已保存的草稿（其余保留）
      const savedIds = new Set(drafts.map((d) => d.draftId))
      setAllDrafts((prev) => prev.filter((d) => !savedIds.has(d.draftId)))
      return drafts.length
    } finally {
      setSaving(false)
    }
  }, [clipNo, drafts, saving])

  const clearAll = useCallback(() => {
    setAllDrafts([])
  }, [])

  return { drafts, saving, addDraft, removeDraft, removeDraftSegment, saveAll, clearAll }
}
