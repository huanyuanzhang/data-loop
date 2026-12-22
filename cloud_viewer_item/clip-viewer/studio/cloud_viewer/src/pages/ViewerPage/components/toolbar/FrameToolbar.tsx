/**
 * FrameToolbar - 帧控制工具栏家族（clip-viewer .toolbar）
 *
 * 复合组件（Compound Component）模式，可插拔：
 *
 *   <FrameToolbar>
 *     <FrameToolbar.Pager ... />           // 上一帧 / 页码 / 下一帧 / 播放
 *     <FrameToolbar.Slider ... />          // 帧滑块（可选）
 *     <FrameToolbar.Meta ... />            // 点数 / 雷达统计
 *     <FrameToolbar.ProjectToggle ... />   // 融合投影开关
 *   </FrameToolbar>
 *
 * 布局（clip-viewer .toolbar 结构）：
 *   ┌─────────────────────────────────────────────────────────────┐
 *   │ [◀][1/300][▶][▶️]   ━━━━●━━━━━━━━━━   3路雷达·326,364pts  [融合] │
 *   │  Pager             FrameSlider       FrameMeta     ProjectToggle│
 *   └─────────────────────────────────────────────────────────────┘
 *
 * 设计：
 *   - 整体使用 .toolbar class（毛玻璃背景 + flex-wrap + 12px gap）
 *   - Pager / Slider / Meta / ProjectToggle 均可独立使用或省略
 *   - Slider 用 flex: 1 占满中间空间
 *   - Meta 用 flex: none 保留原始宽度
 *   - ProjectToggle 用 margin-left: auto 推到最右（如无 Slider）
 *
 * 遵循 React best practices:
 *   - rerender-memo: 所有子组件均 memo 包裹
 *   - rendering-hoist-jsx: 静态 JSX 提取
 *   - rerender-functional-setstate: 父级传入的回调均为稳定引用
 *   - compound-component: 通过 children 组合，避免 prop drilling
 *
 * @module pages/ViewerPage/components/toolbar/FrameToolbar
 */

import { memo, type ReactNode } from 'react'
import { Play, Pause, Maximize2, Minimize2, ArrowLeft } from 'lucide-react'

// ───────────────────────────────────────────────
// FrameToolbar 容器
// ───────────────────────────────────────────────

interface FrameToolbarProps {
  /** 子节点（Pager / Slider / Meta / ProjectToggle 等） */
  children?: ReactNode
  /** 额外 className（用于定制） */
  className?: string
}

/**
 * 帧控制工具栏容器（clip-viewer .toolbar）
 *
 * 用法：
 *   <FrameToolbar>
 *     <FrameToolbar.Pager ... />
 *     ...
 *   </FrameToolbar>
 */
function FrameToolbar({ children, className }: FrameToolbarProps) {
  const cls = ['toolbar', className].filter(Boolean).join(' ')
  return <div className={cls}>{children}</div>
}

// ───────────────────────────────────────────────
// Slot - 通用插槽（flex: 1 占满中间空间）
// ───────────────────────────────────────────────

interface SlotProps {
  /** 子节点（如 PlaybackBar 等任意组件） */
  children?: ReactNode
  /** 额外 className */
  className?: string
}

/**
 * 通用插槽（clip-viewer .toolbar-slot）
 *
 * 用于在工具栏中间塞入任意组件（如 PlaybackBar 刻度尺）。
 * 默认 flex: 1，占满 Pager 和 Meta 之间的剩余空间。
 */
const Slot = memo(function Slot({ children, className }: SlotProps) {
  const cls = ['toolbar-slot', className].filter(Boolean).join(' ')
  return <div className={cls}>{children}</div>
})

// ───────────────────────────────────────────────
// Pager - 帧翻页器（上一帧 / 页码 / 下一帧 / 播放）
// ───────────────────────────────────────────────

interface PagerProps {
  /** 当前帧索引（0-based） */
  currentFrame: number
  /** 总帧数 */
  totalFrames: number
  /** 是否正在播放 */
  isPlaying: boolean
  /** 是否显示播放/暂停按钮（默认 false，PlaybackBar 中间已含播放按钮） */
  showPlay?: boolean
  /** 切换播放/暂停 */
  onTogglePlay: () => void
  /** 跳转到指定帧 */
  onSeek: (frame: number) => void
}

