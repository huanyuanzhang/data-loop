/**
 * QuickAnnotateView - 快速标注视图
 *
 * 三栏布局：左侧 3D 网格画布 + 右侧相机条（默认 2 路，可添加至 6 路） + 底部工具栏/信息栏。
 * 使用 three.js 渲染自车坐标系下的感知输出和标注框，
 * 用户在网格上点击拾取坐标，完成漏检/误检/修改三类标注。
 *
 * 解耦设计：
 *   - 仅接收 annotation API 对象 + 数据源 + 播放控制
 *   - 内部自管理相机帧加载（useCurrentFrames）
 *   - 不依赖 ViewerPage 的 frames/projections 状态
 *
 * @module pages/ViewerPage/components/views/QuickAnnotateView
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { Grid3x3, Plus } from 'lucide-react'

import type { CameraInfo } from '../../../../../types'
import { draftBoxEdges, resolveMissBoxPose, type AnnotationPoint } from '../../../../../utils/projection'
import { useCurrentFrames } from '../../../../../hooks/useCurrentFrames'
import { useElementWidth } from '../../../../../hooks/useElementWidth'
import { useViewerStore, useViewerEngines } from '../../../../../store/useViewerStore'
import { selectTotalFrames } from '../../../../../store/slices/frameClockSlice'

import AnnotationCanvas from './AnnotationCanvas'
import type { AnnotationViewMode } from './AnnotationCanvas'
import AnnotationToolbar from './AnnotationToolbar'
import AnnotationInfoBar from './AnnotationInfoBar'
import CameraStrip from './CameraStrip'
import { CAMERA_CODE, STRIP_CAMERA_IDS } from './stripCameras'
import { useTopicVisibility } from './TopicVisibilityContext'
import SegmentedControl from '../../operation/ui/SegmentedControl'
import ClipSourceMeta from '../../../../../components/ClipSourceMeta'

/** title 条右侧 3D/2D 视角切换分段选项 */
const VIEW_MODE_OPTIONS: ReadonlyArray<{ id: AnnotationViewMode; label: string }> = [
  { id: '3D', label: '3D' },
  { id: '2D', label: '2D' },
]

/** 投影透明度 */
const PROJECTION_OPACITY = 0.82

interface QuickAnnotateViewProps {
  /** seek 回调 */
  onSeek: (frame: number) => void
  /** 切换播放 */
  onTogglePlay: () => void
  /** clip 状态开关插槽（dataset 入口；title 条右端渲染） */
  statusSwitch?: ReactNode
}

/**
 * 快速标注视图
 */
