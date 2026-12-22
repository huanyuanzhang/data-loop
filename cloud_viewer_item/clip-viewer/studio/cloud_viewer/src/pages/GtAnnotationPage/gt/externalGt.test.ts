/**
 * externalGt 单测 —— 白名单门控（三条 AND）+ gtPath 解析 + 合成树 + 失败语义。
 * 重点验证用户强调「千万不能写错」的门控：list 非空 AND projectCode∈{tan_3d,autolabel_od} AND gtPath 非空。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { TreeNode } from '../../../types'
import { fetchTree } from '../../../services/api'
import { resolveExternalGt, resolveFallbackClipNo } from './externalGt'

vi.mock('../../../services/api', () => ({ fetchTree: vi.fn() }))

const GT_URL =
  'https://adc-data-label-prod.bj.bcebos.com/v1/send_label_online/bodeng/tan_3d/clip_X/label_result?authorization=abc'
const BOS_ROOT =
  'bos:/adc-data-label-prod/send_label_online/bodeng/tan_3d/clip_X/label_result'

/** mock batch-clip/page 响应（CommonResult 包装） */
function mockApi(list: unknown[], code = 0): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      json: async () => ({ code, msg: '', data: { list, total: list.length } }),
    })),
  )
}

const file = (name: string): TreeNode => ({ name, path: name, type: 'file', size: 10 })

