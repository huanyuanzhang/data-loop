/**
 * CameraStrip - 相机条
 *
 * 展示 2~6 路相机缩略画面，复用现有 CameraCell 组件。
 * 默认 2 路（FL-LONG / FL-WIDE）固定展示，其余 4 路由顶部 title 条「+」按钮添加、按格「✕」移除；
 * 选中/编辑标注框时，将那一个框投影到所有已显示相机上。
 *
 * 布局规则（与 6 路全量展示时完全一致）：
 *   前 2 路独占整行（grid-column: 1 / -1，靠 nth-child 保证）；
 *   后续相机按 2 列依次排布（LF/RF 同行，LR/RR 同行）。
 *   行数按相机数动态推导：2 + ceil((n-2)/2)，通过 --strip-rows 变量注入。
 *
 * 「✕」按钮放在 wrapper 层（cell 外层绝对定位）：
 *   CameraCell 整体是 <button>，内嵌按钮属非法 HTML，故不改动共享组件。
 *
 * @module pages/ViewerPage/components/views/QuickAnnotateView/CameraStrip
 */

import { memo } from 'react'

import { X } from 'lucide-react'

import type { CameraInfo } from '../../../../../types'
import type { AnnotationPoint } from '../../../../../utils/projection'
import { CAMERA_CODE } from './stripCameras'
import CameraCell from '../../media/CameraCell'

interface CameraStripProps {
  /** 当前显示的相机列表（2~6 路，顺序已由上层按规范序维护） */
  cameras: CameraInfo[]
  /** 当前帧位图 Map */
  frames: Map<string, ImageBitmap | null>
  /** 标注折线（车辆坐标系，12 棱边），投影叠加到相机画面 */
  annotationLines: AnnotationPoint[][]
  /** 投影透明度 */
  opacity: number
  /** 移除相机（默认 2 路无 ✕ 按钮，不会触发） */
  onRemoveCamera: (id: string) => void
}

function CameraStrip({
  cameras,
  frames,
  annotationLines,
  opacity,
  onRemoveCamera,
}: CameraStripProps) {
  const stripCameras = cameras.slice(0, 6)
  const count = stripCameras.length

  // 网格行数：主布局前 2 路各占 1 行、后续每行 2 路；≤900px 响应式布局为 3 列均分
  const rows = 2 + Math.ceil(Math.max(0, count - 2) / 2)
  const rowsResponsive = Math.max(1, Math.ceil(count / 3))

  return (
    <div
      className="camera-strip"
      style={{ '--strip-rows': rows, '--strip-rows-r': rowsResponsive } as React.CSSProperties}
    >
      <div className="camera-strip-grid">
        {stripCameras.map((cam, i) => (
          <div key={cam.id} className="strip-cell">
            <CameraCell
              camera={cam}
              bitmap={frames.get(cam.id) ?? null}
              opacity={opacity}
              isSelected={false}
              onClick={() => {}}
              annotationLines={annotationLines}
            />
            {/* 仅可添加的相机（非默认 2 路）提供删除按钮 */}
            {i >= 2 && (
              <button
                type="button"
                className="cam-remove-btn"
                title={`移除 ${CAMERA_CODE[cam.id] ?? cam.id}`}
                aria-label={`移除 ${CAMERA_CODE[cam.id] ?? cam.id}`}
                onClick={() => onRemoveCamera(cam.id)}
              >
                <X size={11} strokeWidth={3} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

export default memo(CameraStrip)
