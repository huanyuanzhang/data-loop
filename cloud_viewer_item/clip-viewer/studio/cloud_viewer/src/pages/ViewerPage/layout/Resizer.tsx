/**
 * Resizer - 可拖动的分隔条
 *
 * 附加能力：
 *   - onDraggingChange 透出拖拽状态，供父级在拖拽期间关闭宽度过渡动画
 *
 * 遵循 React best practices:
 *   - advanced-event-handler-refs: onResize 存到 ref，effect 不依赖回调变化
 *   - rerender-use-ref-transient-values: 拖动状态用 ref（高频变更，不触发渲染）
 *   - rerender-memo: memo 包裹，避免父组件重渲染时连带重渲染
 */

import { memo, useCallback, useEffect, useRef } from 'react'

interface ResizerProps {
  /** 拖动时回调，dx 为水平位移（向右为正） */
  onResize: (dx: number) => void
  /** 拖拽状态变化回调（true=开始，false=结束） */
  onDraggingChange?: (dragging: boolean) => void
}

function Resizer({ onResize, onDraggingChange }: ResizerProps) {
  // 高频瞬态值用 ref，避免每次 mousemove 触发重渲染
  const draggingRef = useRef(false)
  const lastXRef = useRef(0)

  // 回调存 ref，effect 只注册一次（advanced-event-handler-refs）
  const onResizeRef = useRef(onResize)
  useEffect(() => {
    onResizeRef.current = onResize
  }, [onResize])

  const onDraggingChangeRef = useRef(onDraggingChange)
  useEffect(() => {
    onDraggingChangeRef.current = onDraggingChange
  }, [onDraggingChange])

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    draggingRef.current = true
    lastXRef.current = e.clientX
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    onDraggingChangeRef.current?.(true)
  }, [])

  // 全局事件监听只注册一次，通过 ref 读取最新回调
  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return
      const dx = e.clientX - lastXRef.current
      lastXRef.current = e.clientX
      onResizeRef.current(dx)
    }

    const handleMouseUp = () => {
      if (!draggingRef.current) return
      draggingRef.current = false
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      onDraggingChangeRef.current?.(false)
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
    return () => {
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
    }
  }, [])

  return (
    <div
      onMouseDown={handleMouseDown}
      className="group relative w-px shrink-0 cursor-col-resize bg-border"
    >
      {/* 加宽命中区域：左侧仅 2px 伸入面板（避免覆盖贴边滚动条，否则鼠标悬停滚动条
          会变成调宽光标且无法拖动），右侧保持 6px 便于从工作区侧抓取 */}
      <div className="absolute inset-y-0 -left-0.5 -right-1.5" />
      {/* hover 高亮 */}
      <div className="absolute inset-y-0 left-0 w-px bg-primary/0 transition-colors group-hover:bg-primary/50" />
    </div>
  )
}

export default memo(Resizer)
