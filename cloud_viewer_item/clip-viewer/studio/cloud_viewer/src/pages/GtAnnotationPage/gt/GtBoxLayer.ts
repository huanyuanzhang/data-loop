/**
 * GtBoxLayer —— GT 3D 框渲染层（设计 §5 / M2-1~M2-4）
 *
 * <p>共享单位立方体（±0.5）棱边/面/拾取几何（全局单例，所有权归主引擎 D4）；
 * 每框 Group：scale=lwh / position=xyz / rotation=Euler(roll,pitch,yaw,'ZYX')
 * （设计 §1.4：R=Rz(yaw)·Ry(pitch)·Rx(roll)）。每框附朝向箭头（杆 + V 头沿局部 +x，
 * 无垂直 V；平贴顶面（局部 +z 面，即地面对立面；坡道随框倾斜天然贴面），
 * 杆全长抵前/后两边、V 尖端抵前缘中点、两尾张开到左/右侧边中点，撑满整个顶面
 * （长 = 框长 l、宽 = 框宽 w，随框缩放）并微抬防共面闪烁；主视图箭头用 Line2 粗线
 * （LineSegments2 + 固定荧光黄绿 #CCFF00、屏幕恒 2px，与类别色解耦；resolution 由
 * LineSegments2.onBeforeRender 自动同步视口）；三视图保留原展示（前脸定长 + 垂直 V，
 * 独立几何 + 类别色三态）；棱边/面类别色复用三态材质，显隐随 showBoxes）。
 *
 * <p>增量更新：按 tracking id diff（照抄 EmObstaclesLayer.updateFrame 范式）——
 * 新增建 Group、消失移除并释放标签、存续仅改 transform + 重算拾取补偿。
 *
 * <p>拾取（设计 v13/H2）：不可见 pick Mesh 复用共享单位几何，局部 scale 逐轴补偿
 * {@link computePickScale} → 世界拾取尺寸 = lwh+0.3（绝对外扩 0.15m/边，不随框等比缩放）。
 * 棱边/标签 raycast 置空（防 Line threshold 误选）；射线命中后沿 parent 链找 userData.gtId。
 *
 * <p>标签：Sprite「#id 类别原始值」，世界高恒 1m、宽随文本宽高比自适应（局部 scale=(W/l,H/w,1)，
 * three sprite shader 取 modelMatrix 列长度 → 旋转不变）；纹理按文本缓存 + 引用计数，
 * 零引用保留复用、缓存 >30 驱逐零引用项（设计 §8 预算 ≤30 纹理）。
 * 默认不建标签（showLabels=false），宿主显式开启；node 单测无 canvas 走此路径。
 *
 * <p>dispose 只释放逐框 Group + 标签纹理；共享几何/材质由宿主卸载时调
 * {@link disposeSharedResources}（D4）。
 *
 * @module pages/GtAnnotationPage/gt/GtBoxLayer
 */

import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'

import { gtClassColor } from './gtColors'
import type { GtObject } from './gtTypes'

/** 拾取总外扩（米）= 0.15m/边 × 2（设计 v13 绝对边距） */
const PICK_EXPAND = 0.3
/** hover 棱边提亮（向白色 lerp 比例） */
const HOVER_LERP = 0.35
/** 选中棱边/面提亮（向白色 lerp 比例） */
const SELECT_LERP = 0.6
/** 常态面透明度 */
const FACE_OPACITY = 0.15
/** 选中面透明度 */
const SELECT_FACE_OPACITY = 0.35
/** 标签世界高（米） */
const LABEL_WORLD_H = 1
/** 标签纹理最小宽（px；短文本保持 4:1 宽高比 = 世界宽 4m） */
const LABEL_TEX_MIN_W = 256
/** 标签纹理高（px） */
const LABEL_TEX_H = 64
/** 标签纹理左右留白（px，覆盖描边外扩） */
const LABEL_TEX_PAD = 8
/** 标签中心距框顶面间隙（米） */
const LABEL_GAP = 0.3
/** 标签距离剔除阈值（米） */
const LABEL_MAX_DIST = 150
/** 标签屏幕投影高度剔除阈值（像素） */
const LABEL_MIN_PX = 10
/** 标签纹理缓存上限（设计 §8） */
const LABEL_CACHE_MAX = 30
/** 三视图朝向箭头几何基准定长（米；几何沿 +x 尖端在 1.5 处；导出供三视图 fit 并入尖端；
 * 主视图顶面用独立单位 V 几何，不依赖此定长） */
