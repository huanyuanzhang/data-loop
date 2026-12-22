/**
 * CameraStage - 统一相机舞台（九宫格 / 主画面共用一套常驻 tile）
 *
 * 核心设计：九宫格(grid)与主画面(main)本质只是「布局差异」，而非两套组件。
 * 本组件常驻挂载同一组相机 tile（key=camera.id），切视图仅切换 CSS 布局类名：
 *   - grid：3×3 等分网格，所有 tile 显示静态帧（canvas）
 *   - main：选中 tile 跨大图区（cam-focus）+ 其余 8 路流入 2×4 rail
 *
 * 无闪切换原理：
 *   1. tile 永不卸载（同一 DOM 重排重缩放），ResizeObserver 用缓存位图 + 投影重绘
 *   2. 选中 tile 的 video 叠加层常驻：main 显示 video(active=true)、grid 隐藏露 canvas(active=false)
 *      —— 九宫格选中格显示「静态帧」，切回主画面 video 原样立即显示，无闪图
 *   3. 仅「点击切换相机」才重建 video（选中 tile 改变）；切视图不重建
 *
 * 布局复用：hero/rail 区域在 grid 模式 display:contents（tile 提升为 3×3 网格项），
 * main 模式还原 .view-main 三列结构（大图 / 分隔条 / rail），rail 拖拽宽度 / 沉浸模式兼容。
 *
 * @module pages/ViewerPage/components/views/CameraStage
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import type { CameraInfo } from '../../../../types'
import type { ProjectionResult } from '../../../../utils/projection'
import type { FramePlayer } from '../../../../hooks/useFramePlayer'
import type { CameraVideoResult } from '../../../../hooks/useCameraVideo'
import { useViewerStore, useViewerEngines } from '../../../../store/useViewerStore'
import ClipSourceMeta from '../../../../components/ClipSourceMeta'
import MainDisplay from '../MainDisplay'
import MainVideoDisplay from '../MainVideoDisplay'
import CameraCell from '../media/CameraCell'

/**
 * 九宫格展示顺序（3 列 × 3 行，从上到下、从左到右）：
 *   FL-WIDE  / FL-LONG  / FL-SHORT
 *   LF-WIDE  / RF-WIDE  / L-SHORT
 *   LR-WIDE  / RR-WIDE  / R-SHORT
 * grid 模式通过 CSS order(var(--grid-order)) 还原此顺序；main 模式 rail 保持 DOM 顺序。
 */
const GRID_CAMERA_ORDER: string[] = [
  'front_wide',
  'front_long',
  'front_short',
  'leftfront_wide',
  'rightfront_wide',
  'left_short',
  'leftrear_wide',
  'rightrear_wide',
  'right_short',
]

/** 相机代号映射（id → 短码，与 CameraCell 一致） */
const CAMERA_CODE: Record<string, string> = {
  front_long: 'FL-LONG',
  front_short: 'FL-SHORT',
  front_wide: 'FL-WIDE',
  leftfront_wide: 'LF-WIDE',
  left_short: 'L-SHORT',
  leftrear_wide: 'LR-WIDE',
  rightfront_wide: 'RF-WIDE',
  right_short: 'R-SHORT',
  rightrear_wide: 'RR-WIDE',
}

function gridOrderOf(id: string): number {
  const i = GRID_CAMERA_ORDER.indexOf(id)
  return i === -1 ? GRID_CAMERA_ORDER.length : i
}

interface CameraStageProps {
  /** 布局模式：九宫格 / 主画面 */
  mode: 'grid' | 'main'
  /** 全部可见相机 */
  cameras: CameraInfo[]
  /** 当前选中相机 */
  selectedCamera: CameraInfo | undefined
  /** 当前帧位图映射（cameraId → ImageBitmap） */
  frames: Map<string, ImageBitmap>
  /** 投影结果映射 */
  projections: Map<string, ProjectionResult>
  /** 投影点透明度（0~1） */
  opacity: number
  onSelectCamera: (cameraId: string) => void
  /** clip 状态开关插槽（dataset 入口；grid 标题栏 / main hero head 右端渲染） */
  statusSwitch?: ReactNode
  /** 主相机视频可用性（useCameraVideo 结果） */
  cameraVideo: CameraVideoResult
}

/**
 * 选中相机 tile（hero）：canvas 底层恒在 + video 叠加层常驻。
 *
 * 结构跨模式稳定（head/body 容器不变），仅 head 内容与 CSS 外观随模式切换，
 * 保证 body 内 MainDisplay / MainVideoDisplay 切视图不卸载。
 *   - main：cam-focus 白底卡片 + panel-title 标题；video 就绪时叠加显示
 *   - grid：cam-cell 暗色卡片 + cam-label 标题；video 隐藏，露 canvas 静态帧
 */
