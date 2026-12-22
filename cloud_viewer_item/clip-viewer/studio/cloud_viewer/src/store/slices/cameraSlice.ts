/**
 * camera slice —— 相机选择 / 快速标注相机条 / 帧位图 / 投影 / 主画面视频
 *
 * <p>映射自 ViewerPage selectedCameraId/quickCameraIds useState；
 * currentFrames/projections/cameraVideo 由 ViewerPage 将 useCurrentFrames /
 * useFusionProjection / useCameraVideo 的响应式输出写入（hook 本身零改动）。
 *
 * @module store/slices/cameraSlice
 */

import type { StateCreator } from 'zustand/vanilla'

import type { CameraVideoResult } from '../../hooks/useCameraVideo'
import type { ProjectionResult } from '../../utils/projection'
import {
  DEFAULT_STRIP_CAMERA_IDS,
  STRIP_CAMERA_IDS,
} from '../../pages/ViewerPage/components/views/QuickAnnotateView/stripCameras'
import type { ViewerState } from '../viewerStore'

export interface CameraSlice {
  /** 当前选中相机 ID */
  selectedCameraId: string
  /** 快速标注视图相机条（默认前视 2 路，用户可添加/移除其余 4 路） */
  quickCameraIds: string[]
  /** 各路相机当前帧位图（cameraId → ImageBitmap） */
  currentFrames: Map<string, ImageBitmap>
  /** 各路相机融合投影结果（cameraId → ProjectionResult） */
  projections: Map<string, ProjectionResult>
  /** 主画面视频可用性（useCameraVideo 输出） */
  cameraVideo: CameraVideoResult | null

  setSelectedCameraId: (id: string) => void
  /** 添加相机：按 STRIP_CAMERA_IDS 规范顺序重排，保证布局顺序恒定 */
  addQuickCamera: (id: string) => void
  /** 移除相机：默认 2 路（前视长焦/广角）固定不可删 */
  removeQuickCamera: (id: string) => void
  setCurrentFrames: (frames: Map<string, ImageBitmap>) => void
  setProjections: (projections: Map<string, ProjectionResult>) => void
  setCameraVideo: (video: CameraVideoResult | null) => void
}

export const createCameraSlice: StateCreator<ViewerState, [], [], CameraSlice> = (set) => ({
  selectedCameraId: '',
  quickCameraIds: [...DEFAULT_STRIP_CAMERA_IDS],
  currentFrames: new Map<string, ImageBitmap>(),
  projections: new Map<string, ProjectionResult>(),
  cameraVideo: null,
  setSelectedCameraId: (selectedCameraId) => set({ selectedCameraId }),
  // 逻辑镜像 ViewerPage handleAddQuickCamera
  addQuickCamera: (id) =>
    set((s) => ({
      quickCameraIds: s.quickCameraIds.includes(id)
        ? s.quickCameraIds
        : STRIP_CAMERA_IDS.filter((i) => s.quickCameraIds.includes(i) || i === id),
    })),
  // 逻辑镜像 ViewerPage handleRemoveQuickCamera
  removeQuickCamera: (id) =>
    set((s) => ({
      quickCameraIds: DEFAULT_STRIP_CAMERA_IDS.includes(id)
        ? s.quickCameraIds
        : s.quickCameraIds.filter((i) => i !== id),
    })),
  setCurrentFrames: (currentFrames) => set({ currentFrames }),
  setProjections: (projections) => set({ projections }),
  setCameraVideo: (cameraVideo) => set({ cameraVideo }),
})