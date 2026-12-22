/**
 * lanePlugin 单测（lane_bev_2d / GT_HDMAP_V4）：
 * 三数组解析（帧级抛错 / 线级跳过 / 空线不抛错）/ 合成 id category:instance#piece /
 * ego 直用 / 非 ego global2ego 换算 / groups 元数据反查 / selectableIds / isEmpty kind 守卫 /
 * cameraOverlays 米制直喂 / 选中提亮加粗 / 类别×color 色表 / 插件契约。
 *
 * @module pages/GtAnnotationPage/gt/plugins/lanePlugin.test
 */

import { describe, expect, it } from 'vitest'

import type { GtFramePayload } from '../gtPluginRegistry'
import { laneCameraOverlays, laneLineColor, lanePlugin, parseLaneFrame } from './lanePlugin'

/** GT_HDMAP_V4 单线夹具 */
const line = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  instance_id: 1,
  source_instance_id: 1,
  piece_index: 0,
  type: 0,
  class: 'solid',
  subclass: 'other',
  color: 'white',
  orientation: 'forward',
  legacy_color: 0,
  is_road_boundary: false,
  points: [
    [10, 2, 0],
    [20, 2, 0],
  ],
  ...over,
})

/** GT_HDMAP_V4 帧根夹具 */
const frame = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  coordinate_system: 'ego',
  global_coordinate_system: 'aligned_map',
  forward_range_meters: [0, 150],
  lateral_range_meters: [-20, 20],
  frame: { ts: 1785488083599890000, selected_pose_index: 0 },
  global2ego_convention: 'column_vector: ego_xyz_h = global2ego @ aligned_map_xyz_h',
  global2ego: [
    [1, 0, 0, 0],
    [0, 1, 0, 0],
    [0, 0, 1, 0],
    [0, 0, 0, 1],
  ],
  lanelines: [line()],
  curblines: [],
  lane_marklines: [],
  lane_group: [],
  curb_group: [],
  lane_mark_group: [],
  meta: { source: 'full_map_per_frame' },
  ...over,
})

