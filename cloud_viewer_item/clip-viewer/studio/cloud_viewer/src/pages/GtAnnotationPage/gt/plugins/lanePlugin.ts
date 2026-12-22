/**
 * lanePlugin —— lane_bev_2d GT 类型插件（GT_HDMAP_V4 车道线）
 *
 * <p>帧内 lanelines / curblines / lane_marklines 三数组 → LaneLine[]（米制折线，
 * 自车系 +x 前 / +y 左 / +z 上）；lane_group / curb_group / lane_mark_group 仅作
 * 列表分组元数据（line_ids 引用 instance_id，不新增几何）。
 * 帧级非法（根非对象 / 三数组全缺 / 非 ego 且 global2ego 非法）抛错交 loader 标记损坏帧（F4）；
 * 空线不抛错（isEmpty=true，toastOnEmpty 归因）；线级非法整条跳过。
 * 合成 id = `${category}:${instance_id}#${piece_index}`（同实例多段各自可选中）。
 *
 * <p>坐标系：coordinate_system='ego' 直接用 points；非 ego 按帧内 global2ego
 * （column_vector 约定：ego_xyz_h = global2ego @ global_xyz_h）换算到自车系。
 *
 * <p>对齐 = nearest（相机钟 ≠ 主钟，容差 50ms，不做序号交叉）；右栏保留纯点云
 * （needsPointCloud=true）；无版本级资产（assets 缺省）。
 *
 * <p>cameraOverlays：米制折线直接喂 CameraCell annotationLines 既有通道
 * （投影 + 近平面裁剪 + 反选 + 深度排序全复用）；色 = 类别 × color 属性，
 * 选中提亮（向白 lerp 0.6）+ 加粗，与 avm / objects3d 通道一致。
 *
 * @module pages/GtAnnotationPage/gt/plugins/lanePlugin
 */

import { Color } from 'three'

import type { AnnotationPoint } from '../../../../utils/projection'
import { lazyPanel } from '../gtListPanel'
import type { LaneCategory, LaneGroup, LaneLine } from '../gtTypes'
import type { GtCameraOverlays, GtFramePayload, GtTypePlugin } from '../gtPluginRegistry'

/** 类别 × color 属性色表（未知 color 按类别兜底色） */
const CATEGORY_COLORS: Readonly<
  Record<LaneCategory, { fallback: string; byColor: Readonly<Record<string, string>> }>
> = {
  lane: { fallback: '#94a3b8', byColor: { white: '#22c55e', yellow: '#eab308' } },
  curb: { fallback: '#f97316', byColor: { white: '#fdba74', yellow: '#f59e0b' } },
  mark: { fallback: '#a78bfa', byColor: { white: '#a78bfa', yellow: '#facc15' } },
}

/** 选中提亮 / 线宽（与 avm / GtCameraGrid objects3d 通道一致） */
const SELECT_LERP = 0.6
const LINE_WIDTH = 2
const SELECT_LINE_WIDTH = 3

/** 车道线色（列表色点 / 相机折线共用） */
export function laneLineColor(category: LaneCategory, color: string): string {
  const entry = CATEGORY_COLORS[category]
  return entry.byColor[color] ?? entry.fallback
}

/** 三数组源 → 类别 / 组键映射（解析顺序 = 列表展示顺序） */
const CATEGORY_KEYS: ReadonlyArray<{ key: string; category: LaneCategory; groupKey: string }> = [
  { key: 'lanelines', category: 'lane', groupKey: 'lane_group' },
  { key: 'curblines', category: 'curb', groupKey: 'curb_group' },
  { key: 'lane_marklines', category: 'mark', groupKey: 'lane_mark_group' },
]

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function isFiniteTriple(v: unknown): v is [number, number, number] {
  return (
    Array.isArray(v) &&
    v.length === 3 &&
    v.every((n) => typeof n === 'number' && Number.isFinite(n))
  )
}

/** 4×4 有限数值矩阵校验（global2ego；非法 → null） */
function sanitizeMat4(raw: unknown): number[][] | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null
  const rows: number[][] = []
  for (const row of raw) {
    if (!Array.isArray(row) || row.length !== 4 || !row.every(isFiniteNum)) return null
    rows.push(row as number[])
  }
  return rows
}

/** column_vector 约定：ego_xyz_h = M @ global_xyz_h（齐次 w=1，取前三行） */
function applyMat4(m: number[][], p: [number, number, number]): [number, number, number] {
  const [x, y, z] = p
  return [
    m[0][0] * x + m[0][1] * y + m[0][2] * z + m[0][3],
    m[1][0] * x + m[1][1] * y + m[1][2] * z + m[1][3],
    m[2][0] * x + m[2][1] * y + m[2][2] * z + m[2][3],
  ]
}

/**
 * F4 边界校验：GT_HDMAP_V4 帧根 → lane2d payload。
 * 帧级非法抛错；线级（缺 instance_id / 点 <2 / 点非有限三元）整条跳过；
 * 组级（缺 group_id）跳过。非 ego 帧 points 经 global2ego 换算到自车系。
 */
