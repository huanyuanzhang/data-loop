/**
 * AnnotationCanvas - 3D 网格标注画布（three.js）
 *
 * 自车坐标系下的 3D 俯视图：
 *   - 10m 米制网格 + 坐标轴标尺
 *   - 自车模型（固定原点）
 *   - 感知输出立体框（topic 数据驱动）
 *   - 标注草稿/结果框（区间模式逐帧插值位置）
 *   - 点击拾取坐标（Raycaster + 地面 Plane）
 *
 * 帧变化时增量更新感知框/草稿框位置，不重建场景。
 *
 * @module pages/ViewerPage/components/views/QuickAnnotateView/AnnotationCanvas
 */

import { memo, useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

import type { AnnotationApi, AnnotationDraft, ObstacleSnapshot } from '../../../../../types/annotation'
import { MISS_DEFAULT_SUB_TYPE, MISS_FALLBACK_WH } from '../../../../../hooks/useAnnotation'
import { resolveMissBoxPose } from '../../../../../utils/projection'
import { topicFrameCache } from '@/services/topicData'
import { TopicLayerManager } from './layers'
import type { LayerContext } from './layers'
import { EmObstaclesLayer } from './layers/instances/EmObstaclesLayer'
import { PredictionLeadVehicleLayer } from './layers/instances/PredictionLeadVehicleLayer'
import { getSubTypeDim } from './layers/instances/obstacleSubTypes'
import ObstacleLabelToggle from './ObstacleLabelToggle'

/** 可参与误检 3D 拾取的 Layer（返回快照 + 射线距离，多图层按距离选最近） */
interface PickableLayer {
  pick(raycaster: THREE.Raycaster): { snapshot: ObstacleSnapshot; distance: number } | null
}

/** 参与误检 3D 拾取的 Layer（障碍物 + 头车铰接盒体） */
const PICKABLE_LAYER_IDS = ['em_obstacles', 'prediction_lead_vehicle'] as const

export type AnnotationViewMode = '3D' | '2D'

interface AnnotationCanvasProps {
  annotation: AnnotationApi
  currentFrame: number
  totalFrames: number
  /** 当前激活的 Layer ID 集合（来自 TopicVisibilityContext） */
  activeLayers: ReadonlySet<string>
  /** 被隐藏的 namespace 分项集合（'{layerId}:{nsId}'，来自 TopicVisibilityContext） */
  hiddenNamespaces: ReadonlySet<string>
  /** clip 根路径（label 数据源为空 → LayerManager 跳过） */
  clipRoot: string
  /** 版本目录名（label 数据源为空） */
  version: string
  /** 当前帧的 frame_id（lidar 时间戳字符串） */
  frameId: string
  /** 当前帧的对齐 topic 句柄（/clips/index 句柄模式）；null = 兜底按时间戳查询 */
  topicHandles: ReadonlyMap<string, string> | null
  /** 视角模式：3D=透视俯视，2D=正交俯视（受控，由 QuickAnnotateView title 条的 SegmentedControl 驱动） */
  viewMode: AnnotationViewMode
  /** 网格可见性（受控，由 QuickAnnotateView title 条的网格开关按钮驱动，默认显示） */
  gridVisible: boolean
}

/**
 * 坐标系约定（与 lichtblick 一致，遵循 ROS REP-103）：
 *   scene +x = 前（车头方向，向远处延伸）
 *   scene +y = 左
 *   scene +z = 上
 *
 * 网格：完全对齐 lichtblick Grids.ts（以自车为中心的对称方形网格 + 距离圆环 + 距离标签），
 * 参数见下方 GRID_SIZE / GRID_DIVISIONS 常量。
 */

// ===== 网格参数（完全参考 lichtblick Grids.ts：DEFAULT_SETTINGS + createMarker + buildDistanceLabelSpecs） =====
/** 网格边长（米）：以自车为中心对称（±halfSize），前后左右全覆盖 */
const GRID_SIZE = 100
/** 网格分段数：每格 5m（lichtblick 默认 size=10/divisions=10 适配其小场景，此处按本场景尺度等比放大） */
const GRID_DIVISIONS = 20
/** 距离标签 z 偏移（lichtblick GRID_LABEL_Z_OFFSET） */
const GRID_LABEL_Z_OFFSET = 0.01

/** 近平面 */
const NEAR = 0.6

/** 漏检拖拽预览兜底尺寸（宽/高，与 useAnnotation 新建默认共用；长度随拖拽向量变化） */
const MISS_PREVIEW_W = MISS_FALLBACK_WH[0]
const MISS_PREVIEW_H = MISS_FALLBACK_WH[1]

/** 拖拽长度低于该值视为误操作，不生成草稿 */
const MISS_DRAG_MIN_LEN = 0.5

/** 按下→抬起的指针位移超过该值视为视角调整拖拽（不触发点击拾取） */
const CLICK_DRAG_THRESHOLD = 4

/** 生成文字标签 Sprite（CanvasTexture，billboard 始终面向相机） */
function makeLabelSprite(text: string, color = '#ffd43b'): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.font = 'bold 40px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 6
  ctx.strokeStyle = 'rgba(0,0,0,0.85)'
  ctx.strokeText(text, 128, 32)
  ctx.fillStyle = color
  ctx.fillText(text, 128, 32)
  const texture = new THREE.CanvasTexture(canvas)
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false })
  const sprite = new THREE.Sprite(material)
  sprite.scale.set(4, 1, 1)
  return sprite
}

/**
 * 距离标签位置列表（完全照搬 lichtblick Grids.ts buildDistanceLabelSpecs）：
 * 三角数偏移（k(k+1)/2 格）相对中心索引，在中心两侧对称取值，
 * 返回去重排序后的坐标值（单位米，可为负）。
 */
