/**
 * avmPlugin 单测（v18 P1，设计 §12.6 / §12.8 G2）：
 * labelme linestrip 解析（帧级抛错 / shape 级跳过 / 空 shapes 不抛错）/
 * 合成 id 原始数组序号 / selectableIds / isEmpty kind 守卫 /
 * cameraOverlays px→米制变换 / calib=null 空叠画 / 选中提亮加粗 / 类别色。
 *
 * @module pages/GtAnnotationPage/gt/plugins/avmPlugin.test
 */

import { describe, expect, it } from 'vitest'

import type { GtFramePayload } from '../gtPluginRegistry'
import { avmCameraOverlays, avmColor, avmPlugin, parseAvmShapes } from './avmPlugin'

/** labelme linestrip 夹具 */
const linestrip = (label: string, points: unknown[]): Record<string, unknown> => ({
  shape_type: 'linestrip',
  label,
  points,
  flags: {},
  group_id: null,
})

/** labelme 帧根夹具 */
const frame = (shapes: unknown[]): Record<string, unknown> => ({
  version: '6.3.1',
  flag: {},
  shapes,
  imagePath: '000000_1789997452499987000.jpg',
  imageData: null,
  imageHeight: 960,
  imageWidth: 960,
})

const CALIB = { mPerPx: 0.0125, originU: 480, originV: 960 }

describe('parseAvmShapes（F4 边界校验）', () => {
  it('raw 保留原始 shape 全量（含 points）', () => {
    const shape = {
      shape_type: 'linestrip',
      label: 'left',
      points: [
        [480, 960],
        [480, 0],
      ],
      flags: {},
      group_id: null,
    }
    const p = parseAvmShapes({ shapes: [shape] })
    if (p.kind !== 'avm2d') return
    expect(p.shapes[0].raw).toEqual(shape)
  })

  it('left/right linestrip → avm2d payload（calib=null 待 assets 合并）', () => {
    const p = parseAvmShapes(
      frame([
        linestrip('left', [[331.46, 960], [348.79, 0]]),
        linestrip('right', [[618.65, 960], [633.21, 0]]),
      ]),
    )
    expect(p.kind).toBe('avm2d')
    if (p.kind !== 'avm2d') return
    expect(p.calib).toBeNull()
    expect(p.shapes.map((s) => s.id)).toEqual(['left#0', 'right#1'])
    expect(p.shapes[0].points).toEqual([[331.46, 960], [348.79, 0]])
    expect(avmPlugin.isEmpty(p)).toBe(false)
  })

  it('空 shapes 不抛错（isEmpty=true，toast 归因）', () => {
    const p = parseAvmShapes(frame([]))
    expect(p.kind === 'avm2d' && p.shapes).toEqual([])
    expect(avmPlugin.isEmpty(p)).toBe(true)
  })

  it('帧级非法抛错（根非对象 / shapes 非数组 / 缺 shapes）', () => {
    expect(() => parseAvmShapes(null)).toThrow()
    expect(() => parseAvmShapes({})).toThrow()
    expect(() => parseAvmShapes({ shapes: 'x' })).toThrow()
  })

  it('shape 级非法整条跳过（非 linestrip / 缺 label / 点 <2 / 点非有限）', () => {
    const p = parseAvmShapes(
      frame([
        { ...linestrip('left', [[0, 0], [1, 1]]), shape_type: 'rectangle' },
        { shape_type: 'linestrip', points: [[0, 0], [1, 1]] }, // 缺 label
        linestrip('', [[0, 0], [1, 1]]), // 空 label
        linestrip('left', [[0, 0]]), // 单点
        linestrip('left', [[0, NaN], [1, 1]]), // 非有限
        linestrip('left', [[0, 0], 'x']), // 点非数组
        null, // 非对象
        linestrip('right', [[618, 960], [633, 0]]), // 唯一合法
      ]),
    )
    expect(p.kind === 'avm2d' && p.shapes.map((s) => s.id)).toEqual(['right#7'])
  })

  it('合成 id 用原始数组序号（跳过项不重编号）', () => {
    const p = parseAvmShapes(
      frame([{ shape_type: 'polygon', label: 'x', points: [] }, linestrip('left', [[0, 0], [1, 1]])]),
    )
    expect(p.kind === 'avm2d' && p.shapes[0].id).toBe('left#1')
  })

  it('selectableIds = shapes id 清单；kind 守卫返回 []', () => {
    const p = parseAvmShapes(frame([linestrip('left', [[0, 0], [1, 1]])]))
    expect(avmPlugin.selectableIds(p)).toEqual(['left#0'])
    const o: GtFramePayload = { kind: 'objects3d', objects: [] }
    expect(avmPlugin.selectableIds(o)).toEqual([])
    expect(avmPlugin.isEmpty(o)).toBe(false)
  })

  it('插件契约：nearest 对齐（50ms 容差 / 不交叉序号）+ 纯点云 + 资产/叠画/列表齐备', () => {
    expect(avmPlugin.align).toEqual({ mode: 'nearest', toleranceMs: 50, crossSeq: false })
    expect(avmPlugin.needsPointCloud).toBe(true)
    expect(avmPlugin.assets).toBeDefined()
    expect(avmPlugin.cameraOverlays).toBeDefined()
    expect(avmPlugin.ListPanel).toBeDefined()
  })
})

