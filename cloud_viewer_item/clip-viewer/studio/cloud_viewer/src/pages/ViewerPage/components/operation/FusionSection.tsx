/**
 * FusionSection - 点云融合设置分区（仅图片视图）
 *
 * React best practices:
 *   - rerender-memo: memo 包裹
 */

import { memo } from 'react'

import type { PointColorMode } from '../../../../utils/colorize'
import { COLOR_MODE_OPTIONS } from '../../../../utils/colorize'
import RadioList from './ui/RadioList'
import Toggle from './ui/Toggle'

interface FusionSectionProps {
  enabled: boolean
  onEnabledChange: (value: boolean) => void
  colorMode: PointColorMode
  onColorModeChange: (value: PointColorMode) => void
}

function FusionSection({
  enabled,
  onEnabledChange,
  colorMode,
  onColorModeChange,
}: FusionSectionProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* 融合开关 */}
      <div className="flex items-center justify-between">
        <div className="flex flex-col">
          <span className="text-sm text-zinc-300">点云融合</span>
          <span className="text-xs text-zinc-500">
            将 3D 点云投影到相机图像
          </span>
        </div>
        <Toggle checked={enabled} onChange={onEnabledChange} />
      </div>

      {/* 着色模式 */}
      {enabled && (
        <div className="flex flex-col gap-2">
          <span className="text-xs text-zinc-500">着色方式</span>
          <RadioList
            options={COLOR_MODE_OPTIONS}
            value={colorMode}
            onChange={onColorModeChange}
          />
        </div>
      )}
    </div>
  )
}

export default memo(FusionSection)
