/**
 * ViewTabs - 视图切换标签（九宫格 / 主画面 / 点云）
 *
 * 布局（对齐设计图 clip_studio_viewer_prototype_v2 的 .tabs/.tab 结构）：
 *   ┌─────────────────────────────────────────┐
 *   │ [九宫格] [主画面] [点云]                    │ ← .view-tabs 浅色胶囊
 *   └─────────────────────────────────────────┘
 *   active 标签：浅蓝底 + 蓝字 + 内描边
 *
 * 设计：
 *   - 受控组件：value/onChange 由父级（ViewerPage）持有 viewMode 状态
 *   - 三态互斥，仅负责选中态切换，不实现三种视图内容（内容由后续 workspace 负责）
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹，避免 toolbar 重渲染连带重渲染
 *   - rendering-horizontal-mapping: 选项数组 map 渲染，避免重复 JSX
 *
 * @module pages/ViewerPage/components/toolbar/ViewTabs
 */

import { memo } from 'react'

/** 视图模式：快速标注 / 九宫格 / 主画面 / 点云 */
export type ViewMode = 'quick' | 'grid' | 'main' | 'point'

/** 视图选项（顺序对齐设计图） */
const VIEW_OPTIONS: ReadonlyArray<{ id: ViewMode; label: string }> = [
  { id: 'quick', label: '快速标注' },
  { id: 'grid', label: '九宫格' },
  { id: 'main', label: '主画面' },
  { id: 'point', label: '点云' },
]

interface ViewTabsProps {
  /** 当前视图模式 */
  value: ViewMode
  /** 切换回调 */
  onChange: (value: ViewMode) => void
}

/**
 * 视图切换标签（clip-viewer .tabs/.tab）
 */
function ViewTabs({ value, onChange }: ViewTabsProps) {
  return (
    <div className="view-tabs" role="tablist" aria-label="视图切换">
      {VIEW_OPTIONS.map((opt) => {
        const active = opt.id === value
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            className={['view-tab', active ? 'active' : ''].filter(Boolean).join(' ')}
            onClick={() => onChange(opt.id)}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

export default memo(ViewTabs)