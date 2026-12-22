/**
 * EM 车道线 Layer（namespace 分项版，逐项对齐 lichtblick emLanesConverter + RenderableLineStrip）
 *
 * <p>从 {@code /perception/em/lanes} 读取每帧的车道线数据，按 4 个 namespace
 * 分项渲染（每项一个独立 Group，可单独显隐，对齐 lichtblick TopicMarkers 的
 * namespace 显隐机制）。
 *
 * <h3>绘制方式（完全对齐 lichtblick，不允许自行发挥）</h3>
 * <p>lichtblick 的 em/lanes marker 走 {@code makeLineStrip}（无 ribbon 标记）→
 * {@code RenderableLineStrip} 的 <b>native THREE.Line 分支</b>（1px 线），
 * 而非宽线。渲染参数照抄 {@code RenderableLineStrip.#updateNativeLine}：
 * <ul>
 *   <li>{@code depthTest=false} + {@code renderOrder=10000+id}：em/lanes 特判
 *       {@code renderOnTop=true}，车道线永远画在最上层不被网格遮挡</li>
 *   <li>{@code depthWrite=false}（renderOnTop 时恒为 false）</li>
 *   <li>opacity=color.a（boundary 颜色常量 a=1 即不透明）</li>
 * </ul>
 *
 * <h3>颜色与样式（照抄 laneAndPathConverters.ts emLanesConverter L1620-1691）</h3>
 * <ul>
 *   <li>lane_mark：EM_LANE_MARK_COLOR 白 + withAlpha 0.5；type===1 时虚线
 *       （EM_LANE_DASH_STYLE dashLength=1.2 / gapLength=0.8），其余实线</li>
 *   <li>lane_center：EM_LANE_CENTER_COLOR 红 + withAlpha 0.2，<b>实线</b>
 *       （源码注释：RViz renders the center line as a low-alpha solid line）</li>
 *   <li>left_boundary：红，颜色常量 a=1（不额外加透明度）</li>
 *   <li>right_boundary：蓝，颜色常量 a=1（不额外加透明度）</li>
 * </ul>
 *
 * <h3>点处理（照抄 toLanePoints / converter）</h3>
 * <ul>
 *   <li>lane_mark / lane_center：相邻点间距 &gt; 5m 才保留（抽稀）</li>
 *   <li>boundary：不抽稀，z 强制置 0</li>
 * </ul>
 *
 * <h3>扩展方式</h3>
 * <p>后续新增分项（如 emergency_lane / label / stop_line）：
 * 在 {@link NAMESPACES} 加一项 + 新增对应 Group 与渲染分支即可，架构不变。
 *
 * @module QuickAnnotateView/layers/instances/EmLanesLayer
 */

import * as THREE from 'three'
import type { LayerContext, LayerFrameData, NamespaceMeta, TopicLayer } from '../types'
import type { EmLanesPayload, EmRoadBoundaryPoint, Vec3 } from '@/services/topicData'
import { disposeObjectTree } from './lineRendering'

/** Layer 订阅的 topic 通道 */
const TOPICS = ['perception/em/lanes'] as const

/** namespace 分项标识 */
const NS = {
  LANE_MARK: 'lane_mark',
  LANE_CENTER: 'lane_center',
  LEFT_BOUNDARY: 'left_boundary',
  RIGHT_BOUNDARY: 'right_boundary',
} as const

/**
 * 颜色常量（逐项照抄 lichtblick colors.ts L92-95）
 */
