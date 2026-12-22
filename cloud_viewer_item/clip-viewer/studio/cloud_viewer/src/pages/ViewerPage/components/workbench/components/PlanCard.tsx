/**
 * PlanCard - 打标计划卡片（打标面板一级视图）
 *
 * 展示：计划名（高亮）+ 版本 + 标签数 + 日期范围 + 进行中徽标 + 备注（可空）。
 * 点击卡片 → 进入该计划的标签视图（二级）。
 *
 * @module pages/ViewerPage/components/workbench/components/PlanCard
 */

import { memo } from 'react'

import type { TaggingPlanRow } from '../../../../../services/tagPanelApi'

interface PlanCardProps {
  plan: TaggingPlanRow
  onClick: () => void
}

function PlanCard({ plan, onClick }: PlanCardProps) {
  return (
    <button type="button" className="plan-card" onClick={onClick}>
      <div className="plan-card-head">
        <span className="plan-name">{plan.planName}</span>
        <span className={`plan-badge ${plan.planStatus === 2 ? 'on' : ''}`}>
          {plan.planStatus === 2 ? '进行中' : '已关闭'}
        </span>
      </div>
      <div className="plan-card-meta">
        <span className="plan-version">{plan.tagTreeVersion}</span>
        <span className="plan-count">{plan.itemCount} 个标签</span>
        <span className="plan-dates">
          {plan.dateFrom} ~ {plan.dateTo}
        </span>
      </div>
      {plan.remark && <div className="plan-remark">{plan.remark}</div>}
    </button>
  )
}

export default memo(PlanCard)
