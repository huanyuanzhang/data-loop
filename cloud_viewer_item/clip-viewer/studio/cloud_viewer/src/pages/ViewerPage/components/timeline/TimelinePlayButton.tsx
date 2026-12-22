/**
 * TimelinePlayButton - 底部时间轴左栏播放按钮（严格对齐设计图 .play）
 *
 * 设计图 .play：
 *   - 36×36px 圆形
 *   - 橙色渐变 background: linear-gradient(180deg, #ffb13b, #e88b10)
 *   - 白字 ▶ / ❚❚
 *
 * 三态（对齐视频播放器惯例）：
 *   - 播放中 → ❚❚（点击暂停）
 *   - 结束态（未播放且停在末帧）→ 重播图标（点击回第一帧）
 *   - 其他停止态 → ▶（点击播放）
 *
 * 与 PlaybackBar 中间的 PlayButton 相互独立：
 *   本轮按用户要求「两个播放按钮并存」，后续会专门改造帧选择器组件。
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 */

import { memo } from 'react'
import { RotateCcw } from 'lucide-react'

/** 重播图标（lucide RotateCcw：逆时针箭头环，主流播放器同款语义） */
const REPLAY_ICON = <RotateCcw size={18} strokeWidth={2.5} aria-hidden="true" />

interface TimelinePlayButtonProps {
  isPlaying: boolean
  onClick: () => void
  /** 结束态：未播放且停在末帧（按钮显示重播图标，点击回第一帧） */
  ended?: boolean
  /** 重播点击回调（仅结束态生效） */
  onReplay?: () => void
  /** 起播缓冲中（禁用 + 降低透明度） */
  buffering?: boolean
}

function TimelinePlayButton({
  isPlaying,
  onClick,
  ended = false,
  onReplay,
  buffering = false,
}: TimelinePlayButtonProps) {
  const label = buffering ? '起播缓冲中' : isPlaying ? '暂停' : ended ? '重播' : '播放'
  const title = buffering ? label : `${label}（Space）`
  const handleClick = () => {
    // 结束态：点击重播回第一帧（不自动起播），其余状态走播放/暂停
    if (!isPlaying && ended) {
      onReplay?.()
      return
    }
    onClick()
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={buffering}
      className="play"
      title={title}
      aria-label={label}
    >
      {isPlaying ? '❚❚' : ended ? REPLAY_ICON : '▶'}
    </button>
  )
}

export default memo(TimelinePlayButton)