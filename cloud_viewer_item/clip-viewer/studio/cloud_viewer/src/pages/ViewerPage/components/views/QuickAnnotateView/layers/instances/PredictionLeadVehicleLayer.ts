/**
 * 预测头车 Layer（/perception/em/predictionleadervehicle）
 *
 * <p>渲染头车的「牵引车头 + 挂车货身」两段铰接盒体，替代 em obstacles 里
 * 把铰接货车压成单个长方体的粗糙表达（转弯时单盒无法表达挂车独立转向）。
 *
 * <h3>几何逻辑（照抄 lichtblick buildLeadDisplayGeometry，obstacleConverters.ts L564-L627）</h3>
 * <ol>
 *   <li>payload 的 position/length 是「整车」量：先按常量把整车中心换算到后轴中心</li>
 *   <li>牵引车头：固定尺寸（7.975×2.55×3.95），从后轴中心沿 heading 前移固定偏移</li>
 *   <li>挂车：长度 = 整车长 − 车头区段常量；铰接点在后轴后方 0.3m；
 *       挂车 heading = theta + tralier_angle（仅 tralier_valid 时生效），
 *       从铰接点沿挂车 heading 反推中心 → 转弯时挂车沿自己的圆弧走，与车头不再重合</li>
 * </ol>
 *
 * <h3>双渲染抑制</h3>
 * <p>head 车的感知障碍物（perception_obstacle.id，platoon_veh_order=0）会同时出现在
 * em obstacles 中造成重复渲染。本层在 updateFrame 中把这些 id 写入
 * {@link LayerContext.suppressedObstacleIds}，EmObstaclesLayer 据此跳过
 * （写入先于读取：Registry 中本层注册在 em_obstacles 之前）。
 *
 * <h3>增量策略</h3>
 * <p>按 lead id 维护 Group（增量增删）；Group 内部子节点（车头/挂车盒体）
 * 每帧重建——头车数量极少（实测 ≤ 1），重建 2~6 个 mesh 的成本远低于
 * 逐字段 diff，且挂车几何参数（长度/铰接角）每帧都变，重建最不易出错。
 *
 * @module QuickAnnotateView/layers/instances/PredictionLeadVehicleLayer
 */

import * as THREE from 'three'
import type { LayerContext, LayerFrameData, LeadBoxRect, TopicLayer } from '../types'
import type { PredictionLeadVehicle, PredictionLeadVehiclesPayload } from '@/services/topicData'
import type { ObstacleSnapshot } from '@/types/annotation'
import { egoThetaToSceneZ } from './transform'
import { disposeObjectTree } from './lineRendering'

/** Layer 订阅的 topic 通道 */
const TOPIC = 'perception/em/predictionleadervehicle'

// ── 铰接几何常量（照抄 lichtblick obstacleConverters.ts L274-L281）────────────
/** 牵引车后端面到后轴中心的距离 */
const LEAD_TRACTOR_REAR_TO_BACK = 1.454
/** 牵引车固定渲染长度 */
const LEAD_TRACTOR_LENGTH = 7.975
/** 牵引车固定渲染宽度 */
const LEAD_TRACTOR_WIDTH = 2.55
/** 牵引车固定渲染高度 */
const LEAD_TRACTOR_HEIGHT = 3.95
/** 整车前缘到中心的距离（整车中心 → 后轴换算用） */
const LEAD_FRONT_EDGE_TO_CENTER = 3.9875
/** 后轴到整车中心的距离（整车中心 → 后轴换算用） */
const LEAD_REAR_AXLE_TO_CENTER = 2.5335
/** 后轴到铰接点的距离（挂车悬挂点在后轴后方） */
const LEAD_TRACTOR_REAR_AXLE_TO_HITCH = 0.3
/** 挂车最小长度（低于此值视为无挂车） */
const LEAD_TRAILER_MIN_LENGTH = 0.1

// ── 显示样式（对齐 lichtblick colors.ts L109-L110 + withAlpha(color, 0.4)）───
/** 牵引车头颜色（lichtblick LEAD_TRACTOR_COLOR {r:1,g:0.5,b:0}） */
const LEAD_TRACTOR_COLOR = 0xff8000
/** 挂车颜色（lichtblick LEAD_TRAILER_COLOR 白色） */
const LEAD_TRAILER_COLOR = 0xffffff
/** 盒体填充 alpha（对齐 lichtblick buildPredictionLeadVehicleModelMarkers 的 0.4） */
const LEAD_FILL_ALPHA = 0.4
/** 棱边 alpha */
const LEAD_EDGE_ALPHA = 1.0
/** 拾取盒体外扩边距（米，与 EmObstaclesLayer 一致） */
const PICK_MARGIN = 0.15

