/**
 * Tick - 单个刻度（胶囊形状，垂直居中）
 */

import { memo, useCallback } from 'react'

export interface TickProps {
  frame: number
  isCurrent: boolean
  isMajor: boolean
  isHover: boolean
  flexWeight: number
  h: number
  w: number
  a: number
  onClick: (f: number) => void
}

/** 小刻度：深金色 */
const MINOR_RGB = '180, 150, 80'
/** 大刻度：亮金色 */
const MAJOR_RGB = '251, 191, 36'
/** 当前帧：暖金渐变 */
const CURRENT_BG = 'linear-gradient(180deg, #FDE68A 0%, #F59E0B 50%, #D97706 100%)'
const CURRENT_GLOW = '0 0 6px 1px rgba(245,158,11,0.6), 0 0 12px 2px rgba(217,119,6,0.25)'

function Tick({
  frame, isCurrent, isMajor, isHover, flexWeight, h, w, a, onClick,
}: TickProps) {
  const handleClick = useCallback(() => onClick(frame), [onClick, frame])

  const displayFrame = frame + 1
  const rgb = isMajor ? MAJOR_RGB : MINOR_RGB
  const borderRadius = Math.min(w, h) / 2

  return (
    <div
      role="button"
      aria-label={`第 ${displayFrame} 帧${isCurrent ? '（当前帧）' : ''}`}
      data-frame={frame}
      onClick={handleClick}
      style={{ flexGrow: flexWeight }}
      className="relative flex h-full cursor-pointer items-center justify-center transition-[flex-grow] duration-75 ease-out"
    >
      <div
        style={{
          width: w,
          height: h,
          background: isCurrent ? CURRENT_BG : `rgba(${rgb}, ${a})`,
          boxShadow: isCurrent
            ? CURRENT_GLOW
            : isHover
              ? `0 0 4px 1px rgba(${MAJOR_RGB}, 0.6)`
              : 'none',
          borderRadius: borderRadius,
        }}
      />
    </div>
  )
}

export default memo(Tick)