describe('parseLaneFrame（F4 边界校验）', () => {
  it('raw 保留原始 item 全量（含 points 与额外属性）', () => {
    const item = {
      instance_id: 1,
      piece_index: 0,
      class: 'solid',
      color: 'white',
      orientation: 'forward',
      points: [
        [10, 2, -0.1],
        [20, 2, -0.2],
      ],
    }
    const p = parseLaneFrame({ coordinate_system: 'ego', lanelines: [item] })
    if (p.kind !== 'lane2d') return
    expect(p.lines[0].raw).toEqual(item)
  })

  it('三数组 → lane2d payload（id = category:instance#piece；ego 直用 points）', () => {
    const p = parseLaneFrame(
      frame({
        lanelines: [line(), line({ instance_id: 2, piece_index: 1, class: 'dash' })],
        curblines: [line({ instance_id: 1, class: 'fence', color: 'other' })],
        lane_marklines: [line({ instance_id: 29, class: 'landmark' })],
      }),
    )
    expect(p.kind).toBe('lane2d')
    if (p.kind !== 'lane2d') return
    expect(p.lines.map((l) => l.id)).toEqual(['lane:1#0', 'lane:2#1', 'curb:1#0', 'mark:29#0'])
    expect(p.lines[0].points).toEqual([
      [10, 2, 0],
      [20, 2, 0],
    ])
    expect(p.lines[0].cls).toBe('solid')
    expect(p.lines[0].color).toBe('white')
    expect(lanePlugin.isEmpty(p)).toBe(false)
  })

  it('空线不抛错（isEmpty=true，toastOnEmpty 归因）', () => {
    const p = parseLaneFrame(frame({ lanelines: [] }))
    expect(p.kind === 'lane2d' && p.lines).toEqual([])
    expect(lanePlugin.isEmpty(p)).toBe(true)
    expect(lanePlugin.toastOnEmpty).toBe(true)
  })

  it('帧级非法抛错（根非对象 / 三数组全缺 / 非 ego 且 global2ego 缺失或非法）', () => {
    expect(() => parseLaneFrame(null)).toThrow()
    expect(() => parseLaneFrame({})).toThrow()
    expect(() => parseLaneFrame({ lanelines: 'x' })).toThrow()
    expect(() => parseLaneFrame(frame({ coordinate_system: 'aligned_map', global2ego: null }))).toThrow()
    expect(() =>
      parseLaneFrame(frame({ coordinate_system: 'aligned_map', global2ego: [[1, 0], [0, 1]] })),
    ).toThrow()
  })

  it('线级非法整条跳过（缺 instance_id / 点 <2 / 点非有限 / 点非三元 / 非对象）', () => {
    const p = parseLaneFrame(
      frame({
        lanelines: [
          { ...line(), instance_id: undefined },
          line({ points: [[0, 0, 0]] }),
          line({ points: [[0, 0, NaN], [1, 1, 1]] }),
          line({ points: [[0, 0], [1, 1]] }),
          line({ points: 'x' }),
          null,
          line({ instance_id: 9 }),
        ],
      }),
    )
    expect(p.kind === 'lane2d' && p.lines.map((l) => l.id)).toEqual(['lane:9#0'])
  })

  it('piece_index 缺失归一 0；class/subclass/color 缺失归一空串', () => {
    const p = parseLaneFrame(
      frame({ lanelines: [{ instance_id: 3, points: [[0, 0, 0], [1, 1, 1]] }] }),
    )
    expect(p.kind === 'lane2d' && p.lines[0]).toMatchObject({
      id: 'lane:3#0',
      pieceIndex: 0,
      cls: '',
      subclass: '',
      color: '',
    })
  })

  it('非 ego 帧：global2ego 平移换算（column_vector ego = M @ global_h）', () => {
    const p = parseLaneFrame(
      frame({
        coordinate_system: 'aligned_map',
        global2ego: [
          [1, 0, 0, 5],
          [0, 1, 0, -3],
          [0, 0, 1, 1],
          [0, 0, 0, 1],
        ],
      }),
    )
    expect(p.kind === 'lane2d' && p.lines[0].points).toEqual([
      [15, -1, 1],
      [25, -1, 1],
    ])
  })

  it('非 ego 帧：global2ego 旋转换算（绕 z 90°）', () => {
    const p = parseLaneFrame(
      frame({
        coordinate_system: 'aligned_map',
        global2ego: [
          [0, -1, 0, 0],
          [1, 0, 0, 0],
          [0, 0, 1, 0],
          [0, 0, 0, 1],
        ],
      }),
    )
    expect(p.kind === 'lane2d' && p.lines[0].points[0]).toEqual([-2, 10, 0])
  })

  it('groups 元数据：line_ids 按 instance_id 反查 groupIds（同实例多 piece 共享）', () => {
    const p = parseLaneFrame(
      frame({
        lanelines: [line(), line({ piece_index: 1 }), line({ instance_id: 2 }), line({ instance_id: 3 })],
        lane_group: [
          { group_id: 7, type: 'merge', line_ids: [1, 2], source_group_ids: [] },
          { group_id: 8, type: 'split', line_ids: [2], source_group_ids: [] },
          { group_id: 'bad', type: 'x', line_ids: [] },
        ],
      }),
    )
    if (p.kind !== 'lane2d') return
    expect(p.groups).toEqual([
      { category: 'lane', groupId: 7, type: 'merge', lineIds: [1, 2] },
      { category: 'lane', groupId: 8, type: 'split', lineIds: [2] },
    ])
    expect(p.lines.map((l) => l.groupIds)).toEqual([[7], [7], [7, 8], []])
  })

  it('selectableIds = lines id 清单；kind 守卫返回 [] / isEmpty false', () => {
    const p = parseLaneFrame(frame())
    expect(lanePlugin.selectableIds(p)).toEqual(['lane:1#0'])
    const o: GtFramePayload = { kind: 'objects3d', objects: [] }
    expect(lanePlugin.selectableIds(o)).toEqual([])
    expect(lanePlugin.isEmpty(o)).toBe(false)
  })

  it('插件契约：nearest 对齐（50ms / 不交叉序号）+ 纯点云 + 无资产 + 叠画/列表齐备', () => {
    expect(lanePlugin.align).toEqual({ mode: 'nearest', toleranceMs: 50, crossSeq: false })
    expect(lanePlugin.needsPointCloud).toBe(true)
    expect(lanePlugin.assets).toBeUndefined()
    expect(lanePlugin.cameraOverlays).toBeDefined()
    expect(lanePlugin.ListPanel).toBeDefined()
  })
})

