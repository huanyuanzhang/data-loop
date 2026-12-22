// 点云渲染引擎
// 参考 Xtreme1 frontend/pc-tool/src/packages/pc-render/PointCloud.ts 的 scene 管理思路
// 精简掉：标注对象、选择、2D、多视图、track、ground、trimBox
// 新增：WebGLRenderer、PerspectiveCamera、OrbitControls、resize、dispose 生命周期
// 预留扩展点：annotateGroup（后续标注对象挂载点）、addObject/removeObject 接口

import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import Points from './Points'
import PointsMaterial, { ColorModeEnum } from './PointsMaterial'
import type { EngineOptions, EngineHandlers, LoadCompleteEvent } from './types'
import type { AnnotationPoint } from '../utils/projection'

/** 标注线颜色（品红，点云 3D 线与相机投影线一致） */
const ANNOTATION_COLOR = 0xff00ff
/** 画线 raycast 命中点云的阈值（车辆坐标系单位：米） */
const ANNOTATION_PICK_THRESHOLD = 1.0
/** 标注折线的 3D 半径（车辆坐标系单位：米），用粗管显示，点云中清晰可见 */
const ANNOTATION_LINE_RADIUS = 0.15
/** 方向键平移已选中标注线的步长（车辆坐标系单位：米） */
const ANNOTATION_MOVE_STEP = 0.1

const DEFAULT_OPTIONS: Required<Omit<EngineOptions, never>> = {
  pointSize: 1,
  colorMode: ColorModeEnum.HEIGHT,
  heightRange: [-10000, 10000],
  brightness: 1,
  background: 0x050a14,
}

/** 点云 canvas 默认视角（GT 主视图与主页点云模块共用同一参数）：
 * 环绕中心（controls.target）= 自车（自车系场景原点），旋转绕自车公转；
 * 相机位置为用户实测采集值（自车左后上方 3/4 视角） */
export const EGO_DEFAULT_VIEW = {
  position: [-46.909, -45.972, 31.877] as [number, number, number],
  target: [0, 0, 0] as [number, number, number],
}

export class PointCloudEngine {
  // Three.js 核心对象
  readonly scene: THREE.Scene
  readonly camera: THREE.PerspectiveCamera
  readonly renderer: THREE.WebGLRenderer
  readonly controls: OrbitControls

  // 场景分组
  readonly pointsGroup: THREE.Group // 点云挂载点
  readonly annotateGroup: THREE.Group // 标注对象挂载点（预留扩展，后续加 3D Box 等）

  // 点云对象
  readonly points: Points
  readonly material: PointsMaterial

  // 状态
  private container: HTMLElement
  private renderTimer: number = 0
  private disposed = false
  private resizeObserver: ResizeObserver | null = null
  private resizePaused = false

  // 标注（画线）状态
  private annotationEnabled = false
  private isDrawing = false
  private readonly annotationMaterial = new THREE.MeshBasicMaterial({
    color: ANNOTATION_COLOR,
    depthTest: false, // 浮于点云上方，便于观察
    transparent: true,
    opacity: 0.95,
  })
  // 折线用「粗管（圆柱段 + 顶点球）」渲染：THREE.Line 的 linewidth 在绝大多数 WebGL 上恒为 1px，太细，
  // 换用真实 3D 体积的圆柱/球体，保证在点云中清晰可见。
  private readonly annotationCylinderGeometry = new THREE.CylinderGeometry(1, 1, 1, 12)
  private readonly annotationSphereGeometry = new THREE.SphereGeometry(1, 12, 12)
  private readonly annotationSelectedMaterial = new THREE.MeshBasicMaterial({
    color: 0xffff00, // 选中高亮：黄色，与品红折线区分
    depthTest: false,
    transparent: true,
    opacity: 0.95,
  })
  private readonly raycaster = new THREE.Raycaster()
  private currentLinePoints: THREE.Vector3[] = []
  private currentLineObject: THREE.Group | null = null
  private completedLineObjects: THREE.Group[] = []
  private completedLinePoints: THREE.Vector3[][] = []
  private selectedLineObject: THREE.Group | null = null
  private annotationLineCallback: ((points: AnnotationPoint[]) => void) | null = null
  private annotationLineRemoveCallback: ((index: number) => void) | null = null
  private annotationLineMoveCallback: ((index: number, points: AnnotationPoint[]) => void) | null = null
  private savedLeftMouseButton: THREE.MOUSE | null | undefined = THREE.MOUSE.ROTATE

