/**
 * 自车模型 Layer（参考 lichtblick EgoVehicles 实现）
 *
 * <p>从 {@code /hmi/vehicle_config} 读取整车配置（vehicle_length / towing），
 * 从 {@code /perception/em/inner/lidar_trailer_detection} 读取挂车相对牵引车的转向角。
 * 根据 towing 标记决定渲染模式：
 *
 * <h3>渲染模式</h3>
 * <ul>
 *   <li><b>towing > 0（卡车 + 挂车）</b>：
 *     <ul>
 *       <li>tractor（固定尺寸常量）+ trailer（长度 = vehicle_length - tractor - hitch）</li>
 *       <li>trailer 相对 tractor 绕铰接点 pivot 旋转 angle（来自 lidar_trailer_detection）</li>
 *     </ul>
 *   </li>
 *   <li><b>towing !== 1（乘用车）</b>：
 *     <ul>
 *       <li>单一 CUBE，尺寸 = vehicle_length / 默认 width / 默认 height</li>
 *     </ul>
 *   </li>
 * </ul>
 *
 * <h3>对齐 lichtblick EgoVehicles</h3>
 * <ul>
 *   <li>tractor marker orientation = 单位四元数（vehicle frame 自身朝向 +x）</li>
 *   <li>scale: x=length（前向）、y=width（左向）、z=height（上向）</li>
 *   <li>position.z = height/2 让底面贴地（z=0）</li>
 *   <li>tractor CUBE 中心在 position.x = TRACTOR_CENTER_X_METERS（后轴→几何中心偏移）</li>
 *   <li>trailer CUBE 中心 = pivot - centerArm * (cos(angle), sin(angle))</li>
 *   <li>trailer orientation = z 轴旋转 angle 的四元数 {z: sin(angle/2), w: cos(angle/2)}</li>
 *   <li>frame_locked=true：由 renderer 的 frame transform 系统统一处理 ego frame，
 *       不读取 localization/output 的世界坐标写入 scene.position</li>
 * </ul>
 *
 * <h3>设计决策</h3>
 * <p>本视图是自车坐标系俯视图，自车固定在 scene 原点，与所有其他 Layer
 * （obstacles/lanes）的坐标约定一致；不读 localization/output 的世界坐标，
 * 因为障碍物/车道线已是相对自车的 ego-frame 坐标，自车朝向变化无视觉意义。
 *
 * @see https://github.com/lichtblick-suite/blob/main/packages/suite-base/src/panels/ThreeDeeRender/renderables/EgoVehicles.ts
 * @module QuickAnnotateView/layers/instances/EgoModelLayer
 */

import * as THREE from 'three'
import type { LayerContext, LayerFrameData, TopicLayer } from '../types'
import type { TrailerDetectionPayload, VehicleConfigPayload } from '@/services/topicData'

/**
 * 牵引车几何常量（参考 lichtblick EgoVehicles L24-L27）。
 * <ul>
 *   <li>LENGTH=7.975m：tractor 长度</li>
 *   <li>WIDTH=2.55m：tractor 宽度</li>
 *   <li>HEIGHT=3.95m：tractor 高度</li>
 *   <li>CENTER_X=2.5335m：tractor 几何中心相对后轴的 x 偏移</li>
 * </ul>
 */
const TRACTOR_LENGTH_METERS = 7.975
const TRACTOR_WIDTH_METERS = 2.55
const TRACTOR_HEIGHT_METERS = 3.95
const TRACTOR_CENTER_X_METERS = 2.5335

/**
 * 牵引车后轴到铰接点（hitch）的距离（参考 lichtblick TRACTOR_REAR_AXLE_TO_HITCH_METERS）。
 * hitch 在 tractor 后轴后方 0.3m 处，trailer 的 pivot 点就在 hitch。
 */
const TRACTOR_REAR_AXLE_TO_HITCH_METERS = 0.3

/**
 * 挂车几何常量（参考 lichtblick EgoVehicles L29-L34）。
 * <ul>
 *   <li>WIDTH=2.55m：trailer 宽度（与 tractor 相同）</li>
 *   <li>HEIGHT=3.5m：trailer 高度（略低于 tractor）</li>
 *   <li>PIVOT_X=-0.303m：trailer 几何原点到 pivot 的 x 偏移（pivot 在 trailer 中心前方）</li>
 * </ul>
 */
const TRAILER_WIDTH_METERS = 2.55
const TRAILER_HEIGHT_METERS = 3.5
const TRAILER_PIVOT_X_METERS = -0.303

