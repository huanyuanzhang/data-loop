/**
 * EM 障碍物 Layer
 *
 * <p>从 {@code /perception/em/obstacles} 读取每帧的 {@link EmObstacle[]}，
 * 渲染立体框 + heading 朝向箭头 + 速度箭头 + 类型标签（上行 id / 下行「{sub_type}-{名称}」）。
 *
 * <h3>渲染内容（每障碍物 3 类子元素）</h3>
 * <ul>
 *   <li>立体框 box：BoxGeometry + EdgesGeometry，按 type 上色（fill alpha=0.2, edge alpha=1）</li>
 *   <li>朝向箭头 heading：白色 alpha=0.95，圆柱体 shaft + 圆锥 head，沿 +x 方向</li>
 *   <li>速度箭头 velocity：速度渐变颜色（蓝→红）+ alpha=0.96，从车头前缘沿速度方向伸出；
 *       speed ≤ 0.1 m/s 不渲染（照抄 lichtblick pushVelocityArrowFromFront）</li>
 * </ul>
 *
 * <p>注：polygon_point 底部轮廓线曾实现过（方案 C1，橙色 LineLoop 贴地），
 * 2026-11-09 用户反馈与盒子底部重叠干扰视觉，已移除。
 *
 * <h3>箭头构造</h3>
 * <p>完全对齐 lichtblick makeArrow（RViz ARROW 规范）：
 * 用 {@link makeArrowMesh}（CylinderGeometry + ConeGeometry）替代 THREE.ArrowHelper，
 * 因为 ArrowHelper 的 shaft 是 1px 细线，视觉与 lichtblick 不一致。
 *
 * <h3>增量更新</h3>
 * <p>用 {@code Map<number id, Group>} 复用 Object3D：
 * <ul>
 *   <li>新增的 id：创建 Group 加入 scene</li>
 *   <li>移除的 id：从 scene 移除并 dispose</li>
 *   <li>共有的 id：更新 position/theta/朝向箭头/速度箭头</li>
 * </ul>
 * 避免每帧销毁重建（GC 压力）。
 *
 * @module QuickAnnotateView/layers/instances/EmObstaclesLayer
 */

import * as THREE from 'three'
import type { LayerContext, LayerFrameData, LeadBoxRect, NamespaceMeta, TopicLayer } from '../types'
import type { EmObstacle, EmObstaclesPayload } from '@/services/topicData'
import type { ObstacleSnapshot } from '@/types/annotation'
import { egoToScene, egoThetaToSceneZ } from './transform'
import {
  HEADING_ARROW_ALPHA,
  HEADING_ARROW_COLOR,
  HEADING_ARROW_HEAD_DIAMETER,
  HEADING_ARROW_HEAD_LENGTH,
  HEADING_ARROW_SHAFT_DIAMETER,
  VELOCITY_ARROW_ALPHA,
  VELOCITY_ARROW_HEAD_DIAMETER,
  VELOCITY_ARROW_HEAD_LENGTH,
  VELOCITY_ARROW_MIN_SPEED,
  VELOCITY_ARROW_SHAFT_DIAMETER,
  getVelocityArrowLength,
  makeArrowMesh,
  speedToTrajectoryColor,
} from './colors'
import { getObstacleColor } from './obstacleColors'
import {
  getTypeLabelAspect,
  getTypeLabelMaterial,
} from './obstacleSubTypes'

/** Layer 订阅的 topic 通道 */
const TOPICS = ['perception/em/obstacles'] as const

/** namespace 分项标识 */
const NS = {
  VELOCITY: 'velocity',
  LABEL: 'label',
} as const

/** 类型标签世界高度（米）：固定高度 + 宽度按各标签纹理宽高比缩放，避免变形 */
const LABEL_WORLD_HEIGHT = 1.4
/** 类型标签渲染层级（与车道线同策略：高于场景，低于车道线 10000 保序区） */
const LABEL_RENDER_ORDER = 9900

/**
 * 幽灵框判定：感知未赋有效 id 的无效障碍物不渲染。
 *
 * <p>实测数据中此类障碍物的特征：{@code id === 0xFFFFFFFF}（int32 的 -1 按无符号读出）
 * 且 {@code height === 0}，渲染出来是贴地的零厚度薄片，无视觉意义。
 */
function isGhostObstacle(obstacle: EmObstacle): boolean {
  return obstacle.id === 4294967295 || obstacle.height <= 0
}