  constructor(container: HTMLElement, options?: EngineOptions) {
    this.container = container

    const opts = { ...DEFAULT_OPTIONS, ...options }

    // scene
    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(opts.background)

    // 分组
    this.pointsGroup = new THREE.Group()
    this.annotateGroup = new THREE.Group()
    this.scene.add(this.pointsGroup)
    this.scene.add(this.annotateGroup)

    // camera
    const { clientWidth: w, clientHeight: h } = container
    this.camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 10000)
    this.camera.position.set(0, -20, 20)
    this.camera.up.set(0, 0, 1) // 点云坐标系：Z 轴向上

    // renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
    this.renderer.setSize(w, h)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.clearDepth()
    container.appendChild(this.renderer.domElement)

    // controls
    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.1
    this.controls.addEventListener('change', () => this.requestRender())

    // material & points
    this.material = new PointsMaterial()
    this.material.setUniforms({
      pointSize: opts.pointSize,
      colorMode: opts.colorMode,
      heightRange: new THREE.Vector2(...opts.heightRange),
      brightness: opts.brightness,
    })
    // 初始化 pointHeight 为 heightRange，加载完成后会更新为真实数据范围
    this.material.setUniforms({
      pointHeight: new THREE.Vector2(...opts.heightRange),
    } as any)

    this.points = new Points(this.material)
    this.pointsGroup.add(this.points)

    // 灯光（虽然 RawShaderMaterial 不需要，但 annotate 后续会用）
    const ambient = new THREE.AmbientLight(0xffffff, 0.6)
    const dir = new THREE.DirectionalLight(0xffffff, 0.8)
    dir.position.set(10, 10, 20)
    this.scene.add(ambient, dir)

    // 网格地面（可选，方便观察方向）
    const grid = new THREE.GridHelper(40, 40, 0x4488ff, 0x223344)
    grid.rotation.x = Math.PI / 2 // 旋转到 XY 平面（Z 朝上）
    ;(grid.material as THREE.Material).transparent = true
    ;(grid.material as THREE.Material).opacity = 0.3
    this.scene.add(grid)

    // 监听容器尺寸变化
    this.resizeObserver = new ResizeObserver(() => {
      if (!this.resizePaused) this.resize()
    })
    this.resizeObserver.observe(container)

