/**
 * gtRegionStorage 单测（node env）
 *
 * <p>覆盖：sanitizePersisted 边界校验（version / 矩形和 / 圆半径 / 越界 / 非法组丢弃 / cap20）、
 * loadRegions/saveRegions 往返与降级（localStorage mock）。
 *
 * @module services/gtRegionStorage.test
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadRegions, saveRegions, sanitizePersisted } from './gtRegionStorage'

const rectGroup = (id: string, over?: Record<string, unknown>) => ({
  id,
  name: id,
  color: '#22d3ee',
  visible: true,
  geometry: { shape: 'rect' as const, front: 10, back: 10, left: 5, right: 5 },
  ...over,
})

describe('sanitizePersisted', () => {
  it('合法矩形/圆组保留', () => {
    const out = sanitizePersisted({
      version: 1,
      showRegions: false,
      groups: [
        rectGroup('a'),
        { id: 'b', name: 'b', color: '#fff', visible: true, geometry: { shape: 'circle', radius: 8 } },
      ],
    })
    expect(out.showRegions).toBe(false)
    expect(out.groups.map((g) => g.id)).toEqual(['a', 'b'])
  })

  it('version≠1 / 根非对象 → 空配置', () => {
    expect(sanitizePersisted({ version: 2, groups: [rectGroup('a')] }).groups).toEqual([])
    expect(sanitizePersisted(null).groups).toEqual([])
    expect(sanitizePersisted('x').groups).toEqual([])
  })

  it('矩形前+后=0 或 左+右=0 → 丢弃', () => {
    const out = sanitizePersisted({
      version: 1,
      groups: [
        rectGroup('a', { geometry: { shape: 'rect', front: 0, back: 0, left: 5, right: 5 } }),
        rectGroup('b', { geometry: { shape: 'rect', front: 5, back: 5, left: 0, right: 0 } }),
        rectGroup('c'),
      ],
    })
    expect(out.groups.map((g) => g.id)).toEqual(['c'])
  })

  it('圆半径 ≤0 / 越界 → 丢弃', () => {
    const out = sanitizePersisted({
      version: 1,
      groups: [
        { id: 'a', geometry: { shape: 'circle', radius: 0 } },
        { id: 'b', geometry: { shape: 'circle', radius: 1001 } },
        { id: 'c', geometry: { shape: 'circle', radius: 5 } },
      ],
    })
    expect(out.groups.map((g) => g.id)).toEqual(['c'])
  })

  it('矩形越界 / 非有限 / 缺 id → 丢弃', () => {
    const out = sanitizePersisted({
      version: 1,
      groups: [
        rectGroup('a', { geometry: { shape: 'rect', front: 1001, back: 1, left: 1, right: 1 } }),
        rectGroup('b', { geometry: { shape: 'rect', front: NaN, back: 1, left: 1, right: 1 } }),
        { name: 'no-id', geometry: { shape: 'rect', front: 1, back: 1, left: 1, right: 1 } },
        rectGroup('ok'),
      ],
    })
    expect(out.groups.map((g) => g.id)).toEqual(['ok'])
  })

  it('截断至 20 组', () => {
    const groups = Array.from({ length: 25 }, (_, i) => rectGroup(`g${i}`))
    expect(sanitizePersisted({ version: 1, groups }).groups.length).toBe(20)
  })

  it('showRegions 非布尔 → 默认 true', () => {
    expect(sanitizePersisted({ version: 1, showRegions: 'x', groups: [] }).showRegions).toBe(true)
  })
})

describe('loadRegions / saveRegions（localStorage mock）', () => {
  afterEach(() => vi.unstubAllGlobals())

  function stubStorage() {
    const map = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
    })
    return map
  }

  it('往返一致', () => {
    stubStorage()
    const state = { version: 1 as const, showRegions: false, groups: [rectGroup('a')] }
    expect(saveRegions(state)).toBe(true)
    const loaded = loadRegions()
    expect(loaded.showRegions).toBe(false)
    expect(loaded.groups.map((g) => g.id)).toEqual(['a'])
  })

  it('缺失 → 空配置', () => {
    stubStorage()
    expect(loadRegions().groups).toEqual([])
  })

  it('JSON 损坏 → 空配置', () => {
    const map = stubStorage()
    map.set('clip-viewer:gt-regions', '{bad json')
    expect(loadRegions().groups).toEqual([])
  })

  it('无 localStorage → load 空配置 / save false', () => {
    vi.stubGlobal('localStorage', undefined)
    expect(loadRegions().groups).toEqual([])
    expect(saveRegions({ version: 1, showRegions: true, groups: [] })).toBe(false)
  })
})