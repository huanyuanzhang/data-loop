/**
 * TickRuler - 单侧刻度尺（独立的鱼眼效果）
 *
 * 职责：
 *   1. 渲染一段刻度列表（左半 / 右半 / 整段）
 *   2. 管理 mousemove 的 hit testing（命中哪个刻度）
 *   3. 计算每个刻度的鱼眼放大样式
 *   4. 通过 onHoverChange 通知父组件 hover 状态（含刻度中心坐标，用于 Tooltip 定位）
 *
 * 「渲染方向」与「大刻度对齐」已解耦（拓展根基）：
 *   - justify='end'：刻度紧贴容器右侧（双段左半段）
 *   - justify='start'：刻度从容器左侧铺开（双段右半段 / 单段整段）
 *   - majorAnchor：大刻度对齐锚点（独立于渲染方向）
 *
 * 性能优化：
 *   - memo 包裹：仅当自身 props 变化时重渲染（遵循 5.6 rerender-memo）
 *   - useMemo 缓存刻度样式 Map（遵循 js-set-map-lookups）
 *   - useCallback 稳定事件回调
 *
 * @module pages/ViewerPage/components/playback/TickRuler
 */

import { memo, useCallback, useMemo, useRef } from 'react'
import type { RefObject } from 'react'

import Tick from './Tick'
import {
  fisheyeMultiplier,
  isMajor,
  tickAlpha,
  tickHeight,
  tickWidth,
  type MajorAnchor,
} from './fisheye'

export interface TickRulerProps {
  /** 帧号列表（已排序） */
  frames: number[]
  /** 当前帧 */
  currentFrame: number
  /** 大刻度间隔 */
  majorInterval: number
  /** 鱼眼半径（以帧为单位） */
  radiusFrames: number
  /** hover 帧号（null 表示无 hover） */
  hover: number | null
  /** hover 变化回调：frame 是帧号，tickCenterX 是该 tick 在 PlaybackBar 容器内的中心x坐标 */
  onHoverChange: (frame: number | null, tickCenterX: number) => void
  /** 鼠标离开回调 */
  onMouseLeave: () => void
  /** 渲染方向：end=右对齐（双段左半），start=左对齐（双段右半 / 单段整段） */
  justify: 'end' | 'start'
  /** 点击刻度跳帧回调 */
  onSeek: (f: number) => void
  /** PlaybackBar 最外层容器 ref（用于计算刻度相对于它的坐标） */
  barRef: RefObject<HTMLDivElement | null>
  /** 大刻度对齐锚点（独立于渲染方向；单段从头均匀用 {anchor:0, direction:'forward'}） */
  majorAnchor: MajorAnchor
}

/** 单个刻度的预计算样式 */
interface TickStyle {
  flexW: number
  h: number
  w: number
  a: number
  isHover: boolean
}

/** 单侧刻度尺（memo 优化） */
function TickRuler({
  frames, currentFrame, majorInterval, radiusFrames,
  hover, onHoverChange, onMouseLeave, justify, onSeek, barRef, majorAnchor,
}: TickRulerProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  /** 判断某帧是否为大刻度（锚点 + 方向，与渲染方向解耦） */
  const isMajorFn = useCallback(
    (frame: number) => isMajor(frame, majorAnchor, majorInterval),
    [majorAnchor, majorInterval],
  )

  /** DOM hit testing：根据鼠标 x 坐标命中刻度 */
  const hitTest = useCallback((mouseX: number): { frame: number; centerX: number } | null => {
    const container = containerRef.current
    const barEl = barRef.current
    if (!container || !barEl) return null

    const barRect = barEl.getBoundingClientRect()
    const children = container.children
    for (let i = 0; i < children.length; i++) {
      const child = children[i] as HTMLElement
      const cr = child.getBoundingClientRect()
      if (mouseX >= cr.left && mouseX <= cr.right) {
        const f = Number(child.dataset.frame)
        const centerX = cr.left + cr.width / 2 - barRect.left
        return { frame: f, centerX }
      }
    }
    // 鼠标在刻度范围外：clamp 到首/尾帧
    if (children.length > 0) {
      const first = children[0] as HTMLElement
      const last = children[children.length - 1] as HTMLElement
      const firstRect = first.getBoundingClientRect()
      const target = mouseX < firstRect.left ? first : last
      const tr = target.getBoundingClientRect()
      const f = Number(target.dataset.frame)
      const centerX = tr.left + tr.width / 2 - barRect.left
      return { frame: f, centerX }
    }
    return null
  }, [barRef])

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const result = hitTest(e.clientX)
    if (result) {
      onHoverChange(result.frame, result.centerX)
    }
  }, [hitTest, onHoverChange])

  /** 预计算每个刻度的样式（Map 缓存，O(1) 查找，遵循 js-set-map-lookups） */
  const tickStyles = useMemo(() => {
    const m = new Map<number, TickStyle>()
    for (const f of frames) {
      const d = hover !== null ? Math.abs(f - hover) : Infinity
      const inEye = d < radiusFrames
      const mj = isMajorFn(f)
      const isHoverFrame = hover !== null && f === hover
      // hover 帧特殊处理：小刻度强制变成大刻度尺寸；大刻度保持不变
      const effectiveMajor = isHoverFrame ? true : mj
      m.set(f, {
        flexW: inEye ? fisheyeMultiplier(d, radiusFrames) : 1,
        h: tickHeight(d, radiusFrames, effectiveMajor),
        w: tickWidth(d, radiusFrames, effectiveMajor),
        a: tickAlpha(d, radiusFrames, effectiveMajor),
        isHover: isHoverFrame,
      })
    }
    return m
  }, [frames, hover, radiusFrames, isMajorFn])

  const handleTickClick = useCallback((f: number) => onSeek(f), [onSeek])

  const alignClass = justify === 'end' ? 'justify-end' : 'justify-start'

  return (
    <div
      ref={containerRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={onMouseLeave}
      className={`flex h-full flex-1 items-center ${alignClass}`}
    >
      {frames.map((f) => {
        const s = tickStyles.get(f)!
        return (
          <Tick
            key={f}
            frame={f}
            isCurrent={f === currentFrame}
            isMajor={isMajorFn(f)}
            isHover={s.isHover}
            flexWeight={s.flexW}
            h={s.h}
            w={s.w}
            a={s.a}
            onClick={handleTickClick}
          />
        )
      })}
    </div>
  )
}

export default memo(TickRuler)