function QuickAnnotateView({
  onSeek,
  onTogglePlay,
  statusSwitch,
}: QuickAnnotateViewProps) {
  // ===== 共享态（store selector 订阅；单一事实源）=====
  const source = useViewerStore((s) => s.source)
  const datasetIndex = useViewerStore((s) => s.datasetIndex)
  const currentFrame = useViewerStore((s) => s.currentFrameIndex)
  const totalFrames = useViewerStore(selectTotalFrames)
  const isPlaying = useViewerStore((s) => s.isPlaying)
  const quickCameraIds = useViewerStore((s) => s.quickCameraIds)
  const header = useViewerStore((s) => s.header)

  // ===== actions（稳定引用，直接透传为回调）=====
  const addQuickCamera = useViewerStore((s) => s.addQuickCamera)
  const removeQuickCamera = useViewerStore((s) => s.removeQuickCamera)

  // ===== 行为引擎句柄（ViewerPage render 期注册，先于本组件渲染；非响应式稳定对象）=====
  const { annotation, framePlayer } = useViewerEngines()

  // ===== Toast 通知 =====
  const [toastMsg, setToastMsg] = useState('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToastMsg(''), 2600)
  }, [])

  // 将 toast 回调注册到 annotation hook（引擎句柄类型可空，运行时恒非 null）
  useEffect(() => {
    annotation?.setNotify(showToast)
  }, [annotation, showToast])

  // ===== 视角模式（3D / 2D）：受控 state 传给 AnnotationCanvas
  // @vercel-react-best-practices/rerender-derived-state-no-effect: state 提升，子组件受控
  const [viewMode, setViewMode] = useState<AnnotationViewMode>('3D')

  // ===== 网格显隐（默认显示，参考 lichtblick RendererOverlay 的 grid-toggle）=====
  const [gridVisible, setGridVisible] = useState(true)

  // ===== 相机条宽度（可拖拽调节）=====
  // null = 跟随 aspect-ratio 自适应；数值 = 用户拖拽后的固定宽度。
  // 拖拽只改变 CSS 宽度，画布/相机格各自的 ResizeObserver 自动重绘，不触碰业务逻辑。
  const [stripWidth, setStripWidth] = useState<number | null>(null)
  const [resizing, setResizing] = useState(false)
  const mainRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ startX: number; startWidth: number } | null>(null)

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    const stripEl = mainRef.current?.querySelector('.camera-strip') as HTMLElement | null
    if (!stripEl) return
    dragRef.current = { startX: e.clientX, startWidth: stripEl.getBoundingClientRect().width }
    setResizing(true)
  }, [])

  useEffect(() => {
    if (!resizing) return
    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current
      const main = mainRef.current
      if (!drag || !main) return
      // 分隔条向左移 → 相机区变宽；clamp 到主区可用宽度的 [15%, 55%]
      const next = drag.startWidth + (drag.startX - e.clientX)
      const max = main.clientWidth * 0.55
      const min = Math.max(160, main.clientWidth * 0.15)
      setStripWidth(Math.min(max, Math.max(min, next)))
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

  // 双击分隔条恢复自适应宽度
  const handleResizeReset = useCallback(() => setStripWidth(null), [])

  // ===== title 条「添加相机」浮层开关（点击外部自动关闭） =====
  const [addPopOpen, setAddPopOpen] = useState(false)
  const addPopRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!addPopOpen) return
    const onDown = (e: MouseEvent) => {
      if (addPopRef.current && !addPopRef.current.contains(e.target as Node)) setAddPopOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [addPopOpen])

  const handleAddPick = (id: string) => {
    addQuickCamera(id)
    setAddPopOpen(false)
  }

  // ===== 相机条列表（由上层清单派生；清单顺序由 ViewerPage 按规范序维护） =====
  const stripCameras = useMemo<CameraInfo[]>(() => {
    if (!datasetIndex) return []
    return quickCameraIds
      .map((id) => datasetIndex.cameras.find((c) => c.id === id))
      .filter((c): c is CameraInfo => !!c)
  }, [datasetIndex, quickCameraIds])

  // ===== 可添加相机清单（规范序过滤已显示项，供「+」浮层展示） =====
  const addableCameras = useMemo<CameraInfo[]>(() => {
    if (!datasetIndex) return []
    const shown = new Set(quickCameraIds)
    return STRIP_CAMERA_IDS.filter((id) => !shown.has(id))
      .map((id) => datasetIndex.cameras.find((c) => c.id === id))
      .filter((c): c is CameraInfo => !!c)
  }, [datasetIndex, quickCameraIds])

  // ===== 相机帧加载（暂停时自管理拉取，播放时从 framePlayer 多路缓存同步读取） =====
  const pausedFrames = useCurrentFrames({
    source,
    datasetIndex,
    currentFrameIndex: currentFrame,
    cameras: stripCameras,
    isPlaying,
  })

  const playingFrames = useMemo(() => {
    if (!isPlaying) return new Map<string, ImageBitmap>()
    const map = new Map<string, ImageBitmap>()
    for (const cam of stripCameras) {
      const bmp = framePlayer?.getFrameOf(cam.id, currentFrame)
      if (bmp) map.set(cam.id, bmp)
    }
    return map
  }, [isPlaying, currentFrame, framePlayer, stripCameras])

  /**
   * 暂停优先读播放缓存：暂停瞬间 framePlayer 已持有当前帧位图（播放门控保证就绪），
   * 直接显示，避免 useCurrentFrames 先展示其冻结的旧帧、再防抖 600ms 重新拉取造成的「画面刷新跳变」。
   * 缓存未命中（如被 LRU 淘汰）时回退 useCurrentFrames 主动拉取。
   *
   * 注意：不持有位图所有权（不 close），且过滤已被 LRU 淘汰关闭的位图（width===0），避免绘制黑屏。
   */
  const mergedPausedFrames = useMemo(() => {
    if (isPlaying || pausedFrames.size === 0) return pausedFrames
    const map = new Map<string, ImageBitmap>()
    for (const cam of stripCameras) {
      const cached = framePlayer?.getFrameOf(cam.id, currentFrame)
      if (cached && cached.width > 0) {
        map.set(cam.id, cached)
        continue
      }
      const paused = pausedFrames.get(cam.id)
      if (paused) map.set(cam.id, paused)
    }
    return map
  }, [isPlaying, pausedFrames, currentFrame, framePlayer, stripCameras])

  const currentFrames = isPlaying ? playingFrames : mergedPausedFrames

  // ===== 容器宽度（用于布局自适应） =====
  const [wrapRef] = useElementWidth()

  // ===== Topic Layer 联动数据推导（第 6 步） =====
  // clip 数据源：clipRoot + version + frameId（lidar 时间戳）供 LayerManager 拉取 topic 数据
  // label 数据源：无 topic 数据（后端按 clip 目录读 parquet），传空字符串让 LayerManager 跳过
  const { clipRoot, version } = useMemo(() => {
    if (source?.kind === 'clip') {
      return { clipRoot: source.clipRoot, version: source.version }
    }
    return { clipRoot: '', version: '' }
  }, [source])

  // frameId = 当前帧的 lidar 时间戳（datasetIndex.frames[i].timestamp）
  // @vercel-react-best-practices/rerender-derived-state-no-effect: 派生状态在 render 中计算
  const frameId = useMemo(() => {
    return datasetIndex?.frames[currentFrame]?.timestamp ?? ''
  }, [datasetIndex, currentFrame])

  // 当前帧的对齐 topic 句柄（/clips/index topics 白名单模式返回）：
  // 通道 → '路径#frameId'（标准化对齐行）。无 topics 字段 → null（兜底按时间戳查询）
  const topicHandles = useMemo<ReadonlyMap<string, string> | null>(() => {
    const topicsMap = datasetIndex?.frames[currentFrame]?.topics
    if (!topicsMap) return null
    return new Map(Object.entries(topicsMap))
  }, [datasetIndex, currentFrame])

  // 当前激活的 Layer 集合 + 被隐藏的 namespace 分项（来自 TopicVisibilityContext）
  const { state: topicVisState } = useTopicVisibility()
  const activeLayers = topicVisState.activeLayers
  const hiddenNamespaces = topicVisState.hiddenNamespaces

  // ===== 相机投影折线：编辑中的草稿 + 当前帧的全部漏检框/误检框，12 棱边投影到 6 路相机 =====
  // 与画布回显规则一致：同帧多个框都投影；正在编辑的始终投影。
  // 误检框位置跟随障碍物实时快照（与画布覆盖层一致）。
  // @vercel-react-best-practices/rerender-derived-state-no-effect: 派生状态在 render 中计算
  const annotationProjectionLines = useMemo(() => {
    const lines: AnnotationPoint[][] = []
    const pushed = new Set<number>()
    // 标注草稿帧号为 1-based（与左上角显示一致），此处 currentFrame 为 0-based 播放索引
    const displayFrame = currentFrame + 1
    // fpId → 当前帧障碍物快照（误检框投影跟随实时位置）
    // @vercel-react-best-practices/js-index-maps: Map 做 O(1) 查找，避免每帧 find()
    const snapByFpId = new Map((annotation?.obstacleSnapshots ?? []).map((s) => [String(s.id), s]))

    for (const d of annotation?.visibleDrafts ?? []) {
      if (d.gid !== annotation?.active?.gid) {
        // 回显规则（画布与投影一致）：漏检/误检均单帧仅 f0、区间按 [f0, f1] 包含
        const f1 = d.single ? d.f0 : (d.f1 ?? d.f0)
        if (displayFrame < d.f0 || displayFrame > f1) continue
      }
      if (pushed.has(d.gid)) continue
      pushed.add(d.gid)

      if (d.kind === 'miss') {
        if (d.x0 == null) continue
        // 姿态解算与画布共用 resolveMissBoxPose（编辑态按活跃关键帧分发 hdEnd、
        // 区间按帧插值位置与朝向），杜绝两侧逻辑分叉
        const pose = resolveMissBoxPose(d, {
          isActive: d.gid === annotation?.active?.gid,
          activeKf: annotation?.activeKf ?? 'start',
          displayFrame,
        })
        lines.push(
          ...draftBoxEdges({
            x0: pose.x,
            y0: pose.y,
            z0: d.z0,
            l: d.l,
            w: d.w,
            h: d.h,
            hd: pose.hdDeg,
          }),
        )
      } else if (d.kind === 'fp') {
        // 误检：优先用实时快照坐标（跟随目标移动），快照缺失时用草稿坐标兜底
        const snap = d.fpId ? snapByFpId.get(d.fpId) : undefined
        lines.push(
          ...draftBoxEdges({
            x0: snap?.x ?? d.x0,
            y0: snap?.y ?? d.y0,
            z0: snap?.z ?? d.z0,
            l: snap?.l ?? d.l,
            w: snap?.w ?? d.w,
            h: snap?.h ?? d.h,
            hd: snap ? (snap.theta * 180) / Math.PI : d.hd,
          }),
        )
      }
    }
    // 编辑中的草稿可能不在 visibleDrafts 中（status 过滤），单独补上（同样按活跃关键帧解算姿态）
    const act = annotation?.active
    if (act && act.kind === 'miss' && act.x0 != null && !pushed.has(act.gid)) {
      const pose = resolveMissBoxPose(act, {
        isActive: true,
        activeKf: annotation?.activeKf ?? 'start',
        displayFrame,
      })
      lines.push(
        ...draftBoxEdges({
          x0: pose.x,
          y0: pose.y,
          z0: act.z0,
          l: act.l,
          w: act.w,
          h: act.h,
          hd: pose.hdDeg,
        }),
      )
    }
    return lines
  }, [annotation?.active, annotation?.activeKf, annotation?.visibleDrafts, annotation?.obstacleSnapshots, currentFrame])

  // 视图要求引擎句柄非 null；ViewerPage render 期已注册（理论上不可达），守卫兜底
  if (!annotation || !framePlayer) return null

  return (
    <div className="quick-annotate-view" ref={wrapRef}>
      {/* 顶部 title 条（横贯主体区：Topic 展示 + 添加相机 + 网格开关 + 3D/2D 视角切换） */}
      <div className="panel-title qa-title">
        <span>Topic 展示</span>
        <ClipSourceMeta clipNo={header.clipNo} clipRoot={header.clipRoot} pingCode={header.pingCode} />
        <div className="qa-title-controls">
          {/* 添加相机：「+」图标按钮（accent 浅蓝底更醒目）+ 多选浮层 */}
          {addableCameras.length > 0 && (
            <div className="qa-add-pop" ref={addPopRef}>
              <button
                type="button"
                title="添加相机"
                aria-label="添加相机"
                aria-expanded={addPopOpen}
                onClick={() => setAddPopOpen((v) => !v)}
                className={`inline-flex items-center justify-center cursor-pointer rounded-[4px] h-[20px] w-[20px] transition-colors duration-200 ${
                  addPopOpen
                    ? 'bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] shadow-[var(--shadow-sm)]'
                    : 'bg-[hsl(var(--accent))] text-[hsl(var(--accent-foreground))] hover:bg-[hsl(var(--primary)/0.15)]'
                }`}
              >
                <Plus size={12} strokeWidth={3} />
              </button>
              {addPopOpen && (
                <div className="cam-add-menu" role="menu">
                  {addableCameras.map((cam) => (
                    <button
                      key={cam.id}
                      type="button"
                      role="menuitem"
                      className="cam-add-item"
                      onClick={() => handleAddPick(cam.id)}
                    >
                      {CAMERA_CODE[cam.id] ?? cam.id}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {/* 网格开关（默认显示）：视觉对齐 SegmentedControl light/sm，激活态高亮同选中态 */}
          <button
            type="button"
            title={gridVisible ? '隐藏网格' : '显示网格'}
            aria-label={gridVisible ? '隐藏网格' : '显示网格'}
            onClick={() => setGridVisible((v) => !v)}
            className={`inline-flex items-center justify-center cursor-pointer rounded-[4px] h-[20px] w-[20px] transition-colors duration-200 ${
              gridVisible
                ? 'bg-[hsl(var(--primary))] text-[hsl(var(--primary-foreground))] shadow-[var(--shadow-sm)]'
                : 'text-[hsl(var(--muted-foreground))] hover:text-[hsl(var(--foreground))]'
            }`}
          >
            <Grid3x3 size={12} strokeWidth={2.5} />
          </button>
          <SegmentedControl
            options={VIEW_MODE_OPTIONS}
            value={viewMode}
            onChange={setViewMode}
            variant="light"
            size="sm"
          />
        </div>
        {statusSwitch}
      </div>

      {/* 主体：3D 网格 + 分隔条（拖拽调宽） + 相机条 */}
      <div
        className={`qa-main${resizing ? ' resizing' : ''}${stripWidth != null ? ' custom-width' : ''}`}
        ref={mainRef}
        style={stripWidth != null ? ({ '--strip-width': `${stripWidth}px` } as React.CSSProperties) : undefined}
      >
        <AnnotationCanvas
          annotation={annotation}
          currentFrame={currentFrame}
          totalFrames={totalFrames}
          activeLayers={activeLayers}
          hiddenNamespaces={hiddenNamespaces}
          clipRoot={clipRoot}
          version={version}
          frameId={frameId}
          topicHandles={topicHandles}
          viewMode={viewMode}
          gridVisible={gridVisible}
        />
        {/* 宽度分隔条：拖拽调节相机区宽度，双击恢复自适应 */}
        <div
          className="qa-resizer"
          role="separator"
          aria-orientation="vertical"
          title="拖拽调节宽度，双击恢复"
          onMouseDown={handleResizeStart}
          onDoubleClick={handleResizeReset}
        />
        <CameraStrip
          cameras={stripCameras}
          frames={currentFrames}
          annotationLines={annotationProjectionLines}
          opacity={PROJECTION_OPACITY}
          onRemoveCamera={removeQuickCamera}
        />
      </div>

      {/* 工具栏 + 信息栏 */}
      <AnnotationToolbar
        annotation={annotation}
        currentFrame={currentFrame}
        onSeek={onSeek}
        onTogglePlay={onTogglePlay}
      >
        {annotation.active && (
          <AnnotationInfoBar
            annotation={annotation}
            currentFrame={currentFrame}
            onSeek={onSeek}
            isPlaying={isPlaying}
          />
        )}
      </AnnotationToolbar>

      {/* Toast */}
      {toastMsg && <div className="qa-toast">{toastMsg}</div>}
    </div>
  )
}

export default memo(QuickAnnotateView)
