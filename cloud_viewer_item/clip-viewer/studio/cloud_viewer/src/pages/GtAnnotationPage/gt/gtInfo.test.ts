import { describe, expect, it } from 'vitest'

import { gtClassColor } from './gtColors'
import { buildGtInfo } from './gtInfo'
import type { GtFramePayload } from './gtPluginRegistry'
import type { GtObject } from './gtTypes'
import { avmColor } from './plugins/avmPlugin'
import { laneLineColor } from './plugins/lanePlugin'

const obj: GtObject = {
  version: 1,
  objects_2d: [],
  objects_3d: [
    { sensor_name: 'lidar', box: { xyz_m: [1, 2, 0], lwh_m: [4, 2, 1.6], ypr_deg: [0, 0, 0] } },
  ],
  tracking_info: { version: 'v1', id: '7' },
  class_name: 'car',
  raw: {
    class_name: 'car',
    tracking_info: { id: '7' },
    objects_3d: [{ truncation_level: 0, occluded: 1 }],
  },
}
const payload3d: GtFramePayload = { kind: 'objects3d', objects: [obj] }

const laneRaw = {
  instance_id: 1,
  class: 'solid',
  color: 'white',
  orientation: 'forward',
  points: [
    [10, 2, 0],
    [20, 2, 0],
  ],
}
const payloadLane: GtFramePayload = {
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
        [20, 2, 0],
      ],
      groupIds: [],
      raw: laneRaw,
    },
  ],
  groups: [],
}

const avmRaw = {
  label: 'left',
  shape_type: 'linestrip',
  points: [
    [480, 960],
    [480, 0],
  ],
  group_id: null,
}
const payloadAvm: GtFramePayload = {
  kind: 'avm2d',
  shapes: [{ id: 'left#0', label: 'left', points: [[480, 960], [480, 0]], raw: avmRaw }],
  calib: null,
}

describe('buildGtInfo objects3d（沿用过滤，零回归）', () => {
  it('选中 → 标题/类别色/过滤 rows/原始 raw', () => {
    const info = buildGtInfo(payload3d, '7')
    expect(info).not.toBeNull()
    expect(info!.title).toBe('7 car')
    expect(info!.color).toBe(gtClassColor('car'))
    expect(info!.rows.map(([k]) => k)).toContain('occluded')
    expect(info!.raw).toBe(obj.raw)
  })
  it('无选中 / id 不命中 → null', () => {
    expect(buildGtInfo(payload3d, null)).toBeNull()
    expect(buildGtInfo(payload3d, '999')).toBeNull()
  })
})

describe('buildGtInfo lane2d（全量去坐标）', () => {
  it('rows 含额外属性、不含坐标串；raw 含坐标供复制', () => {
    const info = buildGtInfo(payloadLane, 'lane:1#0')
    expect(info).not.toBeNull()
    expect(info!.title).toBe('lane:1#0 solid')
    expect(info!.color).toBe(laneLineColor('lane', 'white'))
    const keys = info!.rows.map(([k]) => k)
    expect(keys).toContain('orientation')
    expect(keys).toContain('class')
    expect(keys.some((k) => k.startsWith('points'))).toBe(false)
    expect(info!.raw.points).toEqual(laneRaw.points)
  })
  it('id 不命中 → null', () => {
    expect(buildGtInfo(payloadLane, 'lane:9#0')).toBeNull()
  })
})

describe('buildGtInfo avm2d（全量去坐标）', () => {
  it('rows 含 label/shape_type、空值与坐标不列；raw 含坐标供复制', () => {
    const info = buildGtInfo(payloadAvm, 'left#0')
    expect(info).not.toBeNull()
    expect(info!.title).toBe('left#0 left')
    expect(info!.color).toBe(avmColor('left'))
    const keys = info!.rows.map(([k]) => k)
    expect(keys).toContain('label')
    expect(keys).toContain('shape_type')
    expect(keys).not.toContain('group_id')
    expect(keys.some((k) => k.startsWith('points'))).toBe(false)
    expect(info!.raw.points).toEqual(avmRaw.points)
  })
  it('id 不命中 → null', () => {
    expect(buildGtInfo(payloadAvm, 'right#9')).toBeNull()
  })
})
