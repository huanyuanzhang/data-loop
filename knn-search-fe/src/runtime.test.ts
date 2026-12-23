import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  applyEmbeddedDocumentClass,
  getModalContainer,
  getPopupMountNode,
  isEmbedded,
  resolveApiBase,
  resolveBasename,
} from './runtime'

const originalLocation = window.location

function mockLocation(patch: Partial<Location>) {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, ...patch },
  })
}

function setEmbedded(props: Record<string, unknown> = {}, flags = true) {
  if (flags) (window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
  ;(window as unknown as Record<string, unknown>).$wujie = { props }
}

afterEach(() => {
  vi.unstubAllEnvs()
  delete (window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__
  delete (window as unknown as Record<string, unknown>).$wujie
  document.documentElement.classList.remove('mp-embedded')
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation })
})

describe('runtime 独立调试台', () => {
  it('无 wujie：isEmbedded=false、basename 空、apiBase=/api、容器落 body', () => {
    expect(isEmbedded()).toBe(false)
    expect(resolveBasename()).toBe('')
    expect(resolveApiBase()).toBe('/api')
    expect(getModalContainer()).toBe(document.body)
    expect(getPopupMountNode(null)).toBe(document.body)
  })

  it('VITE_API_BASE_URL 覆盖独立态 apiBase 且去尾斜杠', () => {
    vi.stubEnv('VITE_API_BASE_URL', 'http://127.0.0.1:18090/api/')
    expect(resolveApiBase()).toBe('http://127.0.0.1:18090/api')
  })
})

describe('runtime 嵌入态', () => {
  it('VITE_EMBED_API_BASE 优先（绝对网关地址）', () => {
    setEmbedded()
    vi.stubEnv('VITE_EMBED_API_BASE', 'https://adc-gw-test.deepway-inc.com/knn-search/api/')
    expect(resolveApiBase()).toBe('https://adc-gw-test.deepway-inc.com/knn-search/api')
  })

  it('缺 env 时回落 $wujie.location.origin + /api，并响亮报错提示构建注入缺失', () => {
    ;(window as unknown as Record<string, unknown>).__POWERED_BY_WUJIE__ = true
    ;(window as unknown as Record<string, unknown>).$wujie = {
      props: {},
      location: { origin: 'https://gw.example.com' },
    }
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(resolveApiBase()).toBe('https://gw.example.com/api')
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('VITE_EMBED_API_BASE'))
    errSpy.mockRestore()
  })

  it('basename 按 iframe pathname 剥 innerPath 自适应', () => {
    setEmbedded({ innerPath: '/config/models?a=1' })
    mockLocation({ pathname: '/knn-search/config/models' } as Partial<Location>)
    expect(resolveBasename()).toBe('/knn-search')
  })

  it('innerPath 为根：basename = 部署前缀（候选 B），无前缀时为空（候选 A）', () => {
    setEmbedded({ innerPath: '/' })
    mockLocation({ pathname: '/knn-search/' } as Partial<Location>)
    expect(resolveBasename()).toBe('/knn-search')
    mockLocation({ pathname: '/' } as Partial<Location>)
    expect(resolveBasename()).toBe('')
  })

  it('innerPath 带尾斜杠而 pathname 不带：归一化后仍正确剥离', () => {
    setEmbedded({ innerPath: '/search/' })
    mockLocation({ pathname: '/knn-search/search' } as Partial<Location>)
    expect(resolveBasename()).toBe('/knn-search')
  })

  it('段边界匹配：innerPath 无前导斜杠时不误命中非边界后缀', () => {
    setEmbedded({ innerPath: 'search' })
    mockLocation({ pathname: '/x/mysearch' } as Partial<Location>)
    expect(resolveBasename()).toBe('')
  })

  it('VITE_EMBED_BASENAME 纠偏优先', () => {
    setEmbedded({ innerPath: '/search' })
    vi.stubEnv('VITE_EMBED_BASENAME', '/knn-search/')
    expect(resolveBasename()).toBe('/knn-search')
  })

  it('弹层容器：getPopupMountNode 挂触发点父级、getModalContainer 挂 #root', () => {
    setEmbedded()
    const root = document.createElement('div')
    root.id = 'root'
    const trigger = document.createElement('span')
    root.appendChild(trigger)
    document.body.appendChild(root)
    expect(getPopupMountNode(trigger)).toBe(root)
    expect(getModalContainer()).toBe(root)
    root.remove()
  })

  it('嵌入态高度链打标：applyEmbeddedDocumentClass 给 html 加 mp-embedded，独立态不加', () => {
    expect(applyEmbeddedDocumentClass()).toBe(false)
    expect(document.documentElement.classList.contains('mp-embedded')).toBe(false)
    setEmbedded()
    expect(applyEmbeddedDocumentClass()).toBe(true)
    expect(document.documentElement.classList.contains('mp-embedded')).toBe(true)
  })
})