/**
 * 帧翻页器（严格对齐设计图 .toolbar → .left-tools → [←][frame][→]）
 *
 * 设计图结构：
 *   <button class="btn small">←</button>
 *   <div class="frame"><b>138</b><span>/ 300</span></div>
 *   <button class="btn small">→</button>
 *
 * 设计：
 *   - 上一帧 / 下一帧：设计图 .btn.small 文本箭头按钮（30px 高、白底、浅灰描边）
 *   - 帧号：设计图 .frame，大字加粗 b + 小字灰色 span（"138 / 300"）
 *   - 无时间戳（设计图 toolbar 不含时间戳）
 */
const Pager = memo(function Pager({
  currentFrame,
  totalFrames,
  isPlaying,
  showPlay = false,
  onTogglePlay,
  onSeek,
}: PagerProps) {
  const display = totalFrames > 0 ? currentFrame + 1 : 0
  const canPrev = currentFrame > 0
  const canNext = currentFrame < totalFrames - 1

  const handlePrev = () => onSeek(currentFrame - 1)
  const handleNext = () => onSeek(currentFrame + 1)

  return (
    <div className="pager">
      {/* 上一帧（设计图 .btn.small） */}
      <button
        type="button"
        onClick={handlePrev}
        disabled={!canPrev}
        className="btn small"
        aria-label="上一帧"
      >
        ←
      </button>

      {/* 帧号（设计图 .frame：b 大字 + span 小字） */}
      <div className="frame">
        <b>{display}</b>
        <span>/ {totalFrames}</span>
      </div>

      {/* 下一帧（设计图 .btn.small） */}
      <button
        type="button"
        onClick={handleNext}
        disabled={!canNext}
        className="btn small"
        aria-label="下一帧"
      >
        →
      </button>

      {/* 播放/暂停（默认隐藏，PlaybackBar 中间已含播放按钮；需要时传 showPlay 开启） */}
      {showPlay && (
        <button
          type="button"
          onClick={onTogglePlay}
          className="icon-btn rounded-full"
          aria-label={isPlaying ? '暂停' : '播放'}
        >
          {isPlaying ? (
            <Pause className="size-[14px]" fill="currentColor" strokeWidth={0} />
          ) : (
            <Play className="size-[14px] translate-x-[1px]" fill="currentColor" strokeWidth={0} />
          )}
        </button>
      )}
    </div>
  )
})

// ───────────────────────────────────────────────
// FrameSlider - 帧滑块（用于快速跳转）
// ───────────────────────────────────────────────

interface FrameSliderProps {
  /** 当前帧索引（0-based） */
  currentFrame: number
  /** 总帧数 */
  totalFrames: number
  /** 跳转回调 */
  onSeek: (frame: number) => void
  /** 是否禁用 */
  disabled?: boolean
}

/**
 * 帧滑块（clip-viewer .frame-controls + .frame-slider）
 *
 * 用于快速拖拽跳转到指定帧。占据工具栏中间剩余空间（flex: 1）。
 */
const FrameSlider = memo(function FrameSlider({
  currentFrame,
  totalFrames,
  onSeek,
  disabled,
}: FrameSliderProps) {
  const max = Math.max(0, totalFrames - 1)
  const value = Math.min(currentFrame, max)

  return (
    <div className="frame-controls">
      <input
        type="range"
        className="frame-slider"
        min={0}
        max={max}
        value={value}
        disabled={disabled || totalFrames === 0}
        onChange={(e) => onSeek(Number(e.target.value))}
        aria-label="帧滑块"
      />
      <span className="pager-sub tabular-nums">
        {value} / {max}
      </span>
    </div>
  )
})

// ───────────────────────────────────────────────
// FrameMeta - 帧元信息（点数 / 雷达数 / 渲染耗时）
// ───────────────────────────────────────────────

interface FrameMetaProps {
  /** 雷达路数（可选） */
  lidarCount?: number
  /** 总点数（可选） */
  totalPoints?: number
  /** 渲染耗时 ms（可选） */
  renderTime?: number
  /** 自定义文本（可选，优先于其他字段） */
  text?: string
  /** 空态提示文本（当无任何统计数据时显示，默认"无数据"） */
  emptyText?: string
}