describe('avmCameraOverlays（px→米制折线）', () => {
  const payload = (calib: typeof CALIB | null): GtFramePayload => ({
    kind: 'avm2d',
    shapes: [
      { id: 'left#0', label: 'left', points: [[480, 960], [480, 0]] },
      { id: 'right#1', label: 'right', points: [[618, 960], [633, 0]] },
    ],
    calib,
  })

  it('calib=null → 空叠画（不绘 GT，拍板 2）', () => {
    const o = avmCameraOverlays(payload(null), null)
    expect(o.lines).toEqual([])
    expect(o.ids).toEqual([])
  })

  it('坐标变换 x=(originV−v)·s, y=(originU−u)·s, z=0', () => {
    const o = avmCameraOverlays(payload(CALIB), null)
    expect(o.lines[0]).toEqual([
      { x: 0, y: 0, z: 0 },
      { x: 12, y: 0, z: 0 },
    ])
    // right#1: u=618 → y=(480−618)·0.0125=−1.725；v=960 → x=0
    expect(o.lines[1][0]).toEqual({ x: 0, y: -1.725, z: 0 })
    expect(o.ids).toEqual(['left#0', 'right#1'])
    expect(o.colors).toEqual(['#22c55e', '#f97316'])
    expect(o.widths).toEqual([2, 2])
  })

  it('centers = 顶点均值（深度排序锚点）', () => {
    const o = avmCameraOverlays(payload(CALIB), null)
    expect(o.centers[0]).toEqual({ x: 6, y: 0, z: 0 })
  })

  it('选中提亮（向白 lerp）+ 加粗；未选中不变', () => {
    const o = avmCameraOverlays(payload(CALIB), 'left#0')
    expect(o.widths).toEqual([3, 2])
    expect(o.colors[0]).not.toBe('#22c55e')
    expect(o.colors[1]).toBe('#f97316')
  })

  it('arrows 逐线恒 true（常开）；前向线(dx>0)保持原点序', () => {
    const o = avmCameraOverlays(payload(CALIB), null)
    expect(o.arrows).toEqual([true, true])
    expect(o.lines[0][0].x).toBe(0)
  })

  it('净位移 dx<0 → 反序点序（语义前向）；centers 均值不受反序影响', () => {
    const p: GtFramePayload = {
      kind: 'avm2d',
      // v 0→960 ⇒ x=(960−v)·s 由 12→0（−x 反向），反序后归一前向
      shapes: [{ id: 'left#0', label: 'left', points: [[480, 0], [480, 960]] }],
      calib: CALIB,
    }
    const o = avmCameraOverlays(p, null)
    expect(o.lines[0]).toEqual([
      { x: 0, y: 0, z: 0 },
      { x: 12, y: 0, z: 0 },
    ])
    expect(o.arrows).toEqual([true])
    expect(o.centers[0]).toEqual({ x: 6, y: 0, z: 0 })
  })

  it('kind 守卫：objects3d payload → 空叠画', () => {
    const o = avmCameraOverlays({ kind: 'objects3d', objects: [] }, null)
    expect(o.lines).toEqual([])
  })

  it('未知 label 兜底灰', () => {
    expect(avmColor('left')).toBe('#22c55e')
    expect(avmColor('right')).toBe('#f97316')
    expect(avmColor('other')).toBe('#94a3b8')
  })
})
