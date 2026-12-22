/**
 * TaggingTaskConfirmDialog - 存在进行中任务/未保存草稿时的操作确认对话框
 *
 * 打标面板返回 / 切换计划 / 切换 clip 共用：列出丢弃项清单
 * （进行中任务 + 未保存草稿：标签名 + 帧信息），确认 = 丢弃全部并继续。
 * 样式复用 .pv-backdrop / .confirm-modal（与 ClipSwitchConfirmDialog 一致）。
 *
 * @module pages/ViewerPage/components/workbench/components/TaggingTaskConfirmDialog
 */

import { memo, useEffect } from 'react'

import type { DiscardItem } from '../../../../../hooks/useTaggingTasks'

interface TaggingTaskConfirmDialogProps {
  /** 弹窗标题（如「存在进行中的打标任务」） */
  title?: string
  /** 操作描述（如「即将返回计划列表」「即将切换到 xxx」） */
  description: string
  /** 丢弃项清单（进行中任务 + 未保存草稿） */
  items: DiscardItem[]
  /** 清单前导文案（默认「以下内容将被丢弃：」） */
  listIntro?: string
  onConfirm: () => void
  onCancel: () => void
}

function TaggingTaskConfirmDialog({
  title = '存在进行中的打标任务',
  description,
  items,
  listIntro = '以下内容将被丢弃：',
  onConfirm,
  onCancel,
}: TaggingTaskConfirmDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    // 点击遮罩不关闭：必须显式选择，避免误触丢弃任务
    <div className="pv-backdrop" role="presentation">
      <div className="confirm-modal" role="dialog" aria-modal="true" aria-label="打标任务确认">
        <header className="batch-modal-head">
          <h3>{title}</h3>
        </header>
        <div className="confirm-modal-body">
          <p>{description}</p>
          <p>{listIntro}</p>
          <div className="tag-task-list">
            {items.map((item, i) => (
              <div key={`${item.name}-${i}`} className="tag-task-item">
                <span className="tag-task-name">{item.name}</span>
                <span className="tag-task-frame">{item.frameInfo}</span>
              </div>
            ))}
          </div>
          <p>是否继续？</p>
        </div>
        <footer className="batch-modal-foot">
          <button type="button" className="btn-page" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="btn-page primary" onClick={onConfirm}>
            丢弃并继续
          </button>
        </footer>
      </div>
    </div>
  )
}

export default memo(TaggingTaskConfirmDialog)
