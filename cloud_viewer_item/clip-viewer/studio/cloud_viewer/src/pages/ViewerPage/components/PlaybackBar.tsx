/**
 * PlaybackBar - 帧播放条（鱼眼刻度尺）
 *
 * 两种形态（variant）：
 *   - 'centered'（默认）：两段刻度 + 中间播放按钮（旧行为，向后兼容）
 *   - 'plain'：单段连续刻度尺（无播放按钮、无帧计数），用于嵌入底部时间轴等场景
 *
 * plain 形态大刻度对齐：从头均匀（frame % interval === 0），对齐设计图轨道刻度。
 */

import { useCallback, useMemo, useRef, useState } from 'react'

import { useElementWidth } from '@/hooks/useElementWidth'
import {
  calcMajorInterval,
  FISHEYE_RADIUS_PX,
  PLAY_BUTTON_AREA,
  TOOLTIP_WIDTH_ESTIMATE,
  type MajorAnchor,
} from './playback/fisheye'
import PlayButton from './playback/PlayButton'
import TickRuler from './playback/TickRuler'

interface PlaybackBarProps {
  currentFrame: number
  totalFrames: number
  onSeek: (f: number) => void
  /** 形态：'centered'=两段+中间播放按钮（默认）；'plain'=单段纯刻度尺 */
  variant?: 'centered' | 'plain'
  // —— 以下仅在 variant='centered' 时生效 ——
  /** 是否正在播放 */
  isPlaying?: boolean
  /** 切换播放/暂停 */
  onTogglePlay?: () => void
  /** 是否显示底部帧计数（默认 true；页面已有 Pager 页码时可传 false） */
  showFrameCount?: boolean
  /** 起播缓冲中（禁用播放按钮 + 旋转圈） */
  buffering?: boolean
  /** tooltip 帧号格式化（GT 双帧号「关键帧k/N·帧n」，设计 §4.7；缺省「第N帧」不变） */
  formatFrame?: (frame: number) => string
}

/** 播放条容器固定高度（px） */
const BAR_HEIGHT = 48
/** 刻度尺行高度（px） */
const RULER_HEIGHT = 28

