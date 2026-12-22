/**
 * TagModifyConfirmDialog - 打标记录确认提示框
 *
 * 确认请求弹窗（单条 / 全部确认）+ 批量结果弹窗：
 *   - 单条：展示待确认记录的标签 / 操作 / 值（旧 → 新）；
 *   - 全部确认：展示当前 clip 待确认记录总数（逐条独立处理）；
 *   - 批量结果：成功数 + 失败明细（标签 / 原因）。
 * 样式复用 .pv-backdrop / .confirm-modal（与 ClipSwitchConfirmDialog 一致）。
 *
 * @module pages/ViewerPage/components/workbench/components/TagModifyConfirmDialog
 */

import { memo, useEffect } from 'react'

import { Loader2 } from 'lucide-react'

import type {
  TagModifyRecord,
  TagModifyConfirmFailure,
} from '../../../../../services/tagModifyApi'

/** 确认请求：单条（携带记录）/ 全部确认（携带该 clip 全部待确认 id） */
export type TagModifyConfirmRequest =
  | { kind: 'single'; record: TagModifyRecord }
  | { kind: 'all'; ids: number[] }

const OP_CN: Record<number, string> = { 1: '新增', 2: '修改', 3: '删除' }

/** 单条确认的值展示：新增=新值；修改=旧 → 新；删除=旧 → 已删除 */
function valueText(record: TagModifyRecord): string {
  if (record.operationType === 3) return `${record.tagValueOld || '—'} → 已删除`
  if (record.operationType === 2) {
    return `${record.tagValueOld || '—'} → ${record.tagValue || '—'}`
  }
  return record.tagValue || '—'
}

interface TagModifyConfirmDialogProps {
  request: TagModifyConfirmRequest
  /** 确认请求在途（按钮禁用 + loading） */
  confirming: boolean
  onConfirm: () => void
  onCancel: () => void
}

function TagModifyConfirmDialog({
  request,
  confirming,
  onConfirm,
  onCancel,
}: TagModifyConfirmDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirming) onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel, confirming])

  return (
    // 点击遮罩不关闭：必须显式选择，避免误触确认写回
    <div className="pv-backdrop" role="presentation">
      <div className="confirm-modal" role="dialog" aria-modal="true" aria-label="打标记录确认">
        <header className="batch-modal-head">
          <h3>{request.kind === 'single' ? '确认打标修改' : '确认全部打标修改'}</h3>
        </header>
        <div className="confirm-modal-body">
          {request.kind === 'single' ? (
            <>
              <p>即将确认以下打标修改并写回标签结果：</p>
              <div className="tag-task-list">
                <div className="tag-task-item">
                  <span className="tag-task-name">
                    {request.record.tagName || request.record.tagCode}
                  </span>
                  <span className="tag-task-frame">
                    {OP_CN[request.record.operationType]} · {valueText(request.record)}
                  </span>
                </div>
              </div>
              <p>确认后该记录将置为「已生效」。是否继续？</p>
            </>
          ) : (
            <>
              <p>
                即将确认当前 clip 全部 <b>{request.ids.length}</b> 条待确认记录并写回标签结果。
              </p>
              <p>逐条独立处理，单条失败不影响其余。是否继续？</p>
            </>
          )}
        </div>
        <footer className="batch-modal-foot">
          <button type="button" className="btn-page" disabled={confirming} onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="btn-page primary"
            disabled={confirming}
            onClick={onConfirm}
          >
            {confirming ? (
              <>
                <Loader2 className="size-3 animate-spin" />
                确认中…
              </>
            ) : request.kind === 'single' ? (
              '确认'
            ) : (
              '全部确认'
            )}
          </button>
        </footer>
      </div>
    </div>
  )
}

interface TagModifyBatchResultDialogProps {
  /** 确认成功条数 */
  successCount: number
  /** 失败明细（含原因） */
  failures: TagModifyConfirmFailure[]
  onClose: () => void
}

/** 批量确认结果弹窗：成功数 + 失败明细 */
function TagModifyBatchResultDialogInner({
  successCount,
  failures,
  onClose,
}: TagModifyBatchResultDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="pv-backdrop" role="presentation">
      <div className="confirm-modal" role="dialog" aria-modal="true" aria-label="批量确认结果">
        <header className="batch-modal-head">
          <h3>批量确认结果</h3>
        </header>
        <div className="confirm-modal-body">
          <p>
            确认成功 <b>{successCount}</b> 条
            {failures.length > 0 ? (
              <>
                ，失败 <b>{failures.length}</b> 条：
              </>
            ) : (
              '，全部记录已生效。'
            )}
          </p>
          {failures.length > 0 && (
            <div className="tag-task-list">
              {failures.map((f) => (
                <div key={f.id} className="tag-task-item">
                  <span className="tag-task-name">
                    {f.tagCode || '未知标签'}
                    {f.tagValue ? `·${f.tagValue}` : ''}（ID {f.id}）
                  </span>
                  <span className="tag-task-frame">{f.reason}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <footer className="batch-modal-foot">
          <button type="button" className="btn-page primary" onClick={onClose}>
            知道了
          </button>
        </footer>
      </div>
    </div>
  )
}

export default memo(TagModifyConfirmDialog)
export const TagModifyBatchResultDialog = memo(TagModifyBatchResultDialogInner)
