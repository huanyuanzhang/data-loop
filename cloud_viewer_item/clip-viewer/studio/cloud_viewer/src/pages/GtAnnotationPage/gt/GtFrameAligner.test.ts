/**
 * GtFrameAligner 单测（开发计划 §7.1）：
 * tsNs 精确匹配 / 序号交叉校验 / kfIndices 任意数量间隔位置 / nearestKeyframe 吸附
 * （偶数间隔等距取较早）/ 序数↔真实映射 / 首尾未覆盖排除 / 稀疏间隔 >50。
 *
 * @module pages/GtAnnotationPage/gt/GtFrameAligner.test
 */

import { describe, expect, it, vi } from 'vitest'

import {
  alignGtDomain,
  nearestKeyframe,
  ordinalToReal,
  parseGtFileName,
  realToOrdinal,
  type AlignPolicy,
  type GtDomain,
} from './GtFrameAligner'
import type { FrameInfo } from '../../../types'

/** 最小帧夹具（仅 index/timestamp 参与对齐） */
function frame(index: number, timestamp: string): FrameInfo {
  return { index, timestamp, images: {}, pointClouds: {}, complete: true }
}

/** 由索引清单生成帧列表（timestamp = 1000000 + index，便于构造文件名） */
function framesOf(indices: number[]): FrameInfo[] {
  return indices.map((i) => frame(i, String(1000000 + i)))
}

/** 由索引清单生成 GT 文件名（序号 = 索引，ts = 1000000 + index） */
function filesOf(indices: number[]): string[] {
  return indices.map((i) => `${String(i).padStart(6, '0')}_${1000000 + i}.json`)
}

describe('alignGtDomain', () => {
  it('tsNs 精确匹配 + 序号交叉校验生成升序 kfIndices', () => {
    const frames = framesOf([0, 1, 2, 3, 4, 5, 6])
    const domain = alignGtDomain(filesOf([1, 6]), frames)
    expect(domain.kfIndices).toEqual([1, 6])
    expect(domain.tsToIndex.get('1000001')).toBe(1)
    expect(domain.tsToIndex.get('1000006')).toBe(6)
    expect(domain.indexToOrdinal.get(1)).toBe(0)
    expect(domain.indexToOrdinal.get(6)).toBe(1)
  })

  it('任意数量 / 间隔 / 位置（非间隔 5）', () => {
    const indices = [2, 7, 20, 21]
    const domain = alignGtDomain(filesOf(indices), framesOf([0, 2, 7, 10, 20, 21, 30]))
    expect(domain.kfIndices).toEqual([2, 7, 20, 21])
  })

  it('乱序文件名 → kfIndices 仍升序', () => {
    const domain = alignGtDomain(filesOf([20, 2, 7]), framesOf([2, 7, 20]))
    expect(domain.kfIndices).toEqual([2, 7, 20])
  })

  it('序号与帧索引不一致 → 排除（零错位）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    // ts=1000006 命中索引 6，但序号写 000007 → 排除
    const domain = alignGtDomain(['000007_1000006.json'], framesOf([6]))
    expect(domain.kfIndices).toEqual([])
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('时间戳无对应帧（clip 域外）→ 排除', () => {
    const domain = alignGtDomain(['000001_9999999.json'], framesOf([1]))
    expect(domain.kfIndices).toEqual([])
  })

  it('首尾未覆盖帧天然不在域内', () => {
    // 帧 0..299，GT 仅 1,6,...,296
    const all = Array.from({ length: 300 }, (_, i) => i)
    const kf = Array.from({ length: 60 }, (_, i) => 1 + i * 5)
    const domain = alignGtDomain(filesOf(kf), framesOf(all))
    expect(domain.kfIndices).toEqual(kf)
    expect(domain.kfIndices).not.toContain(0)
    expect(domain.kfIndices).not.toContain(297)
    expect(domain.indexToOrdinal.has(0)).toBe(false)
  })

  it('重复索引去重', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const domain = alignGtDomain([...filesOf([1]), ...filesOf([1])], framesOf([1]))
    expect(domain.kfIndices).toEqual([1])
    warn.mockRestore()
  })

  it('非法文件名格式跳过', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const domain = alignGtDomain(['readme.txt', ...filesOf([1])], framesOf([1]))
    expect(domain.kfIndices).toEqual([1])
    warn.mockRestore()
  })

  it('稀疏间隔 >50', () => {
    const domain = alignGtDomain(filesOf([0, 100, 200]), framesOf([0, 100, 200]))
    expect(domain.kfIndices).toEqual([0, 100, 200])
  })
})

