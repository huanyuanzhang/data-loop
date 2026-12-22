/**
 * GtFrameLoader 单测（开发计划 §7.1）：
 * 多类型发现（树序不排序 / 无效类型过滤）/ LRU 容量 80 淘汰 / ±2 预取窗口 /
 * 版本号 epoch 竞态 / switchVersion 选择性失效 / 跨类型键隔离 /
 * failedFrames 哨兵 / F2 网络重试 1 损坏 0 / F4 逐帧隔离 / F1 empty-error 区分 /
 * null tracking_info 合成 id / raw 透传 / BOS 分支。
 *
 * @module pages/GtAnnotationPage/gt/GtFrameLoader.test
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { GtFrameLoader, type GtLoaderDeps } from './GtFrameLoader'
import { bosRequest } from '../../../services/annotationBosApi'
import type { FrameInfo, TreeNode } from '../../../types'
import type { GtFramePayload } from './gtPluginRegistry'

/** P0：loadFrame 返回判别 payload；断言收窄到 objects3d 对象数组 */
const objectsOf = (p: GtFramePayload) => (p.kind === 'objects3d' ? p.objects : [])

vi.mock('../../../services/annotationBosApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/annotationBosApi')>()
  return { ...actual, bosRequest: vi.fn() }
})

const TYPE = 'three_d_fusion'
const VERSION = '20261125'
const pad = (i: number): string => String(i).padStart(6, '0')
const tsOf = (i: number): string => String(1000000 + i)
const fileName = (i: number): string => `${pad(i)}_${tsOf(i)}.json`
const filePath = (i: number, v = VERSION, t = TYPE): string => `gt/${t}/${v}/${fileName(i)}`

function framesOf(indices: number[]): FrameInfo[] {
  return indices.map((index) => ({
    index,
    timestamp: tsOf(index),
    images: {},
    pointClouds: {},
    complete: true,
  }))
}

/** 单类型版本目录节点（文件名格式可注入：双格式 / 纯 ts） */
function versionNode(
  t: string,
  v: string,
  indices: number[],
  nameOf: (i: number) => string = fileName,
): TreeNode {
  return {
    name: v,
    path: `gt/${t}/${v}`,
    type: 'dir',
    children: indices.map((i) => ({
      name: nameOf(i),
      path: `gt/${t}/${v}/${nameOf(i)}`,
      type: 'file' as const,
    })),
  }
}

function makeTree(indices: number[], versions: string[] = [VERSION]): TreeNode[] {
  return [
    {
      name: 'gt',
      path: 'gt',
      type: 'dir',
      children: [
        {
          name: TYPE,
          path: `gt/${TYPE}`,
          type: 'dir',
          children: versions.map((v) => versionNode(TYPE, v, indices)),
        },
      ],
    },
  ]
}

function makeDeps(indices: number[], clipRoot = '/data/clip'): GtLoaderDeps {
  return {
    clipRoot,
    source: { kind: 'clip', clipRoot, version: 'v', profile: 'p' },
    treeRoots: makeTree(indices),
    frames: framesOf(indices),
  }
}

/** 合法 GT 对象夹具（原始 JSON 形态；额外字段经 raw 透传） */
function gtObject(id: string | null): Record<string, unknown> {
  return {
    version: '1.0.0',
    objects_2d: [],
    objects_3d: [
      {
        sensor_name: 'front_long_lidar',
        box: { xyz_m: [1, 2, 3], lwh_m: [4, 1.8, 1.6], ypr_deg: [10, 0, 0] },
        truncation_level: 0,
        occlusion_level: 0,
      },
    ],
    tracking_info: id === null ? null : { version: '1.0.0', id },
    class_name: 'car',
    score: 0.9,
  }
}

const frameJson = (ids: Array<string | null> = ['1']): string =>
  JSON.stringify({ version: '1.0.0', objects: ids.map(gtObject) })

const okResponse = (body: string): Response => new Response(body, { status: 200 })