/**
 * 帧元信息（clip-viewer .frame-meta）
 *
 * 显示点数 / 雷达数 / 渲染耗时等统计信息。
 * 空态：无任何统计数据时显示 emptyText（默认"无数据"）。
 */
const FrameMeta = memo(function FrameMeta({
  lidarCount,
  totalPoints,
  renderTime,
  text,
  emptyText = '无数据',
}: FrameMetaProps) {
  // 自定义文本优先
  if (text) {
    return <div className="frame-meta">{text}</div>
  }

  // 拼接统计文本
  const parts: string[] = []
  if (lidarCount !== undefined && lidarCount > 0) {
    parts.push(`${lidarCount}路雷达`)
  }
  if (totalPoints !== undefined && totalPoints > 0) {
    parts.push(`${totalPoints.toLocaleString()}pts`)
  }
  if (renderTime !== undefined) {
    parts.push(`Δ${renderTime.toFixed(1)}ms`)
  }

  if (parts.length === 0) {
    return <div className="frame-meta muted">{emptyText}</div>
  }

  return <div className="frame-meta">{parts.join(' · ')}</div>
})

// ───────────────────────────────────────────────
// ProjectToggle - 融合投影开关
// ───────────────────────────────────────────────

interface ProjectToggleProps {
  /** 是否启用 */
  enabled: boolean
  /** 切换回调 */
  onToggle: () => void
  /** 标签文本（默认"融合投影"） */
  label?: string
  /** 是否禁用（无数据时设为 true） */
  disabled?: boolean
}

/**
 * 融合投影开关（clip-viewer .status-tag 变体）
 *
 * 位于工具栏最右侧，用于切换点云投影到图片的融合显示。
 * 空态：disabled=true 时按钮不可点击，显示为灰态。
 */
const ProjectToggle = memo(function ProjectToggle({
  enabled,
  onToggle,
  label = '融合投影',
  disabled = false,
}: ProjectToggleProps) {
  const cls = [
    'project-toggle',
    enabled ? 'on' : 'off',
    disabled ? 'disabled' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button
      type="button"
      onClick={onToggle}
      className={cls}
      aria-pressed={enabled}
      aria-disabled={disabled}
      disabled={disabled}
      aria-label={label}
    >
      <span>{label}</span>
    </button>
  )
})

// ───────────────────────────────────────────────
// ProjectionButton - 投影开关键（Lidar 投影）
// ───────────────────────────────────────────────

interface ProjectionButtonProps {
  /** 是否启用（实际生效态：开启且非播放） */
  enabled: boolean
  /** 切换回调 */
  onToggle: () => void
  /** 是否禁用（播放中置灰不可点） */
  disabled?: boolean
}

/**
 * 投影开关键（设计图 .layer-btn，右块 right-tools）
 *
 * 设计：
 *   - 单一按钮，点击切换开启/关闭
 *   - 受控组件：enabled/onToggle 由父级（ViewerPage）持有与分发
 *   - disabled=true（播放中）置灰不可点，停止后自动恢复原状态
 *   - 车道线 / 真值框 按钮本轮按要求隐藏（需求：只保留投影按钮）
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - state-lift-state: 状态提升到父级，本组件不持有本地状态
 */
const ProjectionButton = memo(function ProjectionButton({
  enabled,
  onToggle,
  disabled = false,
}: ProjectionButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={disabled}
      className={['btn', 'small', 'layer-btn', enabled ? 'active' : ''].filter(Boolean).join(' ')}
      aria-pressed={enabled}
    >
      Lidar投影
    </button>
  )
})

// ───────────────────────────────────────────────
// FocusModeButton - 沉浸模式开关（隐藏标题栏/侧栏/工作台，最大化主视区）
// ───────────────────────────────────────────────

interface FocusModeButtonProps {
  /** 是否处于沉浸模式 */
  active: boolean
  /** 切换回调 */
  onToggle: () => void
}