describe('双文件名格式（{seq}_{ts}.json / {ts}.json）', () => {
  it('parseGtFileName：有序号 / 无序号 / 非法', () => {
    expect(parseGtFileName('000001_1000001.json')).toEqual({ seq: 1, ts: '1000001' })
    expect(parseGtFileName('1000001.json')).toEqual({ seq: null, ts: '1000001' })
    expect(parseGtFileName('readme.txt')).toBeNull()
    expect(parseGtFileName('config.json')).toBeNull()
  })

  it('纯 ts 文件名（无序号）→ ts 精确匹配生成域', () => {
    const domain = alignGtDomain(['1000001.json', '1000006.json'], framesOf([1, 6]))
    expect(domain.kfIndices).toEqual([1, 6])
    expect(domain.tsToIndex.get('1000006')).toBe(6)
    expect(domain.indexToOrdinal.get(6)).toBe(1)
  })

  it('无序号格式跳过序号交叉校验（ts 命中即纳入）', () => {
    const domain = alignGtDomain(['1000006.json'], framesOf([6]))
    expect(domain.kfIndices).toEqual([6])
  })

  it('纯 ts 域外时间戳仍排除', () => {
    const domain = alignGtDomain(['9999999.json'], framesOf([1]))
    expect(domain.kfIndices).toEqual([])
  })

  it('混合格式共存（同域内双格式文件）', () => {
    const domain = alignGtDomain(['000001_1000001.json', '1000006.json'], framesOf([1, 6]))
    expect(domain.kfIndices).toEqual([1, 6])
  })

  it('有序号格式序号不一致仍排除（零错位不变量）', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const domain = alignGtDomain(['000007_1000006.json', '1000006.json'], framesOf([6]))
    // 序号不符的排除，纯 ts 的纳入（重复索引去重）
    expect(domain.kfIndices).toEqual([6])
    warn.mockRestore()
  })
})

describe('nearestKeyframe', () => {
  const domainOf = (kf: number[]): GtDomain => alignGtDomain(filesOf(kf), framesOf(kf))

  it('精确命中返回自身', () => {
    expect(nearestKeyframe(domainOf([1, 6, 11]), 6)).toBe(6)
  })

  it('奇数间隔取更近', () => {
    const d = domainOf([1, 6])
    expect(nearestKeyframe(d, 3)).toBe(1) // d2 vs d3
    expect(nearestKeyframe(d, 4)).toBe(6) // d3 vs d2
  })

  it('偶数间隔等距确定性取较早索引', () => {
    expect(nearestKeyframe(domainOf([0, 10]), 5)).toBe(0)
    expect(nearestKeyframe(domainOf([2, 8]), 5)).toBe(2)
    expect(nearestKeyframe(domainOf([0, 4, 8]), 6)).toBe(4)
  })

  it('越界钳到首 / 尾', () => {
    const d = domainOf([1, 6, 11])
    expect(nearestKeyframe(d, -5)).toBe(1)
    expect(nearestKeyframe(d, 999)).toBe(11)
  })

  it('稀疏间隔 >50 吸附', () => {
    const d = domainOf([0, 100, 200])
    expect(nearestKeyframe(d, 60)).toBe(100) // d40 vs d60
    expect(nearestKeyframe(d, 40)).toBe(0) // d40 vs d60
    expect(nearestKeyframe(d, 150)).toBe(100) // 等距取较早
  })

  it('空域返回原索引（恒等）', () => {
    const empty = alignGtDomain([], [])
    expect(nearestKeyframe(empty, 42)).toBe(42)
  })
})

