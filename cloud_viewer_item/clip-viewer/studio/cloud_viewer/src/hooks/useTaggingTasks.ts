/**
 * useTaggingTasks - 打标面板打标任务状态机
 *
 * 任务语义（多任务并行）：
 *   - 点击 chip = 起帧 → 新建「打标中」任务（起帧 = 当前帧）
 *   - 再次点击同一 chip = 止帧 → 任务完成（[起, 止] 自动交换）
 *   - 完成后点击同 chip = 永远开新任务（只增不删，多段并存）
 *   - 任务以 chipKey（`${tagCode}::${tagValue}`）为键，同一键同时至多一个进行中任务
 *
 * 丢弃语义：返回计划列表 / 切换计划 / 刷新 / 切换 clip，确认后 clearAll() 丢弃全部。
 *
 * @module hooks/useTaggingTasks
 */

import { useCallback, useMemo, useRef, useState } from 'react'

import type { TagPanelButton } from '../services/tagPanelApi'

/** 打标任务 */
export interface TaggingTask {
  taskId: number
  /** `${tagCode}::${tagValue}` */
  chipKey: string
  tagCode: string
  tagName: string
  tagValue: string
  valueType: string
  /** 起帧（1-based 显示帧号，与标注域约定一致） */
  startFrame: number
  /** 止帧（null = 打标中；1-based 显示帧号） */
  endFrame: number | null
  status: 'running' | 'completed'
}

export interface TaggingTasksApi {
  tasks: TaggingTask[]
  runningTasks: TaggingTask[]
  hasRunning: boolean
  /**
   * 点击 chip：该键存在进行中任务 → 止帧完成并返回已完成任务（供调用方提交入库）；
   * 否则新建进行中任务，返回 null
   *
   * 帧号约定：入参与任务存储均为 1-based 显示帧号（标注域约定）
   */
  toggleChip: (button: TagPanelButton, frame1: number) => TaggingTask | null
  /** 取消单个进行中任务 */
  cancelTask: (taskId: number) => void
  /** 丢弃全部任务（进行中 + 已完成） */
  clearAll: () => void
}

/** 拦截确认弹窗的丢弃项（进行中任务 / 未保存草稿共用） */
export interface DiscardItem {
  /** 展示标题：标签名·标签值 */
  name: string
  /** 帧信息：进行中任务=起帧，草稿=帧区间 */
  frameInfo: string
}

/**
 * 打标任务守卫（注册给上游，供切换 clip 时拦截确认）：
 * 存在进行中任务或未保存草稿 → 切换前弹确认，确认 = 丢弃全部并继续
 */
export interface TaggingGuardApi {
  hasRunning: boolean
  runningTasks: TaggingTask[]
  /** 是否存在任意需丢弃项（进行中任务或草稿） */
  hasDiscard: boolean
  /** 丢弃项清单（进行中任务 + 未保存草稿） */
  discardItems: DiscardItem[]
  /** 丢弃全部任务（进行中 + 已完成；不含草稿） */
  clearAll: () => void
  /** 丢弃全部草稿 */
  clearDrafts: () => void
}

export function useTaggingTasks(): TaggingTasksApi {
  const [tasks, setTasks] = useState<TaggingTask[]>([])
  const seqRef = useRef(0)

  const toggleChip = useCallback(
    (button: TagPanelButton, frame1: number): TaggingTask | null => {
      const chipKey = `${button.tagCode}::${button.tagValue}`
      const running = tasks.find((t) => t.status === 'running' && t.chipKey === chipKey)
      if (running) {
        // 止帧：[起, 止] 自动交换（止帧早于起帧时取 min/max）
        const completed: TaggingTask = {
          ...running,
          startFrame: Math.min(running.startFrame, frame1),
          endFrame: Math.max(running.startFrame, frame1),
          status: 'completed',
        }
        setTasks((prev) => prev.map((t) => (t.taskId === running.taskId ? completed : t)))
        return completed
      }
      const task: TaggingTask = {
        taskId: ++seqRef.current,
        chipKey,
        tagCode: button.tagCode,
        tagName: button.tagName,
        tagValue: button.tagValue,
        valueType: button.valueType,
        startFrame: frame1,
        endFrame: null,
        status: 'running',
      }
      setTasks((prev) => [...prev, task])
      return null
    },
    [tasks],
  )

  const cancelTask = useCallback((taskId: number) => {
    setTasks((prev) => prev.filter((t) => !(t.taskId === taskId && t.status === 'running')))
  }, [])

  const clearAll = useCallback(() => {
    setTasks([])
  }, [])

  const runningTasks = useMemo(() => tasks.filter((t) => t.status === 'running'), [tasks])
  const hasRunning = runningTasks.length > 0

  return { tasks, runningTasks, hasRunning, toggleChip, cancelTask, clearAll }
}
