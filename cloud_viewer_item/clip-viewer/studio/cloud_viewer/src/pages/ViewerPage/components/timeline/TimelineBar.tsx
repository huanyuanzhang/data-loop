/**
 * TimelineBar - 底部时间轴（严格对齐设计图 .timeline 左中右三栏）
 *
 * 布局（grid: 300px / 1fr / 240px，gap 12px，高 112px）：
 *   ┌───────────────┬──────────────────────────────────────┬──────────────┐
 *   │ playbox       │ track-wrap                           │ legend       │
 *   │  播放按钮 + 时间 │  ① 帧选择器（PlaybackBar）            │  图例 chip    │
 *   │               │  ② 标签轨道（tag-track，mock marker）    │              │
 *   └───────────────┴──────────────────────────────────────┴──────────────┘
 *
 * 说明：
 *   - 帧选择器使用 PlaybackBar 的 plain 单段形态（无播放按钮 / 无帧计数），播放按钮由左栏提供。
 *   - 标签轨道 / 图例目前用 mock 数据展示效果，后续替换为真实标签数据。
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - rendering-horizontal-mapping: 图例/marker 用 map 渲染
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { formatNanosToTime } from '@/utils/formatTimestamp'
import PlaybackBar from '../PlaybackBar'
import TimelinePlayButton from './TimelinePlayButton'

// 假标签暂时注释（接入真实标签数据后恢复）：
// /** 标签 mock 数据结构（key 唯一 / name / color / frames 归一化 0..1 帧位置） */
// interface MockTag {
//   key: string
//   name: string
//   color: string
//   frames: number[]
// }
//
// /**
//  * 标签 mock 数据（对齐设计图 tags；frames 为相对 totalFrames 的归一化位置 0..1）。
//  * 后续接入真实标签数据后删除此常量，改为 props 传入。
//  */
// const MOCK_TAGS: MockTag[] = [
//   { key: 'highway', name: '高速公路', color: '#5d8dff', frames: [0.46] },
//   { key: 'daytime', name: '白天', color: '#f3a72a', frames: [0.0667, 0.1333, 0.46, 0.6667] },
//   { key: 'backlight', name: '逆光强度', color: '#36d3ff', frames: [0.46] },
//   { key: 'calib_bias', name: '标定疑似偏差', color: '#fb7185', frames: [0.46] },
//   { key: 'blur', name: '画面模糊', color: '#ff8a65', frames: [0.2933] },
//   { key: 'rain', name: '雨量', color: '#45c0ff', frames: [0.8333] },
//   { key: 'point_anomaly', name: '点云异常', color: '#f59e0b', frames: [0.4867] },
// ]
//
// /** 图例展示的标签 key 顺序（对齐设计图 topKeys） */
// const LEGEND_KEYS = ['highway', 'daytime', 'backlight', 'calib_bias']

/** 缺省基础帧间隔（ms）：普通模式 100ms = 10Hz（对齐设计图）；GT 传 500ms = 2Hz */
const DEFAULT_FRAME_INTERVAL = 100

/** 可选倍速档位（视频 playbackRate 与主时钟帧间隔同速） */
const SPEED_OPTIONS = [0.5, 1, 1.5, 3]

/**
 * 倍速下拉（in-DOM 自定义，替代原生 select）
 *
 * 原生 select 的 OS 弹窗锚定在触发器上，播放中帧号文本水平抖动会导致弹窗锚定失效飞左上角。
 * 改为相对定位的 in-DOM 列表（向上弹出），位置完全由 CSS 决定，稳定且可截图断言。
 * 键盘：ArrowUp/Down 移动、Enter/Space 选中、Esc 关闭（aria-activedescendant 方案）。
 */