describe('ordinalToReal / realToOrdinal', () => {
  const domain = alignGtDomain(filesOf([1, 6, 11]), framesOf([1, 6, 11]))

  it('序数 → 真实索引', () => {
    expect(ordinalToReal(domain, 0)).toBe(1)
    expect(ordinalToReal(domain, 2)).toBe(11)
  })

  it('序数越界钳位', () => {
    expect(ordinalToReal(domain, -1)).toBe(1)
    expect(ordinalToReal(domain, 99)).toBe(11)
  })

  it('真实索引 → 序数', () => {
    expect(realToOrdinal(domain, 1)).toBe(0)
    expect(realToOrdinal(domain, 11)).toBe(2)
  })

  it('非关键帧返回 -1', () => {
    expect(realToOrdinal(domain, 3)).toBe(-1)
  })

  it('双向映射 roundtrip', () => {
    for (let k = 0; k < domain.kfIndices.length; k++) {
      expect(realToOrdinal(domain, ordinalToReal(domain, k))).toBe(k)
    }
  })

  it('空域 ordinalToReal 返回 -1', () => {
    expect(ordinalToReal(alignGtDomain([], []), 0)).toBe(-1)
  })
})

describe('alignGtDomain nearest 策略（avm 相机钟 ≠ 主钟，v18 P1）', () => {
  const policy: AlignPolicy = { mode: 'nearest', toleranceMs: 50, crossSeq: false }
  // 10Hz 主钟：ts = base + index·100ms
  const base = 1700000000000000000n
  const tsOf = (index: number, offsetMs = 0): bigint =>
    base + BigInt(index) * 100000000n + BigInt(offsetMs) * 1000000n
  const frames = Array.from({ length: 10 }, (_, i) => frame(i, String(tsOf(i))))
  const fileAt = (index: number, offsetMs: number, seq = index): string =>
    `${String(seq).padStart(6, '0')}_${tsOf(index, offsetMs)}.json`

  it('容差内（+30ms ≤ 50ms）命中最近帧', () => {
    const d = alignGtDomain([fileAt(0, 30), fileAt(3, 30), fileAt(7, -30)], frames, policy)
    expect(d.kfIndices).toEqual([0, 3, 7])
    expect(d.tsToIndex.get(String(tsOf(3, 30)))).toBe(3)
  })

  it('超容差剔除（稀疏 500ms 帧域，ts 距两侧均 250ms > 50ms）', () => {
    const sparse = [frame(0, String(tsOf(0))), frame(5, String(tsOf(5)))]
    const d = alignGtDomain([`000002_${tsOf(2, 50)}.json`], sparse, policy)
    expect(d.kfIndices).toEqual([])
  })

  it('等距（恰 50ms 边界）确定性取较早帧', () => {
    // ts = 帧1 + 50ms：距帧1 / 帧2 均 50ms（含边界）→ 取帧1
    const d = alignGtDomain([fileAt(1, 50)], frames, policy)
    expect(d.kfIndices).toEqual([1])
  })

  it('crossSeq=false 忽略序号错位（相机钟文件名序号不可信）', () => {
    const d = alignGtDomain([fileAt(3, 20, 999)], frames, policy)
    expect(d.kfIndices).toEqual([3])
  })

  it('crossSeq=true 仍执行序号交叉', () => {
    const strict: AlignPolicy = { ...policy, crossSeq: true }
    expect(alignGtDomain([fileAt(3, 20, 999)], frames, strict).kfIndices).toEqual([])
    expect(alignGtDomain([fileAt(3, 20, 3)], frames, strict).kfIndices).toEqual([3])
  })

  it('同帧重复命中跳过（先到优先）', () => {
    const d = alignGtDomain([fileAt(4, 10), fileAt(4, 20)], frames, policy)
    expect(d.kfIndices).toEqual([4])
    expect(d.tsToIndex.get(String(tsOf(4, 10)))).toBe(4)
    expect(d.tsToIndex.has(String(tsOf(4, 20)))).toBe(false)
  })

  it('frames 乱序输入内部排序后仍正确命中', () => {
    const shuffled = [frames[7], frames[0], frames[3]]
    const d = alignGtDomain([fileAt(3, 0), fileAt(7, 0)], shuffled, policy)
    expect(d.kfIndices).toEqual([3, 7])
  })

  it('默认 exact 策略行为零差（不传 policy = 精确匹配）', () => {
    const exactTs = String(tsOf(2))
    const d = alignGtDomain([`000002_${exactTs}.json`], frames)
    expect(d.kfIndices).toEqual([2])
    // +30ms 在 exact 下不命中
    expect(alignGtDomain([fileAt(2, 30)], frames).kfIndices).toEqual([])
  })
})