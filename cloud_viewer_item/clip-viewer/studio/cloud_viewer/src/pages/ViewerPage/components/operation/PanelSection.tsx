/**
 * PanelSection - 通用分区壳（卡片式）
 *
 * 职责：渲染分区标题（图标 + 文字）和内容容器
 * 每个分区独立为一张卡片，视觉清晰
 *
 * React best practices:
 *   - patterns-children-over-render-props: 用 children 组合内容
 *   - rerender-memo: memo 包裹
 */

import { memo, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

interface PanelSectionProps {
  icon: LucideIcon
  title: string
  children: ReactNode
}

function PanelSection({ icon: Icon, title, children }: PanelSectionProps) {
  return (
    <section className="rounded-lg border border-white/5 bg-zinc-900/60">
      {/* 标题栏 */}
      <div className="flex items-center gap-2 px-4 py-3">
        <Icon className="size-4 text-amber-400/70" />
        <span className="text-sm font-semibold uppercase tracking-wider text-zinc-300">
          {title}
        </span>
      </div>
      {/* 内容区 */}
      <div className="px-4 pb-4">{children}</div>
    </section>
  )
}

export default memo(PanelSection)
