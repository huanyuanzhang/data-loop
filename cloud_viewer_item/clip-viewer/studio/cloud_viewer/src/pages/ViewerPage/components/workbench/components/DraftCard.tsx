/**
 * DraftCard - 标注草稿/结果卡片
 *
 * 展示单条草稿/结果记录，包含：GT编号/状态/标注人、帧范围/时间戳、打开/删除操作。
 *
 * @module pages/ViewerPage/components/workbench/components/DraftCard
 */

import { memo, useEffect, useState } from 'react'

import type { AnnotationDraft } from '../../../../../types/annotation'

interface DraftCardProps {
  draft: AnnotationDraft
  isSelected: boolean
  isActive: boolean
  why: string
  onToggleSelect: () => void
  onOpen: () => void
  onDelete?: () => void
  onSeek: (frame: number) => void
}

/** 删除两步确认的自动取消时长（ms） */
const CONFIRM_RESET_MS = 3000

/** 时间戳格式化 */
function tsShort(frame: number): string {
  const ms = Date.parse('2026-09-10T10:37:55.965') + (frame - 1) * 100
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** 帧范围文本 */
function frameRange(d: AnnotationDraft): string {
  if (d.single) return `F${d.f0} 单帧`
  if (d.kind !== 'miss') return `F${d.f0}–${d.f1 ?? '—'}`
  return d.f1 == null ? `F${d.f0}–待打点` : `F${d.f0}–${d.f1}`
}

function DraftCard({
  draft,
  isSelected,
  isActive,
  why,
  onToggleSelect,
  onOpen,
  onDelete,
  onSeek,
}: DraftCardProps) {
  const isResult = draft.status === 'generated'
  const chipClass = draft.kind === 'fp' ? 'obj-fp' : 'obj'
  const people = `标注人 ${draft.user}${draft.modifiedBy ? ` · 修改人 ${draft.modifiedBy}` : ''}`

  // 删除两步确认：点一次进入确认态（变「确认删除？」），再点一次才真删；超时自动取消
  const [confirming, setConfirming] = useState(false)
  useEffect(() => {
    if (!confirming) return
    const timer = window.setTimeout(() => setConfirming(false), CONFIRM_RESET_MS)
    return () => clearTimeout(timer)
  }, [confirming])

  const handleDeleteClick = () => {
    if (!onDelete) return
    if (!confirming) {
      setConfirming(true)
      return
    }
    setConfirming(false)
    onDelete()
  }

  const fe = draft.single ? draft.f0 : (draft.f1 ?? draft.f0)
  const ts = draft.single
    ? tsShort(draft.f0)
    : `${tsShort(draft.f0)} – ${tsShort(fe)}`

  return (
    <div className={`draft-row ${isActive ? 'active' : ''}`}>
      {/* 第一行：勾选 + GT编号 + 状态 + 标注人 */}
      <div className="row-line1">
        {!isResult && (
          <input
            type="checkbox"
            checked={isSelected}
            disabled={!!why}
            title={why ? `未完成不能提交：${why}` : undefined}
            onChange={onToggleSelect}
          />
        )}
        <span className={`value-chip ${chipClass}`}>GT-{draft.gid}</span>
        {!isResult &&
          (why ? (
            <span className="status na" title={why}>
              未完成
            </span>
          ) : (
            <span className="status pending">可提交</span>
          ))}
        <span className="annotator">{people}</span>
      </div>

      {/* 第二行：帧范围 + 时间戳 */}
      <div className="row-line2">
        <button
          className="frame-link"
          onClick={() => onSeek(draft.f0)}
          title={`跳转到起始帧 F${draft.f0}`}
        >
          {frameRange(draft)}
        </button>
        <span className="ts">{ts}</span>
      </div>

      {/* 第三行：更新时间 + 操作 */}
      <div className="row-line3">
        <span className="updated">更新时间 {draft.updatedAt}</span>
        <div className="row-actions">
          <button onClick={onOpen}>打开</button>
          {onDelete && (
            <button
              className="danger"
              onClick={handleDeleteClick}
              title={
                isResult && !confirming
                  ? '删除后不可恢复（将同步到 BOS）'
                  : undefined
              }
            >
              {confirming ? '确认删除？' : '删除'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default memo(DraftCard)
