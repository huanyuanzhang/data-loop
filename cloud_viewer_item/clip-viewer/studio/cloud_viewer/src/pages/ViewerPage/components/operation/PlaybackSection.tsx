/**
 * PlaybackSection - 播放控制分区
 *
 * 包含：抽帧间隔、播放速度、循环播放
 *
 * React best practices:
 *   - rerender-memo: memo 包裹
 *   - js-hoist-regexp: 静态常量提取到模块级
 */

import { memo } from 'react'

import SegmentedControl from './ui/SegmentedControl'
import Toggle from './ui/Toggle'

const FRAME_STEP_OPTIONS = [
  { id: 1 as const, label: '1' },
  { id: 2 as const, label: '2' },
  { id: 3 as const, label: '3' },
  { id: 5 as const, label: '5' },
  { id: 10 as const, label: '10' },
]

const SPEED_OPTIONS = [
  { id: 5 as const, label: '5fps' },
  { id: 10 as const, label: '10fps' },
  { id: 15 as const, label: '15fps' },
  { id: 30 as const, label: '30fps' },
]

interface PlaybackSectionProps {
  frameStep: number
  onFrameStepChange: (value: number) => void
  playbackSpeed: number
  onPlaybackSpeedChange: (value: number) => void
  loopPlayback: boolean
  onLoopPlaybackChange: (value: boolean) => void
}

function PlaybackSection({
  frameStep,
  onFrameStepChange,
  playbackSpeed,
  onPlaybackSpeedChange,
  loopPlayback,
  onLoopPlaybackChange,
}: PlaybackSectionProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* 抽帧间隔 */}
      <div className="flex flex-col gap-2">
        <span className="text-xs text-zinc-500">抽帧间隔</span>
        <SegmentedControl
          options={FRAME_STEP_OPTIONS}
          value={frameStep}
          onChange={onFrameStepChange}
        />
      </div>

      {/* 播放速度 */}
      <div className="flex flex-col gap-2">
        <span className="text-xs text-zinc-500">播放速度</span>
        <SegmentedControl
          options={SPEED_OPTIONS}
          value={playbackSpeed}
          onChange={onPlaybackSpeedChange}
        />
      </div>

      {/* 循环播放 */}
      <div className="flex items-center justify-between">
        <span className="text-sm text-zinc-400">循环播放</span>
        <Toggle checked={loopPlayback} onChange={onLoopPlaybackChange} />
      </div>
    </div>
  )
}

export default memo(PlaybackSection)