/** 单段盒体显示几何（对齐 lichtblick LeadDisplayShape） */
interface LeadBoxShape {
  x: number
  y: number
  /**
   * lichtblick makeCube 约定的底面中心 z（makeCube 内部再加 h/2 得盒中心）。
   * 挂车 = groundZ + emHeight/2（贴地）；车头 = groundZ + 车头高/2（对齐 lichtblick）。
   */
  z: number
  theta: number
  length: number
  width: number
  height: number
}

/**
 * 头车铰接显示几何：整车中心 → 牵引车头（+ 可选挂车）。
 *
 * <p>逐行对齐 lichtblick buildLeadDisplayGeometry；z 语义：payload position.z
 * 为整车盒体中心高度，groundZ = z − height/2。
 */
function buildLeadDisplayGeometry(
  x: number,
  y: number,
  z: number,
  theta: number,
  emLength: number,
  emWidth: number,
  emHeight: number,
  trailerAngle: number,
): { tractor: LeadBoxShape; trailer?: LeadBoxShape } | null {
  if (
    ![x, y, z, theta, emLength, emWidth, emHeight, trailerAngle].every(Number.isFinite) ||
    emLength <= 0 ||
    emWidth <= 0 ||
    emHeight <= 0
  ) {
    return null
  }
  // 整车中心 → 后轴中心（沿 heading 后移固定距离）
  const leadShiftDistance =
    emLength / 2 - (LEAD_FRONT_EDGE_TO_CENTER + LEAD_REAR_AXLE_TO_CENTER)
  const rearAxleX = x + leadShiftDistance * Math.cos(theta)
  const rearAxleY = y + leadShiftDistance * Math.sin(theta)

  // 后轴中心 → 牵引车头中心（沿 heading 前移）
  const tractorShiftDistance = LEAD_TRACTOR_LENGTH / 2 - LEAD_TRACTOR_REAR_TO_BACK
  const groundZ = z - emHeight / 2
  const tractor: LeadBoxShape = {
    x: rearAxleX + tractorShiftDistance * Math.cos(theta),
    y: rearAxleY + tractorShiftDistance * Math.sin(theta),
    // 底面与挂车一致（= payload position.z，即地面）。
    // 有意偏离 lichtblick（其公式为 groundZ + 车头固定高/2）：车头高是硬编码常量 3.95，
    // 当实际车高 < 3.95 时（如本数据 3.35）车头会悬空 (3.95−车高)/2，不符合实际
    z: groundZ + emHeight / 2,
    theta,
    length: LEAD_TRACTOR_LENGTH,
    width: LEAD_TRACTOR_WIDTH,
    height: LEAD_TRACTOR_HEIGHT,
  }

  // 挂车：整车长扣除「前缘→后轴 + 铰接间距」后的剩余长度
  const trailerLength =
    emLength -
    (LEAD_FRONT_EDGE_TO_CENTER + LEAD_REAR_AXLE_TO_CENTER + LEAD_TRACTOR_REAR_AXLE_TO_HITCH)
  let trailer: LeadBoxShape | undefined
  if (emLength > LEAD_TRACTOR_LENGTH && trailerLength > LEAD_TRAILER_MIN_LENGTH) {
    const trailerHeading = theta + trailerAngle
    // 铰接点在后轴后方 0.3m（沿牵引车 heading）
    const hingeX = rearAxleX - LEAD_TRACTOR_REAR_AXLE_TO_HITCH * Math.cos(theta)
    const hingeY = rearAxleY - LEAD_TRACTOR_REAR_AXLE_TO_HITCH * Math.sin(theta)
    // 挂车中心 = 铰接点沿挂车 heading 反推半长 → 转弯时挂车走自己的圆弧
    trailer = {
      x: hingeX - (trailerLength / 2) * Math.cos(trailerHeading),
      y: hingeY - (trailerLength / 2) * Math.sin(trailerHeading),
      z: groundZ + emHeight / 2,
      theta: trailerHeading,
      length: trailerLength,
      width: emWidth,
      height: emHeight,
    }
  }
  return { tractor, trailer }
}

export class PredictionLeadVehicleLayer implements TopicLayer {
  readonly layerId = 'prediction_lead_vehicle'
  readonly topics = [TOPIC] as const
  readonly defaultVisible = true