/**
 * 空间包含判定：点是否落在任一头车渲染盒体的 2D 投影内（旋转变换到盒体局部系判定）。
 *
 * <p>通用抑制规则（不依赖任何感知 id/字段）：感知会把铰接货车拆成整车 + 分段
 * 两个粒度的目标，分段目标中心落在头车渲染盒体内 → 同一物理目标的重叠渲染，
 * 由障碍物层跳过，避免「车头里多一个长方体」。
 */
function isInsideLeadBoxes(
  x: number,
  y: number,
  boxes: ReadonlyArray<LeadBoxRect> | undefined,
): boolean {
  if (!boxes) return false
  for (const b of boxes) {
    const dx = x - b.x
    const dy = y - b.y
    const cos = Math.cos(b.theta)
    const sin = Math.sin(b.theta)
    const localX = dx * cos + dy * sin
    const localY = -dx * sin + dy * cos
    if (Math.abs(localX) <= b.length / 2 && Math.abs(localY) <= b.width / 2) return true
  }
  return false
}

/** 障碍物方块填充 alpha（对齐 lichtblick obstacleConverters.ts EM_BOX_FILL_ALPHA=0.2） */
const OBSTACLE_FILL_ALPHA = 0.2
/** 障碍物棱边 alpha（对齐 lichtblick obstacleConverters.ts EDGE_ALPHA=1） */
const OBSTACLE_EDGE_ALPHA = 1.0
/** 拾取盒体外扩边距（米）：远距离小目标更容易点中 */
const PICK_MARGIN = 0.15

export class EmObstaclesLayer implements TopicLayer {
  readonly layerId = 'em_obstacles'
  readonly topics = TOPICS
  readonly defaultVisible = true

  /** 父 Group（加入 scene） */
  private group: THREE.Group | null = null
  /** id → 障碍物 Group（含 box + heading 箭头），用于增量更新 */
  // @vercel-react-best-practices/js-index-maps: 用 Map 做 O(1) 增量更新，避免每帧 find()
  private obstacleGroups = new Map<number, THREE.Group>()
  /** velocity 分项当前可见性（新建/更新的箭头继承该状态） */
  private velocityVisible = true
  /** label 分项当前可见性（新建的标签继承该状态） */
  private labelVisible = true
  /** 当前帧障碍物快照（每帧更新，供误检标注拾取） */
  private latestSnapshots: ObstacleSnapshot[] = []
  /** 快照变更回调（由 AnnotationCanvas 注入，供误检标注消费） */
  private snapshotCallback: ((snapshots: ObstacleSnapshot[]) => void) | null = null

  namespaces(): readonly NamespaceMeta[] {
    return [
      { id: NS.VELOCITY, label: '速度箭头', defaultVisible: true },
      { id: NS.LABEL, label: '类型标签', defaultVisible: true },
    ]
  }

  setNamespaceVisible(nsId: string, visible: boolean): void {
    if (nsId === NS.VELOCITY) {
      this.velocityVisible = visible
      for (const group of this.obstacleGroups.values()) {
        const arrow = group.getObjectByName('velocity_arrow')
        if (arrow) arrow.visible = visible
      }
    } else if (nsId === NS.LABEL) {
      this.labelVisible = visible
      for (const group of this.obstacleGroups.values()) {
        const label = group.getObjectByName('type_label')
        if (label) label.visible = visible
      }
    }
  }

  /** 注册快照回调（返回注销函数） */
  onSnapshot(cb: (snapshots: ObstacleSnapshot[]) => void): () => void {
    this.snapshotCallback = cb
    return () => {
      this.snapshotCallback = null
    }
  }

  /** 当前帧障碍物快照 */
  getSnapshots(): ObstacleSnapshot[] {
    return this.latestSnapshots
  }

