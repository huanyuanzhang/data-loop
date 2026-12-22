/**
 * ClipSwitchConfirmDialog - 切换 Clip 前的未完成草稿确认对话框
 *
 * 触发条件（由 useClipQueue 判定）：当前存在编辑中草稿
 *   （任一 draft.status !== 'generated' 或 annotation.active 非空）。
 *
 * 文案约定：已保存草稿按 clip 持久化不会丢失，仅未完成的编辑内容会丢失。
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - client-event-listeners: Esc 关闭用单一监听
 */

import { memo, useEffect } from 'react'

interface ClipSwitchConfirmDialogProps {
  /** 目标 clip 显示名（文案展示） */
  targetName: string
  /** 确认切换 */
  onConfirm: () => void
  /** 取消切换 */
  onCancel: () => void
}

/** 切换 Clip 确认对话框 */
function ClipSwitchConfirmDialog({ targetName, onConfirm, onCancel }: ClipSwitchConfirmDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    // 点击遮罩不关闭：切换确认必须显式选择，避免误触跳过确认
    <div className="pv-backdrop" role="presentation">
      <div
        className="confirm-modal"
        role="dialog"
        aria-modal="true"
        aria-label="切换 Clip 确认"
      >
        <header className="batch-modal-head">
          <h3>存在未完成的标注草稿</h3>
        </header>
        <div className="confirm-modal-body">
          <p>
            即将切换到 <b>{targetName}</b>。
          </p>
          <p>已保存的草稿按 Clip 持久化，切换后不会丢失；仅当前正在编辑、尚未保存的内容会被丢弃。</p>
          <p>是否继续切换？</p>
        </div>
        <footer className="batch-modal-foot">
          <button type="button" className="btn-page" onClick={onCancel}>
            取消
          </button>
          <button type="button" className="btn-page primary" onClick={onConfirm}>
            继续切换
          </button>
        </footer>
      </div>
    </div>
  )
}

export default memo(ClipSwitchConfirmDialog)
