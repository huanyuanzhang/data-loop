/**
 * GtCameraGrid —— GT 相机区：焦点大图 + 全部相机两列网格（设计 §3.1 / M4-2/5/8）
 *
 * <p>上 = 焦点大图（默认 FL-WIDE，点击缩略图切换），下 = 两列全部相机网格（纵向滚动，
 * 已知 6 路按 STRIP_CAMERA_IDS 规范序在前、其余按索引序追加），复用 CameraCell；帧供给镜像
 * QuickAnnotateView：暂停 useCurrentFrames 自管理拉取 / 播放 framePlayer 多路缓存
 * 同步读；暂停优先读播放缓存避免刷新跳变。不持有位图所有权（不 close），
 * 过滤已被 LRU 关闭的位图（width===0）。
 *
 * <p>2D 叠画：默认仅选中框，「全部2D」开关（store.gt.showAll2d）显示全部框；
 * 逐框 gtBoxEdges（中心锚定全旋转 16 段细分）→ CameraCell 投影链路（近平面裁剪）；
 * 类别色 gtClassColor（跨视图统一），选中提亮（向白 lerp 0.6，同 GtBoxLayer）+ 加粗。
 *
 * <p>真实 2D 标注（objects_2d）：「2d」开关（store.gt.showGt2d）独立控制，native 像素
 * 矩形直接叠画（绕过 3D 投影），casing 双层描边区分来源；属性标签改 hover 单标签
 * （CameraCell 命中测试驱动，避免常显文字重叠），labels 仅作 hover 候选全量产出。
 *
 * @module pages/GtAnnotationPage/components/GtCameraGrid
 */

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'

import type { CameraInfo } from '../../../types'
import { cameraSpaceDepth, type AnnotationPoint, type PixelPoint } from '../../../utils/projection'
import { computeContainTransform, type PixelPolylineOverlay } from '../../../utils/canvasDraw'
import { useCurrentFrames } from '../../../hooks/useCurrentFrames'
import { useOriginalCameraTars } from '../../../hooks/useOriginalCameraTars'
import { useViewerStore, useViewerEngines } from '../../../store/useViewerStore'
import { selectObjects3d } from '../../../store/slices/gtSlice'
import CameraCell from '../../ViewerPage/components/media/CameraCell'
import { STRIP_CAMERA_IDS } from '../../ViewerPage/components/views/QuickAnnotateView/stripCameras'
import { gtBoxEdges } from '../gt/gtBoxEdges'
import { gtClassColor } from '../gt/gtColors'
import { gtMainBridge } from '../gt/gtMainBridge'
import { resolvePlugin } from '../gt/gtPluginRegistry'
import type { GtObject2d } from '../gt/gtTypes'

/** 选中提亮（向白色 lerp 比例，与 GtBoxLayer SELECT_LERP 一致） */
const SELECT_LERP = 0.6
/** 常态线宽（Canvas 逻辑像素） */
const LINE_WIDTH = 2
/** 选中线宽（提亮加粗） */
const SELECT_LINE_WIDTH = 3

/** 仅图片模式行内/行间间距（与常态网格 gap 一致） */
const IMAGE_GAP = 8
/** 仅图片模式行容量（列单位）：宽相机占 2、方相机占 1 */
const COL_CAPACITY = 4
/** 宽相机判定阈值（原生宽高比 ≥ 此值占 2 列单位） */
const WIDE_AR = 1.5
/** 末行不满时行高上限（防单图被拉过高） */
const MAX_ROW_H = 420

/** 相机原生宽高比（索引声明尺寸；缺失回退 4:3） */
function cameraAspect(cam: CameraInfo): number {
  return cam.imageWidth > 0 && cam.imageHeight > 0 ? cam.imageWidth / cam.imageHeight : 4 / 3
}

/** 2D 框角标签：L1 id·part + L2 occ/trunc 非零徽标（scores 恒 0 噪声不展示；无 # 前缀，同 3D 去 # 方向） */
function gt2dLabel(id: string, o2: GtObject2d): string {
  let text = id
  if (o2.part) text += `·${o2.part}`
  const occ = o2.occlusion_level ?? 0
  const trunc = o2.truncation_level ?? 0
  if (occ > 0) text += ` occ${occ}`
  if (trunc > 0) text += ` trunc${trunc}`
  return text
}

