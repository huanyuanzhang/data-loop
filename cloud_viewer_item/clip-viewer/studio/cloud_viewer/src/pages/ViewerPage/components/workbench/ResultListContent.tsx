/**
 * ResultListContent - 标注结果列表
 *
 * 展示已生成的标注真值（对所有人可见），支持打开修正、删除（需确认，同步到 BOS）。
 * 头部刷新按钮重新拉取持久化数据（BOS 数据源保留本地未提交草稿），空态/非空态均可见。
 *
 * @module pages/ViewerPage/components/workbench/ResultListContent
 */

import { memo, useMemo } from 'react'
import { RefreshCw } from 'lucide-react'

import type { AnnotationApi, AnnotationDraft } from '../../../../types/annotation'
import { draftWhy } from '../../../../hooks/useAnnotation'

import DraftCard from './components/DraftCard'

interface ResultListContentProps {
  annotation: AnnotationApi
  onSeek: (frame: number) => void
}

function ResultListContent({ annotation, onSeek }: ResultListContentProps) {
  const results = useMemo(() => {
    return annotation.drafts.filter((d) => d.status === 'generated')
  }, [annotation.drafts])

  const refreshing = annotation.resultsLoading

  return (
    <div className="result-list-content">
      <div className="list-header">
        <span className="list-sub">已生成真值 · 打开可修正 · 可删除</span>
        {/* 刷新按钮：样式/位置复用「已打标签」头部刷新（.plan-refresh-btn + .list-refresh-btn 右对齐） */}
        <button
          type="button"
          className="plan-refresh-btn list-refresh-btn"
          disabled={refreshing}
          title="刷新标注结果"
          onClick={annotation.refreshResults}
        >
          <RefreshCw className={`size-3 ${refreshing ? 'animate-spin' : ''}`} />
          刷新
        </button>
      </div>
      {results.length === 0 ? (
        <div className="wb-empty">
          暂无标注结果：在「标注草稿」勾选后提交生成
        </div>
      ) : (
        <div className="draft-list">
          {results.map((d: AnnotationDraft) => (
            <DraftCard
              key={d.gid}
              draft={d}
              isSelected={false}
              isActive={annotation.active?.gid === d.gid}
              why={draftWhy(d)}
              onToggleSelect={() => {}}
              onOpen={() => annotation.openDraft(d)}
              onDelete={() => annotation.deleteResult(d.gid)}
              onSeek={onSeek}
            />
          ))}
        </div>
      )}
    </div>
  )
}

export default memo(ResultListContent)
