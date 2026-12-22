/**
 * DisplaySection - 显示设置分区
 *
 * React best practices:
 *   - rerender-memo: memo 包裹
 */

import { memo } from 'react'

import Toggle from './ui/Toggle'

interface DisplaySectionProps {
  showFrameNumber: boolean
  onShowFrameNumberChange: (value: boolean) => void
}

function DisplaySection({
  showFrameNumber,
  onShowFrameNumberChange,
}: DisplaySectionProps) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-zinc-400">显示帧号</span>
      <Toggle checked={showFrameNumber} onChange={onShowFrameNumberChange} />
    </div>
  )
}

export default memo(DisplaySection)