  /**
   * 3D 拾取：用射线（由 Raycaster.setFromCamera 预先设置）对障碍物拾取盒体求交，
   * 命中则返回该障碍物的当前帧快照与射线距离（多 Layer 拾取时按距离选最近）；
   * 未命中返回 null。
   *
   * <p>替代旧的「点击点投地面平面 + 局部系 2D 矩形判定」方案：
   * 3D 透视下点击盒子侧面/顶面时，地面交点会落到盒子后方地面导致漏选；
   * 直接对透明拾取盒体（含外扩边距）做真实 3D 求交，透视/高度/旋转天然正确。
   */
  pick(raycaster: THREE.Raycaster): { snapshot: ObstacleSnapshot; distance: number } | null {
    if (!this.group) return null
    // recursive=true：射线穿入障碍物 Group 内部，命中的是透明拾取盒体 / 可视面等子 mesh；
    // 再沿 parent 链向上查找所属障碍物 Group 的 userData.obstacleId（mesh 本身无 id）。
    // 结果已按射线距离升序排序，首个带 obstacleId 的命中即「最靠近屏幕前」的障碍物。
    const hits = raycaster.intersectObjects(Array.from(this.group.children), true)
    for (const hit of hits) {
      let node: THREE.Object3D | null = hit.object
      while (node) {
        const id = node.userData.obstacleId
        if (typeof id === 'number') {
          const snapshot = this.latestSnapshots.find((s) => s.id === id)
          if (snapshot) return { snapshot, distance: hit.distance }
        }
        node = node.parent
      }
    }
    return null
  }

  init(ctx: LayerContext): void {
    if (this.group) return
    this.group = new THREE.Group()
    this.group.name = 'em_obstacles'
    ctx.scene.add(this.group)
  }

  updateFrame(
    frameData: LayerFrameData,
    ctx: LayerContext,
    retainedTopics?: ReadonlySet<string>,
  ): void {
    if (!this.group) return

    const frame = frameData.get('perception/em/obstacles')
    if (!frame) {
      // 无数据：连续播放保留上一帧画面（避免闪烁），seek 跳转则清空（避免陈旧误导）
      if (retainedTopics?.has('perception/em/obstacles')) return
      for (const [, group] of this.obstacleGroups) {
        this.group.remove(group)
        this.disposeObstacleGroup(group)
      }
      this.obstacleGroups.clear()
      return
    }

    const payload = frame.payload as EmObstaclesPayload | undefined
    // 幽灵框（无效 id / 零高度）不渲染；
    // 被头车层覆盖的障碍物也不渲染，两层抑制：
    // ① ctx.suppressedObstacleIds：头车引用的整车感知目标（精确 id 匹配）；
    // ② ctx.leadBoxes：中心落在头车渲染盒体内的分段目标（通用几何判定，
    //    覆盖感知拆分出的挂车碎片等——它们与头车渲染重叠）。
    // 生效前提：头车层先更新（见 TopicLayerManager SUPPRESSING_LAYER_IDS）
    const obstacles = (payload?.em_obstacle ?? []).filter(
      (o) =>
        !isGhostObstacle(o) &&
        !ctx.suppressedObstacleIds?.has(o.id) &&
        !isInsideLeadBoxes(o.position.x, o.position.y, ctx.leadBoxes),
    )

    // 更新障碍物快照（供误检标注的几何拾取与表单展示）
    this.latestSnapshots = obstacles.map((o) => ({
      id: o.id,
      x: o.position.x,
      y: o.position.y,
      z: o.position.z,
      l: o.length,
      w: o.width,
      h: o.height,
      theta: o.theta,
      type: String(o.type ?? ''),
      subType: o.sub_type,
    }))
    this.snapshotCallback?.(this.latestSnapshots)

    // 1. 删除不再存在的障碍物
    const currentIds = new Set(obstacles.map((o) => o.id))
    for (const [id, group] of this.obstacleGroups) {
      if (!currentIds.has(id)) {
        this.group.remove(group)
        this.disposeObstacleGroup(group)
        this.obstacleGroups.delete(id)
      }
    }

    // 2. 新增/更新障碍物
    for (const obstacle of obstacles) {
      let group = this.obstacleGroups.get(obstacle.id)
      if (!group) {
        group = this.createObstacleGroup(obstacle)
        this.obstacleGroups.set(obstacle.id, group)
        this.group.add(group)
      }
      this.updateObstacleGroup(group, obstacle)
    }
  }

  dispose(ctx: LayerContext): void {
    if (!this.group) return
    ctx.scene.remove(this.group)
    for (const [, group] of this.obstacleGroups) {
      this.disposeObstacleGroup(group)
    }
    this.obstacleGroups.clear()
    this.group.clear()
    this.group = null
  }

