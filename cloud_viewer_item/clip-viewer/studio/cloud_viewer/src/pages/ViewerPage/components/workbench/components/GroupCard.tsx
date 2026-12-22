/**
 * GroupCard - 打标面板折叠卡片（计划详情视图）
 *
 * 卡片头 = 📁 + 目录路径（普通文字）+ tagName（高亮：淡蓝底蓝字）+ 计数；
 * 展开后为 tagValue chips（按 sortOrder 排序），点击触发起帧/止帧：
 *   - 该键存在进行中任务 → 止帧完成（橙色态恢复默认样式）
 *   - 否则新建进行中任务（橙色高亮 + 文字暖光呼吸，不参与布局）
 *
 * @module pages/ViewerPage/components/workbench/components/GroupCard
 */

import { memo } from 'react'

import type { TagPanelButton, TagPanelCard } from '../../../../../services/tagPanelApi'
import type { TaggingTask } from '../../../../../hooks/useTaggingTasks'

interface GroupCardProps {
  card: TagPanelCard
  collapsed: boolean
  onToggle: () => void
  /** chip 点击：起帧 / 止帧 */
  onChipClick: (button: TagPanelButton) => void
  /** chip 键（`${tagCode}::${tagValue}`）→ 最近任务状态（打标中优先） */
  taskByKey: Map<string, TaggingTask>
}

function GroupCard({ card, collapsed, onToggle, onChipClick, taskByKey }: GroupCardProps) {
  return (
    <div className={`group-card ${collapsed ? 'closed' : ''}`}>
      <button type="button" className="group-head" onClick={onToggle}>
        <span className="group-chev">{collapsed ? '▸' : '▾'}</span>
        <span className="group-folder">📁</span>
        <span className="group-dir">{card.dir}</span>
        <span className="group-key">{card.tagName}</span>
        <span className="group-count">{card.buttons.length} 个</span>
      </button>
      {!collapsed && (
        <div className="group-vals">
          {card.buttons.map((btn) => {
            const key = `${btn.tagCode}::${btn.tagValue}`
            const task = taskByKey.get(key)
            const cls = task?.status === 'running' ? 'value-btn tagging' : 'value-btn'
            const title =
              task?.status === 'running'
                ? `${btn.tagName}：${btn.tagValue} · 打标中，再次点击止帧`
                : task?.status === 'completed'
                  ? `${btn.tagName}：${btn.tagValue} · 已打标，再次点击开始新段`
                  : `${btn.tagName}：${btn.tagValue} · 点击开始打标`
            return (
              <button
                key={btn.planItemId}
                type="button"
                className={cls}
                title={title}
                onClick={() => onChipClick(btn)}
              >
                {btn.tagValue}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default memo(GroupCard)
