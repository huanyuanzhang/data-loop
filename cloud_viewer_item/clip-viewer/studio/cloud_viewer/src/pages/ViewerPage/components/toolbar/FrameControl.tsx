/**
 * FrameControl - 简洁帧控制组件（clip-viewer 风格）
 *
 * 布局：
 *   [◀ 上一帧]    1 / 300   [下一帧 ▶]   ○
 *                 1783134821.642
 *
 * 设计：
 *   - 上一帧/播放按钮：clip-viewer .icon-btn（32×32 白底）
 *   - 下一帧：clip-viewer .btn-page.primary（品牌蓝）
 *   - 大号页码 + 小字时间戳（有时间戳才显示）
 *   - 不含刻度尺、不含鱼眼效果
 *
 * 与 PlaybackBar（刻度尺+鱼眼）接口一致，可互换使用。
 * 后续可加切换控件让用户选择查看工具。
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - rerender-functional-setstate: 父级传入的回调均为稳定引用
 *   - rendering-hoist-jsx: 静态 JSX 提取
 *   - js-early-exit: 无时间戳时不渲染时间戳区域
 */

import { memo } from 'react'
import { ChevronLeft, ChevronRight, Play, Pause } from 'lucide-react'
import { formatNanosToTime } from '@/utils/formatTimestamp'

interface FrameControlProps {
  /** 当前帧索引（0-based） */
  currentFrame: number
  /** 总帧数 */
  totalFrames: number
  /** 是否正在播放 */
  isPlaying: boolean
  /** 当前帧时间戳（可选，有则显示） */
  timestamp?: string
  /** 切换播放/暂停 */
  onTogglePlay: () => void
  /** 跳转到指定帧 */
  onSeek: (frame: number) => void
}

/**
 * 简洁帧控制（clip-viewer 风格）
 */
function FrameControl({
  currentFrame,
  totalFrames,
  isPlaying,
  timestamp,
  onTogglePlay,
  onSeek,
}: FrameControlProps) {
  // 1-based 显示（js-early-exit: 边界保护）
  const display = totalFrames > 0 ? currentFrame + 1 : 0
  const canPrev = currentFrame > 0
  const canNext = currentFrame < totalFrames - 1
  // 后端 timestamp 为纳秒数字字符串，UI 显示需格式化为时间字符串
  const displayTimestamp = formatNanosToTime(timestamp)

  const handlePrev = () => onSeek(currentFrame - 1)
  const handleNext = () => onSeek(currentFrame + 1)

  return (
    <div className="flex items-center gap-[10px]">
      {/* 上一帧（clip-viewer .icon-btn） */}
      <button
        type="button"
        onClick={handlePrev}
        disabled={!canPrev}
        className="icon-btn"
        aria-label="上一帧"
      >
        <ChevronLeft className="size-[14px]" strokeWidth={2.2} />
      </button>

      {/* 页码 + 时间戳 */}
      <div className="flex min-w-[120px] flex-col items-center gap-[2px]">
        <span className="font-mono text-[16px] font-bold leading-none tabular-nums tracking-tight text-foreground">
          {display}
          <span className="mx-[4px] text-muted-foreground/60">/</span>
          <span className="text-[14px] font-medium text-muted-foreground">
            {totalFrames}
          </span>
        </span>
        {/* 时间戳（js-early-exit: 无则不渲染） */}
        {displayTimestamp && (
          <span className="font-mono text-[10px] leading-none tabular-nums text-muted-foreground/70">
            {displayTimestamp}
          </span>
        )}
      </div>

      {/* 下一帧（clip-viewer .btn-page.primary 品牌蓝） */}
      <button
        type="button"
        onClick={handleNext}
        disabled={!canNext}
        className="btn-page primary flex items-center gap-[4px]"
        aria-label="下一帧"
      >
        下一帧
        <ChevronRight className="size-[14px]" strokeWidth={2.2} />
      </button>

      {/* 播放按钮（clip-viewer .icon-btn 圆形变体） */}
      <button
        type="button"
        onClick={onTogglePlay}
        className="icon-btn ml-[6px] rounded-full"
        aria-label={isPlaying ? '暂停' : '播放'}
      >
        {isPlaying ? (
          <Pause className="size-[14px]" fill="currentColor" strokeWidth={0} />
        ) : (
          <Play className="size-[14px] translate-x-[1px]" fill="currentColor" strokeWidth={0} />
        )}
      </button>
    </div>
  )
}

export default memo(FrameControl)
