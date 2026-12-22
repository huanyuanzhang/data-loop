/**
 * ViewModeToggle - 视图模式切换
 *
 * 使用 SegmentedControl 实现，图片视图 / 点云视图
 *
 * React best practices:
 *   - rerender-memo: memo 包裹
 *   - js-hoist-regexp: 静态常量提取到模块级
 */

import { memo } from 'react'

import SegmentedControl from './ui/SegmentedControl'

export type ViewMode = 'image' | 'pointcloud'

const VIEW_MODE_OPTIONS = [
  { id: 'image' as const, label: '图片视图' },
  { id: 'pointcloud' as const, label: '点云视图' },
]

interface ViewModeToggleProps {
  value: ViewMode
  onChange: (value: ViewMode) => void
}

function ViewModeToggle({ value, onChange }: ViewModeToggleProps) {
  return <SegmentedControl options={VIEW_MODE_OPTIONS} value={value} onChange={onChange} />
}

export default memo(ViewModeToggle)
