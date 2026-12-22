/**
 * PointView - 点云视图（clip-viewer 设计图 .point-layout）
 *
 * 布局（左右结构）：
 *   ┌─────────────────────────────┬──────────┐
 *   │  PointCloudPanel（3D 点云）   │ 参考相机  │
 *   │  .point-main                │ .point-  │
 *   │                             │ side（2路）│
 *   └─────────────────────────────┴──────────┘
 *   grid-template-columns: minmax(0,1fr) 240px
 *
 * 设计：
 *   - 左：PointCloudPanel（复用三维点云面板）
 *   - 右：参考相机（最多 2 路，点击切换主相机，叠加投影）
 *
 * 共享态经 useViewerStore selector 订阅（单一事实源）；
 * 桥接输出（frames / projections / urls）与编排回调（onSelectCamera / onLoadComplete）、
 * statusSwitch 插槽、常量 prop（pointSize / resetViewKey / overlayOpacity）仍由上层传入。
 *
 * 遵循 React best practices:
 *   - rerender-memo: memo 包裹
 *   - rendering-horizontal-mapping: 参考相机数组 map 渲染
 *
 * @module pages/ViewerPage/components/views/PointView
 */

import { memo, type ReactNode } from 'react'
import type { CameraInfo } from '../../../../types'
import type { ProjectionResult } from '../../../../utils/projection'
import type { PointCloudItem } from '../../../../components/MultiPointCloudViewer'
import { useViewerStore } from '../../../../store/useViewerStore'
import PointCloudPanel, { PointCloudHeader } from '../pointcloud/PointCloudPanel'
import CameraCell from '../media/CameraCell'

interface PointViewProps {
  /** 待加载的多路点云列表 */
  urls: PointCloudItem[]
  /** clip 状态开关插槽（dataset 入口；header 右端渲染） */
  statusSwitch?: ReactNode
  /** 点大小 */
  pointSize: number
  /** 重置视角触发 key */
  resetViewKey: number
  /** 加载完成回调 */
  onLoadComplete?: (info: { totalPoints: number }) => void
  /** 参考相机列表（最多 2 路） */
  referenceCameras: CameraInfo[]
  /** 当前帧位图映射（cameraId → ImageBitmap） */
  frames: Map<string, ImageBitmap>
  /** 投影结果映射（cameraId → ProjectionResult） */
  projections: Map<string, ProjectionResult>
  /** 投影点透明度（0~1） */
  overlayOpacity: number
  /** 点击相机回调 */
  onSelectCamera: (cameraId: string) => void
}

/**
 * 点云视图（左点云 + 右参考相机）
 */
function PointView({
  urls,
  statusSwitch,
  pointSize,
  resetViewKey,
  onLoadComplete,
  referenceCameras,
  frames,
  projections,
  overlayOpacity,
  onSelectCamera,
}: PointViewProps) {
  // ===== 共享态（store selector 订阅；单一事实源）=====
  const colorMode = useViewerStore((s) => s.colorMode)
  const totalPoints = useViewerStore((s) => s.totalPoints)
  const selectedLidarIds = useViewerStore((s) => s.selectedLidarIds)
  const selectedCameraId = useViewerStore((s) => s.selectedCameraId)
  const annotationEnabled = useViewerStore((s) => s.annotationEnabled)
  const annotationLines = useViewerStore((s) => s.annotationLines)
  const header = useViewerStore((s) => s.header)
  const datasetIndex = useViewerStore((s) => s.datasetIndex)
  // lidar 列表派生自 datasetIndex（render 中计算，避免 selector 返回新数组）
  const lidars = datasetIndex?.lidars ?? []

  // ===== actions（稳定引用，直接透传为回调）=====
  const setColorMode = useViewerStore((s) => s.setColorMode)
  const toggleLidar = useViewerStore((s) => s.toggleLidar)
  const setSelectedLidarIds = useViewerStore((s) => s.setSelectedLidarIds)
  const toggleAnnotation = useViewerStore((s) => s.toggleAnnotation)
  const lineComplete = useViewerStore((s) => s.lineComplete)
  const lineRemove = useViewerStore((s) => s.lineRemove)
  const lineMove = useViewerStore((s) => s.lineMove)

  return (
    <div className="view-point">
      {/* 顶部横贯 header（沿用点云标题栏内容） */}
      <PointCloudHeader
        totalPoints={totalPoints}
        colorMode={colorMode}
        clipNo={header.clipNo}
        clipRoot={header.clipRoot}
        pingCode={header.pingCode}
        statusSwitch={statusSwitch}
        onColorModeChange={setColorMode}
        lidars={lidars}
        selectedLidarIds={selectedLidarIds}
        onToggleLidar={toggleLidar}
        onToggleAllLidar={(selectAll) =>
          setSelectedLidarIds(selectAll ? new Set(lidars.map((l) => l.id)) : new Set())
        }
        annotationEnabled={annotationEnabled}
        onToggleAnnotation={toggleAnnotation}
      />

      <div className="view-point-body">
        {/* 左：三维点云（隐藏内部 header） */}
        <div className="view-point-main">
          <PointCloudPanel
            urls={urls}
            colorMode={colorMode}
            onColorModeChange={setColorMode}
            pointSize={pointSize}
            resetViewKey={resetViewKey}
            totalPoints={totalPoints}
            onLoadComplete={onLoadComplete}
            showHeader={false}
            annotationEnabled={annotationEnabled}
            onAnnotationLineComplete={lineComplete}
            onAnnotationLineRemove={lineRemove}
            onAnnotationLineMove={lineMove}
          />
        </div>

        {/* 右：2 路参考相机（点击切换主相机） */}
        <div className="view-point-side">
          {referenceCameras.map((c) => (
            <CameraCell
              key={c.id}
              camera={c}
              bitmap={frames.get(c.id) ?? null}
              projection={projections.get(c.id) ?? null}
              opacity={overlayOpacity}
              isSelected={c.id === selectedCameraId}
              onClick={onSelectCamera}
              annotationLines={annotationLines}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

export default memo(PointView)