/** 车道标线白（EM_LANE_MARK_COLOR，普通标线 withAlpha 0.5） */
const LANE_MARK_COLOR = 0xffffff
const LANE_MARK_OPACITY = 0.5
/** laneType === 1 判虚线（lichtblick L1633） */
const LANE_MARK_DASHED_TYPE = 1
/** 虚线参数（EM_LANE_DASH_STYLE = { dashLength: 1.2, gapLength: 0.8 }） */
const DASH_SIZE = 1.2
const GAP_SIZE = 0.8
/** 中心线红（EM_LANE_CENTER_COLOR，withAlpha 0.2） */
const CENTER_LINE_COLOR = 0xff0000
const CENTER_LINE_OPACITY = 0.2
/** 左边界红（EM_LANE_LEFT_BOUNDARY_COLOR，a=1 不透明） */
const LEFT_BOUNDARY_COLOR = 0xff0000
/** 右边界蓝（EM_LANE_RIGHT_BOUNDARY_COLOR，a=1 不透明） */
const RIGHT_BOUNDARY_COLOR = 0x0000ff
/** 渲染层级（照抄 EM_LANE_OVERLAY_RENDER_ORDER=10000，+ markerId 保序） */
const RENDER_ORDER_BASE = 10000
/** 抽稀间距阈值（照抄 toLanePoints：间距 > 5m 才保留） */
const DOWNSAMPLE_DISTANCE = 5

export class EmLanesLayer implements TopicLayer {
  readonly layerId = 'em_lanes'
  readonly topics = TOPICS
  readonly defaultVisible = true

  /** 父 Group（加入 scene），内含 4 个 namespace 子 Group */
  private group: THREE.Group | null = null
  /** namespace → 子 Group（每分项独立显隐 + 独立重建） */
  private nsGroups = new Map<string, THREE.Group>()

  namespaces(): readonly NamespaceMeta[] {
    return [
      { id: NS.LANE_MARK, label: '车道标线', defaultVisible: true },
      { id: NS.LANE_CENTER, label: '中心线', defaultVisible: true },
      { id: NS.LEFT_BOUNDARY, label: '左边界', defaultVisible: true },
      { id: NS.RIGHT_BOUNDARY, label: '右边界', defaultVisible: true },
    ]
  }

  setNamespaceVisible(nsId: string, visible: boolean): void {
    const g = this.nsGroups.get(nsId)
    if (g) g.visible = visible
  }

  init(ctx: LayerContext): void {
    if (this.group) return
    this.group = new THREE.Group()
    this.group.name = 'em_lanes'
    for (const meta of this.namespaces()) {
      const g = new THREE.Group()
      g.name = `em_lanes/${meta.id}`
      this.nsGroups.set(meta.id, g)
      this.group.add(g)
    }
    ctx.scene.add(this.group)
  }

  updateFrame(
    frameData: LayerFrameData,
    _ctx: LayerContext,
    retainedTopics?: ReadonlySet<string>,
  ): void {
    if (!this.group) return

    const frame = frameData.get('perception/em/lanes')
    const payload = frame?.payload as EmLanesPayload | undefined
    if (!payload) {
      // 无数据：连续播放保留上一帧车道线（避免闪烁），seek 跳转则清空（避免陈旧误导）
      if (retainedTopics?.has('perception/em/lanes')) return
      this.clearAll()
      return
    }

    // 清空上一帧的所有车道线（重建策略）
    this.clearAll()

    // 1. lane_mark：白色 α0.5；type===1 虚线，其余实线（照抄 L1620-1638）
    let markId = 0
    if (Array.isArray(payload.lane_mark)) {
      for (const mark of payload.lane_mark) {
        const points = downsample(mark.pts_vehicle_coord)
        if (points.length < 2) continue
        const dashed = extractType(mark.type) === LANE_MARK_DASHED_TYPE
        this.addLine(NS.LANE_MARK, points, LANE_MARK_COLOR, LANE_MARK_OPACITY, dashed, markId++)
      }
    }

    // 2. lane_center：红色 α0.2 实线（照抄 L1640-1665，RViz 风格低透明实线）
    // 字段名为 pts_center（对齐 msg_defs.py LaneInfo，非 center_line）
    let centerId = 0
    if (Array.isArray(payload.lane_info)) {
      for (const info of payload.lane_info) {
        const points = downsample(info.pts_center)
        if (points.length < 2) continue
        this.addLine(NS.LANE_CENTER, points, CENTER_LINE_COLOR, CENTER_LINE_OPACITY, false, centerId++)
      }
    }

    // 3. left_boundary：红 α=1 实线，不抽稀，z 置 0（照抄 L1667-1678）
    if (Array.isArray(payload.left_road_boudary)) {
      const points = flattenZ(payload.left_road_boudary)
      if (points.length >= 2) {
        this.addLine(NS.LEFT_BOUNDARY, points, LEFT_BOUNDARY_COLOR, 1, false, 0)
      }
    }

    // 4. right_boundary：蓝 α=1 实线，不抽稀，z 置 0（照抄 L1680-1691）
    if (Array.isArray(payload.right_road_boudary)) {
      const points = flattenZ(payload.right_road_boudary)
      if (points.length >= 2) {
        this.addLine(NS.RIGHT_BOUNDARY, points, RIGHT_BOUNDARY_COLOR, 1, false, 0)
      }
    }
  }

