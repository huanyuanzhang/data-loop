import { memo } from 'react'

/**
 * 工具栏空态占位（可插拔组件）
 *
 * 无数据帧时替代 PlaybackBar 渲染在 FrameToolbar.Slot 中，
 * 用低透明度刻度纹理维持"这里是帧选择器"的心智模型，
 * 并给出三态状态指引（欢迎 / 加载中 / 失败）。
 *
 * 有数据时本组件不渲染，PlaybackBar 渲染树与原先完全一致。
 */
export type ToolbarEmptyStateType = 'welcome' | 'loading' | 'error'

interface ToolbarEmptyStateProps {
  state: ToolbarEmptyStateType
  /** 状态文案（默认按 state 取内置文案） */
  hint?: string
}

const STATE_TEXT: Record<ToolbarEmptyStateType, string> = {
  welcome: '请在左侧加载数据集',
  loading: '正在加载数据集...',
  error: '加载失败，请检查后端服务',
}

function ToolbarEmptyStateImpl({ state, hint }: ToolbarEmptyStateProps) {
  const text = hint ?? STATE_TEXT[state]

  return (
    <div className="toolbar-empty" role="status" data-error={state === 'error' ? 'true' : undefined}>
      <span className="toolbar-empty-icon">
        {state === 'loading' ? (
          // 加载中：旋转圈
          <svg className="toolbar-empty-spinner" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1.5" />
            <path d="M8 1.5A6.5 6.5 0 0 1 14.5 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        ) : state === 'error' ? (
          // 失败：警告三角
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M8 2.5 14.5 13.5H1.5L8 2.5Z" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
            <path d="M8 6.5v3.2M8 11.6v.4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
        ) : (
          // 欢迎：数据/添加
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.3" />
            <path d="M8 5v6M5 8h6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          </svg>
        )}
      </span>
      <span className="toolbar-empty-text">{text}</span>
    </div>
  )
}

export const ToolbarEmptyState = memo(ToolbarEmptyStateImpl)
