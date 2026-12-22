/**
 * PointCloud3DSection - 3D 点云设置分区（仅点云视图）
 *
 * React best practices:
 *   - rerender-memo: memo 包裹
 */

import { memo } from 'react'
import { RotateCcw } from 'lucide-react'

import SegmentedControl from './ui/SegmentedControl'
import RadioList from './ui/RadioList'

export type ColorMode3D = 'height' | 'rgb' | 'intensity' | 'pure'

const PC_COLOR_MODES: ReadonlyArray<{ id: ColorMode3D; label: string }> = [
  { id: 'height', label: '高度着色' },
  { id: 'intensity', label: '强度着色' },
  { id: 'rgb', label: 'RGB 真彩' },
  { id: 'pure', label: '纯色' },
]

const POINT_SIZE_OPTIONS = [
  { id: 1 as const, label: '1' },
  { id: 2 as const, label: '2' },
  { id: 3 as const, label: '3' },
  { id: 4 as const, label: '4' },
  { id: 5 as const, label: '5' },
]

interface PointCloud3DSectionProps {
  colorMode: ColorMode3D
  onColorModeChange: (value: ColorMode3D) => void
  pointSize: number
  onPointSizeChange: (value: number) => void
  onResetView: () => void
}

function PointCloud3DSection({
  colorMode,
  onColorModeChange,
  pointSize,
  onPointSizeChange,
  onResetView,
}: PointCloud3DSectionProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* 着色模式 */}
      <div className="flex flex-col gap-2">
        <span className="text-xs text-zinc-500">着色方式</span>
        <RadioList
          options={PC_COLOR_MODES}
          value={colorMode}
          onChange={onColorModeChange}
        />
      </div>

      {/* 点大小 */}
      <div className="flex flex-col gap-2">
        <span className="text-xs text-zinc-500">点大小</span>
        <SegmentedControl
          options={POINT_SIZE_OPTIONS}
          value={pointSize}
          onChange={onPointSizeChange}
        />
      </div>

      {/* 重置视角 */}
      <button
        type="button"
        onClick={onResetView}
        className="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-amber-500/30 px-3 py-2 text-sm text-amber-300 transition-colors hover:bg-amber-500/10"
      >
        <RotateCcw className="size-3.5" />
        重置视角
      </button>
    </div>
  )
}

export default memo(PointCloud3DSection)