  dispose(ctx: LayerContext): void {
    if (!this.group) return
    this.clearAll()
    ctx.scene.remove(this.group)
    this.nsGroups.clear()
    this.group = null
  }

  /**
   * 向指定 namespace 分组添加一条原生 1px 线。
   *
   * <p>材质参数照抄 RenderableLineStrip.#updateNativeLine（renderOnTop=true 分支）：
   * depthTest=false / depthWrite=false / renderOrder=10000+id。
   * z 不做任何抬升（lichtblick 车道线 z=0，靠 depthTest=false 保证可见）。
   */
  private addLine(
    nsId: string,
    points: THREE.Vector3[],
    color: number,
    opacity: number,
    dashed: boolean,
    markerId: number,
  ): void {
    const g = this.nsGroups.get(nsId)
    if (!g) return
    const geometry = new THREE.BufferGeometry().setFromPoints(points)
    const transparent = opacity < 1
    const material = dashed
      ? new THREE.LineDashedMaterial({
          color,
          opacity,
          transparent,
          dashSize: DASH_SIZE,
          gapSize: GAP_SIZE,
          depthTest: false,
          depthWrite: false,
        })
      : new THREE.LineBasicMaterial({
          color,
          opacity,
          transparent,
          depthTest: false,
          depthWrite: false,
        })
    const line = new THREE.Line(geometry, material)
    // LineDashedMaterial 必须 computeLineDistances 才能显示虚线（lichtblick L319）
    if (dashed) line.computeLineDistances()
    line.renderOrder = RENDER_ORDER_BASE + markerId
    g.add(line)
  }

  /** 清空所有 namespace 分组内容（释放 geometry/material） */
  private clearAll(): void {
    for (const g of this.nsGroups.values()) {
      disposeObjectTree(g)
      g.clear()
    }
  }
}

/**
 * mark.type 枚举值提取（照抄 extractEnumValue(mark.type, "type")：
 * 兼容数字与 { value } 包装两种格式）
 */
function extractType(type: unknown): number {
  if (typeof type === 'number') return type
  if (type && typeof type === 'object' && 'value' in type) {
    return Number((type as { value: unknown }).value ?? 0)
  }
  return 0
}

/**
 * 点抽稀（照抄 toLanePoints：保留与上一个保留点间距 > 5m 的点）
 */
function downsample(points: Vec3[] | undefined): THREE.Vector3[] {
  if (!Array.isArray(points)) return []
  const sampled: THREE.Vector3[] = []
  for (const source of points) {
    const x = Number(source?.x ?? 0)
    const y = Number(source?.y ?? 0)
    const z = Number(source?.z ?? 0)
    const last = sampled[sampled.length - 1]
    if (!last || Math.hypot(x - last.x, y - last.y) > DOWNSAMPLE_DISTANCE) {
      sampled.push(new THREE.Vector3(x, y, z))
    }
  }
  return sampled
}

/**
 * 边界点：不抽稀，z 强制置 0（照抄 converter 对 left/right_road_boudary 的处理）。
 *
 * <p>边界是扁平点数组（元素直接 {x, y, road_boundary_type}），
 * 与 lane_mark 的嵌套 { pts_vehicle_coord } 结构不同。
 */
function flattenZ(boundaries: EmRoadBoundaryPoint[]): THREE.Vector3[] {
  const flat: THREE.Vector3[] = []
  for (const p of boundaries) {
    flat.push(new THREE.Vector3(Number(p?.x ?? 0), Number(p?.y ?? 0), 0))
  }
  return flat
}
