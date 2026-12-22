/**
 * DraftListContent - 标注草稿列表
 *
 * 展示当前用户创建的未生成草稿，支持：勾选/全选、批量提交、打开编辑、删除。
 *
 * @module pages/ViewerPage/components/workbench/DraftListContent
 */

import { memo, useMemo } from 'react'

import type { AnnotationApi, AnnotationDraft } from '../../../../types/annotation'
import { draftWhy, ME } from '../../../../hooks/useAnnotation'

import DraftCard from './components/DraftCard'

interface DraftListContentProps {
  annotation: AnnotationApi
  onSeek: (frame: number) => void
}

function DraftListContent({ annotation, onSeek }: DraftListContentProps) {
  const myDrafts = useMemo(() => {
    return annotation.drafts.filter(
      (d) => d.status !== 'generated' && d.user === ME,
    )
  }, [annotation.drafts])

  const submittable = useMemo(() => {
    return myDrafts.filter((d) => !draftWhy(d))
  }, [myDrafts])

  const selectedCount = annotation.sel.size
  const allChecked = submittable.length > 0 && selectedCount === submittable.length
  const indeterminate = selectedCount > 0 && selectedCount < submittable.length

  const handleSelectAll = (checked: boolean) => {
    annotation.toggleSelectAll(checked)
  }

  if (myDrafts.length === 0) {
    return (
      <div className="wb-empty">
        暂无草稿：点下方「漏检标注 / 误检标注 」开始
      </div>
    )
  }

  return (
    <div className="draft-list-content">
      <div className="list-header">
        <label className="check-all">
          <input
            type="checkbox"
            checked={allChecked}
            ref={(el) => {
              if (el) el.indeterminate = indeterminate
            }}
            onChange={(e) => handleSelectAll(e.target.checked)}
          />
          全选
        </label>
        <button
          className="btn-submit"
          disabled={selectedCount === 0}
          onClick={() => annotation.submitDrafts()}
        >
          {selectedCount > 0 ? `提交生成（${selectedCount}）` : '提交生成'}
        </button>
      </div>

      <div className="draft-list">
        {myDrafts.map((d: AnnotationDraft) => (
          <DraftCard
            key={d.gid}
            draft={d}
            isSelected={annotation.sel.has(d.gid)}
            isActive={annotation.active?.gid === d.gid}
            why={draftWhy(d)}
            onToggleSelect={() => annotation.toggleSelect(d.gid)}
            onOpen={() => annotation.openDraft(d)}
            onDelete={() => annotation.deleteDraft(d.gid)}
            onSeek={onSeek}
          />
        ))}
      </div>
    </div>
  )
}

export default memo(DraftListContent)