export function parseLaneFrame(raw: unknown): GtFramePayload {
  if (raw === null || typeof raw !== 'object') {
    throw new Error('lane 帧根节点非对象')
  }
  const root = raw as Record<string, unknown>
  if (!CATEGORY_KEYS.some(({ key }) => Array.isArray(root[key]))) {
    throw new Error('lane 帧缺少线数组（lanelines / curblines / lane_marklines）')
  }

  // 坐标系：ego 直接用 points；非 ego 需合法 global2ego（否则无法定位渲染，帧级抛错）
  const cs = typeof root.coordinate_system === 'string' ? root.coordinate_system : 'ego'
  let toEgo: ((p: [number, number, number]) => [number, number, number]) | null = null
  if (cs !== 'ego') {
    const m = sanitizeMat4(root.global2ego)
    if (!m) throw new Error('lane 帧 coordinate_system 非 ego 且 global2ego 缺失/非法')
    toEgo = (p) => applyMat4(m, p)
  }

  const lines: LaneLine[] = []
  const groups: LaneGroup[] = []
  for (const { key, category, groupKey } of CATEGORY_KEYS) {
    // 组元数据先行：line_ids 引用 instance_id → 反查表（同实例多 piece 共享组归属）
    const groupIdsByInstance = new Map<number, number[]>()
    const rawGroups = root[groupKey]
    if (Array.isArray(rawGroups)) {
      for (const g of rawGroups) {
        if (g === null || typeof g !== 'object') continue
        const go = g as Record<string, unknown>
        if (!isFiniteNum(go.group_id)) continue
        const lineIds = Array.isArray(go.line_ids) ? go.line_ids.filter(isFiniteNum) : []
        groups.push({
          category,
          groupId: go.group_id,
          type: typeof go.type === 'string' ? go.type : '',
          lineIds,
        })
        for (const id of lineIds) {
          const list = groupIdsByInstance.get(id)
          if (list) list.push(go.group_id)
          else groupIdsByInstance.set(id, [go.group_id])
        }
      }
    }

    const rawLines = root[key]
    if (!Array.isArray(rawLines)) continue
    for (const item of rawLines) {
      if (item === null || typeof item !== 'object') continue
      const o = item as Record<string, unknown>
      if (!isFiniteNum(o.instance_id)) continue
      if (!Array.isArray(o.points) || o.points.length < 2) continue
      const pts: [number, number, number][] = []
      let valid = true
      for (const p of o.points) {
        if (!isFiniteTriple(p)) {
          valid = false
          break
        }
        pts.push(toEgo ? toEgo(p) : p)
      }
      if (!valid) continue
      const pieceIndex = isFiniteNum(o.piece_index) ? o.piece_index : 0
      lines.push({
        id: `${category}:${o.instance_id}#${pieceIndex}`,
        category,
        instanceId: o.instance_id,
        pieceIndex,
        cls: typeof o.class === 'string' ? o.class : '',
        subclass: typeof o.subclass === 'string' ? o.subclass : '',
        color: typeof o.color === 'string' ? o.color : '',
        points: pts,
        groupIds: groupIdsByInstance.get(o.instance_id) ?? [],
        raw: o,
      })
    }
  }
  return { kind: 'lane2d', lines, groups }
}

/** 米制折线叠画（centers=顶点均值，供重叠命中深度排序） */
export function laneCameraOverlays(
  p: GtFramePayload,
  selectedId: string | null,
): GtCameraOverlays {
  const out: GtCameraOverlays = { lines: [], colors: [], widths: [], ids: [], centers: [], arrows: [] }
  if (p.kind !== 'lane2d') return out
  const white = new Color(0xffffff)
  for (const ln of p.lines) {
    const isSelected = ln.id === selectedId
    const base = laneLineColor(ln.category, ln.color)
    out.colors.push(isSelected ? new Color(base).lerp(white, SELECT_LERP).getStyle() : base)
    out.widths.push(isSelected ? SELECT_LINE_WIDTH : LINE_WIDTH)
    out.ids.push(ln.id)
    const pts: AnnotationPoint[] = ln.points.map(([x, y, z]) => ({ x, y, z }))
    // 语义前向(+x)：净位移 dx<0 → 反序点序（米制空间判定），方向箭头顺点序朝前；
    // 反序不改折线视觉与 centers（均值），横向线(dx≥0)保持原点序
    if (pts.length >= 2 && pts[pts.length - 1].x - pts[0].x < 0) pts.reverse()
    out.lines.push(pts)
    out.arrows.push(true)
    const cx = pts.reduce((a, q) => a + q.x, 0) / pts.length
    const cy = pts.reduce((a, q) => a + q.y, 0) / pts.length
    const cz = pts.reduce((a, q) => a + q.z, 0) / pts.length
    out.centers.push({ x: cx, y: cy, z: cz })
  }
  return out
}

/** lane_bev_2d 专用插件（注册表 dedicated.lane_bev_2d） */
export const lanePlugin: GtTypePlugin = {
  kind: 'lane2d',
  align: { mode: 'nearest', toleranceMs: 50, crossSeq: false },
  parse: parseLaneFrame,
  isEmpty: (p) => p.kind === 'lane2d' && p.lines.length === 0,
  toastOnEmpty: true,
  needsPointCloud: true,
  selectableIds: (p) => (p.kind === 'lane2d' ? p.lines.map((l) => l.id) : []),
  ListPanel: lazyPanel(() => import('../../components/LaneLineList')),
  cameraOverlays: laneCameraOverlays,
}