/** 稳定空点击回调（焦点大图 onClick 切相机语义为空；反选走 onAnnotationClick） */
const noopClick = (): void => {}

/** 焦点大图缩放上限（下限恒为 1 = 未放大前的 contain 显示尺寸） */
const MAX_ZOOM = 8

/** 焦点大图视图状态（zoom=1 时 pan 恒 0） */
interface FocusView {
  zoom: number
  panX: number
  panY: number
}

const IDENTITY_VIEW: FocusView = { zoom: 1, panX: 0, panY: 0 }

/** 平移夹取：放大后图片边缘不进入视口内侧（zoom=1 / 无位图时归零） */
function clampPan(
  panX: number,
  panY: number,
  zoom: number,
  viewW: number,
  viewH: number,
  bmpW: number,
  bmpH: number,
): { panX: number; panY: number } {
  if (zoom <= 1 || bmpW <= 0 || bmpH <= 0 || viewW <= 0 || viewH <= 0) {
    return { panX: 0, panY: 0 }
  }
  const t = computeContainTransform(bmpW, bmpH, viewW, viewH)
  const maxX = Math.max(0, (t.imgWidth * t.scale * zoom - viewW) / 2)
  const maxY = Math.max(0, (t.imgHeight * t.scale * zoom - viewH) / 2)
  return {
    panX: Math.min(maxX, Math.max(-maxX, panX)),
    panY: Math.min(maxY, Math.max(-maxY, panY)),
  }
}

interface GtFocusImageProps {
  camera: CameraInfo
  bitmap: ImageBitmap | null
  lines: AnnotationPoint[][]
  colors: string[]
  widths: number[]
  /** 逐线方向箭头开关（lane/avm 米制折线恒 true；顺点序=语义前向） */
  arrows: boolean[]
  /** 逐线标注 id（反选命中分组） */
  ids: string[]
  /** 逐线框中心相机空间深度（重叠命中最近优先） */
  depths: number[]
  /** 反选点击回调（命中 → 选中；null → 空击取消） */
  onAnnotationClick: (id: string | null) => void
  pixelOverlay?: PixelPolylineOverlay
}

/**
 * 焦点大图（滚轮缩放 ≥1 + 放大后拖动平移）
 *
 * <p>父级以 camera.id 作 key：切换相机即卸载重建，视图自然重置 1x 且监听全部释放。
 * 滚轮为原生非 passive 监听（仅本区域拦截滚动）；拖动挂 window 临时 move/up 监听，
 * pointerleave / up / cancel / 卸载均立即移除，页面其他区域不受影响。
 */
