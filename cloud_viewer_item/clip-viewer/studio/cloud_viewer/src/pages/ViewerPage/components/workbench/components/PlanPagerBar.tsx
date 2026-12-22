/**
 * PlanPagerBar - 打标计划列表分页条
 *
 * `← 第X/Y页 →`：首/末页禁用；翻页请求在途时禁用。
 *
 * @module pages/ViewerPage/components/workbench/components/PlanPagerBar
 */

import { memo } from 'react'

import { ChevronLeft, ChevronRight } from 'lucide-react'

interface PlanPagerBarProps {
  pageNo: number
  pageCount: number
  loading: boolean
  gotoPage: (pageNo: number) => void
}

function PlanPagerBar({ pageNo, pageCount, loading, gotoPage }: PlanPagerBarProps) {
  return (
    <div className="plan-pager">
      <button
        type="button"
        className="plan-pager-btn"
        disabled={loading || pageNo <= 1}
        onClick={() => gotoPage(pageNo - 1)}
      >
        <ChevronLeft className="size-3.5" />
      </button>
      <span className="plan-pager-info">
        第 {pageNo}/{pageCount} 页
      </span>
      <button
        type="button"
        className="plan-pager-btn"
        disabled={loading || pageNo >= pageCount}
        onClick={() => gotoPage(pageNo + 1)}
      >
        <ChevronRight className="size-3.5" />
      </button>
    </div>
  )
}

export default memo(PlanPagerBar)
