/**
 * AnnotationToolbar - 标注工具栏（漏检/误检/修改 三按钮）
 *
 * 按钮文案和样式由标注状态动态决定：
 *   - 无草稿编辑 → 显示类型名
 *   - 有草稿在编辑 → 显示「记开始帧」/「记结束帧」/「重记结束帧」
 *   - arm 态（拾取模式）→ 按钮高亮
 *
 * 信息栏（AnnotationInfoBar）作为 children 传入，active 存在时展开。
 *
 * @module pages/ViewerPage/components/views/QuickAnnotateView/AnnotationToolbar
 */

import { memo, type ReactNode, useCallback } from 'react'

import type { AnnotationApi, AnnotationKind } from '../../../../../types/annotation'

interface AnnotationToolbarProps {
  annotation: AnnotationApi
  currentFrame: number
  onSeek: (frame: number) => void
  onTogglePlay: () => void
  children?: ReactNode
}

/** 标注类型中文标签 */
const KIND_LABEL: Record<AnnotationKind, string> = {
  miss: '漏检标注',
  fp: '误检标注',
  hd: '修改标注',
}

/** 草稿按钮文案判断 */
function buttonLabel(annotation: AnnotationApi, kind: AnnotationKind): string {
  // miss 简化版：等待拖拽 或 编辑漏检草稿时显示「退出标注」
  if (kind === 'miss' && annotation.missArm === 1 && (!annotation.active || annotation.active.kind === 'miss')) {
    return '退出标注'
  }
  // fp：拾取等待态 或 编辑误检草稿时显示「退出标注」（与漏检一致；区间在信息栏切换）
  if (kind === 'fp' && annotation.fpArm && (!annotation.active || annotation.active.kind === 'fp')) {
    return '退出标注'
  }
  return KIND_LABEL[kind]
}

/** 草稿是否在编辑中 */
function isEditing(annotation: AnnotationApi, kind: AnnotationKind): boolean {
  if (kind === 'miss') return annotation.missArm === 1
  if (kind === 'fp') return annotation.fpArm
  if (!annotation.active || annotation.active.kind !== kind) return false
  return true
}

function AnnotationToolbar({ annotation, children }: AnnotationToolbarProps) {
  const handleMissClick = useCallback(() => {
    annotation.startMiss()
  }, [annotation])

  const handleFpClick = useCallback(() => {
    annotation.toggleFpArm()
  }, [annotation])

  const missEditing = isEditing(annotation, 'miss')
  const fpEditing = isEditing(annotation, 'fp')

  return (
    <div className="annotation-toolbar">
      <div className="dock-bar">
        <button
          className={`tool-btn miss-btn ${missEditing ? 'arm' : ''}`}
          onClick={handleMissClick}
        >
          {buttonLabel(annotation, 'miss')}
        </button>
        <button
          className={`tool-btn fp-btn ${annotation.fpArm || fpEditing ? 'arm' : ''}`}
          onClick={handleFpClick}
        >
          {buttonLabel(annotation, 'fp')}
        </button>
        <span className="hint">
          {annotation.missDrawing
            ? '可播放寻帧（帧号实时跟随）；暂停后按住左键拖拽绘制漏检长方体（右键平移、滚轮缩放调整视角）'
            : annotation.fpDrawing
              ? '可播放寻帧（帧号实时跟随）；暂停后点击感知框选中误检目标（右键平移、滚轮缩放调整视角）'
              : annotation.active
                ? '在网格上确认目标位置'
                : '结合右侧相机画面，在网格上确认目标位置'}
        </span>
      </div>
      {children}
    </div>
  )
}

export default memo(AnnotationToolbar)