  /** 父 Group（加入 scene） */
  private group: THREE.Group | null = null
  /** lead id → Group（增量增删；内部子节点每帧重建） */
  // @vercel-react-best-practices/js-index-maps: 用 Map 做 O(1) 增量更新
  private leadGroups = new Map<number, THREE.Group>()
  /** 当前帧快照（供误检标注表单展示，id 用 perception_obstacle.id） */
  private latestSnapshots: ObstacleSnapshot[] = []
  /** 当前帧被本层覆盖的 em 障碍物 id（写入 ctx.suppressedObstacleIds） */
  private suppressedIds: number[] = []
  /** 当前帧渲染盒体的 2D 投影（写入 ctx.leadBoxes，供障碍物层空间包含抑制） */
  private latestLeadBoxes: LeadBoxRect[] = []
  /** 快照变更回调（由 AnnotationCanvas 注入） */
  private snapshotCallback: ((snapshots: ObstacleSnapshot[]) => void) | null = null

  /** 注册快照回调（返回注销函数） */
  onSnapshot(cb: (snapshots: ObstacleSnapshot[]) => void): () => void {
    this.snapshotCallback = cb
    return () => {
      this.snapshotCallback = null
    }
  }

  /** 当前帧头车快照 */
  getSnapshots(): ObstacleSnapshot[] {
    return this.latestSnapshots
  }

  /**
   * 3D 拾取：与 EmObstaclesLayer.pick 同策略——射线对透明拾取盒体求交，
   * 沿 parent 链找 userData.obstacleId，返回对应快照与射线距离
   * （多 Layer 拾取时按距离选最近）。
   */
  pick(raycaster: THREE.Raycaster): { snapshot: ObstacleSnapshot; distance: number } | null {
    if (!this.group) return null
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
    this.group.name = 'prediction_lead_vehicle'
    ctx.scene.add(this.group)
  }

  updateFrame(
    frameData: LayerFrameData,
    ctx: LayerContext,
    retainedTopics?: ReadonlySet<string>,
  ): void {
    if (!this.group) return

    const frame = frameData.get(TOPIC)
    if (!frame) {
      // 无数据：连续播放保留上一帧画面与抑制集合（避免闪烁）；
      // seek 跳转则清空（避免陈旧误导），此时不再写入抑制（让 em 层恢复渲染）
      if (retainedTopics?.has(TOPIC)) {
        for (const id of this.suppressedIds) ctx.suppressedObstacleIds?.add(id)
        this.pushLeadBoxes(ctx)
        return
      }
      this.clearLeads()
      this.suppressedIds = []
      this.latestLeadBoxes = []
      return
    }

    const payload = frame.payload as PredictionLeadVehiclesPayload | undefined
    const entries = payload?.prediction_lead_vehicle ?? []

    // 解析有效条目：几何有效的头车 + 其覆盖的感知障碍物
    type ValidLead = {
      entry: PredictionLeadVehicle
      geo: { tractor: LeadBoxShape; trailer?: LeadBoxShape }
    }
    const valid: ValidLead[] = []
    const snapshots: ObstacleSnapshot[] = []
    const suppressedIds: number[] = []
    for (const entry of entries) {
      const perc = entry.prediction_obstacle?.perception_obstacle
      if (!perc) continue
      const x = Number(perc.position?.x)
      const y = Number(perc.position?.y)
      const z = Number(perc.position?.z ?? 0)
      const theta = Number(perc.theta ?? 0)
      const length = Number(perc.length)
      const width = Number(perc.width)
      const height = Number(perc.height)
      // tralier_valid/tralier_angle 为上游拼写（不可纠正）；无效时挂车角按 0（直行）
      const embeddedAngle = Number(entry.tralier_angle)
      const trailerAngle =
        entry.tralier_valid === true && Number.isFinite(embeddedAngle) ? embeddedAngle : 0
      const geo = buildLeadDisplayGeometry(x, y, z, theta, length, width, height, trailerAngle)
      if (!geo) continue
      valid.push({ entry, geo })
      // 快照与抑制都用 perception id（与 em obstacles 的关联键）
      if (Number.isFinite(perc.id)) {
        suppressedIds.push(perc.id)
        snapshots.push({
          id: perc.id,
          x,
          y,
          z,
          l: length,
          w: width,
          h: height,
          theta,
          type: String(perc.type ?? ''),
          subType: perc.sub_type,
        })
      }
    }

    this.suppressedIds = suppressedIds
    for (const id of suppressedIds) ctx.suppressedObstacleIds?.add(id)
    this.latestSnapshots = snapshots
    this.snapshotCallback?.(snapshots)

    // 收集渲染盒体的 2D 投影（供障碍物层空间包含抑制：同一物理车的分段目标
    // 中心落在车头/挂车盒内 → 跳过，避免「车头里多一个长方体」）
    this.latestLeadBoxes = []
    for (const { geo } of valid) {
      this.latestLeadBoxes.push({
        x: geo.tractor.x,
        y: geo.tractor.y,
        theta: geo.tractor.theta,
        length: geo.tractor.length,
        width: geo.tractor.width,
      })
      if (geo.trailer) {
        this.latestLeadBoxes.push({
          x: geo.trailer.x,
          y: geo.trailer.y,
          theta: geo.trailer.theta,
          length: geo.trailer.length,
          width: geo.trailer.width,
        })
      }
    }
    this.pushLeadBoxes(ctx)

    // 1. 删除不再存在的 lead
    const currentIds = new Set(valid.map(({ entry }) => Number(entry.id)))
    for (const [id, group] of this.leadGroups) {
      if (!currentIds.has(id)) {
        this.group.remove(group)
        disposeObjectTree(group)
        group.clear()
        this.leadGroups.delete(id)
      }
    }

    // 2. 新增/更新
    for (const { entry, geo } of valid) {
      const leadId = Number(entry.id)
      let group = this.leadGroups.get(leadId)
      if (!group) {
        group = new THREE.Group()
        group.name = `lead_${leadId}`
        this.leadGroups.set(leadId, group)
        this.group.add(group)
      }
      // 拾取标记：车头/挂车同属一个感知目标，共用 perception id（供误检 3D 拾取）
      const percId = Number(entry.prediction_obstacle?.perception_obstacle?.id)
      if (Number.isFinite(percId)) group.userData.obstacleId = percId
      this.rebuildLeadGroup(group, geo)
    }
  }