function SpeedDropdown({
  speed,
  onSpeedChange,
}: {
  speed: number
  onSpeedChange?: (speed: number) => void
}) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, SPEED_OPTIONS.indexOf(speed)))
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLUListElement>(null)

  // 外部点击关闭
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  // 打开后焦点移到列表（键盘导航由列表承接）
  useEffect(() => {
    if (open) listRef.current?.focus()
  }, [open])

  const openMenu = useCallback(() => {
    setActiveIndex(Math.max(0, SPEED_OPTIONS.indexOf(speed)))
    setOpen(true)
  }, [speed])

  const commit = useCallback(
    (index: number) => {
      const s = SPEED_OPTIONS[index]
      if (s != null) onSpeedChange?.(s)
      setOpen(false)
      buttonRef.current?.focus()
    },
    [onSpeedChange],
  )

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        openMenu()
      }
      return
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        setActiveIndex((i) => Math.min(SPEED_OPTIONS.length - 1, i + 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        setActiveIndex((i) => Math.max(0, i - 1))
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        commit(activeIndex)
        break
      case 'Escape':
        e.preventDefault()
        setOpen(false)
        buttonRef.current?.focus()
        break
      case 'Tab':
        setOpen(false)
        break
    }
  }

  return (
    <div ref={rootRef} className="relative inline-flex" onKeyDown={handleKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        className="inline-flex cursor-pointer items-center gap-0.5 bg-transparent text-inherit outline-none"
        title="播放倍速"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? 'speed-listbox' : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
      >
        {speed}x
        <ChevronDown className="size-3" />
      </button>
      {open && (
        <ul
          ref={listRef}
          id="speed-listbox"
          role="listbox"
          tabIndex={-1}
          aria-activedescendant={`speed-opt-${SPEED_OPTIONS[activeIndex]}`}
          className="absolute bottom-full left-0 z-50 mb-1 min-w-full overflow-hidden rounded-md border border-border bg-popover py-1 text-popover-foreground shadow-lg outline-none"
        >
          {SPEED_OPTIONS.map((s, i) => (
            <li
              key={s}
              id={`speed-opt-${s}`}
              role="option"
              aria-selected={s === speed}
              className={`cursor-pointer whitespace-nowrap px-2 py-1 text-[11px] leading-none ${
                i === activeIndex ? 'bg-accent text-accent-foreground' : ''
              } ${s === speed ? 'font-semibold' : ''}`}
              onMouseEnter={() => setActiveIndex(i)}
              onClick={() => commit(i)}
            >
              {s}x
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface TimelineBarProps {
  currentFrame: number
  totalFrames: number
  isPlaying: boolean
  /** 当前帧时间戳（后端输出纳秒数字字符串，由 formatNanosToTime 格式化为 YYYY-MM-DD HH:mm:ss.SSS） */
  timestamp?: string
  onTogglePlay: () => void
  onSeek: (f: number) => void
  buffering?: boolean
  /** 结束态：未播放且停在末帧（播放按钮显示重播图标） */
  ended?: boolean
  /** 重播点击回调（回第一帧） */
  onReplay?: () => void
  /** 当前倍速（缺省 1） */
  speed?: number
  /** 倍速切换回调 */
  onSpeedChange?: (speed: number) => void
  /** 基础帧间隔（ms）：Hz 标签 = 1000/frameInterval（派生非写死；普通 100→10Hz / GT 500→2Hz，设计 §4.7） */
  frameInterval?: number
  /** PlaybackBar tooltip 帧号格式化（GT 双帧号；缺省「第N帧」） */
  formatFrame?: (frame: number) => string
}

function TimelineBar({
  currentFrame,
  totalFrames,
  isPlaying,
  timestamp,
  onTogglePlay,
  onSeek,
  buffering = false,
  ended = false,
  onReplay,
  speed = 1,
  onSpeedChange,
  frameInterval = DEFAULT_FRAME_INTERVAL,
  formatFrame,
}: TimelineBarProps) {
  // Hz 标签 = 步率（1000/frameInterval），始终准确（设计 §4.7 / M5-4）
  const hz = Math.round((1000 / frameInterval) * 100) / 100
  // 后端 timestamp 为纳秒数字字符串，UI 显示需格式化为时间字符串
  const displayTimestamp = formatNanosToTime(timestamp)

  return (
    <>
      {/* 左栏：播放按钮 + 时间信息 */}
      <div className="playbox">
        <TimelinePlayButton
          isPlaying={isPlaying}
          onClick={onTogglePlay}
          ended={ended}
          onReplay={onReplay}
          buffering={buffering}
        />
        <div className="time-block">
          <div className="time-main">{displayTimestamp || '--'}</div>
          <div className="time-sub">
            {timestamp || '--'} · {hz}Hz ·{' '}
            <SpeedDropdown speed={speed} onSpeedChange={onSpeedChange} />
          </div>
        </div>
      </div>

      {/* 中栏：帧选择器（沿用当前 PlaybackBar） + 标签轨道 */}
      <div className="track-wrap">
        <PlaybackBar
          currentFrame={currentFrame}
          totalFrames={totalFrames}
          onSeek={onSeek}
          variant="plain"
          formatFrame={formatFrame}
        />

        <div className="tag-track-wrap">
          <div className="tag-track-title">标签帧</div>
          <div className="tag-track">
            {/* 假标签 marker 暂时注释（接入真实标签数据后恢复）
            {MOCK_TAGS.flatMap((tag) =>
              tag.frames.map((position) => (
                <span
                  key={`${tag.key}-${position}`}
                  className="tag-marker"
                  style={{ left: `calc(${(position * 100).toFixed(3)}% - 1px)`, background: tag.color }}
                  title={`${tag.name} · Frame ${Math.max(1, Math.round(position * totalFrames))}`}
                />
              )),
            )}
            */}
          </div>
        </div>
      </div>

      {/* 右栏图例整体暂时注释（接入真实标签数据后恢复；.timeline 栅格已同步改两栏）
      <div className="legend">
        {LEGEND_KEYS.map((key) => {
          const tag = MOCK_TAGS.find((t) => t.key === key)
          if (!tag) return null
          return (
            <span key={key} className="legend-chip">
              <span className="color-dot" style={{ background: tag.color }} />
              {tag.name}
            </span>
          )
        })}
      </div>
      */}
    </>
  )
}

export default memo(TimelineBar)