export default function PlaybackBar({
  currentFrame, totalFrames, onSeek, variant = 'centered',
  isPlaying = false, onTogglePlay, showFrameCount = true, buffering = false, formatFrame,
}: PlaybackBarProps) {
  const isPlain = variant === 'plain'

  const barRef = useRef<HTMLDivElement>(null)
  const [setContainerRef, containerWidth] = useElementWidth<HTMLDivElement>()
  const [hoverLeft, setHoverLeft] = useState<{ frame: number | null; x: number }>({ frame: null, x: 0 })
  const [hoverRight, setHoverRight] = useState<{ frame: number | null; x: number }>({ frame: null, x: 0 })

  const setCombinedRef = useCallback((node: HTMLDivElement | null) => {
    barRef.current = node
    setContainerRef(node)
  }, [setContainerRef])

  // 帧分配：plain 单段从头；centered 从中点劈成左右两段
  const { leftFrames, rightFrames, midFrame, rightStartFrame } = useMemo(() => {
    if (isPlain) {
      const all = Array.from({ length: totalFrames }, (_, i) => i)
      return { leftFrames: all, rightFrames: [] as number[], midFrame: 0, rightStartFrame: 0 }
    }
    const mid = Math.floor(totalFrames / 2) - 1
    const left = Array.from({ length: mid + 1 }, (_, i) => i)
    const right = Array.from({ length: totalFrames - mid - 1 }, (_, i) => mid + 1 + i)
    return { leftFrames: left, rightFrames: right, midFrame: mid, rightStartFrame: mid + 1 }
  }, [totalFrames, isPlain])

  // 宽度与 px/frame：plain 不减播放按钮区域
  const rulerTotalWidth = isPlain ? containerWidth : Math.max(0, containerWidth - PLAY_BUTTON_AREA)
  const halfWidth = rulerTotalWidth / 2
  const majorInterval = useMemo(
    () => calcMajorInterval(
      isPlain ? rulerTotalWidth : halfWidth,
      isPlain ? totalFrames : Math.max(leftFrames.length, rightFrames.length),
    ),
    [rulerTotalWidth, halfWidth, totalFrames, leftFrames.length, rightFrames.length, isPlain],
  )
  const basePxPerFrame = containerWidth > 0 && totalFrames > 0 ? rulerTotalWidth / totalFrames : 0
  const radiusFrames = basePxPerFrame > 0
    ? Math.max(2, Math.ceil(FISHEYE_RADIUS_PX / basePxPerFrame))
    : 5

  // 大刻度对齐锚点（渲染方向与大刻度对齐解耦）
  const leftAnchor: MajorAnchor = { anchor: midFrame, direction: 'backward' }
  const rightAnchor: MajorAnchor = { anchor: rightStartFrame, direction: 'forward' }
  const plainAnchor: MajorAnchor = { anchor: 0, direction: 'forward' }

  const handleLeftHover = useCallback((frame: number | null, x: number) => {
    setHoverLeft({ frame, x })
    setHoverRight({ frame: null, x: 0 })
  }, [])
  const handleRightHover = useCallback((frame: number | null, x: number) => {
    setHoverRight({ frame, x })
    setHoverLeft({ frame: null, x: 0 })
  }, [])
  const handleLeftMouseLeave = useCallback(() => setHoverLeft({ frame: null, x: 0 }), [])
  const handleRightMouseLeave = useCallback(() => setHoverRight({ frame: null, x: 0 }), [])

  // Tooltip
  const activeHover = hoverLeft.frame !== null ? hoverLeft : hoverRight
  const tooltipText = activeHover.frame !== null
    ? (formatFrame ? formatFrame(activeHover.frame) : `第 ${activeHover.frame + 1} 帧`)
    : ''
  const tooltipX = useMemo(() => {
    if (activeHover.frame === null || containerWidth === 0) return 0
    const half = TOOLTIP_WIDTH_ESTIMATE / 2
    return Math.max(half, Math.min(containerWidth - half, activeHover.x))
  }, [activeHover, containerWidth])

  const displayCurrent = currentFrame + 1
  const frameText = `${String(displayCurrent).padStart(3, '0')} / ${totalFrames}`

  const handleTogglePlay = useCallback(() => onTogglePlay?.(), [onTogglePlay])

  return (
    <div
      ref={setCombinedRef}
      className="relative w-full"
      style={{ height: showFrameCount && !isPlain ? BAR_HEIGHT : RULER_HEIGHT }}
    >
      {isPlain ? (
        <div className="flex items-center px-3" style={{ height: RULER_HEIGHT }}>
          <TickRuler
            frames={leftFrames}
            currentFrame={currentFrame}
            majorInterval={majorInterval}
            radiusFrames={radiusFrames}
            hover={hoverLeft.frame}
            onHoverChange={handleLeftHover}
            onMouseLeave={handleLeftMouseLeave}
            justify="start"
            onSeek={onSeek}
            barRef={barRef}
            majorAnchor={plainAnchor}
          />
        </div>
      ) : (
        <div className="flex items-center px-3" style={{ height: RULER_HEIGHT }}>
          <TickRuler
            frames={leftFrames}
            currentFrame={currentFrame}
            majorInterval={majorInterval}
            radiusFrames={radiusFrames}
            hover={hoverLeft.frame}
            onHoverChange={handleLeftHover}
            onMouseLeave={handleLeftMouseLeave}
            justify="end"
            onSeek={onSeek}
            barRef={barRef}
            majorAnchor={leftAnchor}
          />

          <div className="flex shrink-0 items-center px-6">
            <PlayButton isPlaying={isPlaying} onClick={handleTogglePlay} buffering={buffering} />
          </div>

          <TickRuler
            frames={rightFrames}
            currentFrame={currentFrame}
            majorInterval={majorInterval}
            radiusFrames={radiusFrames}
            hover={hoverRight.frame}
            onHoverChange={handleRightHover}
            onMouseLeave={handleRightMouseLeave}
            justify="start"
            onSeek={onSeek}
            barRef={barRef}
            majorAnchor={rightAnchor}
          />
        </div>
      )}

      {/* 帧计数（仅 centered 形态且 showFrameCount=true 时显示） */}
      {showFrameCount && !isPlain && (
        <div className="flex items-center justify-center pt-1">
          <span className="font-mono text-[10px] tabular-nums text-white/80">
            {frameText}
          </span>
        </div>
      )}

      {/* Tooltip */}
      {activeHover.frame !== null && (
        <div
          className="pointer-events-none absolute z-10 rounded bg-zinc-800/95 px-2 py-1 text-[10px] font-medium text-amber-100 ring-1 ring-amber-500/20 shadow-lg"
          style={{
            left: `${tooltipX}px`,
            top: '-28px',
            transform: 'translateX(-50%)',
          }}
        >
          {tooltipText}
        </div>
      )}
    </div>
  )
}