beforeEach(() => {
  vi.mocked(fetchTree).mockReset()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('resolveExternalGt 白名单门控（三条 AND）', () => {
  it('list 空 → miss，且不取树', async () => {
    mockApi([])
    expect(await resolveExternalGt('clip_X')).toEqual({ kind: 'miss' })
    expect(fetchTree).not.toHaveBeenCalled()
  })

  it('projectCode=odd（不在白名单）→ miss', async () => {
    mockApi([{ projectCode: 'odd', gtPath: GT_URL, gtVersion: 'v1' }])
    expect(await resolveExternalGt('clip_X')).toEqual({ kind: 'miss' })
  })

  it('projectCode=autolabel（非 autolabel_od，精确匹配）→ miss', async () => {
    mockApi([{ projectCode: 'autolabel', gtPath: GT_URL }])
    expect(await resolveExternalGt('clip_X')).toEqual({ kind: 'miss' })
  })

  it('projectCode 缺失 → miss', async () => {
    mockApi([{ gtPath: GT_URL }])
    expect(await resolveExternalGt('clip_X')).toEqual({ kind: 'miss' })
  })

  it('gtPath 空串 → miss', async () => {
    mockApi([{ projectCode: 'tan_3d', gtPath: '' }])
    expect(await resolveExternalGt('clip_X')).toEqual({ kind: 'miss' })
  })

  it('gtPath null → miss', async () => {
    mockApi([{ projectCode: 'tan_3d', gtPath: null }])
    expect(await resolveExternalGt('clip_X')).toEqual({ kind: 'miss' })
  })

  it('tan_3d + gtPath → hit：bosRoot 解析 + 合成 gt/{type}/{version}/ 树（文件保留真实 path）', async () => {
    mockApi([{ projectCode: 'tan_3d', gtPath: GT_URL, gtVersion: 'v2' }])
    vi.mocked(fetchTree).mockResolvedValue([file('100.json'), file('200.json')])
    const r = await resolveExternalGt('clip_X')
    expect(r.kind).toBe('hit')
    if (r.kind !== 'hit') return
    expect(r.bosRoot).toBe(BOS_ROOT)
    expect(r.type).toBe('tan_3d')
    expect(r.version).toBe('v2')
    expect(fetchTree).toHaveBeenCalledWith(BOS_ROOT)
    const gt = r.treeRoots[0]
    expect(gt.name).toBe('gt')
    expect(gt.type).toBe('dir')
    const typeNode = gt.children?.[0]
    expect(typeNode?.name).toBe('tan_3d')
    const verNode = typeNode?.children?.[0]
    expect(verNode?.name).toBe('v2')
    expect(verNode?.children?.map((n) => n.path)).toEqual(['100.json', '200.json'])
  })

  it('autolabel_od + gtPath → hit', async () => {
    mockApi([{ projectCode: 'autolabel_od', gtPath: GT_URL, gtVersion: 'v1' }])
    vi.mocked(fetchTree).mockResolvedValue([file('100.json')])
    const r = await resolveExternalGt('clip_X')
    expect(r.kind).toBe('hit')
    expect(r.kind === 'hit' && r.type).toBe('autolabel_od')
  })

  it('three_d_fusion + gtPath → hit', async () => {
    mockApi([{ projectCode: 'three_d_fusion', gtPath: GT_URL, gtVersion: 'v1' }])
    vi.mocked(fetchTree).mockResolvedValue([file('100.json')])
    const r = await resolveExternalGt('clip_X')
    expect(r.kind).toBe('hit')
    expect(r.kind === 'hit' && r.type).toBe('three_d_fusion')
  })

  it('gtVersion null → 版本名兜底 remote', async () => {
    mockApi([{ projectCode: 'tan_3d', gtPath: GT_URL, gtVersion: null }])
    vi.mocked(fetchTree).mockResolvedValue([file('100.json')])
    const r = await resolveExternalGt('clip_X')
    expect(r.kind === 'hit' && r.version).toBe('remote')
  })

  it('多记录取第一条满足白名单+gtPath（跳过 odd 与空 gtPath）', async () => {
    mockApi([
      { projectCode: 'odd', gtPath: GT_URL },
      { projectCode: 'tan_3d', gtPath: '' },
      { projectCode: 'autolabel_od', gtPath: GT_URL, gtVersion: 'v3' },
    ])
    vi.mocked(fetchTree).mockResolvedValue([file('100.json')])
    const r = await resolveExternalGt('clip_X')
    expect(r.kind === 'hit' && r.type).toBe('autolabel_od')
    expect(r.kind === 'hit' && r.version).toBe('v3')
  })

  it('gtPath 带反引号包裹 → 规整后命中且 bosRoot 正确', async () => {
    mockApi([{ projectCode: 'tan_3d', gtPath: '`' + GT_URL + '`', gtVersion: 'v2' }])
    vi.mocked(fetchTree).mockResolvedValue([file('100.json')])
    const r = await resolveExternalGt('clip_X')
    expect(r.kind).toBe('hit')
    expect(r.kind === 'hit' && r.bosRoot).toBe(BOS_ROOT)
  })

  it('剥离 /v1/ API 版本前缀（保留会静默取到空树，实测 0 文件）', async () => {
    mockApi([{ projectCode: 'tan_3d', gtPath: GT_URL, gtVersion: 'v2' }])
    vi.mocked(fetchTree).mockResolvedValue([file('100.json')])
    const r = await resolveExternalGt('clip_X')
    expect(r.kind === 'hit' && r.bosRoot).toBe(BOS_ROOT)
    expect(r.kind === 'hit' && r.bosRoot.includes('/v1/')).toBe(false)
  })

  it('组织段从 URL 解析（deepway 不硬编码）', async () => {
    const deepwayUrl =
      'https://adc-data-label-prod.bj.bcebos.com/v1/send_label_online/deepway/autolabel_od/clip_Y/label_result?authorization=x'
    mockApi([{ projectCode: 'autolabel_od', gtPath: deepwayUrl, gtVersion: 'v1' }])
    vi.mocked(fetchTree).mockResolvedValue([file('100.json')])
    const r = await resolveExternalGt('clip_Y')
    expect(r.kind === 'hit' && r.bosRoot).toBe(
      'bos:/adc-data-label-prod/send_label_online/deepway/autolabel_od/clip_Y/label_result',
    )
  })
})

describe('resolveFallbackClipNo（label 入口 clipNo 推导）', () => {
  const LABEL_ROOT =
    'bos:/adc-data-label-prod/send_label_online/bodeng/tan_3d/clip_E2521_1042_20261028_20261028182952000_20261028183022000'

  it('header.clipNo 有值 → 优先直接用（队列/路径入口）', () => {
    expect(resolveFallbackClipNo('clip_from_header', 'label', LABEL_ROOT)).toBe('clip_from_header')
    expect(resolveFallbackClipNo('clip_from_header', 'clip', '/data/clip_X')).toBe('clip_from_header')
  })

  it('label + clipRoot → 末段即 clipNo（实测 clip_addr 约定）', () => {
    expect(resolveFallbackClipNo(undefined, 'label', LABEL_ROOT)).toBe(
      'clip_E2521_1042_20261028_20261028182952000_20261028183022000',
    )
  })

  it('label + 尾斜杠 → 剥离后取末段', () => {
    expect(resolveFallbackClipNo(undefined, 'label', LABEL_ROOT + '/')).toBe(
      'clip_E2521_1042_20261028_20261028182952000_20261028183022000',
    )
  })

  it('label + 空 clipRoot / 空 header → undefined（不触发兜底）', () => {
    expect(resolveFallbackClipNo(undefined, 'label', '')).toBeUndefined()
    expect(resolveFallbackClipNo('', 'label', '')).toBeUndefined()
  })

  it('非 label 且无 header → undefined（clip 入口靠队列，不做推导）', () => {
    expect(resolveFallbackClipNo(undefined, 'clip', '/data/clip_X')).toBeUndefined()
    expect(resolveFallbackClipNo(undefined, undefined, '')).toBeUndefined()
  })
})

describe('resolveExternalGt 失败语义', () => {
  it('接口 code!==0 → error（可重试，非 miss）', async () => {
    mockApi([], 500)
    expect(await resolveExternalGt('clip_X')).toEqual({ kind: 'error' })
  })

  it('接口网络异常 → error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network')
      }),
    )
    expect(await resolveExternalGt('clip_X')).toEqual({ kind: 'error' })
  })

  it('外部取树失败 → error', async () => {
    mockApi([{ projectCode: 'tan_3d', gtPath: GT_URL, gtVersion: 'v2' }])
    vi.mocked(fetchTree).mockRejectedValue(new Error('tree fail'))
    expect(await resolveExternalGt('clip_X')).toEqual({ kind: 'error' })
  })

  it('gtPath 非法 URL → miss（无法解析 bos:/）', async () => {
    mockApi([{ projectCode: 'tan_3d', gtPath: 'not-a-url', gtVersion: 'v2' }])
    expect(await resolveExternalGt('clip_X')).toEqual({ kind: 'miss' })
  })
})