/**
 * 沉浸模式开关（设计图 .layer-btn，位于投影按钮左侧）
 *
 * 设计：
 *   - 图标按钮：进入沉浸 → Maximize2（放大），退出沉浸 → Minimize2（还原）
 *   - 受控组件：active 由父级（ViewerPage）的 focusMode state 持有
 *   - 激活态复用 .layer-btn.active 浅蓝高亮，与投影按钮风格统一
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - state-lift-state: 状态提升到父级，本组件不持有本地状态
 */
const FocusModeButton = memo(function FocusModeButton({
  active,
  onToggle,
}: FocusModeButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={['btn', 'small', 'layer-btn', active ? 'active' : ''].filter(Boolean).join(' ')}
      aria-pressed={active}
      title={active ? '退出沉浸模式（Esc）' : '进入沉浸模式'}
      aria-label={active ? '退出沉浸模式' : '进入沉浸模式'}
    >
      {active ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
    </button>
  )
})

// ───────────────────────────────────────────────
// GtEntryButton - GT 标注视图入口（普通态 Lidar投影右侧，竖线分隔）
// ───────────────────────────────────────────────

interface GtEntryButtonProps {
  /** 点击进入 GT 视图（navigate('/gt') 由父级持有路由） */
  onClick: () => void
}

/**
 * GT 标注入口按钮（设计 §3.1：普通态 Lidar投影右侧、竖线分隔；无 GT 数据也可进，视图内显空态）
 *
 * 受控组件：路由跳转由父级（ViewerPage）navigate 承担，本组件只负责呈现与点击。
 * 风格复用 .layer-btn，与投影/沉浸按钮统一。
 */
const GtEntryButton = memo(function GtEntryButton({ onClick }: GtEntryButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="btn small layer-btn"
      aria-label="进入 GT 标注视图"
    >
      GT 标注
    </button>
  )
})

// ───────────────────────────────────────────────
// GtBackButton - 返回普通视图（GT 态工具栏左侧）
// ───────────────────────────────────────────────

interface GtBackButtonProps {
  /** 点击返回普通视图（navigate('/') 由父级持有路由） */
  onClick: () => void
}

/**
 * GT 态返回按钮（设计 §3.1：GT 态隐藏 ViewTabs，左 = [返回普通视图] + Pager 关键帧域）
 */
const GtBackButton = memo(function GtBackButton({ onClick }: GtBackButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="btn small layer-btn gap-1"
      aria-label="返回普通视图"
    >
      <ArrowLeft size={14} />
      返回
    </button>
  )
})

// ───────────────────────────────────────────────
// 复合组件挂载（FrameToolbar.Pager / .Slider / .Meta / .ProjectToggle / .ProjectionButton / .FocusModeButton / .GtEntryButton / .GtBackButton）
// ───────────────────────────────────────────────

type FrameToolbarComponent = typeof FrameToolbar & {
  Pager: typeof Pager
  Slider: typeof FrameSlider
  Slot: typeof Slot
  Meta: typeof FrameMeta
  ProjectToggle: typeof ProjectToggle
  ProjectionButton: typeof ProjectionButton
  FocusModeButton: typeof FocusModeButton
  GtEntryButton: typeof GtEntryButton
  GtBackButton: typeof GtBackButton
}

const FrameToolbarWithSlots = FrameToolbar as FrameToolbarComponent
FrameToolbarWithSlots.Pager = Pager
FrameToolbarWithSlots.Slider = FrameSlider
FrameToolbarWithSlots.Slot = Slot
FrameToolbarWithSlots.Meta = FrameMeta
FrameToolbarWithSlots.ProjectToggle = ProjectToggle
FrameToolbarWithSlots.ProjectionButton = ProjectionButton
FrameToolbarWithSlots.FocusModeButton = FocusModeButton
FrameToolbarWithSlots.GtEntryButton = GtEntryButton
FrameToolbarWithSlots.GtBackButton = GtBackButton

// 命名导出（便于单独使用 / tree-shaking）
export { Pager, FrameSlider, Slot, FrameMeta, ProjectToggle, ProjectionButton, FocusModeButton, GtEntryButton, GtBackButton }

// 默认导出（复合组件）
export default FrameToolbarWithSlots
