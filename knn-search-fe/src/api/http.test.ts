import axios from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { __testResetRefreshInFlight, http } from './http'

interface MockConfig {
  url?: string
  headers?: Record<string, unknown>
}

type MockAdapter = (config: MockConfig) => Promise<unknown>

function mountAdapter(fn: MockAdapter) {
  const mock = vi.fn(fn)
  http.defaults.adapter = mock as never
  return mock
}

function unauthorized(config: unknown) {
  const err = new axios.AxiosError('unauthorized', 'ERR_BAD_REQUEST', config as never)
  ;(err as unknown as { response: unknown }).response = {
    status: 401,
    statusText: 'Unauthorized',
    headers: {},
    config,
    data: { success: false, code: 'UNAUTHORIZED', message: '登录态失效' },
  }
  return err
}

const okResponse = (config: MockConfig, data: unknown = 'pong') => ({
  data: { success: true, data },
  status: 200,
  statusText: 'OK',
  headers: {},
  config,
})

beforeEach(() => {
  __testResetRefreshInFlight()
  delete (window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__
  delete (window as unknown as Record<string, unknown>).$wujie
})

describe('http 鉴权注入与 401 单飞刷新', () => {
  it('独立态：不注入 Authorization', async () => {
    const adapter = mountAdapter(async (config) => okResponse(config))
    await http.get('/ping')
    expect(adapter.mock.calls[0][0].headers?.Authorization).toBeUndefined()
  })

  it('嵌入态：注入 Bearer 头', async () => {
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    ;(window as unknown as Record<string, unknown>).$wujie = {
      props: { getAccessToken: () => 'tok-1' },
    }
    const adapter = mountAdapter(async (config) => okResponse(config))
    await http.get('/ping')
    expect(adapter.mock.calls[0][0].headers?.Authorization).toBe('Bearer tok-1')
  })

  it('嵌入态 401：单飞刷新后重试一次成功', async () => {
    let token = 'tok-old'
    const refresh = vi.fn(async () => {
      token = 'tok-new'
    })
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    ;(window as unknown as Record<string, unknown>).$wujie = {
      props: { getAccessToken: () => token, refreshAccessToken: refresh },
    }
    let call = 0
    const adapter = mountAdapter(async (config) => {
      call += 1
      if (call === 1) throw unauthorized(config)
      return okResponse(config)
    })
    const res = await http.get('/ping')
    expect(res.data).toBe('pong')
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(call).toBe(2)
    // 重试带上了刷新后的新 token
    expect(adapter.mock.calls[1][0].headers?.Authorization).toBe('Bearer tok-new')
  })

  it('嵌入态并发 401：refresh 只执行一次（单飞）', async () => {
    const refresh = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    ;(window as unknown as Record<string, unknown>).$wujie = {
      props: { getAccessToken: () => 'tok', refreshAccessToken: refresh },
    }
    const tried = new Set<string>()
    mountAdapter(async (config) => {
      const url = config.url || ''
      if (tried.has(url)) return okResponse(config)
      tried.add(url)
      throw unauthorized(config)
    })
    const results = await Promise.all([http.get('/a'), http.get('/b')])
    expect(results.map((r) => r.data)).toEqual(['pong', 'pong'])
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('刷新后重试仍 401：抛 ApiError 且只重试一次', async () => {
    const refresh = vi.fn(async () => {})
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    ;(window as unknown as Record<string, unknown>).$wujie = {
      props: { getAccessToken: () => 'tok', refreshAccessToken: refresh },
    }
    let call = 0
    mountAdapter(async (config) => {
      call += 1
      throw unauthorized(config)
    })
    await expect(http.get('/ping')).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 })
    expect(call).toBe(2)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('独立态 401：不刷新直接抛 ApiError', async () => {
    let call = 0
    mountAdapter(async (config) => {
      call += 1
      throw unauthorized(config)
    })
    await expect(http.get('/ping')).rejects.toMatchObject({ code: 'UNAUTHORIZED', status: 401 })
    expect(call).toBe(1)
  })
})