export const GT_ARROW_LENGTH = 1.5
/** 箭头杆长（米） */
const ARROW_SHAFT_LENGTH = 1.1
/** 箭头头半宽（米；三视图原展示水平 V + 垂直 V） */
const ARROW_HEAD_HALF_WIDTH = 0.15
/** 箭头贴顶面上抬量（米；防与顶面棱边/半透明面共面闪烁） */
const ARROW_FACE_LIFT = 0.02
/** 主视图箭头固定醒目色（荧光黄绿；与全部类别色区分，不随三态/类别变化） */
const ARROW_COLOR = 0xccff00
/** 主视图箭头线宽（CSS 像素；Line2 屏幕恒定粗细） */
const ARROW_LINE_WIDTH = 2

/**
 * 拾取局部补偿 scale：世界拾取尺寸 = lwh × pickScale = lwh + 0.3（绝对外扩 0.15m/边）。
 * l/w/h > 0 由 GT 数据边界校验保证。
 */
export function computePickScale(
  lwh: readonly [number, number, number],
): [number, number, number] {
  const [l, w, h] = lwh
  return [(l + PICK_EXPAND) / l, (w + PICK_EXPAND) / w, (h + PICK_EXPAND) / h]
}

/** 单位立方体（±0.5）12 棱边几何（24 顶点；照抄 GtTempMainView buildUnitEdgeGeometry） */
function buildUnitEdgeGeometry(): THREE.BufferGeometry {
  const c: Array<[number, number, number]> = [
    [-0.5, -0.5, -0.5],
    [0.5, -0.5, -0.5],
    [0.5, 0.5, -0.5],
    [-0.5, 0.5, -0.5],
    [-0.5, -0.5, 0.5],
    [0.5, -0.5, 0.5],
    [0.5, 0.5, 0.5],
    [-0.5, 0.5, 0.5],
  ]
  const edges: Array<[number, number]> = [
    [0, 1], [1, 2], [2, 3], [3, 0], // 底面
    [4, 5], [5, 6], [6, 7], [7, 4], // 顶面
    [0, 4], [1, 5], [2, 6], [3, 7], // 立柱
  ]
  const positions = new Float32Array(edges.length * 6)
  edges.forEach(([a, b], i) => {
    positions.set(c[a], i * 6)
    positions.set(c[b], i * 6 + 3)
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  return geo
}

/** 米制朝向箭头几何（沿 +x：杆 + 水平 V 头；withVerticalHead 追加垂直 V）。
 * 仅供三视图保留原展示（前脸定长 + 垂直 V）；主视图顶面用
 * {@link buildTopFaceArrowGeometry} 单位箭头（杆 + V 头） */
function buildArrowGeometry(withVerticalHead: boolean): THREE.BufferGeometry {
  const shaft = ARROW_SHAFT_LENGTH
  const tip = GT_ARROW_LENGTH
  const hw = ARROW_HEAD_HALF_WIDTH
  const segments: Array<[number, number, number, number, number, number]> = [
    [0, 0, 0, shaft, 0, 0], // 杆
    [shaft, hw, 0, tip, 0, 0], // 水平 V 上
    [shaft, -hw, 0, tip, 0, 0], // 水平 V 下
  ]
  if (withVerticalHead) {
    segments.push(
      [shaft, 0, hw, tip, 0, 0], // 垂直 V 上
      [shaft, 0, -hw, tip, 0, 0], // 垂直 V 下
    )
  }
  const positions = new Float32Array(segments.length * 6)
  segments.forEach((s, i) => positions.set(s, i * 6))
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  return geo
}

/** 主视图顶面朝向箭头：单位杆 + V 头（无垂直 V），3 段（Line2 实例化几何）
 * 杆 (-0.5,0,0)→(0.5,0,0) 全长抵前/后两边；V 尖端 (0.5,0,0) 抵前缘中点、
 * 两尾 (0,±0.5,0) 在左/右侧边中点；由 Group scale=(l,w,h) 自然拉伸（长 = l、宽 = w） */
function buildTopFaceArrowGeometry(): LineSegmentsGeometry {
  const segments: Array<[number, number, number, number, number, number]> = [
    [-0.5, 0, 0, 0.5, 0, 0], // 杆（中心轴线，全长）
    [0.5, 0, 0, 0, 0.5, 0], // V 左翼：尖端 → 左侧边中点
    [0.5, 0, 0, 0, -0.5, 0], // V 右翼：尖端 → 右侧边中点
  ]
  const positions = new Float32Array(segments.length * 6)
  segments.forEach((s, i) => positions.set(s, i * 6))
  const geo = new LineSegmentsGeometry()
  geo.setPositions(positions)
  return geo
}

/** 单状态材质对（棱边 + 面） */
interface StateMaterials {
  edge: THREE.LineBasicMaterial
  face: THREE.MeshBasicMaterial
}

/** 单类别三态材质（normal / hover / selected） */
interface ColorMaterials {
  normal: StateMaterials
  hover: StateMaterials
  selected: StateMaterials
}

/** 标签纹理缓存项（引用计数；零引用保留复用，超限驱逐） */
interface LabelCacheEntry {
  mat: THREE.SpriteMaterial
  refs: number
}

export class GtBoxLayer {
  private readonly parent: THREE.Group
  /** 共享单位棱边几何（±0.5） */
  private readonly edgeGeometry: THREE.BufferGeometry
  /** 共享主视图顶面单位朝向箭头几何（杆 + V 头，撑满整个顶面；Line2 实例化几何） */
  private readonly arrowGeometry: LineSegmentsGeometry
  /** 共享主视图箭头固定色粗线材质（荧光黄绿、屏幕恒 2px；与类别三态解耦） */
  private readonly arrowMaterial: LineMaterial
  /** 共享三视图朝向箭头几何（带垂直 V 原展示，所有权 D4） */
  private readonly viewArrowGeometry: THREE.BufferGeometry
  /** 共享单位面几何（BoxGeometry(1,1,1)，面 + 拾取复用） */
  private readonly faceGeometry: THREE.BoxGeometry
  /** 共享拾取材质（全透明，仅参与射线求交） */
  private readonly pickMaterial: THREE.MeshBasicMaterial
  /** 类别色 → 三态材质缓存 */
  private readonly matCache = new Map<string, ColorMaterials>()
  /** tracking id → 框 Group（增量 diff） */
  private readonly boxes = new Map<string, THREE.Group>()
  /** 标签文本 → 纹理缓存（引用计数） */
  private readonly labelCache = new Map<string, LabelCacheEntry>()
  /** 标签显隐（默认关：宿主显式开启；node 单测无 canvas 安全） */
  private showLabels = false
  private selectedId: string | null = null
  private hoverId: string | null = null
  /** cullLabels 复用临时向量（避免每帧分配） */
  private readonly tmpVec = new THREE.Vector3()

  constructor(parent: THREE.Group) {
    this.parent = parent
    this.edgeGeometry = buildUnitEdgeGeometry()
    this.arrowGeometry = buildTopFaceArrowGeometry()
    this.arrowMaterial = new LineMaterial({ color: ARROW_COLOR, worldUnits: false })
    // @types/three 未声明 linewidth，经 uniform 设置（CSS 像素，屏幕恒定粗细）
    this.arrowMaterial.uniforms.linewidth.value = ARROW_LINE_WIDTH
    this.viewArrowGeometry = buildArrowGeometry(true)
    this.faceGeometry = new THREE.BoxGeometry(1, 1, 1)
    this.pickMaterial = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  }

  /**
   * 按 tracking id 增量更新（照抄 EmObstaclesLayer.updateFrame 范式）：
   * 消失移除 + 释放标签、新增创建、存续仅改 transform + 重算拾取补偿。
   */
  updateFrame(objects: ReadonlyArray<GtObject>): void {
    const currentIds = new Set(objects.map((o) => o.tracking_info.id))
    for (const [id, group] of this.boxes) {
      if (!currentIds.has(id)) {
        this.parent.remove(group)
        this.detachLabel(group)
        this.boxes.delete(id)
      }
    }
    for (const obj of objects) {
      const id = obj.tracking_info.id
      let group = this.boxes.get(id)
      if (!group) {
        group = this.createBox(obj)
        this.boxes.set(id, group)
        this.parent.add(group)
      } else {
        this.applyTransform(group, obj)
      }
    }
  }

  /** 标签显隐（开启时为存续框补建 Sprite，关闭时移除并释放纹理引用） */
  setShowLabels(visible: boolean): void {
    if (visible === this.showLabels) return
    this.showLabels = visible
    for (const group of this.boxes.values()) {
      if (visible) this.attachLabel(group)
      else this.detachLabel(group)
    }
  }

  /** 选中态（高亮材质；selected 优先于 hover） */
  setSelected(id: string | null): void {
    if (id === this.selectedId) return
    const prev = this.selectedId
    this.selectedId = id
    if (prev) this.applyState(prev)
    if (id) this.applyState(id)
  }

  /** hover 态（棱边提亮） */
  setHover(id: string | null): void {
    if (id === this.hoverId) return
    const prev = this.hoverId
    this.hoverId = id
    if (prev) this.applyState(prev)
    if (id) this.applyState(id)
  }

  /**
   * 3D 拾取（照抄 EmObstaclesLayer.pick 射线遍历/parent 链段）：
   * 命中按射线距离升序，首个带 userData.gtId 的命中即最近框；空击返回 null。
   * 框整体隐藏时不拾取。
   */
  pick(raycaster: THREE.Raycaster): string | null {
    if (!this.parent.visible) return null
    const hits = raycaster.intersectObjects(this.parent.children, true)
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object
      while (node) {
        const id = node.userData.gtId
        if (typeof id === 'string') return id
        node = node.parent
      }
    }
    return null
  }

  /** 取框 Group（宿主计算选中框 matrixWorld 逆矩阵供点云染色 uniform） */
  getGroup(id: string): THREE.Group | undefined {
    return this.boxes.get(id)
  }

  /** 三视图朝向箭头几何（带垂直 V 原展示；包装不持有资源，D4） */
  getViewArrowGeometry(): THREE.BufferGeometry {
    return this.viewArrowGeometry
  }

  /**
   * 标签距离/屏幕尺寸剔除：距相机 >150m 或投影高 <10px 隐藏。
   * 投影高 = 世界高 / (2·dist·tan(fov/2)) × 视口像素高。
   */
  cullLabels(camera: THREE.PerspectiveCamera, viewportH: number): void {
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
    for (const group of this.boxes.values()) {
      const sprite = group.getObjectByName('label') as THREE.Sprite | undefined
      if (!sprite) continue
      group.getWorldPosition(this.tmpVec)
      const dist = camera.position.distanceTo(this.tmpVec)
      if (dist > LABEL_MAX_DIST) {
        sprite.visible = false
        continue
      }
      const pxHeight = (LABEL_WORLD_H / (2 * dist * tanHalfFov)) * viewportH
      sprite.visible = pxHeight >= LABEL_MIN_PX
    }
  }

  /** 释放逐框 Group + 全部标签纹理（不释放共享几何/材质，D4） */
  dispose(): void {
    for (const group of this.boxes.values()) {
      this.parent.remove(group)
      this.detachLabel(group)
    }
    this.boxes.clear()
    for (const entry of this.labelCache.values()) {
      entry.mat.map?.dispose()
      entry.mat.dispose()
    }
    this.labelCache.clear()
    this.selectedId = null
    this.hoverId = null
  }

  /** 释放共享几何/材质（宿主 GtMainView 卸载时调，所有权归主引擎 D4） */
  disposeSharedResources(): void {
    this.edgeGeometry.dispose()
    this.arrowGeometry.dispose()
    this.arrowMaterial.dispose()
    this.viewArrowGeometry.dispose()
    this.faceGeometry.dispose()
    this.pickMaterial.dispose()
    const disposed = new Set<THREE.Material>()
    for (const m of this.matCache.values()) {
      for (const state of [m.normal, m.hover, m.selected]) {
        for (const mat of [state.edge, state.face]) {
          if (!disposed.has(mat)) {
            mat.dispose()
            disposed.add(mat)
          }
        }
      }
    }
    this.matCache.clear()
  }

  // ===== 内部 =====

  /** 创建框 Group（棱边 + 面 + 拾取盒 + 可选标签） */
  private createBox(obj: GtObject): THREE.Group {
    const id = obj.tracking_info.id
    const color = gtClassColor(obj.class_name)
    const group = new THREE.Group()
    // 拾取标记：射线命中子 mesh 后沿 parent 链向上查找该 id
    group.userData.gtId = id
    group.userData.gtColor = color
    group.userData.labelText = `${id} ${obj.class_name}`

    const mats = this.getMaterials(color)
    const edges = new THREE.LineSegments(this.edgeGeometry, mats.normal.edge)
    edges.name = 'edges'
    // Line raycast 带 threshold（世界米），会远距离误选 → 置空，拾取只走 pick Mesh
    edges.raycast = () => {}
    const face = new THREE.Mesh(this.faceGeometry, mats.normal.face)
    face.name = 'face'
    const pick = new THREE.Mesh(this.faceGeometry, this.pickMaterial)
    pick.name = 'pick'
    const arrow = new LineSegments2(this.arrowGeometry, this.arrowMaterial)
    arrow.name = 'arrow'
    arrow.raycast = () => {}
    // 顶面中心锚点 + 上抬由 applyTransform 设（单位杆 + V 撑满整个顶面）
    group.add(edges, face, pick, arrow)

    this.applyTransform(group, obj)
    if (this.showLabels) this.attachLabel(group)
    this.applyState(id)
    return group
  }

  /** 位姿更新（存续框）：position/rotation/scale + 拾取补偿重算 + 标签布局重算 */
  private applyTransform(group: THREE.Group, obj: GtObject): void {
    const box = obj.objects_3d[0].box
    const [x, y, z] = box.xyz_m
    const [l, w, h] = box.lwh_m
    const [yaw, pitch, roll] = box.ypr_deg
    group.position.set(x, y, z)
    // 设计 §1.4：R = Rz(yaw)·Ry(pitch)·Rx(roll) → Euler(roll, pitch, yaw, 'ZYX')
    group.rotation.set(
      THREE.MathUtils.degToRad(roll),
      THREE.MathUtils.degToRad(pitch),
      THREE.MathUtils.degToRad(yaw),
      'ZYX',
    )
    group.scale.set(l, w, h)

    const pick = group.getObjectByName('pick') as THREE.Mesh
    const [sx, sy, sz] = computePickScale(box.lwh_m)
    pick.scale.set(sx, sy, sz)

    const arrow = group.getObjectByName('arrow') as LineSegments2
    // 单位杆 + V 撑满整个顶面：杆全长抵前/后两边、V 尖端抵前缘中点、两尾在侧边中点，
    // Group scale=(l,w,h) 自然拉伸（长 = l、宽 = w）；锚点顶面中心、沿 +z 微抬防共面闪烁
    arrow.scale.set(1, 1, 1)
    arrow.position.set(0, 0, 0.5 + ARROW_FACE_LIFT / h)

    const sprite = group.getObjectByName('label') as THREE.Sprite | undefined
    if (sprite) this.layoutLabel(group, sprite)
  }

  /** 按当前 selected/hover 态应用材质（selected 优先） */
  private applyState(id: string): void {
    const group = this.boxes.get(id)
    if (!group) return
    const mats = this.getMaterials(group.userData.gtColor as string)
    const state =
      id === this.selectedId ? mats.selected : id === this.hoverId ? mats.hover : mats.normal
    const edges = group.getObjectByName('edges') as THREE.LineSegments
    edges.material = state.edge
    const face = group.getObjectByName('face') as THREE.Mesh
    face.material = state.face
    // 箭头固定醒目色粗线材质，不随三态切换（与棱边/面解耦）
  }

  /** 类别三态材质（按色缓存；hover 仅提亮棱边，面复用常态） */
  private getMaterials(color: string): ColorMaterials {
    let m = this.matCache.get(color)
    if (!m) {
      const base = new THREE.Color(color)
      const white = new THREE.Color(0xffffff)
      const hoverColor = base.clone().lerp(white, HOVER_LERP)
      const selectColor = base.clone().lerp(white, SELECT_LERP)
      const normalFace = new THREE.MeshBasicMaterial({
        color: base,
        transparent: true,
        opacity: FACE_OPACITY,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      m = {
        normal: { edge: new THREE.LineBasicMaterial({ color: base }), face: normalFace },
        hover: { edge: new THREE.LineBasicMaterial({ color: hoverColor }), face: normalFace },
        selected: {
          edge: new THREE.LineBasicMaterial({ color: selectColor }),
          face: new THREE.MeshBasicMaterial({
            color: selectColor,
            transparent: true,
            opacity: SELECT_FACE_OPACITY,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        },
      }
      this.matCache.set(color, m)
    }
    return m
  }

  /** 挂标签 Sprite（纹理按文本缓存 acquire） */
  private attachLabel(group: THREE.Group): void {
    const text = group.userData.labelText as string
    const color = group.userData.gtColor as string
    const mat = this.acquireLabelMaterial(text, color)
    const sprite = new THREE.Sprite(mat)
    sprite.name = 'label'
    sprite.raycast = () => {}
    // 世界宽 = 世界高 × 纹理宽高比（短文本 4:1 即 4m，长文本等比加宽防拉伸）
    const img = mat.map?.image as HTMLCanvasElement | undefined
    sprite.userData.labelAspect = img ? img.width / img.height : LABEL_TEX_MIN_W / LABEL_TEX_H
    group.add(sprite)
    this.layoutLabel(group, sprite)
  }

  /** 摘标签 Sprite（纹理引用 release，缓存保留复用） */
  private detachLabel(group: THREE.Group): void {
    const sprite = group.getObjectByName('label') as THREE.Sprite | undefined
    if (!sprite) return
    group.remove(sprite)
    const entry = this.labelCache.get(group.userData.labelText as string)
    if (entry) entry.refs = Math.max(0, entry.refs - 1)
  }

  /**
   * 标签局部布局：世界高恒 H、宽 = H × 纹理宽高比（局部 scale=(W/l,H/w,1)，sprite shader 取
   * modelMatrix 列长度 → 旋转不变）；中心位于框顶面上方 LABEL_GAP 米。
   */
  private layoutLabel(group: THREE.Group, sprite: THREE.Sprite): void {
    const l = group.scale.x
    const w = group.scale.y
    const h = group.scale.z
    const aspect = (sprite.userData.labelAspect as number | undefined) ?? LABEL_TEX_MIN_W / LABEL_TEX_H
    sprite.scale.set((LABEL_WORLD_H * aspect) / l, LABEL_WORLD_H / w, 1)
    sprite.position.set(0, 0, 0.5 + LABEL_GAP / h)
  }

  /** 标签纹理 acquire（类别色小圆点替代「#」+ 白字黑描边，深底可读；范式 AnnotationCanvas makeLabelSprite） */
  private acquireLabelMaterial(text: string, color: string): THREE.SpriteMaterial {
    let entry = this.labelCache.get(text)
    if (!entry) {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d')!
      ctx.font = 'bold 40px sans-serif'
      // 类别色小圆点替代「#」前缀：点直径 24 + 间距 12，文本紧随其后
      const dotR = 12
      const dotSpace = dotR * 2 + 12
      const textW = Math.ceil(ctx.measureText(text).width)
      const contentW = dotSpace + textW
      // 原始类别名（freight_hauler 等）比中文长：宽按实测自适应，防固定 256px 裁切
      canvas.width = Math.max(LABEL_TEX_MIN_W, contentW + LABEL_TEX_PAD * 2)
      canvas.height = LABEL_TEX_H
      // canvas.width 赋值会重置 ctx 状态，字体须重设
      ctx.font = 'bold 40px sans-serif'
      ctx.textBaseline = 'middle'
      // 圆点+文本整体居中（短文本触底 MIN_W 时两侧留白对称）
      const offsetX = (canvas.width - contentW) / 2
      const cy = LABEL_TEX_H / 2
      // 小圆点：类别色实心 + 黑描边（任何背景可读，与框棱边/面板/目录圆点同色）
      ctx.beginPath()
      ctx.arc(offsetX + dotR, cy, dotR, 0, Math.PI * 2)
      ctx.lineWidth = 4
      ctx.strokeStyle = 'rgba(0,0,0,0.85)'
      ctx.stroke()
      ctx.fillStyle = color
      ctx.fill()
      // 文本：白字黑描边，左对齐紧随圆点
      ctx.textAlign = 'left'
      ctx.lineWidth = 6
      ctx.strokeStyle = 'rgba(0,0,0,0.85)'
      ctx.strokeText(text, offsetX + dotSpace, cy)
      ctx.fillStyle = '#ffffff'
      ctx.fillText(text, offsetX + dotSpace, cy)
      const texture = new THREE.CanvasTexture(canvas)
      texture.colorSpace = THREE.SRGBColorSpace
      entry = {
        mat: new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }),
        refs: 0,
      }
      this.labelCache.set(text, entry)
      this.evictLabelCache()
    }
    entry.refs += 1
    return entry.mat
  }

  /** 缓存超限驱逐零引用项（在用纹理不驱逐；全 clip 63 唯一 id 峰值可控） */
  private evictLabelCache(): void {
    if (this.labelCache.size <= LABEL_CACHE_MAX) return
    for (const [text, entry] of this.labelCache) {
      if (this.labelCache.size <= LABEL_CACHE_MAX) break
      if (entry.refs === 0) {
        entry.mat.map?.dispose()
        entry.mat.dispose()
        this.labelCache.delete(text)
      }
    }
  }
}