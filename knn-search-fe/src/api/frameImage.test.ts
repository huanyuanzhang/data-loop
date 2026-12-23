import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearFrameImageCache, frameImageInternals, loadFrameImage } from './frameImage'
import { __testResetRefreshInFlight } from './http'

let objectUrlSeq = 0

beforeEach(() => {
  objectUrlSeq = 0
  vi.stubGlobal('URL', {
    ...URL,
    createObjectURL: vi.fn(() => `blob:mock-${(objectUrlSeq += 1)}`),
    revokeObjectURL: vi.fn(),
  })
  clearFrameImageCache()
  __testResetRefreshInFlight()
  delete (window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__
  delete (window as unknown as Record<string, unknown>).$wujie
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function mockFetchOnce() {
  const fetchMock = vi.fn(async () => ({
    ok: true,
    status: 200,
    blob: async () => new Blob(['img']),
  }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('loadFrameImage', () => {
  it('成功返回 objectURL，同 URL 命中缓存只 fetch 一次', async () => {
    const fetchMock = mockFetchOnce()
    const first = await loadFrameImage('http://gw/api/media/frame?uri=a')
    const second = await loadFrameImage('http://gw/api/media/frame?uri=a')
    expect(first).toMatch(/^blob:mock-/)
    expect(second).toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('缓存键含 token 尾缀：token 刷新后同 URL 重新取图并带 Authorization', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      status: 200,
      blob: async () => new Blob(['img']),
      headers: init?.headers,
    }))
    vi.stubGlobal('fetch', fetchMock)
    let token = 'tok-old12345'
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    ;(window as unknown as Record<string, unknown>).$wujie = {
      props: { getAccessToken: () => token },
    }
    await loadFrameImage('http://gw/f?uri=a')
    token = 'tok-new67890'
    await loadFrameImage('http://gw/f?uri=a')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const secondHeaders = fetchMock.mock.calls[1][1]?.headers as Record<string, string>
    expect(secondHeaders.Authorization).toBe('Bearer tok-new67890')
  })

  it('独立态（无 wujie）不带 Authorization 头', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => ({
      ok: true,
      status: 200,
      blob: async () => new Blob(['img']),
      init,
    }))
    vi.stubGlobal('fetch', fetchMock)
    await loadFrameImage('http://gw/f?uri=a')
    const headers = fetchMock.mock.calls[0][1]?.headers as Record<string, string>
    expect(headers?.Authorization).toBeUndefined()
  })

  it('HTTP 非 2xx 抛错且不落缓存（可重试）', async () => {
    const fetchMock = vi.fn(async () => ({ ok: false, status: 401, blob: async () => new Blob() }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(loadFrameImage('http://gw/f?uri=a')).rejects.toThrow('HTTP 401')
    expect(frameImageInternals.cache.size).toBe(0)
  })

  it('并发限 6：10 个并发请求同时在飞的不超过 6', async () => {
    let active = 0
    let maxActive = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        active += 1
        maxActive = Math.max(maxActive, active)
        await new Promise((resolve) => setTimeout(resolve, 5))
        active -= 1
        return { ok: true, status: 200, blob: async () => new Blob(['img']) }
      }),
    )
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => loadFrameImage(`http://gw/f?uri=${i}`)),
    )
    expect(maxActive).toBeLessThanOrEqual(frameImageInternals.MAX_CONCURRENCY)
    expect(maxActive).toBeGreaterThan(1)
  })

  it('LRU 128：第 129 个 URL 触发最旧 objectURL revoke', async () => {
    mockFetchOnce()
    // beforeEach 的 clearFrameImageCache 会 revoke 上个用例的残留缓存，先清零计数
    vi.mocked(URL.revokeObjectURL).mockClear()
    const total = frameImageInternals.MAX_CACHE + 1
    for (let i = 0; i < total; i += 1) {
      await loadFrameImage(`http://gw/f?uri=${i}`)
    }
    expect(frameImageInternals.cache.size).toBe(frameImageInternals.MAX_CACHE)
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
  })

  it('槽位交接空隙：释放槽位的微任务链内插入新请求，排队者恢复后并发仍不超 6', async () => {
    // 全部 fetch 挂起为 deferred，精确控制完成时机
    const deferreds: Array<() => void> = []
    let maxRunning = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        maxRunning = Math.max(maxRunning, frameImageInternals.runningCount())
        return new Promise((resolve) => {
          deferreds.push(() =>
            resolve({ ok: true, status: 200, blob: async () => new Blob(['img']) }),
          )
        })
      }),
    )
    // 在 createObjectURL（releaseSlot 之前的同一微任务内）插入抢占者：
    // 它恰好落在「running 已递减/槽位已交出」与「排队者微任务恢复」之间的交接空隙
    let stealStarted = false
    vi.mocked(URL.createObjectURL).mockImplementation(() => {
      if (!stealStarted) {
        stealStarted = true
        queueMicrotask(() => {
          void loadFrameImage('http://gw/f?uri=steal')
        })
      }
      return `blob:mock-${(objectUrlSeq += 1)}`
    })
    const tasks = Array.from({ length: 6 }, (_, i) => loadFrameImage(`http://gw/f?uri=${i}`))
    await new Promise((r) => setTimeout(r, 0))
    const waiter = loadFrameImage('http://gw/f?uri=waiter')
    // 完成第一张图，触发交接空隙
    deferreds.shift()!()
    // 逐个放行其余 deferred（含交接后新注册的 waiter/steal），直到没有挂起的 fetch
    for (let i = 0; i < 20; i += 1) {
      await new Promise((r) => setTimeout(r, 0))
      const next = deferreds.shift()
      if (!next) break
      next()
    }
    await new Promise((r) => setTimeout(r, 0))
    while (deferreds.length) {
      deferreds.shift()!()
      await new Promise((r) => setTimeout(r, 0))
    }
    await Promise.all([...tasks, waiter])
    expect(maxRunning).toBeLessThanOrEqual(frameImageInternals.MAX_CONCURRENCY)
  })

  it('嵌入态取图 401：单飞刷新后用新 token 重试一次并成功', async () => {
    let token = 'tok-old12345'
    const refresh = vi.fn(async () => {
      token = 'tok-new67890'
    })
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    ;(window as unknown as Record<string, unknown>).$wujie = {
      props: { getAccessToken: () => token, refreshAccessToken: refresh },
    }
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string>)?.Authorization
      if (auth === 'Bearer tok-old12345') {
        return { ok: false, status: 401, blob: async () => new Blob() }
      }
      return { ok: true, status: 200, blob: async () => new Blob(['img']) }
    })
    vi.stubGlobal('fetch', fetchMock)
    const result = await loadFrameImage('http://gw/f?uri=a')
    expect(result).toMatch(/^blob:mock-/)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const secondHeaders = fetchMock.mock.calls[1][1]?.headers as Record<string, string>
    expect(secondHeaders.Authorization).toBe('Bearer tok-new67890')
  })

  it('嵌入态取图 401 且宿主刷新失败：抛错且不落缓存、不死循环', async () => {
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    ;(window as unknown as Record<string, unknown>).$wujie = {
      props: {
        getAccessToken: () => 'tok-stale00',
        refreshAccessToken: vi.fn(async () => {
          throw new Error('refresh failed')
        }),
      },
    }
    const fetchMock = vi.fn(async () => ({ ok: false, status: 401, blob: async () => new Blob() }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(loadFrameImage('http://gw/f?uri=a')).rejects.toThrow()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(frameImageInternals.cache.size).toBe(0)
  })
})
