/**
 * GtPcdLoader 单测（开发计划 M5-6）：
 * LRU 容量 5 淘汰 / ±2 序数预取 / Float32Array 一次转换 / 命中零解析 /
 * failedFrames 哨兵 / dispose epoch 竞态 / label·BOS 直连分支 / 无 handle 空返回。
 *
 * @module pages/GtAnnotationPage/gt/GtPcdLoader.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GtPcdLoader, type GtPcdLoaderDeps } from './GtPcdLoader'
import { fetchMemberBufferDirect } from '../../../services/bosDirect'
import { fetchLabelBufferDirect } from '../../../services/labelDirect'
import type { DataSource, FrameInfo } from '../../../types'

const { parseMock, mockState } = vi.hoisted(() => ({
  parseMock: vi.fn(),
  mockState: { bosDirect: false },
}))

vi.mock('../../../engine/PCDLoader', () => ({
  PCDLoader: class {
    parse() {
      return parseMock()
    }
  },
}))

vi.mock('../../../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/api')>()
  return {
    ...actual,
    get BOS_DIRECT_MEMBERS() {
      return mockState.bosDirect
    },
    buildMemberUrlBySource: vi.fn((_s: unknown, h: string) => `http://proxy/${h}`),
  }
})

vi.mock('../../../services/bosDirect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/bosDirect')>()
  return { ...actual, fetchMemberBufferDirect: vi.fn() }
})

vi.mock('../../../services/labelDirect', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/labelDirect')>()
  return { ...actual, fetchLabelBufferDirect: vi.fn() }
})

const KF = [0, 5, 10, 15, 20, 25, 30]

function framesOf(): FrameInfo[] {
  // 稠密帧列表（按真实索引定位，镜像 datasetIndex.frames[realIndex]）
  return Array.from({ length: 31 }, (_, index) => ({
    index,
    timestamp: String(1000000 + index),
    images: {},
    pointClouds: { lidar_a: `handle_${index}`, lidar_b: `handle_b_${index}` },
    complete: true,
  }))
}

function makeDeps(source?: DataSource): GtPcdLoaderDeps {
  return {
    source: source ?? { kind: 'clip', clipRoot: '/data/clip', version: 'v', profile: 'p' },
    frames: framesOf(),
  }
}

const okBuffer = (): Response => new Response(new Uint8Array([1, 2, 3]).buffer, { status: 200 })

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn(() => Promise.resolve(okBuffer()))
  vi.stubGlobal('fetch', fetchMock)
  parseMock.mockReset()
  parseMock.mockReturnValue({ position: [1, 2, 3, 4, 5, 6], color: [], intensity: [0.5, 0.6] })
  mockState.bosDirect = false
  vi.mocked(fetchMemberBufferDirect).mockReset()
  vi.mocked(fetchLabelBufferDirect).mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('load + Float32Array 转换 + LRU', () => {
  it('成功加载：number[] 一次转换 Float32Array 缓存', async () => {
    const loader = new GtPcdLoader(makeDeps())
    const data = await loader.load(0, 'lidar_a')
    expect(data).not.toBeNull()
    expect(data!.position).toBeInstanceOf(Float32Array)
    expect(data!.position.length).toBe(6)
    expect(data!.intensity).toBeInstanceOf(Float32Array)
    expect(parseMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('命中零解析（二次 load 不重复 fetch / parse）', async () => {
    const loader = new GtPcdLoader(makeDeps())
    await loader.load(0, 'lidar_a')
    await loader.load(0, 'lidar_a')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(parseMock).toHaveBeenCalledTimes(1)
  })

  it('LRU 容量 5 淘汰（第 6 键挤掉首键，重载首键再 fetch）', async () => {
    const loader = new GtPcdLoader(makeDeps())
    for (const real of [0, 5, 10, 15, 20, 25]) {
      await loader.load(real, 'lidar_a')
    }
    expect(fetchMock).toHaveBeenCalledTimes(6)
    // 首键 0:lidar_a 已淘汰 → 重载触发新 fetch
    await loader.load(0, 'lidar_a')
    expect(fetchMock).toHaveBeenCalledTimes(7)
    // 近期键 25:lidar_a 仍命中 → 不增 fetch
    await loader.load(25, 'lidar_a')
    expect(fetchMock).toHaveBeenCalledTimes(7)
  })

  it('无 handle → null 零请求', async () => {
    const loader = new GtPcdLoader(makeDeps())
    expect(await loader.load(0, 'nonexistent')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('LRU 动态容量（Bug1：预取帧数 × 选中 lidar 数）', () => {
  it('默认单路容量 5：两路 × 5 帧 = 10 键淘汰首键（对照）', async () => {
    const loader = new GtPcdLoader(makeDeps())
    for (const real of [0, 5, 10, 15, 20]) {
      await loader.load(real, 'lidar_a')
      await loader.load(real, 'lidar_b')
    }
    expect(fetchMock).toHaveBeenCalledTimes(10)
    // 首键 0:lidar_a 已被淘汰 → 重载触发新 fetch
    await loader.load(0, 'lidar_a')
    expect(fetchMock).toHaveBeenCalledTimes(11)
  })

  it('setLidarCount(2) 扩容到 10：两路 × 5 帧全命中不淘汰', async () => {
    const loader = new GtPcdLoader(makeDeps())
    loader.setLidarCount(2) // 容量 = 5 帧 × 2 路 = 10
    for (const real of [0, 5, 10, 15, 20]) {
      await loader.load(real, 'lidar_a')
      await loader.load(real, 'lidar_b')
    }
    expect(fetchMock).toHaveBeenCalledTimes(10)
    // 首键两路仍命中（未淘汰）→ 不增 fetch
    await loader.load(0, 'lidar_a')
    await loader.load(0, 'lidar_b')
    expect(fetchMock).toHaveBeenCalledTimes(10)
  })

  it('setLidarCount(0) 兜底单路容量 5（Math.max(1, count)）', async () => {
    const loader = new GtPcdLoader(makeDeps())
    loader.setLidarCount(0)
    for (const real of [0, 5, 10, 15, 20, 25]) {
      await loader.load(real, 'lidar_a')
    }
    expect(fetchMock).toHaveBeenCalledTimes(6)
    await loader.load(0, 'lidar_a') // 容量 5 → 首键淘汰 → 新 fetch
    expect(fetchMock).toHaveBeenCalledTimes(7)
  })
})

describe('±2 序数预取', () => {
  it('prefetch(2) 覆盖序数 0..4（边缘钳位）', async () => {
    const loader = new GtPcdLoader(makeDeps())
    loader.prefetch(2, KF, ['lidar_a'])
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(5))
    // 序数 0..4 → 真实索引 0,5,10,15,20
    const urls = fetchMock.mock.calls.map((c) => c[0] as string)
    expect(urls).toEqual([
      'http://proxy/handle_0',
      'http://proxy/handle_5',
      'http://proxy/handle_10',
      'http://proxy/handle_15',
      'http://proxy/handle_20',
    ])
  })

  it('多路 lidar 逐路预取', async () => {
    const loader = new GtPcdLoader(makeDeps())
    loader.prefetch(0, KF, ['lidar_a', 'lidar_b'])
    // 序数 0..2（左边缘钳位）× 2 路 = 6
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(6))
  })

  it('预取域偏移（版本切换）不影响 LRU 命中（键与版本无关，§4.8）', async () => {
    const loader = new GtPcdLoader(makeDeps())
    await loader.load(0, 'lidar_a')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    // 偏移域序数 0..2 → 真实 0(命中)/7/12(新)：仅 2 次新 fetch，总 3
    const offsetKf = [0, 7, 12, 18, 24]
    loader.prefetch(0, offsetKf, ['lidar_a'])
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    // 0:lidar_a 仍命中（重载不增 fetch）
    await loader.load(0, 'lidar_a')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})

describe('失败哨兵 + 竞态', () => {
  it('失败 → null + failedFrames 哨兵（不循环重试）', async () => {
    fetchMock.mockRejectedValue(new Error('network down'))
    const loader = new GtPcdLoader(makeDeps())
    expect(await loader.load(0, 'lidar_a')).toBeNull()
    expect(loader.failedFrames.has('0:lidar_a')).toBe(true)
    expect(await loader.load(0, 'lidar_a')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('dispose 取消在途：陈旧结果丢弃返回 null', async () => {
    let resolveFetch!: (r: Response) => void
    fetchMock.mockReturnValue(new Promise<Response>((r) => (resolveFetch = r)))
    const loader = new GtPcdLoader(makeDeps())
    const pending = loader.load(0, 'lidar_a')
    loader.dispose()
    resolveFetch(okBuffer())
    expect(await pending).toBeNull()
    expect(parseMock).not.toHaveBeenCalled()
  })

  it('dispose 后 load 即返 null', async () => {
    const loader = new GtPcdLoader(makeDeps())
    loader.dispose()
    expect(await loader.load(0, 'lidar_a')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('导航代际取消 + 超时 abort（P0）', () => {
  it('beginNavigation abort 在途 + 陈旧结果丢弃，新代际重载正常', async () => {
    let resolveFetch!: (r: Response) => void
    let capturedSignal: AbortSignal | null | undefined
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal
      return new Promise<Response>((r) => (resolveFetch = r))
    })
    const loader = new GtPcdLoader(makeDeps())
    const pending = loader.load(0, 'lidar_a')
    loader.beginNavigation()
    expect(capturedSignal?.aborted).toBe(true)
    resolveFetch(okBuffer())
    expect(await pending).toBeNull()
    expect(parseMock).not.toHaveBeenCalled()
    fetchMock.mockImplementation(() => Promise.resolve(okBuffer()))
    expect(await loader.load(0, 'lidar_a')).not.toBeNull()
  })

  it('beginNavigation 保留 LRU 命中（导航非 clip 切换）', async () => {
    const loader = new GtPcdLoader(makeDeps())
    await loader.load(0, 'lidar_a')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    loader.beginNavigation()
    await loader.load(0, 'lidar_a')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('PCD 超时（30s）abort 在途 + timeout 归因', async () => {
    vi.useFakeTimers()
    let capturedSignal: AbortSignal | null | undefined
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal
      return new Promise<Response>(() => {})
    })
    const loader = new GtPcdLoader(makeDeps())
    // 首次超时 → 可重试（不进 failedFrames）+ abort 在途释放带宽
    const p1 = loader.load(0, 'lidar_a')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await p1).toBeNull()
    expect(loader.failedFrames.has('0:lidar_a')).toBe(false)
    expect(loader.failReasons.get('0:lidar_a')).toBe('timeout')
    expect(capturedSignal?.aborted).toBe(true)
    // 第 2 次超时 → 仍可重试
    const p2 = loader.load(0, 'lidar_a')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await p2).toBeNull()
    expect(loader.failedFrames.has('0:lidar_a')).toBe(false)
    // 第 3 次超时 → 重试预算耗尽 → 永久哨兵
    const p3 = loader.load(0, 'lidar_a')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await p3).toBeNull()
    expect(loader.failedFrames.has('0:lidar_a')).toBe(true)
    expect(loader.failReasons.get('0:lidar_a')).toBe('timeout')
    vi.useRealTimers()
  })
})

describe('数据源直连分支', () => {
  it('label → fetchLabelBufferDirect', async () => {
    vi.mocked(fetchLabelBufferDirect).mockResolvedValue(new Uint8Array([1]).buffer)
    const loader = new GtPcdLoader(makeDeps({ kind: 'label', rawUrl: 'http://raw' }))
    const data = await loader.load(0, 'lidar_a')
    expect(data).not.toBeNull()
    expect(fetchLabelBufferDirect).toHaveBeenCalledWith('handle_0', expect.anything())
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('BOS 直连 → fetchMemberBufferDirect', async () => {
    mockState.bosDirect = true
    vi.mocked(fetchMemberBufferDirect).mockResolvedValue(new Uint8Array([1]).buffer)
    const loader = new GtPcdLoader(
      makeDeps({ kind: 'clip', clipRoot: 'bos:/bucket/clip', version: 'v', profile: 'p' }),
    )
    const data = await loader.load(0, 'lidar_a')
    expect(data).not.toBeNull()
    expect(fetchMemberBufferDirect).toHaveBeenCalledWith(
      'bos:/bucket/clip',
      'v',
      'handle_0',
      expect.anything(),
      'current',
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})