describe('laneCameraOverlays（米制折线直喂）', () => {
  const payload = (): GtFramePayload => ({
    kind: 'lane2d',
    lines: [
      {
        id: 'lane:1#0',
        category: 'lane',
        instanceId: 1,
        pieceIndex: 0,
        cls: 'solid',
        subclass: 'other',
        color: 'white',
        points: [
          [10, 2, -0.1],
          [20, 2, -0.2],
        ],
        groupIds: [],
      },
      {
        id: 'curb:1#0',
        category: 'curb',
        instanceId: 1,
        pieceIndex: 0,
        cls: 'fence',
        subclass: 'hard',
        color: 'other',
        points: [
          [10, 10, 0],
          [20, 10, 0],
        ],
        groupIds: [],
      },
    ],
    groups: [],
  })

  it('points 原样直喂（x/y/z 米制）+ 类别×color 色 + 常态宽 2', () => {
    const o = laneCameraOverlays(payload(), null)
    expect(o.lines[0]).toEqual([
      { x: 10, y: 2, z: -0.1 },
      { x: 20, y: 2, z: -0.2 },
    ])
    expect(o.ids).toEqual(['lane:1#0', 'curb:1#0'])
    expect(o.colors).toEqual(['#22c55e', '#f97316'])
    expect(o.widths).toEqual([2, 2])
  })

  it('centers = 顶点均值（深度排序锚点）', () => {
    const o = laneCameraOverlays(payload(), null)
    expect(o.centers[0].x).toBe(15)
    expect(o.centers[0].y).toBe(2)
    expect(o.centers[0].z).toBeCloseTo(-0.15, 10)
  })

  it('选中提亮（向白 lerp）+ 加粗；未选中不变', () => {
    const o = laneCameraOverlays(payload(), 'lane:1#0')
    expect(o.widths).toEqual([3, 2])
    expect(o.colors[0]).not.toBe('#22c55e')
    expect(o.colors[1]).toBe('#f97316')
  })

  it('arrows 逐线恒 true（常开）；前向线(dx>0)保持原点序', () => {
    const o = laneCameraOverlays(payload(), null)
    expect(o.arrows).toEqual([true, true])
    expect(o.lines[0][0].x).toBe(10)
  })

  it('净位移 dx<0 → 反序点序（语义前向）；centers 均值不受反序影响', () => {
    const p: GtFramePayload = {
      kind: 'lane2d',
      lines: [
        {
          id: 'mark:29#0',
          category: 'mark',
          instanceId: 29,
          pieceIndex: 0,
          cls: 'landmark',
          subclass: '',
          color: 'white',
          points: [
            [20, 3, 0],
            [10, 3, 0],
          ],
          groupIds: [],
        },
      ],
      groups: [],
    }
    const o = laneCameraOverlays(p, null)
    expect(o.lines[0]).toEqual([
      { x: 10, y: 3, z: 0 },
      { x: 20, y: 3, z: 0 },
    ])
    expect(o.arrows).toEqual([true])
    expect(o.centers[0].x).toBe(15)
  })

  it('横向线（dx=0）保持原点序', () => {
    const p: GtFramePayload = {
      kind: 'lane2d',
      lines: [
        {
          id: 'lane:1#0',
          category: 'lane',
          instanceId: 1,
          pieceIndex: 0,
          cls: 'solid',
          subclass: '',
          color: 'white',
          points: [
            [10, 2, 0],
            [10, 8, 0],
          ],
          groupIds: [],
        },
      ],
      groups: [],
    }
    const o = laneCameraOverlays(p, null)
    expect(o.lines[0]).toEqual([
      { x: 10, y: 2, z: 0 },
      { x: 10, y: 8, z: 0 },
    ])
  })

  it('kind 守卫：objects3d payload → 空叠画', () => {
    const o = laneCameraOverlays({ kind: 'objects3d', objects: [] }, null)
    expect(o.lines).toEqual([])
  })

  it('色表：类别×color 命中 / 未知 color 类别兜底', () => {
    expect(laneLineColor('lane', 'white')).toBe('#22c55e')
    expect(laneLineColor('lane', 'yellow')).toBe('#eab308')
    expect(laneLineColor('lane', 'other')).toBe('#94a3b8')
    expect(laneLineColor('curb', 'other')).toBe('#f97316')
    expect(laneLineColor('mark', 'white')).toBe('#a78bfa')
    expect(laneLineColor('mark', 'unknown')).toBe('#a78bfa')
  })
})
