/**
 * NormalWorkspace - 中部工作区（常规模式：快速标注 / 九宫格 / 主画面 / 点云）
 *
 * <p>index 路由子视图（设计 A2 / M1-3）：随 viewMode 切换快速标注 / 点云视图。
 * 共享态经 useViewerStore selector 订阅（单一事实源）；
 * 复杂编排回调（seek / 播放 / 切相机 / 点云加载完成）、派生相机列表、
 * statusSwitch 插槽与桥接输出（currentFrames / projections / lidarUrls）
 * 由 ViewerPage 壳层经 Outlet context 注入（桥接输出传本地 fresh 值，保证零时序变化）。
 *
 * <p>CameraStage 已提升至 ViewerPage 壳层常驻（非 Outlet child）：grid/main 共用同一组 tile，
 * 跨 viewMode/路由不卸载、video 节点恒等 → 杜绝黑屏/闪烁/重复请求。本组件仅保留 quick/point 分支。
 *
 * @module pages/ViewerPage/components/views/NormalWorkspace
 */

import { memo, type ReactNode } from 'react'
import { useOutletContext } from 'react-router-dom'

import type { CameraInfo } from '../../../../types'
import type { ProjectionResult } from '../../../../utils/projection'
import type { PointCloudItem } from '../../../../components/MultiPointCloudViewer'
import { useViewerStore } from '../../../../store/useViewerStore'

import PointView from './PointView'
import QuickAnnotateView from './QuickAnnotateView'

/** 3D 点云点大小 */
const PC_POINT_SIZE = 2
/** 融合透明度固定值（投影已启用，滑块仍置灰占位） */
const FUSION_OPACITY = 82
/** 投影点透明度（0~1，与 FUSION_OPACITY 百分比对应；CameraStage 留壳层后由 ViewerPage 复用） */
export const PROJECTION_OPACITY = FUSION_OPACITY / 100

export interface NormalWorkspaceProps {
  /** 选帧回调（ViewerPage 编排：暂停 + 次相机缓存作废 + 写帧索引） */
  onSeek: (frame: number) => void
  /** 播放/暂停回调（ViewerPage 编排：起播缓冲 / 视频模式门控） */
  onTogglePlay: () => void
  /** 切换主相机回调（ViewerPage 编排：暂停 + 缓存作废） */
  onSelectCamera: (cameraId: string) => void
  /** 点云加载完成回调（写总点数） */
  onLoadComplete: (info: { totalPoints: number }) => void
  /** 辅助相机列表（除主相机外；ViewerPage 派生） */
  secondaryCameras: CameraInfo[]
  /** clip 状态开关插槽（dataset 入口；四 header 共用） */
  statusSwitch?: ReactNode
  /** 当前帧位图映射（ViewerPage 本地 fresh 值，桥接输出） */
  currentFrames: Map<string, ImageBitmap>
  /** 投影结果映射（ViewerPage 本地 fresh 值，桥接输出） */
  projections: Map<string, ProjectionResult>
  /** 多路 PCD URL 清单（ViewerPage 本地 fresh 值，桥接输出） */
  lidarUrls: PointCloudItem[]
}

/**
 * 中部工作区（随 viewMode 切换三种视图）
 */
function NormalWorkspace({
  onSeek,
  onTogglePlay,
  onSelectCamera,
  onLoadComplete,
  secondaryCameras,
  statusSwitch,
  currentFrames,
  projections,
  lidarUrls,
}: NormalWorkspaceProps) {
  // ===== 共享态（store selector 订阅；单一事实源）=====
  const viewMode = useViewerStore((s) => s.viewMode)
  const datasetIndex = useViewerStore((s) => s.datasetIndex)
  const loading = useViewerStore((s) => s.loading)

  const hasDataset = !!datasetIndex
  const emptyHint = loading
    ? '加载数据集...'
    : !hasDataset && !loading
      ? '请在左侧输入数据路径并加载'
      : '选择版本与帧后开始预览'

  if (!hasDataset) {
    return (
      <div className="view-empty">
        <div className="cam-empty-block">{emptyHint}</div>
      </div>
    )
  }

  return (
    <>
      {viewMode === 'quick' && (
        <QuickAnnotateView
          onSeek={onSeek}
          onTogglePlay={onTogglePlay}
          statusSwitch={statusSwitch}
        />
      )}
      {viewMode === 'point' && (
        <PointView
          urls={lidarUrls}
          statusSwitch={statusSwitch}
          pointSize={PC_POINT_SIZE}
          resetViewKey={0}
          onLoadComplete={onLoadComplete}
          referenceCameras={secondaryCameras.slice(0, 2)}
          frames={currentFrames}
          projections={projections}
          overlayOpacity={PROJECTION_OPACITY}
          onSelectCamera={onSelectCamera}
        />
      )}
    </>
  )
}

export default memo(NormalWorkspace)

/**
 * index 路由入口（设计 A2 / M1-3）：经 Outlet context 读取 ViewerPage 壳层注入的编排 props。
 * 共享态由 NormalWorkspace 内部 selector 读 store；桥接输出保持本地 fresh 值（零时序变化）。
 */
export function NormalWorkspaceRoute() {
  const props = useOutletContext<NormalWorkspaceProps>()
  return <NormalWorkspace {...props} />
}