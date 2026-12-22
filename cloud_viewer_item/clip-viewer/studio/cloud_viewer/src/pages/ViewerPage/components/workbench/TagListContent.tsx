/**
 * TagListContent - 已打标签列表（表格）
 *
 * 表格形式展示所有标签记录，支持：确认/误打/描述操作，点击帧号跳转。
 *
 * @module pages/ViewerPage/components/workbench/TagListContent
 */

import { memo, useMemo } from 'react'

import type { AnnotationApi } from '../../../../types/annotation'

import TagRow from './components/TagRow'

interface TagListContentProps {
  annotation: AnnotationApi
  onSeek: (frame: number) => void
}

function TagListContent({ annotation, onSeek }: TagListContentProps) {
  const sorted = useMemo(() => {
    return [...annotation.tagRecs].sort((a, b) => a.f0 - b.f0)
  }, [annotation.tagRecs])

  const pendingCount = sorted.filter(
    (r) => r.src !== '规则自动' && r.status === 'pending',
  ).length

  if (sorted.length === 0) {
    return <div className="wb-empty">暂无标签记录：切到「打标面板」点击 chip</div>
  }

  return (
    <div className="tag-list-content">
      <div className="list-header">
        <span className="list-count">共 {sorted.length} 条</span>
        {pendingCount > 0 && (
          <span className="pending-text">{pendingCount} 条待审核</span>
        )}
        <span className="list-sub">点「帧」跳转 · 规则自动免审核</span>
      </div>

      <div className="tag-table-wrap">
      <table className="tag-table">
        <colgroup>
          <col />
          <col className="c-src" />
          <col className="c-fr" />
          <col className="c-act" />
        </colgroup>
        <thead>
          <tr>
            <th>标签</th>
            <th>来源·状态</th>
            <th>帧·时间</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((rec) => (
            <TagRow
              key={rec.id}
              rec={rec}
              onSeek={onSeek}
              onConfirm={() => annotation.confirmTag(rec.id)}
              onMarkMis={() => annotation.markMisTag(rec.id)}
              onSaveNote={(note: string) => annotation.setTagNote(rec.id, note)}
            />
          ))}
        </tbody>
      </table>
      </div>
    </div>
  )
}

export default memo(TagListContent)
