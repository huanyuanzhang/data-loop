/**
 * SegmentedControl - 分段选择器
 *
 * 两种视觉风格：
 *   - variant='dark'（默认）：暗夜金色风格，用于深色面板（如播放器内嵌场景）
 *   - variant='light'：浅色商务 SaaS 风格，用于浅色 title 条（如 QuickAnnotateView 顶部），
 *     与 PointCloudHeader 中「标注 Toggle」并排时视觉层次清晰
 *
 * React best practices:
 *   - rerender-memo: memo 包裹
 *   - rerender-derived-state-no-effect: selected 在 render 中直接派生
 */

import { memo } from 'react'

interface SegmentOption<T extends string | number> {
  id: T
  label: string
}

interface SegmentedControlProps<T extends string | number> {
  options: ReadonlyArray<SegmentOption<T>>
  value: T
  onChange: (value: T) => void
  /** 视觉风格：dark=暗夜金色（默认，旧调用方零改动），light=浅色 SaaS */
  variant?: 'dark' | 'light'
  /** 容器尺寸：默认 px-3 py-2 text-sm；'sm' = px-2.5 py-1 text-xs（用于紧凑 title 条） */
  size?: 'md' | 'sm'
  /** 仅 light 变体：轨道加 1px 边框（白底面板上提升轨道可辨识度，如侧栏标定附属行） */
  outlined?: boolean
}

function SegmentedControl<T extends string | number>({
  options,
  value,
  onChange,
  variant = 'dark',
  size = 'md',
  outlined = false,
}: SegmentedControlProps<T>) {
  // sm 尺寸对齐 Toggle 的 20px 高度（py-0.5 + text-[11px] + leading-none），
  // 使浅色 title 条与 PointCloudHeader 中的 Toggle 视觉等高；
  // 横向收窄内边距（px-1.5）+ 固定最小宽度，整体更紧凑
  const sizeCls =
    size === 'sm'
      ? 'px-1.5 py-0.5 text-[11px] leading-none h-[20px] min-w-[26px]'
      : 'px-3 py-2 text-sm'

  if (variant === 'light') {
    return (
      <div
        className={`inline-flex gap-0.5 rounded-[5px] bg-[hsl(var(--muted))] ${
          outlined ? 'border border-[hsl(var(--border))]' : ''
        }`}
      >
        {options.map((opt) => {
          const selected = opt.id === value
          return (
            <button
              key={String(opt.id)}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`inline-flex items-center justify-center cursor-pointer rounded-[4px] font-semibold transition-colors duration-200 ${sizeCls} ${
                selected
                  ? 'bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] shadow-[var(--shadow-sm)]'
                  : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <div className="flex gap-1 rounded-lg bg-zinc-800/80 p-1">
      {options.map((opt) => {
        const selected = opt.id === value
        return (
          <button
            key={String(opt.id)}
            type="button"
            onClick={() => onChange(opt.id)}
            className={[
              'flex-1 cursor-pointer rounded-md px-3 py-2 text-sm font-medium transition-all duration-200',
              selected
                ? 'bg-amber-500/20 text-amber-300 shadow-[0_0_6px_rgba(245,158,11,0.15)]'
                : 'text-zinc-400 hover:text-zinc-200',
            ].join(' ')}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

export default memo(SegmentedControl) as <T extends string | number>(
  props: SegmentedControlProps<T>,
) => React.ReactElement
