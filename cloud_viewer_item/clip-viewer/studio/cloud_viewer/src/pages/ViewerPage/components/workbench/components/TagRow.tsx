/**
 * TagRow - 标签表格行
 *
 * 展示单条标签记录，包含：标签值/分类/目录、来源/状态、帧范围/时间、操作按钮。
 * 支持确认、误打、描述（展开输入框）。
 *
 * @module pages/ViewerPage/components/workbench/components/TagRow
 */

import { memo, useState } from 'react'

import type { TagRecord } from '../../../../../types/annotation'
import { SRC_TICK, ST_CN, fEnd } from '../../../../../hooks/useAnnotation'

interface TagRowProps {
  rec: TagRecord
  onSeek: (frame: number) => void
  onConfirm: () => void
  onMarkMis: () => void
  onSaveNote: (note: string) => void
}

/** 时间戳格式化（简化版，后续对接真实时间戳） */
function tsShort(frame: number): string {
  const ms = Date.parse('2026-09-10T10:37:55.965') + (frame - 1) * 100
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function TagRow({ rec, onSeek, onConfirm, onMarkMis, onSaveNote }: TagRowProps) {
  const [noteOpen, setNoteOpen] = useState(false)
  const [noteText, setNoteText] = useState(rec.note ?? '')

  const reviewable = rec.src !== '规则自动'
  const ranged = rec.f1 != null && rec.f1 !== rec.f0
  const fe = fEnd(rec)

  return (
    <>
      <tr className="tag-row" data-id={rec.id}>
        {/* 标签 */}
        <td>
          <span className="value-chip">{rec.val}</span>
          <span className="tag-key">{rec.key}</span>
          <span className="dir-line">📁 {rec.dir}</span>
        </td>

        {/* 来源·状态 */}
        <td>
          <span className="src-dot">
            <i style={{ background: SRC_TICK[rec.src] ?? '#999' }} />
            {rec.src}
          </span>
          <span className={`status-val ${rec.status}`}>{ST_CN[rec.status]}</span>
        </td>

        {/* 帧·时间 */}
        <td>
          <button
            className="frame-link"
            onClick={() => onSeek(rec.f0)}
            title={`跳转到起始帧 F${rec.f0}`}
          >
            F{rec.f0}
            {ranged ? `–F${fe}` : ''}
          </button>
          <span className="ts-line">{ranged ? '起 ' : ''}{tsShort(rec.f0)}</span>
          {ranged && <span className="ts-line">止 {tsShort(fe)}</span>}
        </td>

        {/* 操作 */}
        <td>
          <div className="row-actions">
            {reviewable && rec.status === 'pending' && (
              <>
                <button onClick={onConfirm}>确认</button>
                <button className="danger" onClick={onMarkMis}>误打</button>
              </>
            )}
            {reviewable && (
              <button onClick={() => setNoteOpen(!noteOpen)}>描述</button>
            )}
            {!reviewable && <span className="mute">—</span>}
          </div>
        </td>
      </tr>

      {/* 描述显示 */}
      {rec.note && !noteOpen && (
        <tr className="note-show-row" data-id={rec.id}>
          <td colSpan={4}>描述：{rec.note}</td>
        </tr>
      )}

      {/* 描述输入 */}
      {noteOpen && (
        <tr className="note-input-row" data-id={rec.id}>
          <td colSpan={4}>
            <div className="note-row-input">
              <input
                placeholder="输入描述（如误打原因 / 补充说明）"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
              />
              <button
                onClick={() => {
                  onSaveNote(noteText)
                  setNoteOpen(false)
                }}
              >
                保存
              </button>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}

export default memo(TagRow)