const HeroTile = memo(function HeroTile({
  mode,
  camera,
  clipNo,
  clipRoot,
  pingCode,
  statusSwitch,
  framePlayer,
  currentFrameIndex,
  isPlaying,
  isWaiting,
  speed,
  cameraVideo,
  projection,
  opacity,
  isSelected,
  onSelectCamera,
}: {
  mode: 'grid' | 'main'
  camera: CameraInfo
  clipNo?: string
  clipRoot?: string
  pingCode?: string
  statusSwitch?: ReactNode
  framePlayer: FramePlayer
  currentFrameIndex: number
  isPlaying: boolean
  isWaiting: boolean
  speed: number
  cameraVideo: CameraVideoResult
  projection: ProjectionResult | null
  opacity: number
  isSelected: boolean
  onSelectCamera: (cameraId: string) => void
}) {
  const isMain = mode === 'main'
  const videoReady =
    cameraVideo.status === 'ready' && !!cameraVideo.videoUrl && !!cameraVideo.pts
  // 视频模式（与 ViewerPage videoModeActive 同源：main 视图 + 预期有视频）：
  // canvas 被 video/占位覆盖，抑制其底层拉取，避免播放逐帧触发 sign-members（bug1）
  const suppressLoading = isMain && cameraVideo.expected
  const code = CAMERA_CODE[camera.id] ?? camera.id
  const pointCount = projection?.count ?? 0

  const className = [
    'cam-hero-tile',
    isSelected ? 'selected' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={className}
      style={{ '--grid-order': gridOrderOf(camera.id) } as React.CSSProperties}
      onClick={() => onSelectCamera(camera.id)}
    >
      {/* 标题条：main = panel-title（投影大图 + 元信息 + 相机名）；grid = cam-label（代号 + 模型 + 点数） */}
      <div className="cam-hero-head">
        {isMain ? (
          <>
            <span>投影大图</span>
            <ClipSourceMeta clipNo={clipNo} clipRoot={clipRoot} pingCode={pingCode} />
            <span className="muted">{camera.name}</span>
            {statusSwitch && <span className="clip-status-slot push-right">{statusSwitch}</span>}
          </>
        ) : (
          <>
            <span>{code}</span>
            <span className="model-tag">{camera.cameraModel}</span>
            {pointCount > 0 && <span>{pointCount.toLocaleString()}pts</span>}
          </>
        )}
      </div>

      {/* 图像区（稳定容器）：canvas 底层恒在 + video 叠加层常驻 */}
      <div className="cam-hero-body">
        <div className="cam-hero-stage">
          <MainDisplay
            frameIndex={currentFrameIndex}
            framePlayer={framePlayer}
            isWaiting={isWaiting}
            projection={projection}
            nativeWidth={camera.imageWidth}
            nativeHeight={camera.imageHeight}
            opacity={opacity}
            suppressLoading={suppressLoading}
          />

          {/* video 叠加层：就绪即常驻挂载；grid 模式 CSS 隐藏露 canvas，main 模式显示 */}
          {videoReady && (
            <div className="cam-video-overlay absolute inset-0 z-[2]">
              <MainVideoDisplay
                videoUrl={cameraVideo.videoUrl!}
                pts={cameraVideo.pts!}
                geometry={cameraVideo.geometry}
                frameIndex={currentFrameIndex}
                isPlaying={isPlaying}
                isWaiting={isWaiting}
                speed={speed}
                active={isMain}
                projection={projection}
                nativeWidth={camera.imageWidth}
                nativeHeight={camera.imageHeight}
                opacity={opacity}
                onError={cameraVideo.markFailed}
                onResign={cameraVideo.resign}
              />
            </div>
          )}

          {/* 视频预期就绪但仍在加载：仅主画面显示中性占位（不露图片）；grid 始终露 canvas 静态帧 */}
          {isMain && cameraVideo.expected && !videoReady && (
            <div className="absolute inset-0 z-[3] flex items-center justify-center bg-canvas">
              <Loader2 className="size-6 animate-spin text-muted-foreground/50" />
            </div>
          )}
        </div>
      </div>
    </div>
  )
})

/**
 * 统一相机舞台（常驻挂载，切视图仅切布局）
 */