    // 首帧
    this.requestRender()
  }

  /** 加载 PCD 文件 */
  async loadPCD(url: string, handlers?: EngineHandlers): Promise<void> {
    handlers?.load_start?.()
    try {
      const data: any = await this.points.loadUrl(url, (percent) => {
        handlers?.load_progress?.({ percent })
      })

      // 自动适配相机视角到点云包围盒
      this.fitCameraToPoints()

      // 更新 pointHeight 为真实高度范围
      const bbox = this.points.geometry.boundingBox
      if (bbox) {
        this.material.setUniforms({
          pointHeight: new THREE.Vector2(bbox.min.z, bbox.max.z),
        } as any)
      }

      const event: LoadCompleteEvent = {
        pointCount: data.position.length / 3,
        hasColor: data.color.length > 0,
        hasIntensity: data.intensity.length > 0,
      }
      handlers?.load_complete?.(event)
      this.requestRender()
    } catch (err) {
      handlers?.load_error?.(err)
      throw err
    }
  }

  /**
   * 计算 pointsGroup 中所有 Points 的合并包围盒
   * 支持单路（this.points）和多路（额外添加的 Points 对象）两种模式
   */
  private computeCombinedBoundingBox(): THREE.Box3 | null {
    const bbox = new THREE.Box3()
    let hasValid = false

    for (const child of this.pointsGroup.children) {
      if (child instanceof THREE.Points) {
        const childBbox = (child as THREE.Points).geometry.boundingBox
        if (childBbox) {
          bbox.union(childBbox)
          hasValid = true
        }
      }
    }

    return hasValid ? bbox : null
  }

  /** 自适应相机到点云包围盒（考虑 pointsGroup 中所有 Points 对象） */
  fitCameraToPoints(): void {
    const bbox = this.computeCombinedBoundingBox()
    if (!bbox) {
      console.warn('[Engine] fitCameraToPoints: no valid boundingBox')
      return
    }

    const center = new THREE.Vector3()
    const size = new THREE.Vector3()
    bbox.getCenter(center)
    bbox.getSize(size)

    const maxDim = Math.max(size.x, size.y, size.z)
    const distance = maxDim * 1.2

    // 默认视角看向 +X 前进方向（前视广角方向）：
    // 相机置于点云中心后方（-X 侧）略高处，观察目标点在点云前方（+X 侧），
    // 保持 Z 轴向上，使点云视角与相机画面方向一致，便于对照。
    this.camera.position.set(
      center.x - distance,
      center.y,
      center.z + distance * 0.2,
    )
    this.camera.lookAt(new THREE.Vector3(center.x + distance, center.y, center.z))
    this.controls.target.copy(new THREE.Vector3(center.x + distance, center.y, center.z))
    this.controls.update()
  }

  /**
   * 更新材质的 pointHeight 范围（基于所有 Points 的合并包围盒）
   * 多路点云加载后需调用此方法，确保 HEIGHT 着色模式覆盖所有点的高度范围
   */
  updateHeightRange(): void {
    const bbox = this.computeCombinedBoundingBox()
    if (bbox) {
      this.material.setUniforms({
        pointHeight: new THREE.Vector2(bbox.min.z, bbox.max.z),
      } as any)
    }
  }

  /**
   * 更新材质的 pointIntensity 范围（遍历所有 Points 的 intensity attribute）
   * 多路点云加载后需调用此方法，确保 INTENSITY 着色模式覆盖所有点的强度范围
   */
  updateIntensityRange(): void {
    let min = Infinity
    let max = -Infinity
    let hasIntensity = false

    for (const child of this.pointsGroup.children) {
      if (!(child instanceof THREE.Points)) continue
      const attr = child.geometry.getAttribute('intensity')
      if (!attr || attr.count === 0) continue
      const arr = attr.array as Float32Array
      for (let i = 0; i < attr.count; i++) {
        const v = arr[i]
        if (v < min) min = v
        if (v > max) max = v
      }
      hasIntensity = true
    }

    if (!hasIntensity) {
      this.material.setUniforms({
        pointIntensity: new THREE.Vector2(-10000, 10000),
      })
      return
    }

    // 全部强度相同（或单点）时给一个非零范围，避免 shader 除零
    if (min === max) max = min + 1

    this.material.setUniforms({
      pointIntensity: new THREE.Vector2(min, max),
    })
  }

  /** 请求一帧渲染（公开接口，供外部组件触发） */
  requestRender(): void {
    if (this.disposed) return
    cancelAnimationFrame(this.renderTimer)
    this.renderTimer = requestAnimationFrame(() => this.render())
  }

  /** 切换着色模式 */
  setColorMode(mode: ColorModeEnum): void {
    this.material.setUniforms({ colorMode: mode })
    this.requestRender()
  }

  /** 设置点大小 */
  setPointSize(size: number): void {
    this.material.setUniforms({ pointSize: size })
    this.requestRender()
  }

  /** 设置高度过滤范围 */
  setHeightRange(min: number, max: number): void {
    this.material.setUniforms({
      heightRange: new THREE.Vector2(min, max),
    })
    this.requestRender()
  }

  /** 设置亮度 */
  setBrightness(brightness: number): void {
    this.material.setUniforms({ brightness })
    this.requestRender()
  }

  /** 重置视角到点云中心 */
  resetView(): void {
    this.fitCameraToPoints()
    this.requestRender()
  }

  // ===== 标注（画线）能力 =====

  /** 设置标注线完成回调（折线 >= 2 点后 esc 结束时触发） */
  setAnnotationLineCallback(cb: ((points: AnnotationPoint[]) => void) | null): void {
    this.annotationLineCallback = cb
  }

  /** 设置标注线删除回调（删除选中的已画线时触发，入参为线的序号） */
  setAnnotationLineRemoveCallback(cb: ((index: number) => void) | null): void {
    this.annotationLineRemoveCallback = cb
  }

  /** 设置标注线平移回调（方向键移动选中线时触发，入参为线的序号与移动后的顶点） */
  setAnnotationLineMoveCallback(
    cb: ((index: number, points: AnnotationPoint[]) => void) | null,
  ): void {
    this.annotationLineMoveCallback = cb
  }

  /**
   * 开启/关闭标注模式
   *
   * 开启时：仅绑定画线事件（双击进入画线态、左键单击落点、esc 结束）。
   * 「禁用左键旋转」推迟到双击进入画线态时才生效（用户最终确认的方案）：
   * 标注开关打开、双击之前，左键仍用于旋转视角；双击后左键仅落点。
   * 关闭时：恢复左键旋转、解绑事件、清空所有标注线。
   */
  setAnnotationMode(enabled: boolean): void {
    if (this.annotationEnabled === enabled) return
    this.annotationEnabled = enabled

    if (enabled) {
      this.renderer.domElement.addEventListener('dblclick', this.handleAnnotationDblClick)
      this.renderer.domElement.addEventListener('click', this.handleAnnotationClick)
      window.addEventListener('keydown', this.handleAnnotationKeydown)
      this.renderer.domElement.style.cursor = 'crosshair'
    } else {
      this.exitDrawingMode()
      this.renderer.domElement.removeEventListener('dblclick', this.handleAnnotationDblClick)
      this.renderer.domElement.removeEventListener('click', this.handleAnnotationClick)
      window.removeEventListener('keydown', this.handleAnnotationKeydown)
      this.renderer.domElement.style.cursor = ''
      this.clearAnnotations()
    }
  }

  /** 进入画线态：禁用左键旋转（右键平移 / 中键滚轮缩放保持不变） */
  private enterDrawingMode(): void {
    this.isDrawing = true
    this.savedLeftMouseButton = this.controls.mouseButtons.LEFT
    // 左键禁用旋转（null → OrbitControls onMouseDown 落入 default，state=NONE）
    this.controls.mouseButtons.LEFT = null
  }

  /** 退出画线态：恢复左键旋转 */
  private exitDrawingMode(): void {
    if (!this.isDrawing) return
    this.isDrawing = false
    this.controls.mouseButtons.LEFT = this.savedLeftMouseButton
  }

  /** 清空所有标注线（正在画的 + 已完成的），并退出画线态 */
  clearAnnotations(): void {
    this.exitDrawingMode()
    this.clearSelection()
    this.currentLinePoints = []
    if (this.currentLineObject) {
      this.disposeLineGroup(this.currentLineObject)
      this.currentLineObject = null
    }
    for (const line of this.completedLineObjects) {
      this.disposeLineGroup(line)
    }
    this.completedLineObjects = []
    this.completedLinePoints = []
    this.requestRender()
  }

  /** 标注线完成（esc）：>= 2 点则固化为完成线并回调；否则丢弃 */
  private finishCurrentLine(): void {
    if (!this.isDrawing) return
    this.exitDrawingMode()

    if (this.currentLineObject && this.currentLinePoints.length >= 2) {
      this.completedLineObjects.push(this.currentLineObject)
      this.completedLinePoints.push(this.currentLinePoints.map((p) => p.clone()))
      this.currentLineObject = null
      const points = this.currentLinePoints.map(
        (p): AnnotationPoint => ({ x: p.x, y: p.y, z: p.z }),
      )
      this.currentLinePoints = []
      this.annotationLineCallback?.(points)
    } else {
      // 不足 2 点视为无效，丢弃
      if (this.currentLineObject) {
        this.disposeLineGroup(this.currentLineObject)
        this.currentLineObject = null
      }
      this.currentLinePoints = []
    }
    this.requestRender()
  }

  /** 左键单击：画线态下 raycast 命中点云表面则落点；非画线态下点击选中/取消选中已画线 */
  private handleAnnotationClick = (event: MouseEvent): void => {
    if (!this.annotationEnabled || event.button !== 0) return

    if (this.isDrawing) {
      const hit = this.pickPoint(event.clientX, event.clientY)
      if (!hit) return
      this.currentLinePoints.push(hit)
      this.updateCurrentLineObject()
      this.requestRender()
      return
    }

    this.selectLineAt(event.clientX, event.clientY)
  }

  /** 双击：进入画线态，并立即在双击位置落第一个点 */
  private handleAnnotationDblClick = (event: MouseEvent): void => {
    if (!this.annotationEnabled) return
    // 若仍在画线（未按期 esc 结束）先结束上一条，再进入新一条
    if (this.isDrawing) this.finishCurrentLine()
    this.clearSelection()
    this.currentLinePoints = []
    this.currentLineObject = null
    this.enterDrawingMode()
    // 双击即落第一个点（双击的两次 click 发生在进入画线态之前，不会重复落点）
    const hit = this.pickPoint(event.clientX, event.clientY)
    if (hit) {
      this.currentLinePoints.push(hit)
      this.updateCurrentLineObject()
      this.requestRender()
    }
  }

  /** esc：结束当前折线；Delete/Backspace：删除选中的已画线；方向键：平移选中的线 */
  private handleAnnotationKeydown = (event: KeyboardEvent): void => {
    if (!this.annotationEnabled) return
    if (event.key === 'Escape') {
      this.finishCurrentLine()
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      this.deleteSelectedLine()
      return
    }
    // 方向键：平移选中的已画线（车辆坐标系：↑↓=Z 高度，←→=Y 车辆左右）
    switch (event.key) {
      case 'ArrowUp':
        if (this.moveSelectedLine(0, 0, ANNOTATION_MOVE_STEP)) event.preventDefault()
        break
      case 'ArrowDown':
        if (this.moveSelectedLine(0, 0, -ANNOTATION_MOVE_STEP)) event.preventDefault()
        break
      case 'ArrowLeft':
        if (this.moveSelectedLine(0, ANNOTATION_MOVE_STEP, 0)) event.preventDefault()
        break
      case 'ArrowRight':
        if (this.moveSelectedLine(0, -ANNOTATION_MOVE_STEP, 0)) event.preventDefault()
        break
      default:
        break
    }
  }

  /** 通过射线拾取点云表面最近点（车辆坐标系），未命中返回 null */
  private pickPoint(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.camera)
    this.raycaster.params.Points.threshold = ANNOTATION_PICK_THRESHOLD

    const candidates: THREE.Object3D[] = []
    this.pointsGroup.children.forEach((child) => {
      if (child instanceof THREE.Points) candidates.push(child)
    })
    if (candidates.length === 0) return null

    const hits = this.raycaster.intersectObjects(candidates, false)
    if (hits.length === 0) return null
    return hits[0].point.clone()
  }

  /** 用 currentLinePoints 重建当前折线的「粗管」几何（圆柱段 + 顶点球） */
  private updateCurrentLineObject(): void {
    const pts = this.currentLinePoints
    if (pts.length === 0) return
    if (!this.currentLineObject) {
      this.currentLineObject = new THREE.Group()
      this.annotateGroup.add(this.currentLineObject)
    }
    this.clearLineChildren(this.currentLineObject)

    const up = new THREE.Vector3(0, 1, 0)
    // 顶点球：让折线拐点连续且醒目
    for (const p of pts) {
      const sphere = new THREE.Mesh(this.annotationSphereGeometry, this.annotationMaterial)
      sphere.scale.setScalar(ANNOTATION_LINE_RADIUS)
      sphere.position.copy(p)
      this.currentLineObject.add(sphere)
    }
    // 段圆柱：每两个相邻点之间一个粗管
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]
      const b = pts[i]
      const dir = b.clone().sub(a)
      const length = dir.length()
      if (length < 1e-6) continue
      const mid = a.clone().add(b).multiplyScalar(0.5)
      const cyl = new THREE.Mesh(this.annotationCylinderGeometry, this.annotationMaterial)
      cyl.scale.set(ANNOTATION_LINE_RADIUS, length, ANNOTATION_LINE_RADIUS)
      cyl.position.copy(mid)
      cyl.quaternion.setFromUnitVectors(up, dir.normalize())
      this.currentLineObject.add(cyl)
    }
  }

  /** 清空一条标注折线的子对象（不移除 group 本身），用于重建当前折线 */
  private clearLineChildren(group: THREE.Group): void {
    for (const child of [...group.children]) {
      group.remove(child)
    }
  }

  /** 释放一条标注折线（group）：从场景移除并清理子 Mesh（几何为共享，统一在 dispose 释放） */
  private disposeLineGroup(group: THREE.Group): void {
    this.annotateGroup.remove(group)
    for (const child of [...group.children]) {
      group.remove(child)
    }
  }

  /** 点击拾取已画线：命中则选中，未命中则取消选中 */
  private selectLineAt(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.camera)

    const meshes: THREE.Object3D[] = []
    const lineIndexByMesh = new Map<THREE.Object3D, number>()
    this.completedLineObjects.forEach((group, index) => {
      group.children.forEach((child) => {
        meshes.push(child)
        lineIndexByMesh.set(child, index)
      })
    })

    if (meshes.length === 0) {
      this.clearSelection()
      return
    }

    const hits = this.raycaster.intersectObjects(meshes, false)
    if (hits.length === 0) {
      this.clearSelection()
      return
    }

    const index = lineIndexByMesh.get(hits[0].object)
    if (index === undefined) return
    this.selectLine(index)
  }

  /** 选中某条已画线（黄色高亮） */
  private selectLine(index: number): void {
    this.clearSelection()
    const group = this.completedLineObjects[index]
    if (!group) return
    this.selectedLineObject = group
    group.children.forEach((child) => {
      if (child instanceof THREE.Mesh) child.material = this.annotationSelectedMaterial
    })
    this.requestRender()
  }

  /** 取消选中（恢复品红原色） */
  private clearSelection(): void {
    if (!this.selectedLineObject) return
    this.selectedLineObject.children.forEach((child) => {
      if (child instanceof THREE.Mesh) child.material = this.annotationMaterial
    })
    this.selectedLineObject = null
    this.requestRender()
  }

  /** 删除当前选中的已画线（画线态下不生效） */
  private deleteSelectedLine(): void {
    if (this.isDrawing) return
    const group = this.selectedLineObject
    if (!group) return
    const index = this.completedLineObjects.indexOf(group)
    if (index === -1) return
    this.disposeLineGroup(group)
    this.completedLineObjects.splice(index, 1)
    this.completedLinePoints.splice(index, 1)
    this.selectedLineObject = null
    this.requestRender()
    this.annotationLineRemoveCallback?.(index)
  }

  /** 平移选中的已画线（车辆坐标系：dx/dy/dz），成功后同步投影；返回是否真正移动 */
  private moveSelectedLine(dx: number, dy: number, dz: number): boolean {
    if (this.isDrawing) return false
    const group = this.selectedLineObject
    if (!group) return false
    const index = this.completedLineObjects.indexOf(group)
    if (index === -1) return false

    const delta = new THREE.Vector3(dx, dy, dz)
    // 整体平移线内所有子 Mesh（顶点球 + 圆柱段），保持折线几何不变
    group.children.forEach((child) => {
      if (child instanceof THREE.Mesh) child.position.add(delta)
    })

    const points = this.completedLinePoints[index]
    if (!points) return false
    for (const p of points) p.add(delta)

    this.requestRender()
    this.annotationLineMoveCallback?.(
      index,
      points.map((p): AnnotationPoint => ({ x: p.x, y: p.y, z: p.z })),
    )
    return true
  }

  // ===== 标注扩展点（后续实现，现在为空） =====
  addObject(_obj: THREE.Object3D): void {
    // TODO: 后续实现 3D Box 添加逻辑
  }
  removeObject(_obj: THREE.Object3D): void {
    // TODO: 后续实现 3D Box 删除逻辑
  }
  selectObject(_obj?: THREE.Object3D): void {
    // TODO: 后续实现选择逻辑
  }

  // ===== 内部方法 =====

  private render(): void {
    if (this.disposed) return
    this.controls.update()
    this.renderer.render(this.scene, this.camera)
  }

  /** 分隔条拖拽 resize 抑制（opt-in 默认关，不影响其他视图）：暂停期容器 resize 不重建
   *  drawing buffer；恢复时强制 resize 一次（覆盖松手尺寸无变化致 RO 不触发） */
  setResizePaused(paused: boolean): void {
    if (this.resizePaused === paused) return
    this.resizePaused = paused
    if (!paused) this.resize()
  }

  private resize(): void {
    if (this.disposed) return
    const { clientWidth: w, clientHeight: h } = this.container
    if (w === 0 || h === 0) return
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
    this.requestRender()
  }

  /** 销毁引擎，释放 WebGL 资源 */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    // 若标注模式仍开启，解绑事件 + 恢复左键 + 释放标注线
    if (this.annotationEnabled) this.setAnnotationMode(false)
    cancelAnimationFrame(this.renderTimer)
    this.resizeObserver?.disconnect()
    this.controls.dispose()
    this.points.geometry.dispose()
    this.material.dispose()
    this.annotationMaterial.dispose()
    this.annotationSelectedMaterial.dispose()
    this.annotationCylinderGeometry.dispose()
    this.annotationSphereGeometry.dispose()
    this.renderer.dispose()
    // D1-A（设计 v16/M3-5）：dispose 仅释放 GL 对象不归还 context，补 forceContextLoss 真归还，
    // 保 context 预算普通≤1/GT=2、往返不累积
    this.renderer.forceContextLoss()
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement)
    }
  }
}

export default PointCloudEngine
