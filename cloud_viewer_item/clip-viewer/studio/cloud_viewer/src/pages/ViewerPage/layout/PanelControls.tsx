/**
 * PanelControls - 侧栏收起/展开控制组件
 *
 * 两个组件（对齐 IDE 侧栏交互）：
 *   - PanelHandle：面板展开时，吸附在面板内缘垂直居中的竖条拉手，点击收起面板
 *   - ExpandButton：面板完全隐藏后，主工作区对应边缘的悬浮竖条按钮，点击展开面板
 *
 * 箭头语义：收起箭头指向面板折叠方向的边缘；展开箭头指向面板展开的方向。
 *
 * @module pages/ViewerPage/layout/PanelControls
 */

import { ChevronLeft, ChevronRight } from 'lucide-react'

interface PanelHandleProps {
  /** 拉手吸附的面板侧（左栏 → 'left'，右栏 → 'right'） */
  side: 'left' | 'right'
  title: string
  onCollapse: () => void
}

/** 面板内缘的收起拉手（垂直居中） */
function PanelHandle({ side, title, onCollapse }: PanelHandleProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onCollapse}
      className={`panel-handle ${side}`}
    >
      {side === 'left' ? (
        <ChevronLeft size={12} strokeWidth={2.5} />
      ) : (
        <ChevronRight size={12} strokeWidth={2.5} />
      )}
    </button>
  )
}

interface ExpandButtonProps {
  /** 待展开面板所在侧 */
  side: 'left' | 'right'
  title: string
  onExpand: () => void
}

/** 面板隐藏后主工作区边缘的展开悬浮按钮（垂直居中） */
function ExpandButton({ side, title, onExpand }: ExpandButtonProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onExpand}
      className={`panel-expand-btn ${side}`}
    >
      {side === 'left' ? (
        <ChevronRight size={12} strokeWidth={2.5} />
      ) : (
        <ChevronLeft size={12} strokeWidth={2.5} />
      )}
    </button>
  )
}

export { PanelHandle, ExpandButton }
