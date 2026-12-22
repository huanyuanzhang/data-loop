/**
 * FocusToolbar - 沉浸模式悬浮工具栏（hover 展开）
 *
 * 背景：沉浸模式（最大化）隐藏头部/左右栏后，整条工具栏行也一并隐藏，
 * 让画面区域最大化；仅在顶部居中保留一个精致的玻璃胶囊拉手作为提示，
 * 鼠标移入时完整工具栏淡入下滑展开，移出后收起。
 *
 * 设计：
 *   - 收起态：顶部居中的小胶囊（下拉箭头 + 「工具栏」），毛玻璃半透明
 *   - 展开态：原工具栏（children）以悬浮面板呈现，视觉与普通模式一致
 *   - 胶囊与面板同在一个 hover 容器内，鼠标在两者间移动不会误收起
 *   - 收起时面板 pointer-events: none，不遮挡画面交互
 *   - 纯展示层包装：不触碰帧播放 / 投影等业务逻辑
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - rerender-functional-setstate: 展开/收起用稳定回调
 *
 * @module pages/ViewerPage/components/toolbar/FocusToolbar
 */

import { memo, useCallback, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

interface FocusToolbarProps {
  /** 原工具栏内容（FrameToolbar 整行） */
  children?: ReactNode
}

/**
 * 沉浸模式悬浮工具栏
 *
 * 用法：
 *   <FocusToolbar>{frameToolbar}</FocusToolbar>
 */
function FocusToolbar({ children }: FocusToolbarProps) {
  const [open, setOpen] = useState(false)

  const handleEnter = useCallback(() => setOpen(true), [])
  const handleLeave = useCallback(() => setOpen(false), [])

  return (
    <div
      className={open ? 'focus-toolbar-zone open' : 'focus-toolbar-zone'}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      {/* 收起态拉手：玻璃胶囊提示（hover 触发，无需点击） */}
      <div className="focus-toolbar-pill">
        <ChevronDown size={14} />
        <span>工具栏</span>
        <span className="focus-toolbar-hint">
          <kbd>Q</kbd>/<kbd>E</kbd> 切换 Clip
        </span>
        <span className="focus-toolbar-hint">
          <kbd>Space</kbd> 播放/暂停
        </span>
      </div>

      {/* 展开面板：原工具栏悬浮呈现（收起时透明且不可交互） */}
      <div className="focus-toolbar-panel">{children}</div>
    </div>
  )
}

export default memo(FocusToolbar)
