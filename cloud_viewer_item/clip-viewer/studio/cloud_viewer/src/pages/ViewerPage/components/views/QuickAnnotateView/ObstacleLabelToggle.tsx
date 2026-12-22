/**
 * ObstacleLabelToggle - 画布右上角「类型标签」显隐切换按钮
 *
 * <p>控制 em_obstacles Layer 的 label namespace 分项（障碍物上方「1-car」标签）显隐。
 * 状态与左栏 Topic 列表的「类型标签」分项开关同源（同一份 hiddenNamespaces）。
 *
 * <h3>状态来源（受控派生，不新建局部 state）</h3>
 * <ul>
 *   <li>visible = !hiddenNamespaces.has('em_obstacles:label')</li>
 *   <li>点击 → actions.toggleNamespace('em_obstacles', 'label')</li>
 * </ul>
 *
 * <h3>视觉（对齐 lichtblick Legend 深色玻璃拟态）</h3>
 * <p>半透明深底 + backdrop-blur + 圆角；图标用 lucide Eye/EyeOff 表达显隐态。
 *
 * <p>// @vercel-react-best-practices/rerender-memo
 *
 * @module pages/ViewerPage/components/views/QuickAnnotateView/ObstacleLabelToggle
 */

import { memo, useCallback } from 'react'
import { Eye, EyeOff } from 'lucide-react'

import { namespaceKey, useTopicVisibility } from './TopicVisibilityContext'

/** 本按钮控制的 Layer 与 namespace 分项 */
const LAYER_ID = 'em_obstacles'
const NAMESPACE_ID = 'label'

function ObstacleLabelToggle() {
  const { state, actions } = useTopicVisibility()
  const visible = !state.hiddenNamespaces.has(namespaceKey(LAYER_ID, NAMESPACE_ID))

  const handleClick = useCallback(() => {
    actions.toggleNamespace(LAYER_ID, NAMESPACE_ID)
  }, [actions])

  return (
    <button
      type="button"
      className="qa-label-toggle"
      title={visible ? '隐藏类型标签' : '显示类型标签'}
      aria-pressed={visible}
      aria-label={visible ? '隐藏类型标签' : '显示类型标签'}
      onClick={handleClick}
      onPointerDown={(e) => {
        // 阻止冒泡：按钮悬浮在画布上方，避免按下事件穿透触发画布旋转/拾取
        e.stopPropagation()
      }}
      onWheel={(e) => {
        // 滚轮穿透防护：按钮上滚动不应缩放画布
        e.stopPropagation()
      }}
    >
      {visible ? <Eye size={14} strokeWidth={2.2} /> : <EyeOff size={14} strokeWidth={2.2} />}
    </button>
  )
}

export default memo(ObstacleLabelToggle)