/**
 * 乘用车默认尺寸（towing !== 1 时的兜底值，参考乘用车常见尺寸）。
 */
const DEFAULT_EGO_LENGTH = 4.9
const DEFAULT_EGO_WIDTH = 2.1
const DEFAULT_EGO_HEIGHT = 1.6

/** 最小 trailer 长度阈值（防止退化，参考 lichtblick MIN_TRAILER_LENGTH_METERS） */
const MIN_TRAILER_LENGTH_METERS = 0.1

/**
 * 牵引车颜色（对齐 lichtblick colors.ts EGO_TRACTOR_COLOR = {r:1,g:0,b:0,a:0.5}）。
 * 红色 alpha=0.5。
 */
const TRACTOR_COLOR = 0xff0000
const TRACTOR_OPACITY = 0.5
/**
 * 挂车颜色（对齐 lichtblick colors.ts EGO_TRAILER_COLOR = {r:1,g:1,b:1,a:0.4}）。
 * 白色 alpha=0.4。
 */
const TRAILER_COLOR = 0xffffff
const TRAILER_OPACITY = 0.4
/** 乘用车颜色（无挂车时，与 tractor 同色，对齐 lichtblick EGO_TRACTOR_COLOR） */
const CAR_COLOR = TRACTOR_COLOR
const CAR_OPACITY = TRACTOR_OPACITY

/** 自车 Layer 订阅的 topic 通道 */
const TOPICS = [
  'localization/output',
  'hmi/vehicle_config',
  'perception/em/inner/lidar_trailer_detection',
] as const

export class EgoModelLayer implements TopicLayer {
  readonly layerId = 'ego_model'
  readonly topics = TOPICS
  readonly defaultVisible = true

  /** 自车 Group（加入 scene，包含 tractor + 可选 trailer） */
  private group: THREE.Group | null = null
  /** 牵引车 Group（固定尺寸） */
  private tractorGroup: THREE.Group | null = null
  /** 挂车 Group（动态长度 + 跟随转向） */
  private trailerGroup: THREE.Group | null = null

  /** 当前整车配置（vehicle_length + towing） */
  private vehicleLength = DEFAULT_EGO_LENGTH
  private towing: number = 0
  /** 当前挂车转向角（弧度，0=直行） */
  private trailerAngle = 0

  /** 上次构建签名（避免无变化时重建 geometry） */
  private lastSignature = ''

  init(ctx: LayerContext): void {
    if (this.group) return
    const group = new THREE.Group()
    group.name = 'ego_model'
    this.group = group
    ctx.scene.add(group)
  }

  updateFrame(frameData: LayerFrameData, _ctx: LayerContext): void {
    if (!this.group) {
      return
    }

    // 1. 读取 vehicle_config（整车长度 + towing 标记）
    const configFrame = frameData.get('hmi/vehicle_config')
    const config = configFrame?.payload as VehicleConfigPayload | undefined

    if (config && typeof config.vehicle_length === 'number') {
      this.vehicleLength = config.vehicle_length
      this.towing = Number(config.towing) || 0
    }

    // 2. 读取 lidar_trailer_detection（挂车转向角）
    const trailerFrame = frameData.get('perception/em/inner/lidar_trailer_detection')
    const trailerDetection = trailerFrame?.payload as TrailerDetectionPayload | undefined
    if (trailerDetection && trailerDetection.valid === true) {
      const angle = typeof trailerDetection.angle === 'number' ? trailerDetection.angle : 0
      this.trailerAngle = Number.isFinite(angle) ? angle : 0
    }

    // 3. 计算签名，避免无变化时重建 geometry
    const signature = `${this.vehicleLength}:${this.towing}:${this.trailerAngle.toFixed(6)}`
    if (signature !== this.lastSignature) {
      this.rebuildEgoModel()
      this.lastSignature = signature
    } else {
      // 签名一致：trailer 转向已通过 rebuildEgoModel 应用，无需重建
    }

    // 4. 自车整体固定在 scene 原点（参考 lichtblick frame_locked=true 设计）
    // scene 坐标系 = vehicle frame（ROS REP-103：+x 前、+y 左、+z 上）
    // 不读 localization/output 的世界坐标，因为障碍物/车道线已是相对自车坐标
    this.group.position.set(0, 0, 0)
    this.group.rotation.set(0, 0, 0)
  }

  dispose(ctx: LayerContext): void {
    if (!this.group) return
    ctx.scene.remove(this.group)
    this.disposeObject3D(this.tractorGroup)
    this.disposeObject3D(this.trailerGroup)
    this.group.clear()
    this.group = null
    this.tractorGroup = null
    this.trailerGroup = null
    this.lastSignature = ''
  }