function gridDistanceLabelValues(): number[] {
  const step = GRID_SIZE / GRID_DIVISIONS
  if (!Number.isFinite(step) || step <= 0 || GRID_DIVISIONS < 1) return []
  const halfSize = GRID_SIZE / 2
  const centerIndex = halfSize / step
  const indices = new Set<number>()
  for (let k = 1; (k * (k + 1)) / 2 <= GRID_DIVISIONS; k++) {
    const offset = (k * (k + 1)) / 2
    for (const sign of [1, -1]) {
      const i = centerIndex + sign * offset
      const rounded = Math.round(i)
      if (Math.abs(i - rounded) < 0.01 && rounded >= 0 && rounded <= GRID_DIVISIONS) {
        indices.add(rounded)
      }
    }
  }
  return [...indices].sort((a, b) => a - b).map((idx) => -halfSize + idx * step)
}

function AnnotationCanvas({ annotation, currentFrame, activeLayers, hiddenNamespaces, clipRoot, version, frameId, topicHandles, viewMode, gridVisible }: AnnotationCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  // 网格组（网格线+距离圆环+标签）单独持引用，供 gridVisible 切换显隐（不动 init 逻辑）
  const gridGroupRef = useRef<THREE.Group | null>(null)
  const camera3DRef = useRef<THREE.PerspectiveCamera | null>(null)
  const camera2DRef = useRef<THREE.OrthographicCamera | null>(null)
  // OrbitControls：3D 模式左键旋转、2D 模式左键平移，参考点云模块与 lichtblick 配置
  const controls3DRef = useRef<OrbitControls | null>(null)
  const controls2DRef = useRef<OrbitControls | null>(null)
  // viewMode 通过 ref 同步给事件 handler / render loop，避免重建场景
  // @vercel-react-best-practices/client-event-listeners: 事件闭包通过 ref 读取最新值
  const is2DRef = useRef(false)
  // gridVisible 镜像到 ref，供 init effect 内读取初始值（避免 init effect 依赖变化重建场景）
  const gridVisibleRef = useRef(gridVisible)

  // 草稿/结果框缓存
  const draftBoxesRef = useRef<Map<number, THREE.Group>>(new Map())
  // Raycaster
  const raycasterRef = useRef(new THREE.Raycaster())
  const groundPlaneRef = useRef(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0))

  // Topic Layer 管理器（与 scene 同生命周期）
  const layerManagerRef = useRef<TopicLayerManager | null>(null)

  // annotation 通过 ref 在 handleClick 闭包中读取最新值，避免 init effect 依赖 annotation 反复 re-init
  // // @vercel-react-best-practices/advanced-event-handler-refs: Store Event Handlers in Refs
  const annotationRef = useRef(annotation)
  useEffect(() => {
    annotationRef.current = annotation
  })

  // missDrawing 镜像到 ref，供 init effect 内的指针事件闭包读取
  const missDrawingRef = useRef(false)
  useEffect(() => {
    missDrawingRef.current = annotation.missDrawing
  }, [annotation.missDrawing])

  // ===== 漏检拖拽状态 =====
  // startPt：按下时的地面交点；previewBox：拖拽预览框（中心 = 两点中点，长度 = 拖拽向量）
  const dragStartRef = useRef<THREE.Vector3 | null>(null)
  const previewBoxRef = useRef<THREE.Group | null>(null)
  // 草稿/结果标签缓存（gid → Sprite）
  const labelSpritesRef = useRef<Map<number, THREE.Sprite>>(new Map())
  // 误检覆盖层缓存（gid → Group，含橙红框 + 叉线 + 标签，跟随障碍物实时位置）
  const fpOverlayRef = useRef<Map<number, THREE.Group>>(new Map())

  // ===== 创建 Box Group 工具函数 =====
  // 参数语义：l=length（前向）、w=width（左向）、h=height（上向）
  // scene 系 = vehicle frame（ROS REP-103）：+x 前、+y 左、+z 上，
  // 故 BoxGeometry(l, w, h) 直接对应：length 沿 +x、width 沿 +y、height 沿 +z
  function createBoxGroup(l: number, h: number, w: number, color: number, opacity: number, _dashed: boolean): THREE.Group {
    const group = new THREE.Group()

    // 线框：BoxGeometry(width=length, height=width, depth=height)
    const geo = new THREE.BoxGeometry(l, w, h)
    const edges = new THREE.EdgesGeometry(geo)
    const mat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: opacity + 0.3,
    })
    const wireframe = new THREE.LineSegments(edges, mat)
    group.add(wireframe)

    // 半透明面
    const faceMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
    })
    const face = new THREE.Mesh(geo, faceMat)
    group.add(face)

    return group
  }

  // ===== 初始化场景（仅一次） =====
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const w = container.clientWidth
    const h = container.clientHeight

    // 渲染器
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setSize(w, h)
    renderer.setPixelRatio(window.devicePixelRatio)
    container.appendChild(renderer.domElement)
    rendererRef.current = renderer

    // 场景
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x070a12)
    sceneRef.current = scene

    // 3D 相机（自车后上方俯视；scene 系 = vehicle frame：+x 前、+y 左、+z 上）
    // 相机放在 -x（车后）、+z（上方），看向原点，up 为 +z（ROS REP-103 Z-up）
    const cam3D = new THREE.PerspectiveCamera(50, w / h, NEAR, 500)
    cam3D.position.set(-30, 0, 30)
    cam3D.lookAt(0, 0, 0)
    cam3D.up.set(0, 0, 1)
    camera3DRef.current = cam3D

    // 2D 相机（正交俯视，从 +z 上方看下来）
    // up 设为 +x（前向）→ 屏幕上方对应车头方向，符合驾驶员俯视图直觉
    const cam2D = new THREE.OrthographicCamera(-30, 30, 40, -40, 0.1, 500)
    cam2D.position.set(0, 0, 100)
    cam2D.lookAt(0, 0, 0)
    cam2D.up.set(1, 0, 0)
    camera2DRef.current = cam2D

    // ===== 表单按键守卫（必须先于 OrbitControls.listenToKeyEvents 注册） =====
    // OrbitControls 把 WASD 相机导航挂在 window 全局监听上（按 event.code 匹配且不检查事件目标），
    // 批量弹窗/左栏输入框内按 ⌘+A（code=KeyA）会命中其 keydown 分支并 preventDefault，
    // 导致全选失效，且打字时相机被误触发移动。
    // 捕获阶段拦截表单控件内的 WASD 四个 code：stopPropagation 只阻断传播、不影响默认行为，
    // 全选/复制/粘贴恢复正常；画布聚焦时的 WASD 导航不受影响。
    const FORM_KEY_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD']
    const guardFormKeys = (e: KeyboardEvent) => {
      if (!FORM_KEY_CODES.includes(e.code)) return
      const t = e.target as HTMLElement | null
      if (!t) return
      if (
        t.tagName === 'INPUT' ||
        t.tagName === 'TEXTAREA' ||
        t.tagName === 'SELECT' ||
        t.isContentEditable
      ) {
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', guardFormKeys, true)

    // ===== OrbitControls（参考点云模块 PointCloudEngine + lichtblick DEFAULT_ORBIT_CONTROLS_CONFIG） =====
    // 3D：左键 ROTATE、右键 PAN，启用 damping
    const controls3D = new OrbitControls(cam3D, renderer.domElement)
    controls3D.enableDamping = true
    controls3D.dampingFactor = 0.1
    controls3D.target.set(0, 0, 0)
    controls3D.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    }
    controls3D.keys = { LEFT: 'KeyA', RIGHT: 'KeyD', UP: 'KeyW', BOTTOM: 'KeyS' }
    controls3D.listenToKeyEvents(window)
    controls3D.update()
    controls3DRef.current = controls3D

    // 2D：左键 PAN、右键 PAN（2D 不旋转），启用 damping
    const controls2D = new OrbitControls(cam2D, renderer.domElement)
    controls2D.enableDamping = true
    controls2D.dampingFactor = 0.1
    controls2D.target.set(0, 0, 0)
    controls2D.enableRotate = false
    controls2D.mouseButtons = {
      LEFT: THREE.MOUSE.PAN,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN,
    }
    controls2D.screenSpacePanning = true
    controls2D.keys = { LEFT: 'KeyA', RIGHT: 'KeyD', UP: 'KeyW', BOTTOM: 'KeyS' }
    controls2D.listenToKeyEvents(window)
    controls2D.update()
    controls2DRef.current = controls2D

    // 初始激活对应 viewMode 的 controls（依据 is2DRef 初始值）
    if (is2DRef.current) {
      controls3D.enabled = false
    } else {
      controls2D.enabled = false
    }

    // ===== 网格（完全对齐 lichtblick Grids.ts：网格线 + 距离圆环 + 距离标签三部分） =====
    // 以自车原点为中心对称（±halfSize），前后左右全覆盖；
    // 本场景 Z-up，网格直接建在 XY 平面（与 lichtblick createMarker 的坐标约定一致，无需旋转）
    const gridGroup = new THREE.Group()
    gridGroup.name = 'annotation-grid'
    {
      const step = GRID_SIZE / GRID_DIVISIONS
      const halfSize = GRID_SIZE / 2

      // 1) 网格线（lichtblick createMarker 的 LINE_LIST：白色，透明 0.55 适配深色背景）
      const linePoints: THREE.Vector3[] = []
      for (let i = 0; i <= GRID_DIVISIONS; i++) {
        const v = -halfSize + i * step
        linePoints.push(new THREE.Vector3(v, -halfSize, 0), new THREE.Vector3(v, halfSize, 0))
        linePoints.push(new THREE.Vector3(-halfSize, v, 0), new THREE.Vector3(halfSize, v, 0))
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(linePoints)
      const lineMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })
      gridGroup.add(new THREE.LineSegments(lineGeo, lineMat))

      // 2) 距离标签（lichtblick showDistanceLabels 默认开：三角数位置，X/Y 两轴对称标注「5m」「15m」…）
      // 注：lichtblick 的距离圆环（showDistanceCircles）已按用户要求移除，页面线条更简洁
      for (const value of gridDistanceLabelValues()) {
        const text = `${Number(value.toFixed(2))}m`
        const xLabel = makeLabelSprite(text, '#ffffff')
        xLabel.position.set(value, 0, GRID_LABEL_Z_OFFSET)
        // 与 makeLabelSprite 画布比例（256×64 = 4:1）一致，文字清晰放大
        xLabel.scale.set(4, 1, 1)
        gridGroup.add(xLabel)
        const yLabel = makeLabelSprite(text, '#ffffff')
        yLabel.position.set(0, value, GRID_LABEL_Z_OFFSET)
        yLabel.scale.set(4, 1, 1)
        gridGroup.add(yLabel)
      }
    }
    // 初始可见性跟随当前 gridVisible（通过 ref 读取，避免 init effect 依赖变化重建场景）
    gridGroup.visible = gridVisibleRef.current
    gridGroupRef.current = gridGroup
    scene.add(gridGroup)

    // ===== 坐标轴（RViz 配色：X 红、Y 绿、Z 蓝），范围与网格一致 =====
    const halfSize = GRID_SIZE / 2
    // X 轴（前向，红色）
    const xAxisGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-halfSize, 0, GRID_LABEL_Z_OFFSET),
      new THREE.Vector3(halfSize, 0, GRID_LABEL_Z_OFFSET),
    ])
    const xAxisMat = new THREE.LineBasicMaterial({ color: 0xe5484d, transparent: true, opacity: 0.6 })
    scene.add(new THREE.Line(xAxisGeo, xAxisMat))

    // ===== 自车模型：由 EgoModelLayer 接管（默认可见），不再有静态 demo =====

    // ===== ResizeObserver =====
    const ro = new ResizeObserver(() => {
      if (!container || !rendererRef.current) return
      const nw = container.clientWidth
      const nh = container.clientHeight
      rendererRef.current.setSize(nw, nh)
      if (camera3DRef.current) {
        camera3DRef.current.aspect = nw / nh
        camera3DRef.current.updateProjectionMatrix()
      }
      if (camera2DRef.current) {
        const aspect = nw / nh
        // 2D 相机：up = +x（前向是屏幕垂直方向），left/right 对应 +y 左右方向，
        // top/bottom 对应 +x 前后方向。
        // 屏幕水平半视野 = 30m（左右），屏幕垂直半视野 = 30m / aspect（前后）
        // 保持原点居中、坐标轴完全可见
        camera2DRef.current.left = -30 * aspect
        camera2DRef.current.right = 30 * aspect
        camera2DRef.current.top = 40
        camera2DRef.current.bottom = -40
        camera2DRef.current.updateProjectionMatrix()
      }
    })
    ro.observe(container)

    // ===== 指针事件（漏检拖拽画框 + fp/hd 点击拾取共用同一套地面交点计算） =====
    // handler 闭包内通过 annotationRef / missDrawingRef 读取最新值，订阅只跑一次
    // // @vercel-react-best-practices/client-event-listeners: 事件 listener 通过 ref 读取最新 handler，subscribe 只跑一次
    const groundPointFromEvent = (event: PointerEvent): THREE.Vector3 | null => {
      const rect = container.getBoundingClientRect()
      const mouse = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      )
      const cam = is2DRef.current ? camera2DRef.current! : camera3DRef.current!
      raycasterRef.current.setFromCamera(mouse, cam)
      const intersect = new THREE.Vector3()
      const hit = raycasterRef.current.ray.intersectPlane(groundPlaneRef.current, intersect)
      return hit ? intersect : null
    }

    const removePreviewBox = () => {
      if (previewBoxRef.current && sceneRef.current) {
        sceneRef.current.remove(previewBoxRef.current)
        previewBoxRef.current = null
      }
    }

    const handlePointerDown = (event: PointerEvent) => {
      // 漏检标注态：左键按下开始拖拽（OrbitControls 已由 missDrawing effect 冻结）
      if (event.button !== 0 || !missDrawingRef.current) return
      // 播放中按下 → 先暂停再拖拽（暂停瞬间 hook 捕获当前帧到活跃关键帧，防帧跳变错位；已暂停时为 no-op）
      annotationRef.current.onPauseAfterPointerDown()
      const pt = groundPointFromEvent(event)
      if (!pt) return
      dragStartRef.current = pt.clone()
      container.setPointerCapture(event.pointerId)
    }

    const handlePointerMove = (event: PointerEvent) => {
      const start = dragStartRef.current
      if (!start || !sceneRef.current) return
      const pt = groundPointFromEvent(event)
      if (!pt) return

      const dx = pt.x - start.x
      const dy = pt.y - start.y
      const len = Math.hypot(dx, dy)

      removePreviewBox()
      if (len < 1e-3) return
      // 预览框：中心 = 两点中点。尺寸分支（所见即所得，与 onMissDraw 落盒规则一致）：
      //   - 编辑中的漏检草稿已选带尺寸类型 → 预览盒 = 类型尺寸（拖拽长度丢弃）
      //   - 新建 → 默认类型 1-car 的尺寸（拖拽只决定位置与朝向）
      //   - 类型被清空（无尺寸）→ 长度 = 拖拽向量，宽度/高度取兜底默认
      // BoxGeometry 以 position 为几何中心 → z 抬高 h/2 使底面贴地
      const api = annotationRef.current
      const editingMiss =
        api.missDrawing && api.active && api.active.kind === 'miss' ? api.active : null
      const typeDim = editingMiss
        ? getSubTypeDim(editingMiss.subType)
        : getSubTypeDim(MISS_DEFAULT_SUB_TYPE)
      const boxL = typeDim ? typeDim[0] : len
      const boxW = typeDim ? typeDim[1] : MISS_PREVIEW_W
      const boxH = typeDim ? typeDim[2] : MISS_PREVIEW_H
      const box = createBoxGroup(boxL, boxH, boxW, 0x2f6bed, 0.18, false)
      box.position.set((start.x + pt.x) / 2, (start.y + pt.y) / 2, boxH / 2)
      box.rotation.z = Math.atan2(dy, dx)
      sceneRef.current.add(box)
      previewBoxRef.current = box
    }

    const handlePointerUp = (event: PointerEvent) => {
      const start = dragStartRef.current
      if (!start) return
      dragStartRef.current = null
      removePreviewBox()
      container.releasePointerCapture(event.pointerId)

      const pt = groundPointFromEvent(event)
      if (!pt) return
      const dx = pt.x - start.x
      const dy = pt.y - start.y
      const len = Math.hypot(dx, dy)
      if (len < MISS_DRAG_MIN_LEN) return
      // scene 系 = vehicle frame：+x 前、+y 左 → heading = atan2(dy, dx)（与自车 +x 夹角）
      annotationRef.current.onMissDraw(
        (start.x + pt.x) / 2,
        (start.y + pt.y) / 2,
        len,
        (Math.atan2(dy, dx) * 180) / Math.PI,
      )
    }

    // ===== 点击/拖拽区分 =====
    // 误检标注态左键仍可用于旋转/平移视角（OrbitControls），拖拽结束会触发 click；
    // 记录按下位置，指针位移超过阈值时视为视角调整，不触发拾取。
    let downX = 0
    let downY = 0
    let downTracked = false
    const trackPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      downX = event.clientX
      downY = event.clientY
      downTracked = true
    }

    // fp/hd 拾取仍走 click（拖拽态下 missArm=1，onCanvasClick 不处理漏检）
    const handleClick = (event: MouseEvent) => {
      if (!container) return
      if (missDrawingRef.current) return
      if (downTracked && Math.hypot(event.clientX - downX, event.clientY - downY) > CLICK_DRAG_THRESHOLD) return
      const rect = container.getBoundingClientRect()
      const mouse = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      )
      const cam = is2DRef.current ? camera2DRef.current : camera3DRef.current
      if (!cam) return
      raycasterRef.current.setFromCamera(mouse, cam)

      // 误检模式：对障碍物拾取盒体做真实 3D 求交（透视/高度/旋转天然正确），
      // 替代旧的「射线投地面平面 + 2D 矩形判定」——3D 视角下点击盒子侧面/顶面也能点中。
      // 遍历所有可拾取图层（障碍物 + 头车），按射线距离取最近命中。
      if (annotationRef.current.fpArm) {
        let best: { snapshot: ObstacleSnapshot; distance: number } | null = null
        for (const layerId of PICKABLE_LAYER_IDS) {
          const layer = layerManagerRef.current?.getLayer(layerId) as PickableLayer | null
          if (!layer) continue
          const hit = layer.pick(raycasterRef.current)
          if (hit && (!best || hit.distance < best.distance)) best = hit
        }
        annotationRef.current.onFpPick(best?.snapshot ?? null)
        return
      }

      const intersect = new THREE.Vector3()
      raycasterRef.current.ray.intersectPlane(groundPlaneRef.current, intersect)
      // scene 坐标系 = vehicle frame（ROS REP-103）：+x 前、+y 左、+z 上
      // 地面平面 z=0 上的交点 (x, y, 0) 直接对应 payload (前向, 左向)
      annotationRef.current.onCanvasClick(intersect.x, intersect.y)
    }

    container.addEventListener('pointerdown', trackPointerDown)
    container.addEventListener('pointerdown', handlePointerDown)
    container.addEventListener('pointermove', handlePointerMove)
    container.addEventListener('pointerup', handlePointerUp)
    container.addEventListener('click', handleClick)

    // ===== 方向键微调漏检框位置（上下改 x 前向，左右改 y 横向；物体贴地，无 z 调整） =====
    // 仅在编辑漏检草稿时生效；表单输入框聚焦时不拦截
    const ARROW_STEP = 0.1
    const handleKeyDown = (event: KeyboardEvent) => {
      const api = annotationRef.current
      const d = api.active
      if (!d || d.kind !== 'miss' || d.x0 == null) return
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return
      }
      // Delete/Backspace：删除未保存的编辑中盒子
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (d.status === 'generated') return
        event.preventDefault()
        api.deleteDraft(d.gid)
        return
      }
      // 方向键按活跃关键帧分发：起 → x0/y0；止 → x1/y1（止未摆放时不响应）
      const kf = api.activeKf
      const baseX = kf === 'start' ? d.x0 : d.x1
      const baseY = kf === 'start' ? d.y0 : d.y1
      if (baseX == null) return
      const fx = kf === 'start' ? 'x0' : 'x1'
      const fy = kf === 'start' ? 'y0' : 'y1'
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        api.setDraftField(fx, +(baseX + ARROW_STEP).toFixed(2))
      } else if (event.key === 'ArrowDown') {
        event.preventDefault()
        api.setDraftField(fx, +(baseX - ARROW_STEP).toFixed(2))
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        // scene +y = 左：左键增大、右键减小
        api.setDraftField(fy, +((baseY ?? 0) + ARROW_STEP).toFixed(2))
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        api.setDraftField(fy, +((baseY ?? 0) - ARROW_STEP).toFixed(2))
      }
    }
    window.addEventListener('keydown', handleKeyDown)

    // ===== Topic Layer 管理器（与 scene 同生命周期） =====
    layerManagerRef.current = new TopicLayerManager()

    // ===== 渲染循环（启用 damping 后每帧必须 controls.update()） =====
    let animId: number
    const animate = () => {
      animId = requestAnimationFrame(animate)
      if (!rendererRef.current || !sceneRef.current) return
      const is2D = is2DRef.current
      const cam = is2D ? camera2DRef.current! : camera3DRef.current!
      const controls = is2D ? controls2DRef.current : controls3DRef.current
      if (controls) controls.update()
      rendererRef.current.render(sceneRef.current, cam)
    }
    animate()

    return () => {
      cancelAnimationFrame(animId)
      ro.disconnect()
      container.removeEventListener('pointerdown', trackPointerDown)
      container.removeEventListener('pointerdown', handlePointerDown)
      container.removeEventListener('pointermove', handlePointerMove)
      container.removeEventListener('pointerup', handlePointerUp)
      container.removeEventListener('click', handleClick)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keydown', guardFormKeys, true)
      // 销毁所有活跃 Layer（切 view / 切 clip / annotation 变更时）
      // dispose 不读取 topicHandles / frameIndex，此处固定传 null / 0
      if (layerManagerRef.current && sceneRef.current) {
        const ctx: LayerContext = {
          scene: sceneRef.current,
          topicFrameCache,
          clipRoot,
          version,
          frameId,
          topicHandles: null,
          frameIndex: 0,
        }
        layerManagerRef.current.dispose(ctx)
      }
      layerManagerRef.current = null
      controls3DRef.current?.dispose()
      controls2DRef.current?.dispose()
      controls3DRef.current = null
      controls2DRef.current = null
      gridGroupRef.current = null
      renderer.dispose()
      // D1-A（设计 v16/M3-6）：补 forceContextLoss 真归还 context（切走视图不累积）
      renderer.forceContextLoss()
      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement)
      }
    }
    // init effect 仅在 mount/unmount 时执行，annotation 通过 annotationRef 在 handleClick 闭包中读取最新值
    // // @vercel-react-best-practices/advanced-init-once: Initialize Once, Not Per Mount
    // // @vercel-react-best-practices/advanced-effect-event-deps: 不把 ref 放入依赖数组
  }, [])

  // ===== viewMode 同步到 ref（render loop / 点击事件通过 ref 读取最新值） =====
  // 不重建场景，仅切换渲染相机 + 启用对应 OrbitControls（漏检标注态左键禁用、右移/缩放可用）
  useEffect(() => {
    is2DRef.current = viewMode === '2D'
    if (controls3DRef.current) controls3DRef.current.enabled = viewMode === '3D'
    if (controls2DRef.current) controls2DRef.current.enabled = viewMode === '2D'
  }, [viewMode])

  // ===== 网格显隐：同步到 ref 并切换网格组可见性（render loop 持续渲染，下一帧即生效） =====
  useEffect(() => {
    gridVisibleRef.current = gridVisible
    if (gridGroupRef.current) gridGroupRef.current.visible = gridVisible
  }, [gridVisible])

  // ===== 漏检标注态：左键禁用（画框专用），右键平移 + 滚轮缩放保留，方便调整视角 =====
  // 退出标注态后恢复原按键绑定（3D 左键旋转 / 2D 左键平移）
  useEffect(() => {
    const apply = (controls: OrbitControls | null, is2D: boolean) => {
      if (!controls) return
      if (annotation.missDrawing) {
        controls.mouseButtons = {
          LEFT: -1 as unknown as THREE.MOUSE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        }
      } else {
        controls.mouseButtons = is2D
          ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
          : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
      }
    }
    apply(controls3DRef.current, false)
    apply(controls2DRef.current, true)
  }, [annotation.missDrawing])

  // ===== Topic Layer：激活层集合变更时同步到 Manager =====
  // 依赖：activeLayers（用户 toggle）、clipRoot/version（切 clip 时需重建 ctx）
  // label 数据源（clipRoot/version 为空）→ 跳过，不激活任何 Layer
  useEffect(() => {
    const scene = sceneRef.current
    const manager = layerManagerRef.current
    if (!scene || !manager) return
    if (!clipRoot || !version) return

    const ctx: LayerContext = {
      scene,
      topicFrameCache,
      clipRoot,
      version,
      frameId,
      topicHandles: null,
      frameIndex: currentFrame,
    }
    manager.setActiveLayers(Array.from(activeLayers), ctx)
    // 新建的 Layer 立即应用当前 namespace 显隐状态（避免新激活的分项闪回默认可见）
    manager.applyNamespaceVisibility(hiddenNamespaces)

    // 订阅障碍物层 + 头车层快照：合并后转发给 useAnnotation，
    // 供误检几何拾取 / 回显跟随实时位置（头车抑制后两路 id 不重复）
    let emSnapshots: ObstacleSnapshot[] = []
    let leadSnapshots: ObstacleSnapshot[] = []
    const forward = () => {
      annotationRef.current.onObstacleSnapshots([...emSnapshots, ...leadSnapshots])
    }
    const unsubs: (() => void)[] = []
    const emLayer = manager.getLayer('em_obstacles')
    if (emLayer instanceof EmObstaclesLayer) {
      unsubs.push(
        emLayer.onSnapshot((snapshots) => {
          emSnapshots = snapshots
          forward()
        }),
      )
    }
    const leadLayer = manager.getLayer('prediction_lead_vehicle')
    if (leadLayer instanceof PredictionLeadVehicleLayer) {
      unsubs.push(
        leadLayer.onSnapshot((snapshots) => {
          leadSnapshots = snapshots
          forward()
        }),
      )
    }
    return () => {
      unsubs.forEach((u) => u())
    }
  }, [activeLayers, hiddenNamespaces, clipRoot, version, frameId, currentFrame])

  // ===== Topic Layer：namespace 分项显隐变更时同步到各活跃 Layer =====
  // 用户切换分项开关即时生效（仅切换 group.visible，不重建几何）
  useEffect(() => {
    layerManagerRef.current?.applyNamespaceVisibility(hiddenNamespaces)
  }, [hiddenNamespaces])

  // ===== Topic Layer：帧变更时并发预取 + 调用各 Layer.updateFrame =====
  // 异步 fire-and-forget：Manager 内部用 lastFrameId 竞态防护，旧帧结果会被丢弃
  // @vercel-react-best-practices/async-parallel: Manager 内部用 Promise.all 并发预取所有 topic
  useEffect(() => {
    const scene = sceneRef.current
    const manager = layerManagerRef.current
    if (!scene || !manager) return
    if (!clipRoot || !version || !frameId) return
    if (activeLayers.size === 0) return

    const ctx: LayerContext = {
      scene,
      topicFrameCache,
      clipRoot,
      version,
      frameId,
      topicHandles,
      frameIndex: currentFrame,
    }
    // fire-and-forget，错误已在 Manager 内部 catch
    void manager.updateFrame(ctx)
  }, [activeLayers, clipRoot, version, frameId, topicHandles, currentFrame])

  // ===== 感知框渲染：已移除（demo 数据），改由 EmObstaclesLayer 从真实 topic 数据渲染 =====

  // ===== 更新草稿/结果框（帧变化或草稿变化时） =====
  // 回显规则（与误检覆盖层一致）：单帧仅当「当前帧 === f0」；区间按 [f0, f1] 包含。
  // 正在编辑的草稿（active）始终显示，便于用户调整属性时看到实时效果；选中项高亮。
  // 草稿与标注结果均绘制（草稿限本人，结果全员可见，由 visibleDrafts 决定）。
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return

    const activeGid = annotation.active?.gid ?? null
    // 标注草稿帧号为 1-based（与左上角显示一致），画布 currentFrame 为 0-based 播放索引
    const displayFrame = currentFrame + 1
    // gid 集合判断可见性（避免对象引用比较的脆弱性）
    const visibleGids = new Set(annotation.visibleDrafts.map((d) => d.gid))

    const visibleDrafts = annotation.drafts.filter((d) => {
      // 误检（fp）走独立的覆盖层渲染（跟随障碍物实时位置 + 叉线标记），不走草稿红框
      if (d.kind === 'fp') return false
      if (!visibleGids.has(d.gid)) return false
      if (d.gid === activeGid) return true
      // 单帧仅 f0；区间按 [f0, f1] 包含（重新进入 clip 后区间标注在区间内帧可见）
      const f1 = d.single ? d.f0 : (d.f1 ?? d.f0)
      return displayFrame >= d.f0 && displayFrame <= f1
    })

    // 移除不再可见的草稿框
    draftBoxesRef.current.forEach((group, gid) => {
      if (!visibleDrafts.find((d) => d.gid === gid)) {
        scene.remove(group)
        draftBoxesRef.current.delete(gid)
      }
    })
    // 移除不再可见的标签
    labelSpritesRef.current.forEach((sprite, gid) => {
      if (!visibleDrafts.find((d) => d.gid === gid)) {
        scene.remove(sprite)
        sprite.material.map?.dispose()
        sprite.material.dispose()
        labelSpritesRef.current.delete(gid)
      }
    })

    // 添加/更新可见的草稿框
    visibleDrafts.forEach((d: AnnotationDraft) => {
      let group = draftBoxesRef.current.get(d.gid)
      const gen = d.status === 'generated'
      const isActive = d.gid === activeGid
      // 选中项高亮（亮橙），其余保持红色
      const color = isActive ? 0xffa94d : 0xe5484d
      const opacity = isActive ? 0.24 : gen ? 0.16 : 0.08

      let x = d.x0 ?? 0
      let y = d.y0 ?? 0
      const z = d.z0
      // 朝向（度）：默认取起朝向；漏检姿态解算与相机投影共用 resolveMissBoxPose——
      // 编辑中按活跃关键帧显示对应盒子（切「起」/「止」立即跳到对应坐标与朝向，
      // 止未摆放回退起姿态）；区间非编辑按当前帧在起/止间插值位置与最短角朝向
      let hdDeg = d.hd
      if (d.kind === 'miss') {
        const pose = resolveMissBoxPose(d, { isActive, activeKf: annotation.activeKf, displayFrame })
        x = pose.x
        y = pose.y
        hdDeg = pose.hdDeg
      }

      // 尺寸变化 → 重建几何体（表单调整长/宽/高需实时生效；
      // 仅改 position 会导致框体高度不变但整体位移）
      const dims = group?.userData.dims as [number, number, number] | undefined
      if (group && (!dims || dims[0] !== d.l || dims[1] !== d.h || dims[2] !== d.w)) {
        group.children.forEach((child) => {
          const mesh = child as THREE.Mesh
          mesh.geometry.dispose()
          ;(mesh.material as THREE.Material).dispose()
        })
        scene.remove(group)
        draftBoxesRef.current.delete(d.gid)
        group = undefined
      }

      if (!group) {
        group = createBoxGroup(d.l, d.h, d.w, color, opacity, !gen)
        group.userData.dims = [d.l, d.h, d.w]
        scene.add(group)
        draftBoxesRef.current.set(d.gid, group)
      }

      group.position.set(x, y, z + d.h / 2)
      group.rotation.z = (hdDeg * Math.PI) / 180

      // 更新样式
      const wireframe = group.children[0] as THREE.LineSegments
      const face = group.children[1] as THREE.Mesh
      ;(wireframe.material as THREE.LineBasicMaterial).color.set(color)
      ;(wireframe.material as THREE.LineBasicMaterial).opacity = gen ? 0.6 : 0.5
      ;(face.material as THREE.MeshBasicMaterial).color.set(color)
      ;(face.material as THREE.MeshBasicMaterial).opacity = opacity

      // 框顶「漏检 GT-N」标签（仅漏检标注）
      if (d.kind === 'miss') {
        let sprite = labelSpritesRef.current.get(d.gid)
        if (!sprite) {
          sprite = makeLabelSprite(`漏检 GT-${d.gid}`)
          scene.add(sprite)
          labelSpritesRef.current.set(d.gid, sprite)
        }
        sprite.position.set(x, y, z + d.h + 0.6)
      }
    })
  }, [annotation.drafts, annotation.visibleDrafts, annotation.active, annotation.activeKf, currentFrame])

  // ===== 误检覆盖层：橙红框 + 盒内交叉叉线 + 框顶「误检-N」标签 =====
  // 显示规则：编辑中的始终显示；其余按回显规则——单帧仅 f0 命中、区间按 [f0, f1] 包含，
  // 且目标（fpId）必须存在于当前帧快照（提升版区间标注：目标消失的帧自然不画）。
  // 位置/尺寸跟随障碍物实时快照（目标移动时标记跟随）。
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return

    const activeGid = annotation.active?.gid ?? null
    // 标注草稿帧号为 1-based（与左上角显示一致），画布 currentFrame 为 0-based 播放索引
    const displayFrame = currentFrame + 1
    const visibleGids = new Set(annotation.visibleDrafts.map((d) => d.gid))
    // fpId → 当前帧障碍物快照（回显跟随实时位置）
    // @vercel-react-best-practices/js-index-maps: Map 做 O(1) 查找，避免每帧 find()
    const snapByFpId = new Map(annotation.obstacleSnapshots.map((s) => [String(s.id), s]))

    const visibleFps: { d: AnnotationDraft; x: number; y: number; z: number; l: number; w: number; h: number; theta: number; isActive: boolean }[] = []
    for (const d of annotation.drafts) {
      if (d.kind !== 'fp' || !d.fpId) continue
      if (!visibleGids.has(d.gid) && d.gid !== activeGid) continue
      const isActive = d.gid === activeGid
      if (!isActive) {
        const f1 = d.single ? d.f0 : (d.f1 ?? d.f0)
        if (displayFrame < d.f0 || displayFrame > f1) continue
      }
      // 优先跟随实时快照；编辑中且快照未就绪时用草稿坐标兜底
      const snap = snapByFpId.get(d.fpId)
      if (!snap && !isActive) continue
      visibleFps.push({
        d,
        x: snap?.x ?? d.x0 ?? 0,
        y: snap?.y ?? d.y0 ?? 0,
        z: snap?.z ?? d.z0,
        l: snap?.l ?? d.l,
        w: snap?.w ?? d.w,
        h: snap?.h ?? d.h,
        theta: snap?.theta ?? (d.hd * Math.PI) / 180,
        isActive,
      })
    }

    // 移除不再可见的覆盖层
    fpOverlayRef.current.forEach((group, gid) => {
      if (!visibleFps.find((f) => f.d.gid === gid)) {
        scene.remove(group)
        group.traverse((node) => {
          const mesh = node as THREE.Mesh
          if (mesh.geometry) mesh.geometry.dispose()
          const mat = (node as THREE.Mesh | THREE.LineSegments | THREE.Sprite).material as THREE.Material | undefined
          if (mat) {
            const m = mat as THREE.Material & { map?: THREE.Texture }
            m.map?.dispose()
            m.dispose()
          }
        })
        fpOverlayRef.current.delete(gid)
      }
    })

    for (const f of visibleFps) {
      let group = fpOverlayRef.current.get(f.d.gid)
      // 选中项：亮橙红；其余：橙红
      const color = f.isActive ? 0xff922b : 0xf76707
      const dims = group?.userData.dims as [number, number, number] | undefined
      // 尺寸变化 → 重建（障碍物尺寸实时跟随）
      if (group && (!dims || dims[0] !== f.l || dims[1] !== f.h || dims[2] !== f.w)) {
        scene.remove(group)
        group.traverse((node) => {
          const mesh = node as THREE.Mesh
          if (mesh.geometry) mesh.geometry.dispose()
          const mat = (node as THREE.Mesh | THREE.LineSegments | THREE.Sprite).material as THREE.Material | undefined
          if (mat) {
            const m = mat as THREE.Material & { map?: THREE.Texture }
            m.map?.dispose()
            m.dispose()
          }
        })
        fpOverlayRef.current.delete(f.d.gid)
        group = undefined
      }

      if (!group) {
        group = new THREE.Group()
        group.userData.dims = [f.l, f.h, f.w]

        // 1. 橙红框（线框 + 半透明面）
        const geo = new THREE.BoxGeometry(f.l, f.w, f.h)
        const wireframe = new THREE.LineSegments(
          new THREE.EdgesGeometry(geo),
          new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }),
        )
        wireframe.name = 'fp_wire'
        group.add(wireframe)
        const face = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({ color, transparent: true, opacity: f.isActive ? 0.22 : 0.14, side: THREE.DoubleSide }),
        )
        face.name = 'fp_face'
        group.add(face)

        // 2. 盒内交叉叉线（两条空间对角线，局部系）
        const hl = f.l / 2
        const hw = f.w / 2
        const hh = f.h / 2
        const xGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(hl, hw, -hh),
          new THREE.Vector3(-hl, -hw, hh),
          new THREE.Vector3(hl, -hw, -hh),
          new THREE.Vector3(-hl, hw, hh),
        ])
        const xLines = new THREE.LineSegments(
          xGeo,
          new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }),
        )
        xLines.name = 'fp_x'
        group.add(xLines)

        // 3. 框顶「误检-N」标签（跟随框体，无需独立管理）
        const sprite = makeLabelSprite(`误检-${f.d.id}`, '#ff922b')
        sprite.position.set(0, 0, f.h / 2 + 0.6)
        group.add(sprite)

        scene.add(group)
        fpOverlayRef.current.set(f.d.gid, group)
      }

      group.position.set(f.x, f.y, f.z + f.h / 2)
      group.rotation.z = f.theta

      // 更新框/叉线颜色（选中态切换）
      group.traverse((node) => {
        const withColor = node as THREE.Mesh | THREE.LineSegments
        if (withColor.name === 'fp_wire' || withColor.name === 'fp_face' || withColor.name === 'fp_x') {
          const mat = (withColor as THREE.Mesh).material as THREE.Material & { color?: THREE.Color; opacity?: number }
          if (mat.color) mat.color.set(color)
        }
      })
    }
  }, [annotation.drafts, annotation.visibleDrafts, annotation.active, annotation.obstacleSnapshots, currentFrame])

  // ===== 更新拾取标记 =====
  // 注：原 markerGroup 视觉十字已移除（用户反馈干扰视觉）
  // annotation.onCanvasClick(x, y) 业务逻辑保留在 handleClick 中

  return (
    <div className="annotation-canvas">
      {/* three.js 挂载节点（初始化逻辑全部挂在此节点上，尺寸/事件行为与旧结构一致） */}
      <div className="annotation-canvas-host" ref={containerRef} />
      {/* 右上角：类型标签显隐切换（仅控制障碍物上方「1-car」标签） */}
      <ObstacleLabelToggle />
    </div>
  )
}

export default memo(AnnotationCanvas)
