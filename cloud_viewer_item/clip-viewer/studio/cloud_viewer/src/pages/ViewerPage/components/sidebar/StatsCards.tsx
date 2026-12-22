/**
 * StatsCards - 左栏统计卡片（clip-viewer 风格）
 *
 * 布局：side-section 容器内，side-stats 网格 + stat 卡片（hover 上浮 -1px）
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - rendering-hoist-jsx: 静态结构提取
 */

import { memo } from 'react'
import { Film, Radar } from 'lucide-react'

interface StatsCardsProps {
  /** 对齐帧数 */
  frameCount: number
  /** 拼接雷达数 */
  lidarCount: number
}

interface StatItemProps {
  icon: React.ReactNode
  value: number
  unit: string
}

/** 单个统计卡片（memo 避免无关重渲染，clip-viewer .stat 样式） */
const StatItem = memo(function StatItem({ icon, value, unit }: StatItemProps) {
  return (
    <div className="stat">
      <div className="stat-label flex items-center gap-[4px]">
        {icon}
        <span>{unit}</span>
      </div>
      <span className="stat-value">{value.toLocaleString()}</span>
    </div>
  )
})

/**
 * 统计卡片网格（clip-viewer .side-stats + .stat）
 */
function StatsCards({ frameCount, lidarCount }: StatsCardsProps) {
  return (
    <section className="side-section">
      <div className="side-stats">
        <StatItem
          icon={<Film className="size-[11px]" strokeWidth={2} />}
          value={frameCount}
          unit="对齐帧"
        />
        <StatItem
          icon={<Radar className="size-[11px]" strokeWidth={2} />}
          value={lidarCount}
          unit="拼接雷达"
        />
      </div>
    </section>
  )
}

export default memo(StatsCards)
