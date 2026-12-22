/**
 * avmPlugin —— avm GT 类型插件（v18 P1，设计 §12.4 / §12.6）
 *
 * <p>labelme 6.3.1 shapes[]（linestrip，label=left/right）→ AvmShape[]；
 * 帧级非法（根非对象 / shapes 非数组）抛错交 loader 标记损坏帧（F4）；
 * 空 shapes 不抛错（isEmpty=true，toast 归因）；shape 级非法整条跳过。
 * 合成 id = `${label}#${shapes 数组序号}`（无跟踪信息）。
 *
 * <p>对齐 = nearest（相机钟 ≠ 主钟，容差 50ms，不做序号交叉）；右栏保留纯点云
 * （needsPointCloud=true，拍板 1）；标定经 assets.ensure（bev_lut.npz，版本级缓存）。
 *
 * <p>cameraOverlays：BEV px → 米制折线（x=(originV−v)·s, y=(originU−u)·s, z=0）
 * 喂 CameraCell annotationLines 既有通道（投影 + 近平面裁剪 + 反选 + 深度排序全复用）；
 * calib=null → 空叠画（不绘 GT，拍板 2）。left=#22c55e / right=#f97316，
 * 选中提亮（向白 lerp 0.6）+ 加粗，与 objects3d 通道一致。
 *
 * @module pages/GtAnnotationPage/gt/plugins/avmPlugin
 */

import { Color } from 'three'

import type { AnnotationPoint } from '../../../../utils/projection'
import { ensureAvmCalib } from '../avmBevCalib'
import { lazyPanel } from '../gtListPanel'
import type { AvmShape } from '../gtTypes'
import type { GtCameraOverlays, GtFramePayload, GtTypePlugin } from '../gtPluginRegistry'

/** left/right 类别色（未知 label 兜底灰） */
export const AVM_LABEL_COLORS: Readonly<Record<string, string>> = {
  left: '#22c55e',
  right: '#f97316',
}
const FALLBACK_COLOR = '#94a3b8'

/** 选中提亮 / 线宽（与 GtCameraGrid objects3d 通道一致） */
const SELECT_LERP = 0.6
const LINE_WIDTH = 2
const SELECT_LINE_WIDTH = 3

/** avm 标签色（列表色点 / 相机线带共用） */
export function avmColor(label: string): string {
  return AVM_LABEL_COLORS[label] ?? FALLBACK_COLOR
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

/**
 * F4 边界校验：labelme 帧根 → avm2d payload（calib=null，由 useGtFrame 经 assets.ensure 合并）。
 * 帧级非法抛错；shape 级（非 linestrip / 缺 label / 点 <2 / 点非有限）整条跳过。
 */
export function parseAvmShapes(raw: unknown): GtFramePayload {
  if (raw === null || typeof raw !== 'object') {
    throw new Error('avm 帧根节点非对象')
  }
  const shapes = (raw as { shapes?: unknown }).shapes
  if (!Array.isArray(shapes)) {
    throw new Error('avm 帧缺少 shapes 数组')
  }
  const result: AvmShape[] = []
  shapes.forEach((item, i) => {
    if (item === null || typeof item !== 'object') return
    const s = item as Record<string, unknown>
    if (s.shape_type !== 'linestrip') return
    if (typeof s.label !== 'string' || s.label.length === 0) return
    if (!Array.isArray(s.points) || s.points.length < 2) return
    const pts: [number, number][] = []
    for (const p of s.points) {
      if (!Array.isArray(p) || p.length !== 2 || !isFiniteNum(p[0]) || !isFiniteNum(p[1])) return
      pts.push([p[0], p[1]])
    }
    result.push({ id: `${s.label}#${i}`, label: s.label, points: pts, raw: s })
  })
  return { kind: 'avm2d', shapes: result, calib: null }
}

/** BEV px → 米制折线叠画（calib=null → 空；centers=顶点均值，供重叠命中深度排序） */
export function avmCameraOverlays(
  p: GtFramePayload,
  selectedId: string | null,
): GtCameraOverlays {
  const out: GtCameraOverlays = { lines: [], colors: [], widths: [], ids: [], centers: [], arrows: [] }
  if (p.kind !== 'avm2d' || !p.calib) return out
  const { mPerPx, originU, originV } = p.calib
  const white = new Color(0xffffff)
  for (const s of p.shapes) {
    const isSelected = s.id === selectedId
    const base = avmColor(s.label)
    out.colors.push(isSelected ? new Color(base).lerp(white, SELECT_LERP).getStyle() : base)
    out.widths.push(isSelected ? SELECT_LINE_WIDTH : LINE_WIDTH)
    out.ids.push(s.id)
    const pts: AnnotationPoint[] = s.points.map(([u, v]) => ({
      x: (originV - v) * mPerPx,
      y: (originU - u) * mPerPx,
      z: 0,
    }))
    // 语义前向(+x)：净位移 dx<0 → 反序点序（米制空间判定），方向箭头顺点序朝前；
    // 反序不改折线视觉与 centers（均值），横向线(dx≥0)保持原点序
    if (pts.length >= 2 && pts[pts.length - 1].x - pts[0].x < 0) pts.reverse()
    out.lines.push(pts)
    out.arrows.push(true)
    const cx = pts.reduce((a, q) => a + q.x, 0) / pts.length
    const cy = pts.reduce((a, q) => a + q.y, 0) / pts.length
    out.centers.push({ x: cx, y: cy, z: 0 })
  }
  return out
}

/** avm 专用插件（注册表 dedicated.avm） */
export const avmPlugin: GtTypePlugin = {
  kind: 'avm2d',
  align: { mode: 'nearest', toleranceMs: 50, crossSeq: false },
  parse: parseAvmShapes,
  isEmpty: (p) => p.kind === 'avm2d' && p.shapes.length === 0,
  toastOnEmpty: true,
  needsPointCloud: true,
  selectableIds: (p) => (p.kind === 'avm2d' ? p.shapes.map((s) => s.id) : []),
  ListPanel: lazyPanel(() => import('../../components/AvmShapeList')),
  // 版本级标定合并入 payload（ensureAvmCalib 内部缓存含 null；行为与 P1 零差）
  assets: {
    ensure: async (ctx, payload) => {
      const calib = await ensureAvmCalib(ctx)
      return payload.kind === 'avm2d' ? { ...payload, calib } : payload
    },
  },
  cameraOverlays: avmCameraOverlays,
}