const GtFocusImage = memo(function GtFocusImage({
  camera,
  bitmap,
  lines,
  colors,
  widths,
  arrows,
  ids,
  depths,
  onAnnotationClick,
  pixelOverlay,
}: GtFocusImageProps) {
  const [view, setView] = useState<FocusView>(IDENTITY_VIEW)
  const focusRef = useRef<HTMLDivElement>(null)
  const bitmapRef = useRef(bitmap)
  const dragCleanupRef = useRef<(() => void) | null>(null)

  // 位图镜像供原生监听读取（effect 内赋值，避免 render 期写 ref）
  useEffect(() => {
    bitmapRef.current = bitmap
  }, [bitmap])

  // 实测图像区矩形 + 位图尺寸（供光标锚定 / 平移夹取）
  const measureFrame = useCallback(() => {
    const frame = focusRef.current?.querySelector('.cam-frame')
    if (!frame) return null
    const rect = frame.getBoundingClientRect()
    const bmp = bitmapRef.current
    return { rect, bmpW: bmp?.width ?? 0, bmpH: bmp?.height ?? 0 }
  }, [])

  // 滚轮：光标锚定缩放，夹取 [1, MAX_ZOOM]；zoom=1 时 pan 归零
  useEffect(() => {
    const el = focusRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const m = measureFrame()
      if (!m) return
      setView((v) => {
        const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom * Math.exp(-e.deltaY * 0.0015)))
        // 光标下的图像点保持不动：pan' = c - (c - pan) * (z'/z)
        const k = zoom / v.zoom
        const cx = e.clientX - m.rect.left - m.rect.width / 2
        const cy = e.clientY - m.rect.top - m.rect.height / 2
        const pan = clampPan(
          cx - (cx - v.panX) * k,
          cy - (cy - v.panY) * k,
          zoom,
          m.rect.width,
          m.rect.height,
          m.bmpW,
          m.bmpH,
        )
        return { zoom, ...pan }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [measureFrame])

  // 拖动：仅 zoom>1 响应；window 临时监听，离开区域 / up / cancel 立即释放
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || view.zoom <= 1) return
    e.preventDefault()
    const startX = e.clientX
    const startY = e.clientY
    const { panX, panY } = view
    const move = (ev: PointerEvent) => {
      const m = measureFrame()
      if (!m) return
      setView((v) => ({
        ...v,
        ...clampPan(
          panX + ev.clientX - startX,
          panY + ev.clientY - startY,
          v.zoom,
          m.rect.width,
          m.rect.height,
          m.bmpW,
          m.bmpH,
        ),
      }))
    }
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      dragCleanupRef.current = null
    }
    dragCleanupRef.current = end
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  // 卸载（含切相机 key 重建）：释放拖动监听
  useEffect(() => () => dragCleanupRef.current?.(), [])

  return (
    <div
      ref={focusRef}
      className={view.zoom > 1 ? 'gt-camera-focus zoomed' : 'gt-camera-focus'}
      onPointerDown={onPointerDown}
      onPointerLeave={() => dragCleanupRef.current?.()}
    >
      <CameraCell
        camera={camera}
        bitmap={bitmap}
        opacity={1}
        isSelected={false}
        onClick={noopClick}
        annotationLines={lines}
        annotationColors={colors}
        annotationLineWidths={widths}
        annotationArrows={arrows}
        annotationIds={ids}
        annotationDepths={depths}
        onAnnotationClick={onAnnotationClick}
        pixelOverlay={pixelOverlay}
        zoom={view.zoom > 1 ? view.zoom : undefined}
        panX={view.panX}
        panY={view.panY}
      />
    </div>
  )
})