  dispose(ctx: LayerContext): void {
    if (!this.group) return
    ctx.scene.remove(this.group)
    this.clearLeads()
    this.group = null
    this.suppressedIds = []
    this.latestLeadBoxes = []
  }

  /** 清空所有 lead Group */
  private clearLeads(): void {
    if (!this.group) return
    for (const [, group] of this.leadGroups) {
      this.group.remove(group)
      disposeObjectTree(group)
      group.clear()
    }
    this.leadGroups.clear()
    this.latestSnapshots = []
    this.snapshotCallback?.([])
  }

  /** 把当前帧渲染盒体投影写入共享上下文（供障碍物层空间包含抑制） */
  private pushLeadBoxes(ctx: LayerContext): void {
    if (ctx.leadBoxes) {
      for (const box of this.latestLeadBoxes) ctx.leadBoxes.push(box)
    }
  }

  /**
   * 重建 lead Group 内部子节点（车头盒体 + 挂车盒体 + 拾取盒体）。
   *
   * <p>子节点每帧重建：挂车长度/铰接角每帧都变，且头车数量极少（≤1~2），
   * 重建成本可忽略，换取几何始终正确。group.userData.obstacleId 不受
   * clear() 影响，无需在此保存/恢复。
   */
  private rebuildLeadGroup(
    group: THREE.Group,
    geo: { tractor: LeadBoxShape; trailer?: LeadBoxShape },
  ): void {
    const obstacleId = group.userData.obstacleId as number | undefined
    disposeObjectTree(group)
    group.clear()

    if (geo.trailer) {
      group.add(this.buildLeadBox(geo.trailer, LEAD_TRAILER_COLOR, obstacleId))
    }
    group.add(this.buildLeadBox(geo.tractor, LEAD_TRACTOR_COLOR, obstacleId))
  }

  /** 构建单段盒体（填充面 + 棱边 + 透明拾取盒体），对齐 EmObstaclesLayer 的盒子结构 */
  private buildLeadBox(
    shape: LeadBoxShape,
    color: number,
    obstacleId: number | undefined,
  ): THREE.Group {
    const boxGroup = new THREE.Group()
    if (obstacleId !== undefined) boxGroup.userData.obstacleId = obstacleId
    // shape.z 是 lichtblick makeCube 约定的底面 z，makeCube 内部再 +h/2 得盒中心；
    // THREE 的 BoxGeometry 原点在中心，故盒中心 = shape.z + height/2（与 lichtblick 逐像素一致）
    boxGroup.position.set(shape.x, shape.y, shape.z + shape.height / 2)
    boxGroup.rotation.z = egoThetaToSceneZ(shape.theta)

    const geo = new THREE.BoxGeometry(shape.length, shape.width, shape.height)
    const edges = new THREE.EdgesGeometry(geo)
    const wireMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: LEAD_EDGE_ALPHA,
    })
    boxGroup.add(new THREE.LineSegments(edges, wireMat))

    const faceMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: LEAD_FILL_ALPHA,
      side: THREE.DoubleSide,
    })
    boxGroup.add(new THREE.Mesh(geo, faceMat))

    // 拾取盒体（外扩、完全透明，供误检 3D 拾取）
    const pickGeo = new THREE.BoxGeometry(
      shape.length + PICK_MARGIN * 2,
      shape.width + PICK_MARGIN * 2,
      shape.height + PICK_MARGIN * 2,
    )
    const pickMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
    boxGroup.add(new THREE.Mesh(pickGeo, pickMat))

    return boxGroup
  }
}