  /**
   * 创建障碍物 Group（box + edge + heading 朝向箭头）。
   * 完全对齐 lichtblick obstacleConverters.ts buildEmObstacleMarkers L1626-L1839 中的 box/edge/heading 部分
   * （独立 id 标签已移除，id 合并进类型标签上行展示）。
   */
  private createObstacleGroup(obstacle: EmObstacle): THREE.Group {
    const group = new THREE.Group()
    // 拾取标记：Raycaster 命中 mesh 后沿 parent 链向上查找该 id（误检 3D 拾取）
    group.userData.obstacleId = obstacle.id
    // em-v2 两级分类配色（sub_type 优先 → type 兜底），见 ./obstacleColors
    const color = getObstacleColor(obstacle.type, obstacle.sub_type)

    // ===== 1. 立体框 box（CUBE，fill alpha=0.2 + edge alpha=1）=====
    // 参考 lichtblick makeCube：scale = {x: length, y: width, z: height}
    // scene 系 = vehicle frame：length 沿 +x（前向）、width 沿 +y（左向）、height 沿 +z（上向）
    const geo = new THREE.BoxGeometry(
      obstacle.length,
      obstacle.width,
      obstacle.height,
    )
    const edges = new THREE.EdgesGeometry(geo)
    // 棱边 alpha=1.0（对齐 lichtblick obstacleConverters.ts EDGE_ALPHA=1）
    const wireMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: OBSTACLE_EDGE_ALPHA,
    })
    const wireframe = new THREE.LineSegments(edges, wireMat)
    wireframe.name = 'wireframe'
    group.add(wireframe)

    // 填充 alpha=0.2（对齐 lichtblick obstacleConverters.ts EM_BOX_FILL_ALPHA=0.2）
    const faceMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: OBSTACLE_FILL_ALPHA,
      side: THREE.DoubleSide,
    })
    const face = new THREE.Mesh(geo, faceMat)
    face.name = 'face'
    group.add(face)

    // ===== 2. 拾取盒体（完全透明、各向外扩 PICK_MARGIN，仅供误检 Raycaster 3D 拾取）=====
    // 直接对可视化面拾取时，远距离小目标 / 侧视角点击命中率低；外扩的透明盒体显著提升点中率。
    // opacity=0 + depthWrite=false：不参与视觉渲染，不遮挡其他物体。
    const pickGeo = new THREE.BoxGeometry(
      obstacle.length + PICK_MARGIN * 2,
      obstacle.width + PICK_MARGIN * 2,
      obstacle.height + PICK_MARGIN * 2,
    )
    const pickMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    const pickBox = new THREE.Mesh(pickGeo, pickMat)
    pickBox.name = 'pick'
    group.add(pickBox)

    // ===== 3. heading 朝向箭头（白色 alpha=0.95，圆柱体 + 圆锥）=====
    // 参考 lichtblick obstacleConverters.ts pushHeadingArrow L985-L1016：
    //   起点 = 车头前缘 = (length/2, 0, 中心高度)（局部系，yaw 由 group.rotation.z 表达）
    //   方向 = 沿 +x（车头朝向）
    //   长度 = max(1.4, length * 0.4)
    //   shaft=0.04 head=0.1 headLen=0.18
    // 用 makeArrowMesh（CylinderGeometry + ConeGeometry），不用 THREE.ArrowHelper
    const arrowLen = Math.max(1.4, obstacle.length * 0.4)
    const from = new THREE.Vector3(
      obstacle.length * 0.5,
      0,
      0,
    )
    const to = new THREE.Vector3(
      obstacle.length * 0.5 + arrowLen,
      0,
      0,
    )
    const headingArrow = makeArrowMesh(
      from,
      to,
      HEADING_ARROW_COLOR,
      HEADING_ARROW_ALPHA,
      HEADING_ARROW_SHAFT_DIAMETER,
      HEADING_ARROW_HEAD_DIAMETER,
      HEADING_ARROW_HEAD_LENGTH,
    )
    headingArrow.name = 'heading_arrow'
    group.add(headingArrow)

    // ===== 4. 类型标签（上行 id + 下行「1-car」圆角标签 + 彩色圆点，纹理每障碍物独立）=====
    group.add(this.buildTypeLabel(obstacle))

    return group
  }

  /**
   * 构建类型标签 Sprite（局部坐标：盒子顶面上方，随 group.rotation.z 表达 yaw）。
   *
   * <p>位置参考 lichtblick pushDreamviewLabel（盒子顶面上方），本地系原点为盒子几何中心，
   * 故标签局部 z = height/2 + 抬升间距。纹理含障碍物 id，每障碍物独立创建，
   * 随 Group 移除释放（见 disposeObstacleGroup）。
   *
   * <p>raycast 置空：标签不参与误检 3D 拾取（拾取仅命中外扩的透明拾取盒体）。
   */
  private buildTypeLabel(obstacle: EmObstacle): THREE.Sprite {
    const type = Number(obstacle.type ?? 0)
    const subType = Number(obstacle.sub_type ?? 0)
    const material = getTypeLabelMaterial(obstacle.id, type, subType)
    const sprite = new THREE.Sprite(material)
    sprite.name = 'type_label'
    sprite.userData.labelKey = `${obstacle.id}:${subType}:${type}`
    // 固定世界高度 × 各标签纹理宽高比（画布按文本动态定宽，各标签宽高比不同）
    sprite.scale.set(LABEL_WORLD_HEIGHT * getTypeLabelAspect(material), LABEL_WORLD_HEIGHT, 1)
    sprite.position.set(0, 0, obstacle.height / 2 + LABEL_WORLD_HEIGHT * 0.5 + 0.25)
    sprite.renderOrder = LABEL_RENDER_ORDER
    sprite.raycast = () => {} // 不参与误检拾取
    sprite.visible = this.labelVisible
    return sprite
  }

  /**
   * 更新类型标签：位置跟随盒子高度；type/sub_type 变化时释放旧纹理并切换新纹理。
   */
  private updateTypeLabel(group: THREE.Group, obstacle: EmObstacle): void {
    const sprite = group.getObjectByName('type_label') as THREE.Sprite | undefined
    if (!sprite) return
    sprite.position.z = obstacle.height / 2 + LABEL_WORLD_HEIGHT * 0.5 + 0.25
    const type = Number(obstacle.type ?? 0)
    const subType = Number(obstacle.sub_type ?? 0)
    const key = `${obstacle.id}:${subType}:${type}`
    if (sprite.userData.labelKey !== key) {
      // 纹理每障碍物独立（不再全局共享），换材质前先释放旧纹理/材质，避免内存泄漏
      const old = sprite.material as THREE.SpriteMaterial
      old.map?.dispose()
      old.dispose()
      const material = getTypeLabelMaterial(obstacle.id, type, subType)
      sprite.material = material
      // 切换材质时同步更新宽度（新文本宽高比不同），高度保持恒定
      sprite.scale.x = LABEL_WORLD_HEIGHT * getTypeLabelAspect(material)
      sprite.userData.labelKey = key
    }
  }

  /**
   * 更新障碍物 Group 的 position/rotation/朝向箭头长度。
   * 完全对齐 lichtblick obstacleConverters.ts buildEmObstacleMarkers 的动态部分。
   */
  private updateObstacleGroup(group: THREE.Group, obstacle: EmObstacle): void {
    // scene 系 = vehicle frame，x/y 直接使用 payload 坐标；
    // z 语义对齐 lichtblick makeCube：payload 的 position.z 是「底面中心」，
    // 而 BoxGeometry 局部原点在几何中心，必须 +height/2 才能让盒子底面贴地
    // （否则盒子下半截沉入路面）
    egoToScene(obstacle.position, group.position)
    group.position.z += obstacle.height / 2
    // 朝向：theta=0 朝 +x（前向），逆时针为正，直接作为 rotation.z
    group.rotation.z = egoThetaToSceneZ(obstacle.theta)

    // ===== heading 朝向箭头：尺寸变化时重建（保持 from → to 几何正确）=====
    // 简化：用 group.rotation.z 表达 yaw，箭头沿局部 +x，长度按当前 length 重算
    // group 原点在盒子中心，箭头置于中心高度（局部 z=0），对齐 lichtblick pushHeadingArrow
    const oldArrow = group.getObjectByName('heading_arrow')
    if (oldArrow) {
      group.remove(oldArrow)
      this.disposeGroup(oldArrow as THREE.Group)
    }
    const arrowLen = Math.max(1.4, obstacle.length * 0.4)
    const from = new THREE.Vector3(
      obstacle.length * 0.5,
      0,
      0,
    )
    const to = new THREE.Vector3(
      obstacle.length * 0.5 + arrowLen,
      0,
      0,
    )
    const newArrow = makeArrowMesh(
      from,
      to,
      HEADING_ARROW_COLOR,
      HEADING_ARROW_ALPHA,
      HEADING_ARROW_SHAFT_DIAMETER,
      HEADING_ARROW_HEAD_DIAMETER,
      HEADING_ARROW_HEAD_LENGTH,
    )
    newArrow.name = 'heading_arrow'
    group.add(newArrow)

    // ===== velocity 速度箭头：速度/方向/朝向每帧都可能变化，每帧重建 =====
    // 照抄 lichtblick buildEmObstacleMarkers L1728-1744：speed > 0.1 才画
    const oldVel = group.getObjectByName('velocity_arrow')
    if (oldVel) {
      group.remove(oldVel)
      this.disposeGroup(oldVel as THREE.Group)
    }
    const velArrow = this.buildVelocityArrow(obstacle)
    if (velArrow) group.add(velArrow)

    // ===== 类型标签：位置/材质按需更新（材质全局共享，不重建纹理） =====
    this.updateTypeLabel(group, obstacle)
  }

  /**
   * 构建速度箭头（局部坐标，随 group.rotation.z 表达 yaw）。
   *
   * <p>几何照抄 lichtblick pushVelocityArrowFromFront（obstacleConverters.ts L1018-1055）：
   * <ul>
   *   <li>起点 = 车头前缘：局部 (length/2, 0, 0.2h)
   *       （lichtblick fz = z + height*0.7，z 为底面；group 原点在盒中心 = 底面+0.5h，
   *       故局部 z = 0.7h - 0.5h = 0.2h）</li>
   *   <li>方向 = 速度方向 atan2(vy, vx)，世界系；局部系需减去障碍物朝向 theta</li>
   *   <li>长度 = clamp(speed*0.45, 0.8, 6)</li>
   *   <li>颜色 = 995 色速度渐变（暗蓝慢 → 暗红快）+ alpha 0.96</li>
   *   <li>shaft 0.24 / head 0.5 / headLen 0.3（OBSTACLE_VELOCITY_ARROW_* 常量）</li>
   * </ul>
   *
   * @returns 箭头 Group；speed ≤ 0.1 m/s（静止）返回 null 不渲染
   */
  private buildVelocityArrow(obstacle: EmObstacle): THREE.Group | null {
    const vx = Number(obstacle.velocity?.x ?? 0)
    const vy = Number(obstacle.velocity?.y ?? 0)
    const vz = Number(obstacle.velocity?.z ?? 0)
    // lichtblick L1670：speed 为 3D 模长
    const speed = Math.sqrt(vx * vx + vy * vy + vz * vz)
    if (speed <= VELOCITY_ARROW_MIN_SPEED) return null

    const color = speedToTrajectoryColor(speed)
    const len = getVelocityArrowLength(speed)
    // 局部方向 = 世界速度方向 - 障碍物朝向（抵消 group.rotation.z）
    const localTheta = Math.atan2(vy, vx) - obstacle.theta
    const from = new THREE.Vector3(obstacle.length * 0.5, 0, obstacle.height * 0.2)
    const to = new THREE.Vector3(
      from.x + len * Math.cos(localTheta),
      from.y + len * Math.sin(localTheta),
      from.z,
    )
    const arrow = makeArrowMesh(
      from,
      to,
      color.getHex(),
      VELOCITY_ARROW_ALPHA,
      VELOCITY_ARROW_SHAFT_DIAMETER,
      VELOCITY_ARROW_HEAD_DIAMETER,
      VELOCITY_ARROW_HEAD_LENGTH,
    )
    arrow.name = 'velocity_arrow'
    arrow.visible = this.velocityVisible
    return arrow
  }

  /** 释放障碍物 Group 所有资源 */
  private disposeObstacleGroup(group: THREE.Group): void {
    group.traverse((node) => {
      // type_label 纹理每障碍物独立（不再全局共享），材质/纹理随 Group 释放；
      // 注意：Sprite 的 geometry 是 three.js 内部共享的静态资源，不可释放
      if (node instanceof THREE.Sprite) {
        node.material.map?.dispose()
        node.material.dispose()
        return
      }
      const mesh = node as THREE.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const line = node as THREE.LineSegments
      if (line.material) {
        const mat = line.material as THREE.Material | THREE.Material[]
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
        else mat.dispose()
      }
    })
    group.clear()
  }

  /** 释放单个子 Group 的资源 */
  private disposeGroup(group: THREE.Group): void {
    group.traverse((node) => {
      const mesh = node as THREE.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const line = node as THREE.LineSegments
      if (line.material) {
        const mat = line.material as THREE.Material | THREE.Material[]
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
        else mat.dispose()
      }
    })
    group.clear()
  }
}