  /**
   * 重建自车模型（tractor + 可选 trailer）。
   *
   * <p>参考 lichtblick buildEgoModelMarkers：
   * <ul>
   *   <li>towing > 0：画 tractor + trailer 两个 CUBE</li>
   *   <li>trailer 长度 = vehicle_length - tractor 前缘到中心 - 后轴到中心 - hitch</li>
   *   <li>trailer 跟随 tractor 转向：绕 z 轴旋转 angle</li>
   * </ul>
   */
  private rebuildEgoModel(): void {
    if (!this.group) return

    // 清空旧模型
    if (this.tractorGroup) {
      this.group.remove(this.tractorGroup)
      this.disposeObject3D(this.tractorGroup)
      this.tractorGroup = null
    }
    if (this.trailerGroup) {
      this.group.remove(this.trailerGroup)
      this.disposeObject3D(this.trailerGroup)
      this.trailerGroup = null
    }

    // towing > 0 即为卡车+挂车形态（真实数据中存在 towing=1/2 等多种非零值；
    // 不能写死 === 1，否则 towing=2 等值会误入乘用车分支退化为红色单盒）
    if (this.towing > 0) {
      // ===== 卡车 + 挂车模式 =====
      this.tractorGroup = this.createTractorGroup()
      this.group.add(this.tractorGroup)

      // 计算 trailer 长度（参考 lichtblick buildEgoModelMarkers L202-L207）：
      //   trailerLength = vehicleLength
      //     - (TRACTOR_FRONT_EDGE_TO_CENTER + TRACTOR_REAR_AXLE_TO_CENTER + HITCH)
      //   其中：
      //     TRACTOR_FRONT_EDGE_TO_CENTER = TRACTOR_LENGTH/2 = 3.9875
      //     TRACTOR_REAR_AXLE_TO_CENTER  = TRACTOR_CENTER_X = 2.5335
      //     HITCH                         = 0.3
      const trailerLength =
        this.vehicleLength -
        (TRACTOR_LENGTH_METERS / 2 + TRACTOR_CENTER_X_METERS + TRACTOR_REAR_AXLE_TO_HITCH_METERS)
      if (trailerLength > MIN_TRAILER_LENGTH_METERS) {
        this.trailerGroup = this.createTrailerGroup(this.trailerAngle, trailerLength)
        this.group.add(this.trailerGroup)
      } else {
      }
    } else {
      // ===== 乘用车模式（单 CUBE） =====
      this.tractorGroup = this.createCarGroup(
        this.vehicleLength,
        DEFAULT_EGO_WIDTH,
        DEFAULT_EGO_HEIGHT,
        CAR_COLOR,
      )
      this.group.add(this.tractorGroup)
    }
  }

  /**
   * 创建牵引车 Group（固定尺寸，CUBE 中心在后轴前方 CENTER_X 处）。
   *
   * <p>参考 lichtblick makeTractorMarker：
   * <ul>
   *   <li>scale: x=LENGTH, y=WIDTH, z=HEIGHT</li>
   *   <li>position: x=CENTER_X_METERS, y=0, z=HEIGHT/2（底面贴地）</li>
   *   <li>orientation: 单位四元数（朝向 +x）</li>
   * </ul>
   */
  private createTractorGroup(): THREE.Group {
    return this.createBoxGroup(
      TRACTOR_LENGTH_METERS,
      TRACTOR_WIDTH_METERS,
      TRACTOR_HEIGHT_METERS,
      TRACTOR_COLOR,
      TRACTOR_OPACITY,
      TRACTOR_CENTER_X_METERS, // CUBE 中心相对原点的 x 偏移
    )
  }