/** 每次调用新建 Response（body 仅可读一次，复用实例会致后续帧 text() 抛错） */
const mockFetchOk = (body: string): void => {
  fetchMock.mockImplementation(() => Promise.resolve(okResponse(body)))
}

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  vi.mocked(bosRequest).mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('discoverVersions（F1 + 多类型）', () => {
  it('ready：发现类型 + 版本清单', async () => {
    const loader = new GtFrameLoader(makeDeps([1, 6, 11]))
    const status = await loader.discoverVersions()
    expect(status).toEqual({ kind: 'ready', types: [{ type: TYPE, versions: [VERSION] }] })
    expect(loader.getDomain(TYPE, VERSION)?.kfIndices).toEqual([1, 6, 11])
    expect(loader.getVersions(TYPE)).toEqual([VERSION])
  })

  it('多类型按目录树序（不排序）+ 多版本树序', async () => {
    const deps = makeDeps([1])
    deps.treeRoots = [
      {
        name: 'gt',
        path: 'gt',
        type: 'dir',
        children: [
          {
            name: 'autolabel_od',
            path: 'gt/autolabel_od',
            type: 'dir',
            children: [versionNode('autolabel_od', 'v1', [1], (i) => `${tsOf(i)}.json`)],
          },
          {
            name: TYPE,
            path: `gt/${TYPE}`,
            type: 'dir',
            children: [
              versionNode(TYPE, '20261125', [1]),
              versionNode(TYPE, '20261120', [1]),
            ],
          },
        ],
      },
    ]
    const loader = new GtFrameLoader(deps)
    const status = await loader.discoverVersions()
    expect(status.kind === 'ready' && status.types).toEqual([
      { type: 'autolabel_od', versions: ['v1'] },
      { type: TYPE, versions: ['20261125', '20261120'] },
    ])
  })

  it('纯 ts 文件名（无序号）类型可发现 + 加载', async () => {
    const deps = makeDeps([1, 6])
    deps.treeRoots = [
      {
        name: 'gt',
        path: 'gt',
        type: 'dir',
        children: [
          {
            name: 'autolabel_od',
            path: 'gt/autolabel_od',
            type: 'dir',
            children: [versionNode('autolabel_od', 'v1', [1, 6], (i) => `${tsOf(i)}.json`)],
          },
        ],
      },
    ]
    mockFetchOk(frameJson())
    const loader = new GtFrameLoader(deps)
    const status = await loader.discoverVersions()
    expect(status.kind === 'ready' && status.types[0].type).toBe('autolabel_od')
    expect(loader.getDomain('autolabel_od', 'v1')?.kfIndices).toEqual([1, 6])
    const objects = objectsOf(await loader.loadFrame('autolabel_od', 'v1', 6))
    expect(objects).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('无有效对齐帧的类型 / 版本过滤', async () => {
    const deps = makeDeps([1])
    deps.treeRoots = [
      {
        name: 'gt',
        path: 'gt',
        type: 'dir',
        children: [
          // odd 类型文件 ts 全部域外 → 整个类型过滤
          {
            name: 'odd',
            path: 'gt/odd',
            type: 'dir',
            children: [versionNode('odd', 'v9', [99])],
          },
          {
            name: TYPE,
            path: `gt/${TYPE}`,
            type: 'dir',
            children: [versionNode(TYPE, VERSION, [1]), versionNode(TYPE, 'bad', [99])],
          },
        ],
      },
    ]
    const loader = new GtFrameLoader(deps)
    const status = await loader.discoverVersions()
    expect(status.kind === 'ready' && status.types).toEqual([
      { type: TYPE, versions: [VERSION] },
    ])
  })

  it('empty：树非空但无 gt/ 目录', async () => {
    const deps = makeDeps([1])
    deps.treeRoots = [{ name: 'clip_standardization', path: 'clip_standardization', type: 'dir' }]
    const loader = new GtFrameLoader(deps)
    expect(await loader.discoverVersions()).toEqual({ kind: 'empty' })
  })

  it('empty：gt/ 存在但 0 文件', async () => {
    const deps = makeDeps([1])
    deps.treeRoots = makeTree([])
    const loader = new GtFrameLoader(deps)
    expect(await loader.discoverVersions()).toEqual({ kind: 'empty' })
  })

  it('error：treeRoots 为空（树未就绪 / 加载失败）可重试', async () => {
    const deps = makeDeps([1])
    deps.treeRoots = []
    const loader = new GtFrameLoader(deps)
    expect(await loader.discoverVersions()).toEqual({ kind: 'error', retryable: true })
  })
})

describe('loadFrame + LRU', () => {
  it('成功加载并缓存（命中零请求）', async () => {
    fetchMock.mockResolvedValue(okResponse(frameJson(['1'])))
    const loader = new GtFrameLoader(makeDeps([1, 6]))
    await loader.discoverVersions()
    const objects = objectsOf(await loader.loadFrame(TYPE, VERSION, 1))
    expect(objects).toHaveLength(1)
    expect(objects[0].tracking_info.id).toBe('1')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await loader.loadFrame(TYPE, VERSION, 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('非关键帧 / 无文件 → [] 不计失败', async () => {
    const loader = new GtFrameLoader(makeDeps([1, 6]))
    await loader.discoverVersions()
    expect(objectsOf(await loader.loadFrame(TYPE, VERSION, 3))).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
    expect(loader.failedFrames.has(3)).toBe(false)
  })

  it('LRU 容量 80 淘汰最旧', async () => {
    mockFetchOk(frameJson())
    const indices = Array.from({ length: 81 }, (_, i) => i)
    const loader = new GtFrameLoader(makeDeps(indices))
    await loader.discoverVersions()
    for (const i of indices) await loader.loadFrame(TYPE, VERSION, i)
    expect(fetchMock).toHaveBeenCalledTimes(81)
    // 索引 0 已被淘汰 → 重新请求
    await loader.loadFrame(TYPE, VERSION, 0)
    expect(fetchMock).toHaveBeenCalledTimes(82)
    // 索引 80 仍在缓存 → 命中
    await loader.loadFrame(TYPE, VERSION, 80)
    expect(fetchMock).toHaveBeenCalledTimes(82)
  })

  it('跨类型键隔离：同帧索引不同类型各自请求各自路径', async () => {
    const deps = makeDeps([1])
    deps.treeRoots = [
      {
        name: 'gt',
        path: 'gt',
        type: 'dir',
        children: [
          {
            name: TYPE,
            path: `gt/${TYPE}`,
            type: 'dir',
            children: [versionNode(TYPE, VERSION, [1])],
          },
          {
            name: 'autolabel_od',
            path: 'gt/autolabel_od',
            type: 'dir',
            children: [versionNode('autolabel_od', 'v1', [1], (i) => `${tsOf(i)}.json`)],
          },
        ],
      },
    ]
    mockFetchOk(frameJson())
    const loader = new GtFrameLoader(deps)
    await loader.discoverVersions()
    await loader.loadFrame(TYPE, VERSION, 1)
    await loader.loadFrame('autolabel_od', 'v1', 1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // buildFileUrl 走 query 编码（path=gt%2F…），解码后匹配路径
    const urls = fetchMock.mock.calls.map((c) => decodeURIComponent(String(c[0])))
    expect(urls.some((u) => u.includes(`gt/${TYPE}/${VERSION}/`))).toBe(true)
    expect(urls.some((u) => u.includes('gt/autolabel_od/v1/'))).toBe(true)
    // 各自缓存命中 → 不再请求
    await loader.loadFrame(TYPE, VERSION, 1)
    await loader.loadFrame('autolabel_od', 'v1', 1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('prefetch ±2 窗口', () => {
  it('中心序数 5 → 预取 3,4,5,6,7', async () => {
    mockFetchOk(frameJson())
    const indices = Array.from({ length: 11 }, (_, i) => i)
    const loader = new GtFrameLoader(makeDeps(indices))
    await loader.discoverVersions()
    loader.prefetch(TYPE, VERSION, 5)
    await Promise.all([3, 4, 5, 6, 7].map((i) => loader.loadFrame(TYPE, VERSION, i)))
    expect(fetchMock).toHaveBeenCalledTimes(5)
    await loader.loadFrame(TYPE, VERSION, 2)
    expect(fetchMock).toHaveBeenCalledTimes(6)
  })

  it('边缘钳位：中心序数 0 → 仅 0,1,2', async () => {
    mockFetchOk(frameJson())
    const indices = Array.from({ length: 11 }, (_, i) => i)
    const loader = new GtFrameLoader(makeDeps(indices))
    await loader.discoverVersions()
    loader.prefetch(TYPE, VERSION, 0)
    await Promise.all([0, 1, 2].map((i) => loader.loadFrame(TYPE, VERSION, i)))
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
})

describe('失败处理（F2 / F4）', () => {
  it('F2 网络失败重试 1 次后成功', async () => {
    fetchMock
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce(okResponse(frameJson()))
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    const objects = objectsOf(await loader.loadFrame(TYPE, VERSION, 1))
    expect(objects).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(loader.failedFrames.has(1)).toBe(false)
  })

  it('F2 网络两次失败 → 哨兵 + []，后续不循环重试', async () => {
    fetchMock.mockRejectedValue(new Error('network'))
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    expect(objectsOf(await loader.loadFrame(TYPE, VERSION, 1))).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(loader.failedFrames.has(1)).toBe(true)
    expect(objectsOf(await loader.loadFrame(TYPE, VERSION, 1))).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('F2 损坏 JSON 0 重试', async () => {
    fetchMock.mockResolvedValue(okResponse('not-json'))
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    expect(objectsOf(await loader.loadFrame(TYPE, VERSION, 1))).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(loader.failedFrames.has(1)).toBe(true)
  })

  it('F2 帧级 schema 非法（objects 非数组）0 重试', async () => {
    fetchMock.mockResolvedValue(okResponse(JSON.stringify({ version: '1.0.0' })))
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    expect(objectsOf(await loader.loadFrame(TYPE, VERSION, 1))).toEqual([])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(loader.failedFrames.has(1)).toBe(true)
  })

  it('F4 逐对象隔离：坏对象跳过，好对象保留', async () => {
    const bad = { version: '1.0.0', tracking_info: { id: '2' }, class_name: 'car' } // 缺 objects_3d
    const body = JSON.stringify({ objects: [gtObject('1'), bad] })
    fetchMock.mockResolvedValue(okResponse(body))
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    const objects = objectsOf(await loader.loadFrame(TYPE, VERSION, 1))
    expect(objects).toHaveLength(1)
    expect(objects[0].tracking_info.id).toBe('1')
    expect(loader.failedFrames.has(1)).toBe(false)
  })
})

describe('null tracking_info 合成 id + raw 透传', () => {
  it('tracking_info=null → id = 文件ts_对象序号（跨帧不同）', async () => {
    mockFetchOk(frameJson([null, null]))
    const loader = new GtFrameLoader(makeDeps([1, 6]))
    await loader.discoverVersions()
    const f1 = objectsOf(await loader.loadFrame(TYPE, VERSION, 1))
    expect(f1.map((o) => o.tracking_info.id)).toEqual([`${tsOf(1)}_0`, `${tsOf(1)}_1`])
    const f6 = objectsOf(await loader.loadFrame(TYPE, VERSION, 6))
    expect(f6.map((o) => o.tracking_info.id)).toEqual([`${tsOf(6)}_0`, `${tsOf(6)}_1`])
  })

  it('raw 原样透传（新类型属性名不做映射）', async () => {
    mockFetchOk(frameJson([null]))
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    const objects = objectsOf(await loader.loadFrame(TYPE, VERSION, 1))
    expect(objects[0].raw.score).toBe(0.9)
    expect(objects[0].raw.tracking_info).toBeNull()
    const o3d = objects[0].raw.objects_3d as Array<Record<string, unknown>>
    expect(o3d[0].truncation_level).toBe(0)
  })

  it('真 tracking id 优先（不合成）', async () => {
    mockFetchOk(frameJson(['real-id']))
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    const objects = objectsOf(await loader.loadFrame(TYPE, VERSION, 1))
    expect(objects[0].tracking_info.id).toBe('real-id')
  })

  it('数字 tracking id → 归一为字符串（不合成纳秒 id）', async () => {
    const obj = { ...gtObject(null), tracking_info: { version: '1.0.0', id: 123 } }
    mockFetchOk(JSON.stringify({ version: '1.0.0', objects: [obj] }))
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    const objects = objectsOf(await loader.loadFrame(TYPE, VERSION, 1))
    expect(objects[0].tracking_info.id).toBe('123')
  })
})

describe('switchVersion / 竞态 / dispose', () => {
  it('switchVersion 清 JSON LRU + 哨兵，保留对齐域', async () => {
    mockFetchOk(frameJson())
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    await loader.loadFrame(TYPE, VERSION, 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    loader.switchVersion(TYPE, '20261126')
    expect(loader.getDomain(TYPE, VERSION)).not.toBeNull()
    await loader.loadFrame(TYPE, VERSION, 1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('版本号 epoch 竞态：切换后陈旧在途结果丢弃不缓存', async () => {
    let resolveFetch!: (r: Response) => void
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (resolveFetch = r)))
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    const pending = loader.loadFrame(TYPE, VERSION, 1)
    loader.switchVersion(TYPE, '20261126')
    resolveFetch(okResponse(frameJson()))
    expect(objectsOf(await pending)).toEqual([])
    // 未缓存 → 再次加载重新请求
    fetchMock.mockResolvedValue(okResponse(frameJson()))
    await loader.loadFrame(TYPE, VERSION, 1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('dispose 后加载返回 [] 且不发请求', async () => {
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    loader.dispose()
    expect(objectsOf(await loader.loadFrame(TYPE, VERSION, 1))).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('onFrameFailed 回调（F3）', () => {
  it('失败标记哨兵后调用回调', async () => {
    fetchMock.mockRejectedValue(new Error('network'))
    const onFrameFailed = vi.fn()
    const deps = makeDeps([1])
    deps.onFrameFailed = onFrameFailed
    const loader = new GtFrameLoader(deps)
    await loader.discoverVersions()
    expect(objectsOf(await loader.loadFrame(TYPE, VERSION, 1))).toEqual([])
    expect(onFrameFailed).toHaveBeenCalledTimes(1)
    expect(onFrameFailed).toHaveBeenCalledWith(1)
    // 哨兵命中不循环重试 → 不重复回调
    await loader.loadFrame(TYPE, VERSION, 1)
    expect(onFrameFailed).toHaveBeenCalledTimes(1)
  })

  it('成功加载不调用回调', async () => {
    mockFetchOk(frameJson())
    const onFrameFailed = vi.fn()
    const deps = makeDeps([1])
    deps.onFrameFailed = onFrameFailed
    const loader = new GtFrameLoader(deps)
    await loader.discoverVersions()
    await loader.loadFrame(TYPE, VERSION, 1)
    expect(onFrameFailed).not.toHaveBeenCalled()
  })

  it('abort / 陈旧结果不调用回调', async () => {
    let resolveFetch!: (r: Response) => void
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (resolveFetch = r)))
    const onFrameFailed = vi.fn()
    const deps = makeDeps([1])
    deps.onFrameFailed = onFrameFailed
    const loader = new GtFrameLoader(deps)
    await loader.discoverVersions()
    const pending = loader.loadFrame(TYPE, VERSION, 1)
    loader.switchVersion(TYPE, '20261126')
    resolveFetch(okResponse(frameJson()))
    expect(objectsOf(await pending)).toEqual([])
    expect(onFrameFailed).not.toHaveBeenCalled()
  })
})

describe('导航代际取消 + 超时 abort（P0）', () => {
  it('beginNavigation abort 在途 + 陈旧结果丢弃不缓存', async () => {
    let resolveFetch!: (r: Response) => void
    let capturedSignal: AbortSignal | null | undefined
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal
      return new Promise<Response>((r) => (resolveFetch = r))
    })
    const loader = new GtFrameLoader(makeDeps([1, 6]))
    await loader.discoverVersions()
    const pending = loader.loadFrame(TYPE, VERSION, 1)
    loader.beginNavigation()
    expect(capturedSignal?.aborted).toBe(true)
    resolveFetch(okResponse(frameJson()))
    expect(objectsOf(await pending)).toEqual([])
    // 未缓存 → 新代际重载重新请求
    fetchMock.mockResolvedValue(okResponse(frameJson()))
    await loader.loadFrame(TYPE, VERSION, 1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('beginNavigation 后当前帧 load 属新代际正常完成（不误取消）', async () => {
    mockFetchOk(frameJson())
    const loader = new GtFrameLoader(makeDeps([1, 6]))
    await loader.discoverVersions()
    loader.beginNavigation()
    const objects = objectsOf(await loader.loadFrame(TYPE, VERSION, 6))
    expect(objects).toHaveLength(1)
    expect(loader.failedFrames.has(6)).toBe(false)
  })

  it('beginNavigation 保留 LRU 命中（导航非版本切换）', async () => {
    mockFetchOk(frameJson())
    const loader = new GtFrameLoader(makeDeps([1, 6]))
    await loader.discoverVersions()
    await loader.loadFrame(TYPE, VERSION, 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    loader.beginNavigation()
    await loader.loadFrame(TYPE, VERSION, 1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('条件清理：旧 promise 落定不误删 beginNavigation 后同键新请求', async () => {
    let resolveOld!: (r: Response) => void
    let resolveNew!: (r: Response) => void
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (resolveOld = r)))
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    const old = loader.loadFrame(TYPE, VERSION, 1)
    loader.beginNavigation()
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (resolveNew = r)))
    const fresh = loader.loadFrame(TYPE, VERSION, 1)
    resolveOld(okResponse(frameJson()))
    expect(objectsOf(await old)).toEqual([])
    // 旧 finally 不得误删 fresh 在途条目 → 第三次同键 load 去重而非新请求
    const third = loader.loadFrame(TYPE, VERSION, 1)
    resolveNew(okResponse(frameJson()))
    expect(objectsOf(await fresh)).toHaveLength(1)
    expect(objectsOf(await third)).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('GT 超时 abort 在途请求 + 可重试归因（预算耗尽才哨兵）', async () => {
    vi.useFakeTimers()
    let capturedSignal: AbortSignal | null | undefined
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      capturedSignal = init?.signal
      return new Promise<Response>(() => {})
    })
    const loader = new GtFrameLoader(makeDeps([1]))
    await loader.discoverVersions()
    // 首次超时 → 可重试（不进 failedFrames）+ abort 在途释放连接
    const p1 = loader.loadFrame(TYPE, VERSION, 1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(objectsOf(await p1)).toEqual([])
    expect(loader.failedFrames.has(1)).toBe(false)
    expect(loader.failReasons.get(1)).toBe('timeout')
    expect(capturedSignal?.aborted).toBe(true)
    // 第 2 次超时 → 仍可重试
    const p2 = loader.loadFrame(TYPE, VERSION, 1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(objectsOf(await p2)).toEqual([])
    expect(loader.failedFrames.has(1)).toBe(false)
    // 第 3 次超时 → 重试预算耗尽 → 永久哨兵
    const p3 = loader.loadFrame(TYPE, VERSION, 1)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(objectsOf(await p3)).toEqual([])
    expect(loader.failedFrames.has(1)).toBe(true)
    expect(loader.failReasons.get(1)).toBe('timeout')
    vi.useRealTimers()
  })
})

describe('BOS 数据源分支', () => {
  it('bos:/ clipRoot → bosRequest GET，不走 fetch', async () => {
    vi.mocked(bosRequest).mockResolvedValue(okResponse(frameJson(['1'])))
    const loader = new GtFrameLoader(makeDeps([1], 'bos:/bucket/clip'))
    await loader.discoverVersions()
    const objects = objectsOf(await loader.loadFrame(TYPE, VERSION, 1))
    expect(objects).toHaveLength(1)
    expect(bosRequest).toHaveBeenCalledWith(
      'bos:/bucket/clip',
      'GET',
      filePath(1),
      undefined,
      expect.anything(),
      'gt',
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// lane_bev_2d 帧容器解析（双布局：A 平铺 / B GT_HDMAP_V4 子目录；clips_200x100 排除）
// ---------------------------------------------------------------------------

const LANE_TYPE = 'lane_bev_2d'

/** GT_HDMAP_V4 帧夹具（ego 米制单线） */
const laneFrameJson = (): string =>
  JSON.stringify({
    coordinate_system: 'ego',
    lanelines: [
      {
        instance_id: 1,
        piece_index: 0,
        class: 'solid',
        color: 'white',
        points: [
          [10, 2, 0],
          [20, 2, 0],
        ],
      },
    ],
    curblines: [],
    lane_marklines: [],
    lane_group: [],
    curb_group: [],
    lane_mark_group: [],
  })

/** BEV 产物容器（clips_manifest.json 标记；内含 GT 文件名形态的干扰文件） */
function clipsNode(parentPath: string): TreeNode {
  const base = `${parentPath}/clips_200x100`
  return {
    name: 'clips_200x100',
    path: base,
    type: 'dir',
    children: [
      { name: 'clips_manifest.json', path: `${base}/clips_manifest.json`, type: 'file' },
      { name: 'merged_lanes.json', path: `${base}/merged_lanes.json`, type: 'file' },
      {
        name: 'clip_0000',
        path: `${base}/clip_0000`,
        type: 'dir',
        children: [
          { name: 'lanes.json', path: `${base}/clip_0000/lanes.json`, type: 'file' },
          // 干扰项：GT 文件名形态但属 BEV 产物，不得被发现
          { name: fileName(0), path: `${base}/clip_0000/${fileName(0)}`, type: 'file' },
        ],
      },
    ],
  }
}

/** 布局 A：帧平铺于 version 根 + manifest 同层 + clips_200x100 兄弟目录 */
function laneVersionFlat(v: string, indices: number[]): TreeNode {
  const base = `gt/${LANE_TYPE}/${v}`
  return {
    name: v,
    path: base,
    type: 'dir',
    children: [
      ...indices.map((i) => ({
        name: fileName(i),
        path: `${base}/${fileName(i)}`,
        type: 'file' as const,
      })),
      { name: 'manifest.json', path: `${base}/manifest.json`, type: 'file' },
      clipsNode(base),
    ],
  }
}

/** 布局 B：帧在 GT_HDMAP_V4/ 子目录（manifest 同层）+ clips_200x100 兄弟目录 */
function laneVersionNested(v: string, indices: number[]): TreeNode {
  const base = `gt/${LANE_TYPE}/${v}`
  const sub = `${base}/GT_HDMAP_V4`
  return {
    name: v,
    path: base,
    type: 'dir',
    children: [
      {
        name: 'GT_HDMAP_V4',
        path: sub,
        type: 'dir',
        children: [
          ...indices.map((i) => ({
            name: fileName(i),
            path: `${sub}/${fileName(i)}`,
            type: 'file' as const,
          })),
          { name: 'manifest.json', path: `${sub}/manifest.json`, type: 'file' },
        ],
      },
      clipsNode(base),
    ],
  }
}

function laneDeps(version: TreeNode, indices: number[]): GtLoaderDeps {
  return {
    clipRoot: '/data/clip',
    source: { kind: 'clip', clipRoot: '/data/clip', version: 'v', profile: 'p' },
    treeRoots: [
      {
        name: 'gt',
        path: 'gt',
        type: 'dir',
        children: [{ name: LANE_TYPE, path: `gt/${LANE_TYPE}`, type: 'dir', children: [version] }],
      },
    ],
    frames: framesOf(indices),
  }
}

describe('lane_bev_2d 帧容器解析（双布局）', () => {
  it('布局 A（平铺快路径）：发现 + 加载走 version 根路径（legacy 零差）', async () => {
    mockFetchOk(laneFrameJson())
    const loader = new GtFrameLoader(laneDeps(laneVersionFlat(VERSION, [1, 6]), [1, 6]))
    const status = await loader.discoverVersions()
    expect(status).toEqual({ kind: 'ready', types: [{ type: LANE_TYPE, versions: [VERSION] }] })
    expect(loader.getDomain(LANE_TYPE, VERSION)?.kfIndices).toEqual([1, 6])
    const p = await loader.loadFrame(LANE_TYPE, VERSION, 1)
    expect(p.kind).toBe('lane2d')
    expect(p.kind === 'lane2d' && p.lines[0].id).toBe('lane:1#0')
    const urls = fetchMock.mock.calls.map((c) => decodeURIComponent(String(c[0])))
    expect(urls.some((u) => u.includes(`gt/${LANE_TYPE}/${VERSION}/${fileName(1)}`))).toBe(true)
  })

  it('布局 B（manifest 下探）：发现 GT_HDMAP_V4 子目录帧 + 加载走子目录路径', async () => {
    mockFetchOk(laneFrameJson())
    const loader = new GtFrameLoader(laneDeps(laneVersionNested(VERSION, [1, 6]), [1, 6]))
    const status = await loader.discoverVersions()
    expect(status).toEqual({ kind: 'ready', types: [{ type: LANE_TYPE, versions: [VERSION] }] })
    expect(loader.getDomain(LANE_TYPE, VERSION)?.kfIndices).toEqual([1, 6])
    const p = await loader.loadFrame(LANE_TYPE, VERSION, 6)
    expect(p.kind === 'lane2d' && p.lines).toHaveLength(1)
    const urls = fetchMock.mock.calls.map((c) => decodeURIComponent(String(c[0])))
    expect(
      urls.some((u) => u.includes(`gt/${LANE_TYPE}/${VERSION}/GT_HDMAP_V4/${fileName(6)}`)),
    ).toBe(true)
  })

  it('clips_200x100 内 GT 文件名形态干扰项不被发现（仅容器帧）', async () => {
    mockFetchOk(laneFrameJson())
    // 布局 B：clips 子树含 fileName(0)（ts=1000000 对应帧 0），不得入域
    const loader = new GtFrameLoader(laneDeps(laneVersionNested(VERSION, [1]), [0, 1]))
    await loader.discoverVersions()
    expect(loader.getDomain(LANE_TYPE, VERSION)?.kfIndices).toEqual([1])
  })

  it('仅 BEV 产物（无帧容器）的版本过滤 → empty', async () => {
    const base = `gt/${LANE_TYPE}/${VERSION}`
    const deps = laneDeps(
      { name: VERSION, path: base, type: 'dir', children: [clipsNode(base)] },
      [0, 1],
    )
    const loader = new GtFrameLoader(deps)
    expect(await loader.discoverVersions()).toEqual({ kind: 'empty' })
  })

  it('nearest 对齐：50ms 容差内命中（序号不交叉）；容差外排除', async () => {
    mockFetchOk(laneFrameJson())
    // 帧 1 ts=1000001；文件 Δ40ms 命中（seq=5≠1 不交叉），Δ60ms 排除
    const base = `gt/${LANE_TYPE}/${VERSION}`
    const near = `000005_${1000001 + 40000000}.json`
    const far = `000009_${1000001 + 60000000}.json`
    const version: TreeNode = {
      name: VERSION,
      path: base,
      type: 'dir',
      children: [
        { name: near, path: `${base}/${near}`, type: 'file' },
        { name: far, path: `${base}/${far}`, type: 'file' },
      ],
    }
    const loader = new GtFrameLoader(laneDeps(version, [1]))
    await loader.discoverVersions()
    expect(loader.getDomain(LANE_TYPE, VERSION)?.kfIndices).toEqual([1])
  })
})
