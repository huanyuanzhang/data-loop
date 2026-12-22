/**
 * TagPanelContent - 打标面板（两级钻取）
 *
 * 一级 = 打标计划列表：计划卡片（flex-wrap 自适应）+ 分页条（每页固定 20）；
 * 二级 = 选中计划的标签视图：返回顶栏 + 折叠卡片（复用 GroupCard）。
 * 止帧完成的任务转为「草稿」进入「打标记录」面板，本面板不再展示任务条。
 *
 * 数据由 WorkbenchPanel 拉取并下发；本组件仅负责视图与本地折叠态。
 *
 * @module pages/ViewerPage/components/workbench/TagPanelContent
 */

import { memo, useCallback, useMemo, useState } from 'react'

import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react'

import type { TaggingPlanRow, TagPanelButton, TagPanelCard } from '../../../../services/tagPanelApi'
import type { DiscardItem, TaggingTask } from '../../../../hooks/useTaggingTasks'
import type { TaggingPlanPagerApi } from '../../../../hooks/useTaggingPlanPager'

import GroupCard from './components/GroupCard'
import PlanCard from './components/PlanCard'
import PlanPagerBar from './components/PlanPagerBar'
import TaggingTaskConfirmDialog from './components/TaggingTaskConfirmDialog'

/** 计划详情视图模型（由容器派生下发） */
interface DetailView {
  cards: TagPanelCard[]
  loading: boolean
  /** 加载失败信息（空 = 无错误） */
  error: string
}

/** 待确认操作：返回 / 切换计划（存在进行中任务时拦截） */
export type TagPanelPendingAction = 'back' | TaggingPlanRow

interface TagPanelContentProps {
  /** 计划分页（一级视图） */
  pager: TaggingPlanPagerApi
  /** 当前选中计划（null = 一级视图） */
  selectedPlan: TaggingPlanRow | null
  /** 计划详情视图模型（二级视图） */
  detail: DetailView | null
  /** 全部打标任务（chip 状态展示） */
  tasks: TaggingTask[]
  /** 拦截确认弹窗丢弃项（进行中任务） */
  discardItems: DiscardItem[]
  onChipClick: (button: TagPanelButton) => void
  onBack: () => void
  onOpenPlan: (plan: TaggingPlanRow) => void
  onRefresh: () => void
  /** 详情加载失败重试 */
  onRetryDetail: () => void
  /** 待确认操作（非空 = 弹确认） */
  pendingAction: TagPanelPendingAction | null
  onConfirmPending: () => void
  onCancelPending: () => void
}

function TagPanelContent({
  pager,
  selectedPlan,
  detail,
  tasks,
  discardItems,
  onChipClick,
  onBack,
  onOpenPlan,
  onRefresh,
  onRetryDetail,
  pendingAction,
  onConfirmPending,
  onCancelPending,
}: TagPanelContentProps) {
  // 卡片折叠态（两级视图共用；键不冲突）
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())

  const toggleCollapse = useCallback((key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  // chip 键 → 最近任务状态（进行中优先于已完成）
  const taskByKey = useMemo(() => {
    const map = new Map<string, TaggingTask>()
    for (const t of tasks) {
      const prev = map.get(t.chipKey)
      if (!prev || t.status === 'running') map.set(t.chipKey, t)
    }
    return map
  }, [tasks])

  const confirmDescription =
    pendingAction === 'back'
      ? '即将返回计划列表。'
      : pendingAction
        ? `即将切换到计划「${pendingAction.planName}」。`
        : ''

  return (
    <>
      <div className="tag-panel-content">
        {selectedPlan ? (
          <>
            {/* 二级：计划标签视图 */}
            <div className="plan-detail-head">
              <button type="button" className="plan-back-btn" onClick={onBack}>
                <ArrowLeft className="size-3.5" />
                返回
              </button>
              <span className="plan-detail-name" title={selectedPlan.planName}>
                {selectedPlan.planName}
              </span>
            </div>
            {detail?.loading ? (
              <div className="wb-loading">
                <Loader2 className="size-4 animate-spin" />
                正在加载「{selectedPlan.planName}」的标签…
              </div>
            ) : detail?.error ? (
              <div className="wb-empty">
                标签加载失败：{detail.error}
                <button type="button" className="btn-page" onClick={onRetryDetail}>
                  重试
                </button>
              </div>
            ) : detail && detail.cards.length === 0 ? (
              <div className="wb-empty">该计划暂无标签</div>
            ) : detail ? (
              detail.cards.map((card) => (
                <GroupCard
                  key={card.cardKey}
                  card={card}
                  collapsed={collapsed.has(card.cardKey)}
                  onToggle={() => toggleCollapse(card.cardKey)}
                  onChipClick={onChipClick}
                  taskByKey={taskByKey}
                />
              ))
            ) : null}
          </>
        ) : (
          <>
            {/* 一级：计划列表 */}
            <div className="plan-list-head">
              <span className="pane-hint">进行中的打标计划（点击进入打标）</span>
              <button
                type="button"
                className="plan-refresh-btn"
                disabled={pager.loading}
                onClick={onRefresh}
              >
                <RefreshCw className={`size-3 ${pager.loading ? 'animate-spin' : ''}`} />
                刷新
              </button>
            </div>
            {pager.loading && pager.plans.length === 0 ? (
              <div className="wb-loading">
                <Loader2 className="size-4 animate-spin" />
                正在加载打标计划…
              </div>
            ) : pager.error ? (
              <div className="wb-empty">
                打标计划加载失败：{pager.error}
                <button type="button" className="btn-page" onClick={() => pager.gotoPage(pager.pageNo)}>
                  重试
                </button>
              </div>
            ) : pager.plans.length === 0 ? (
              <div className="wb-empty">暂无进行中的打标计划</div>
            ) : (
              <div className="plan-grid">
                {pager.plans.map((plan) => (
                  <PlanCard key={plan.id} plan={plan} onClick={() => onOpenPlan(plan)} />
                ))}
              </div>
            )}
            <PlanPagerBar
              pageNo={pager.pageNo}
              pageCount={pager.pageCount}
              loading={pager.loading}
              gotoPage={pager.gotoPage}
            />
          </>
        )}
      </div>

      {/* 拦截确认（返回 / 切计划共用）：丢弃进行中任务（草稿保留于「打标记录」） */}
      {pendingAction && (
        <TaggingTaskConfirmDialog
          title="存在进行中的打标任务"
          description={confirmDescription}
          items={discardItems}
          onConfirm={onConfirmPending}
          onCancel={onCancelPending}
        />
      )}
    </>
  )
}

export default memo(TagPanelContent)