  /**
   * 创建挂车 Group（动态长度，跟随转向）。
   *
   * <p>参考 lichtblick makeTrailerMarker：
   * <ul>
   *   <li>centerArm = trailerLength/2 - (trailerLength/2 - PIVOT_X - TRAILER_FRONT_TO_PIVOT)</li>
   *   <li>简化：centerArm = trailerLength/2 + PIVOT_X_METERS（pivot 在 trailer 中心前方）</li>
   *   <li>position = (PIVOT_X - centerArm*cos(angle), -centerArm*sin(angle), HEIGHT/2)</li>
   *   <li>orientation = z 轴旋转 angle（四元数 {z: sin(angle/2), w: cos(angle/2)}）</li>
   * </ul>
   */
  private createTrailerGroup(angle: number, trailerLength: number): THREE.Group {
    // centerArm：trailer 几何中心到 pivot 的距离（pivot 在 trailer 中心前方）
    // 参考 lichtblick makeTrailerMarker L276：centerArm = trailerLength/2 - TRAILER_FRONT_TO_PIVOT_METERS
    // 其中 TRAILER_FRONT_TO_PIVOT = TRAILER_LENGTH/2 - TRAILER_CENTER_ARM_METERS
    // 简化推导：centerArm = trailerLength/2 + TRAILER_PIVOT_X_METERS（因为 PIVOT_X 为负，表示 pivot 在 trailer 原点前方）
    const centerArm = trailerLength / 2 + TRAILER_PIVOT_X_METERS

    // trailer CUBE 中心位置（参考 lichtblick makeTrailerMarker L284-L288）：
    //   x = PIVOT_X - centerArm * cos(angle)  （pivot 在 tractor 后方）
    //   y = -centerArm * sin(angle)            （angle > 0 时 trailer 向左偏）
    //   z = HEIGHT/2                            （底面贴地）
    const trailerCenterX = TRAILER_PIVOT_X_METERS - centerArm * Math.cos(angle)
    const trailerCenterY = -centerArm * Math.sin(angle)

    const group = this.createBoxGroup(
      trailerLength,
      TRAILER_WIDTH_METERS,
      TRAILER_HEIGHT_METERS,
      TRAILER_COLOR,
      TRAILER_OPACITY,
      trailerCenterX,
      trailerCenterY,
    )
    // 绕 z 轴旋转 angle（参考 lichtblick makeTrailerMarker orientation：
    //   {x:0, y:0, z: sin(angle/2), w: cos(angle/2)}）
    group.rotation.z = angle
    return group
  }

  /**
   * 创建乘用车 Group（单 CUBE，中心在原点）。
   * 用于 towing !== 1 的乘用车场景。
   */
  private createCarGroup(
    length: number,
    width: number,
    height: number,
    color: number,
  ): THREE.Group {
    return this.createBoxGroup(length, width, height, color, CAR_OPACITY, 0, 0)
  }

  /**
   * 通用 CUBE Group 构造器。
   *
   * <p>参考 lichtblick makeTractorMarker / makeTrailerMarker：
   * <ul>
   *   <li>BoxGeometry(width=length, height=width, depth=height)
   *     —— scene 系 = vehicle frame（+x 前、+y 左、+z 上）：
   *       length 沿 +x（前向）、width 沿 +y（左向）、height 沿 +z（上向）</li>
   *   <li>geo.translate(centerX, centerY, height/2)
   *     —— 移动 CUBE 中心到指定位置 + 底面贴地（z=0）</li>
   *   <li>线框 + 半透明面（俯视图中清晰看到边界）</li>
   * </ul>
   *
   * @param length CUBE 沿 +x（前向）的尺寸
   * @param width  CUBE 沿 +y（左向）的尺寸
   * @param height CUBE 沿 +z（上向）的尺寸
   * @param color  CUBE 颜色
   * @param opacity 透明度
   * @param centerX CUBE 中心在 scene 中的 x 坐标
   * @param centerY CUBE 中心在 scene 中的 y 坐标（默认 0）
   */
  private createBoxGroup(
    length: number,
    width: number,
    height: number,
    color: number,
    opacity: number,
    centerX: number,
    centerY: number = 0,
  ): THREE.Group {
    const boxGroup = new THREE.Group()
    const geo = new THREE.BoxGeometry(length, width, height)
    // 平移让 CUBE 中心到 (centerX, centerY, height/2)（底面贴地 z=0）
    geo.translate(centerX, centerY, height / 2)

    // 线框（EdgesGeometry + LineSegments）
    const edges = new THREE.EdgesGeometry(geo)
    const wireMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity,
    })
    boxGroup.add(new THREE.LineSegments(edges, wireMat))

    // 半透明面（Mesh + DoubleSide）
    const faceMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
    })
    boxGroup.add(new THREE.Mesh(geo, faceMat))
    return boxGroup
  }

  /** 递归释放 Object3D 的 geometry/material */
  private disposeObject3D(obj: THREE.Object3D | null): void {
    if (!obj) return
    obj.traverse((node) => {
      const mesh = node as THREE.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const line = node as THREE.LineSegments
      if (line.material) {
        const mat = line.material as THREE.Material | THREE.Material[]
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
        else mat.dispose()
      }
    })
  }
}