function CameraStage({
  mode,
  cameras,
  selectedCamera,
  frames,
  projections,
  opacity,
  onSelectCamera,
  statusSwitch,
  cameraVideo,
}: CameraStageProps) {
  // ===== 共享态（store selector 订阅；单一事实源）=====
  const selectedCameraId = useViewerStore((s) => s.selectedCameraId)
  const currentFrameIndex = useViewerStore((s) => s.currentFrameIndex)
  const isPlaying = useViewerStore((s) => s.isPlaying)
  const isWaiting = useViewerStore((s) => s.isWaiting)
  const speed = useViewerStore((s) => s.speed)
  const header = useViewerStore((s) => s.header)

  // ===== 行为引擎句柄（ViewerPage render 期注册，先于本组件渲染；非响应式稳定对象）=====
  const { framePlayer } = useViewerEngines()

  /** rail 相机（除主相机外，最多 8 路，保持可见相机原序） */
  const railCameras = useMemo(
    () => cameras.filter((c) => c.id !== selectedCameraId).slice(0, 8),
    [cameras, selectedCameraId],
  )

  // ===== rail 宽度拖拽（复刻快速标注 .qa-resizer 同款交互）=====
  const [railWidth, setRailWidth] = useState<number | null>(null)
  const [resizing, setResizing] = useState(false)
  const gridRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null)

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const railEl = gridRef.current?.querySelector('.cam-stage-rail') as HTMLElement | null
    if (!railEl) return
    dragRef.current = { startX: e.clientX, startWidth: railEl.getBoundingClientRect().width }
    setResizing(true)
  }, [])

  useEffect(() => {
    if (!resizing) return
    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current
      const grid = gridRef.current
      if (!drag || !grid) return
      const next = drag.startWidth + (drag.startX - e.clientX)
      const max = grid.clientWidth * 0.55
      const min = Math.max(160, grid.clientWidth * 0.15)
      setRailWidth(Math.min(max, Math.max(min, next)))
    }
    const onUp = () => {
      dragRef.current = null
      setResizing(false)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [resizing])

  const handleResizeReset = useCallback(() => setRailWidth(null), [])

  const stageClass = [
    'cam-stage',
    `mode-${mode}`,
    resizing ? 'resizing' : '',
    railWidth != null ? 'custom-width' : '',
  ]
    .filter(Boolean)
    .join(' ')

  // 视图 prop 要求引擎句柄非 null；ViewerPage render 期已注册（理论上不可达），守卫兜底
  if (!framePlayer) return null

  return (
    <div
      className={stageClass}
      style={railWidth != null ? ({ '--rail-width': `${railWidth}px` } as React.CSSProperties) : undefined}
    >
      {/* 九宫格标题栏（main 模式隐藏，hero 自带 panel-title） */}
      <div className="cam-stage-title panel-title">
        <span>多路相机</span>
        <ClipSourceMeta clipNo={header.clipNo} clipRoot={header.clipRoot} pingCode={header.pingCode} />
        <span className="status-tag">标定 · 畸变投影</span>
        {statusSwitch}
      </div>

      <div className="cam-stage-grid" ref={gridRef}>
        {/* hero 区域：main = 大图列；grid = display:contents（tile 提升为网格项） */}
        <div className="cam-stage-hero">
          {selectedCamera && (
            <HeroTile
              mode={mode}
              camera={selectedCamera}
              clipNo={header.clipNo}
              clipRoot={header.clipRoot}
              pingCode={header.pingCode}
              statusSwitch={statusSwitch}
              framePlayer={framePlayer}
              currentFrameIndex={currentFrameIndex}
              isPlaying={isPlaying}
              isWaiting={isWaiting}
              speed={speed}
              cameraVideo={cameraVideo}
              projection={projections.get(selectedCamera.id) ?? null}
              opacity={opacity}
              isSelected={selectedCamera.id === selectedCameraId}
              onSelectCamera={onSelectCamera}
            />
          )}
        </div>

        {/* 宽度分隔条（main 显示，grid 隐藏）：拖拽调节 rail 宽度，双击恢复自适应 */}
        <div
          className="qa-resizer cam-stage-resizer"
          role="separator"
          aria-orientation="vertical"
          title="拖拽调节宽度，双击恢复"
          onMouseDown={handleResizeStart}
          onDoubleClick={handleResizeReset}
        />

        {/* rail 区域：main = 2×4 网格；grid = display:contents（8 个 tile 提升为网格项） */}
        <div className="cam-stage-rail">
          {railCameras.map((c) => (
            <CameraCell
              key={c.id}
              camera={c}
              bitmap={frames.get(c.id) ?? null}
              projection={projections.get(c.id) ?? null}
              opacity={opacity}
              isSelected={c.id === selectedCameraId}
              onClick={onSelectCamera}
              gridOrder={gridOrderOf(c.id)}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

export default memo(CameraStage)