function GtCameraGrid() {
  // ===== 窄 selector 订阅（store.data / frameClock / gt）=====
  const source = useViewerStore((s) => s.source)
  const datasetIndex = useViewerStore((s) => s.datasetIndex)
  const currentFrameIndex = useViewerStore((s) => s.currentFrameIndex)
  const isPlaying = useViewerStore((s) => s.isPlaying)
  const gtObjects = useViewerStore(selectObjects3d)
  const gtPayload = useViewerStore((s) => s.gtPayload)
  const gtType = useViewerStore((s) => s.gtDomain?.type)
  const selectedId = useViewerStore((s) => s.selectedId)
  const showAll2d = useViewerStore((s) => s.showAll2d)
  const showGt2d = useViewerStore((s) => s.showGt2d)
  const imageOnly = useViewerStore((s) => s.imageOnly)
  const selectObject = useViewerStore((s) => s.selectObject)

  // 行为引擎句柄（ViewerPage render 期注册；非响应式稳定对象）
  const { framePlayer } = useViewerEngines()

  // ===== 全部相机（数据驱动）：已知 6 路按规范序在前，其余相机按索引序追加 =====
  const gridCameras = useMemo<CameraInfo[]>(() => {
    if (!datasetIndex) return []
    const cams = datasetIndex.cameras
    const known = STRIP_CAMERA_IDS.map((id) => cams.find((c) => c.id === id)).filter(
      (c): c is CameraInfo => !!c,
    )
    const knownIds = new Set(known.map((c) => c.id))
    return [...known, ...cams.filter((c) => !knownIds.has(c.id))]
  }, [datasetIndex])

  // ===== 焦点相机（局部态，默认 FL-WIDE）：渲染期派生回退首路（索引缺失时）=====
  const [activeCameraId, setActiveCameraId] = useState('front_wide')
  const activeCamera = gridCameras.find((c) => c.id === activeCameraId) ?? gridCameras[0]

  // ===== 相机帧加载（镜像 QuickAnnotateView：暂停自管理 / 播放读 framePlayer 缓存）=====
  const pausedFrames = useCurrentFrames({
    source,
    datasetIndex,
    currentFrameIndex,
    cameras: gridCameras,
    isPlaying,
  })

  const playingFrames = useMemo(() => {
    if (!isPlaying) return new Map<string, ImageBitmap>()
    const map = new Map<string, ImageBitmap>()
    for (const cam of gridCameras) {
      const bmp = framePlayer?.getFrameOf(cam.id, currentFrameIndex)
      if (bmp) map.set(cam.id, bmp)
    }
    return map
  }, [isPlaying, currentFrameIndex, framePlayer, gridCameras])

  // 暂停优先读播放缓存（避免「画面刷新跳变」）；缓存未命中回退主动拉取；不 close
  const mergedPausedFrames = useMemo(() => {
    if (isPlaying || pausedFrames.size === 0) return pausedFrames
    const map = new Map<string, ImageBitmap>()
    for (const cam of gridCameras) {
      const cached = framePlayer?.getFrameOf(cam.id, currentFrameIndex)
      if (cached && cached.width > 0) {
        map.set(cam.id, cached)
        continue
      }
      const paused = pausedFrames.get(cam.id)
      if (paused) map.set(cam.id, paused)
    }
    return map
  }, [isPlaying, pausedFrames, currentFrameIndex, framePlayer, gridCameras])

  const frames = isPlaying ? playingFrames : mergedPausedFrames

  // ===== 焦点大图独立帧供给：原图高清（original）；播放期 hook 内置冻结不追帧，
  // 停播后防抖恢复跟随当前帧；下方网格仍走上面的压缩帧供给，互不影响 =====
  // 仅图片模式焦点大图不渲染 → 供空相机列表，停止原图高清拉取（网格压缩帧供给不受影响）
  const focusCameras = useMemo<CameraInfo[]>(
    () => (activeCamera && !imageOnly ? [activeCamera] : []),
    [activeCamera, imageOnly],
  )
  // 原始 tar 索引：viewer 存在时后端索引把相机句柄改写为低清预览，
  // 此处经 /clips/file 读对齐索引取原始 tar 路径，焦点大图以原始句柄取真原图
  const originalTars = useOriginalCameraTars(source, datasetIndex)
  const focusFrames = useCurrentFrames({
    source,
    datasetIndex,
    currentFrameIndex,
    cameras: focusCameras,
    isPlaying,
    original: true,
    originalTars,
  })

  // ===== 2D 叠画折线 + 逐线色/宽（默认仅选中框；全部2D 开关显示全部）=====
  // objects3d：每框 12 棱边（gtBoxEdges 16 段细分），色/宽与棱边一一对应（CameraCell 逐线绘制）
  // 非 objects3d（avm2d / lane2d…）：换源 plugin.cameraOverlays（米制折线），showGt2d「2d」
  // 开关门控（默认 false）；avm calib=null → 空叠画（不绘 GT）
  const { lines, colors, widths, ids, centers, arrows } = useMemo(() => {
    if (gtPayload.kind !== 'objects3d') {
      const empty = {
        lines: [] as AnnotationPoint[][],
        colors: [] as string[],
        widths: [] as number[],
        ids: [] as string[],
        centers: [] as AnnotationPoint[],
        arrows: [] as boolean[],
      }
      if (!showGt2d) return empty
      return resolvePlugin(gtType ?? '').cameraOverlays?.(gtPayload, selectedId) ?? empty
    }
    const lines: AnnotationPoint[][] = []
    const colors: string[] = []
    const widths: number[] = []
    const ids: string[] = []
    const centers: AnnotationPoint[] = []
    const white = new THREE.Color(0xffffff)
    for (const obj of gtObjects) {
      const id = obj.tracking_info.id
      if (!showAll2d && id !== selectedId) continue
      const base = gtClassColor(obj.class_name)
      const isSelected = id === selectedId
      const color = isSelected
        ? new THREE.Color(base).lerp(white, SELECT_LERP).getStyle()
        : base
      const width = isSelected ? SELECT_LINE_WIDTH : LINE_WIDTH
      const box = obj.objects_3d[0].box
      const center: AnnotationPoint = { x: box.xyz_m[0], y: box.xyz_m[1], z: box.xyz_m[2] }
      for (const edge of gtBoxEdges(box)) {
        lines.push(edge)
        colors.push(color)
        widths.push(width)
        ids.push(id)
        centers.push(center)
      }
    }
    // objects3d 棱边无方向箭头（arrows 空 → 逐线缺省 false，零影响）
    return { lines, colors, widths, ids, centers, arrows: [] as boolean[] }
  }, [gtPayload, gtType, gtObjects, selectedId, showAll2d, showGt2d])

  // ===== 反选命中深度：逐线框中心相机空间深度（重叠命中最近优先）=====
  const focusDepths = useMemo(
    () => (activeCamera ? centers.map((c) => cameraSpaceDepth(activeCamera, c)) : []),
    [activeCamera, centers],
  )

  // ===== 反选分发：命中 → 选中 + 相机定位；空击 → 取消选中 =====
  const handleAnnotationClick = useCallback(
    (id: string | null) => {
      selectObject(id)
      if (id) gtMainBridge.focusObject?.(id)
    },
    [selectObject],
  )

  // ===== 真实 2D 标注叠画（objects_2d，native 像素矩形，绕过 3D 投影）=====
  // 「2d」开关 ON = 全部框 + 选中提亮；sensor_name 去 _camera 后缀匹配相机 id；
  // casing 双层描边区分 3D 投影来源；labels 全量产出作 hover 候选（常显已移除，单标签不重叠）
  const gt2dOverlays = useMemo<Map<string, PixelPolylineOverlay>>(() => {
    const map = new Map<string, PixelPolylineOverlay>()
    if (!showGt2d) return map
    const white = new THREE.Color(0xffffff)
    for (const obj of gtObjects) {
      const id = obj.tracking_info.id
      const isSelected = id === selectedId
      const base = gtClassColor(obj.class_name)
      const color = isSelected
        ? new THREE.Color(base).lerp(white, SELECT_LERP).getStyle()
        : base
      const width = isSelected ? SELECT_LINE_WIDTH : LINE_WIDTH
      for (const o2 of obj.objects_2d) {
        const camId = o2.sensor_name.replace(/_camera$/, '')
        const { x_min, y_min, x_max, y_max } = o2.box
        // 闭合矩形（native 像素，单段无裁剪）；首顶点 = 左上角（标签锚点）
        const rect: PixelPoint[] = [
          { u: x_min, v: y_min },
          { u: x_max, v: y_min },
          { u: x_max, v: y_max },
          { u: x_min, v: y_max },
          { u: x_min, v: y_min },
        ]
        let entry = map.get(camId)
        if (!entry) {
          entry = { polylines: [], colors: [], lineWidths: [], casings: [], labels: [] }
          map.set(camId, entry)
        }
        entry.polylines.push([rect])
        entry.colors?.push(color)
        entry.lineWidths?.push(width)
        entry.casings?.push(true)
        entry.labels?.push(gt2dLabel(id, o2))
      }
    }
    return map
  }, [showGt2d, gtObjects, selectedId])

  // ===== 仅图片模式：行式显式像素布局（自适应宽度，非固定布局）=====
  // 测宽 → 按列容量分行（宽2/方1，保语义序）→ 行图像高 h=(W−gaps)/Σar 铺满宽度；
  // 每格 width=ar·h、图像区 height=h 均为确定像素 → 行高=内容高，杜绝 aspect-ratio 隐式行高重叠。
  const gridRef = useRef<HTMLDivElement>(null)
  const [gridWidth, setGridWidth] = useState(0)
  useEffect(() => {
    if (!imageOnly) return
    const el = gridRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setGridWidth(el.clientWidth))
    ro.observe(el)
    setGridWidth(el.clientWidth)
    return () => ro.disconnect()
  }, [imageOnly])

  const imageRows = useMemo<Array<Array<{ cam: CameraInfo; style: React.CSSProperties }>>>(() => {
    if (!imageOnly || gridWidth <= 0 || gridCameras.length === 0) return []
    const rows: CameraInfo[][] = []
    let cur: CameraInfo[] = []
    let used = 0
    for (const cam of gridCameras) {
      const span = cameraAspect(cam) >= WIDE_AR ? 2 : 1
      if (cur.length > 0 && used + span > COL_CAPACITY) {
        rows.push(cur)
        cur = []
        used = 0
      }
      cur.push(cam)
      used += span
    }
    if (cur.length > 0) rows.push(cur)
    return rows.map((row, ri) => {
      const sum = row.reduce((a, c) => a + cameraAspect(c), 0)
      const avail = gridWidth - (row.length - 1) * IMAGE_GAP
      const fillH = avail / sum
      const full =
        row.reduce((a, c) => a + (cameraAspect(c) >= WIDE_AR ? 2 : 1), 0) === COL_CAPACITY
      const isLast = ri === rows.length - 1
      const h = isLast && !full ? Math.min(fillH, MAX_ROW_H) : fillH
      return row.map((cam) => ({
        cam,
        style: { width: cameraAspect(cam) * h, '--img-h': `${h}px` } as React.CSSProperties,
      }))
    })
  }, [imageOnly, gridWidth, gridCameras])

  // 仅图片模式逐相机深度（反选重叠命中最近优先）；不能复用 focusDepths（那是 activeCamera 的）。
  // 常态返回空 Map 不计算；lane/avm centers 空时 depths 空 → 命中退化逆序（仍正确）。
  const gridDepths = useMemo<Map<string, number[]>>(() => {
    const m = new Map<string, number[]>()
    if (!imageOnly) return m
    for (const cam of gridCameras) {
      m.set(cam.id, centers.map((c) => cameraSpaceDepth(cam, c)))
    }
    return m
  }, [imageOnly, gridCameras, centers])

  const renderCameraCell = (cam: CameraInfo, style?: React.CSSProperties) => (
    <div className="gt-camera-cell" key={cam.id} style={style}>
      <CameraCell
        camera={cam}
        bitmap={frames.get(cam.id) ?? null}
        opacity={1}
        isSelected={cam.id === activeCamera?.id}
        onClick={setActiveCameraId}
        annotationLines={lines}
        annotationColors={colors}
        annotationLineWidths={widths}
        annotationArrows={arrows}
        pixelOverlay={gt2dOverlays.get(cam.id)}
        // 仅图片模式补反选三件套（焦点大图已卸载，网格成为唯一反选入口）；
        // 常态传 undefined → CameraCell 走原路径（仅切焦点/hover），零回归
        annotationIds={imageOnly ? ids : undefined}
        annotationDepths={imageOnly ? gridDepths.get(cam.id) : undefined}
        onAnnotationClick={imageOnly ? handleAnnotationClick : undefined}
      />
    </div>
  )

  return (
    <>
      {/* 焦点大图：独立原图供给（播放期冻结）+ 2D 叠画；key=相机 id → 切相机重置缩放/平移。
          仅图片模式不渲染（网格自适应列铺满左栏，CSS .gt-main.image-only 驱动） */}
      {activeCamera && !imageOnly ? (
        <GtFocusImage
          key={activeCamera.id}
          camera={activeCamera}
          bitmap={focusFrames.get(activeCamera.id) ?? null}
          lines={lines}
          colors={colors}
          widths={widths}
          arrows={arrows}
          ids={ids}
          depths={focusDepths}
          onAnnotationClick={handleAnnotationClick}
          pixelOverlay={gt2dOverlays.get(activeCamera.id)}
        />
      ) : null}
      {/* 全部相机缩略图：点击切换焦点大图，当前焦点高亮 */}
      {imageOnly ? (
        <div className="gt-camera-grid justified" ref={gridRef}>
          {imageRows.map((row, ri) => (
            <div className="gt-camera-row" key={ri}>
              {row.map((cell) => renderCameraCell(cell.cam, cell.style))}
            </div>
          ))}
        </div>
      ) : (
        <div className="gt-camera-grid">
          {gridCameras.map((cam) => renderCameraCell(cam))}
        </div>
      )}
    </>
  )
}

export default memo(GtCameraGrid)